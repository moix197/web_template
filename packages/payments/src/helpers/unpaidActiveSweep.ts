/**
 * Backstop: no paid platform subscription stays `active` past its paid
 * period. A paid, non-comp, non-trial SYSTEM subscription that is still
 * `active` more than `SUBSCRIPTION_UNPAID_GRACE_DAYS` (default 3) after its
 * `currentPeriodEnd`, with no verified paid platform invoice for a period
 * ending after that point, is a candidate.
 *
 * Never candidates: renewals (provider webhook or audited manual mark-paid)
 * advance `currentPeriodEnd`, so a paid subscription is past it only when the
 * renewal is missing or later than the grace period; comps
 * (`meta.compedBy.until`, ended by `cancel-expired`); trials
 * (`meta.trial.isTrial`, ended by `expire-trials`); a due `cancelAt` (ended by
 * `cancel-expired`); free plans (`price <= 0`); `interval: "unlimited"`.
 *
 * Mode (`SUBSCRIPTION_UNPAID_SWEEP`): `report` (default) only logs the
 * candidates and writes nothing; `enforce` moves each to `suspended` (the
 * state a failed provider charge already leaves) with `meta.unpaidLapse`, and
 * freezes the tenant + emails the owner (`lapseTenantForNonPayment`), plus a
 * SYSTEM audit record. A later covering payment reactivates it (webhook
 * dispatcher).
 *
 * @package @moix197/payments
 */
import { hasVerifiedPlatformPayment } from "./platformPaymentVerification";
import { lapseTenantForNonPayment, type PaymentRequiredLapseDeps } from "./paymentRequiredLapse";
import { writeSystemAuditLog } from "./systemAudit";
import { SYSTEM_BILLING_AUDIT_ACTIONS } from "./billingAuditActions";
import { toDate, type AddItemToDb, type SubscriptionDoc } from "../documents";

export const DEFAULT_UNPAID_GRACE_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export type UnpaidSweepMode = "enforce" | "report";

/** `SUBSCRIPTION_UNPAID_SWEEP`: only the exact value `enforce` writes. */
export function resolveUnpaidSweepMode(value: string | undefined = process.env.SUBSCRIPTION_UNPAID_SWEEP): UnpaidSweepMode {
    return value?.trim().toLowerCase() === "enforce" ? "enforce" : "report";
}

/** `SUBSCRIPTION_UNPAID_GRACE_DAYS`: a non-negative number, else the default (warned). */
export function resolveUnpaidGraceDays(value: string | undefined = process.env.SUBSCRIPTION_UNPAID_GRACE_DAYS): number {
    if (value === undefined || value.trim() === "") return DEFAULT_UNPAID_GRACE_DAYS;
    const days = Number(value);
    if (Number.isFinite(days) && days >= 0) return days;
    console.warn(`[unpaidSweep] Invalid SUBSCRIPTION_UNPAID_GRACE_DAYS "${value}"; using ${DEFAULT_UNPAID_GRACE_DAYS}`);
    return DEFAULT_UNPAID_GRACE_DAYS;
}

interface FindUnpaidParams {
    systemTenantId: string;
    getDataFromDb: PaymentRequiredLapseDeps["getDataFromDb"];
    models: PaymentRequiredLapseDeps["models"];
    now?: Date;
    graceDays?: number;
}

/** Mongo filter for the candidates; the rest is checked per row (`isSweepCandidate`). */
export function getUnpaidActiveQuery(systemTenantId: string, threshold: Date): Record<string, unknown> {
    return {
        tenantId: systemTenantId,
        parentModel: "Tenant",
        status: "active",
        price: { $gt: 0 },
        interval: { $ne: "unlimited" },
        currentPeriodEnd: { $lt: threshold },
        "meta.trial.isTrial": { $ne: true },
    };
}

/** Exclusions the query can't express simply (comps, due `cancelAt`). */
function isSweepCandidate(subscription: SubscriptionDoc, now: Date): boolean {
    if (subscription.meta?.compedBy?.until) return false;
    if (subscription.meta?.trial?.isTrial === true) return false;
    if (subscription.cancelAt && toDate(subscription.cancelAt).getTime() <= now.getTime()) return false;
    return typeof subscription.price === "number" && subscription.price > 0;
}

/**
 * Active paid subscriptions past `currentPeriodEnd + grace` with no verified
 * paid platform invoice for a period ending after that threshold. Read-only
 * (also used by the operator script `subscriptions:find-unpaid-active`).
 */
export async function findUnpaidActiveSubscriptions(params: FindUnpaidParams): Promise<SubscriptionDoc[]> {
    const now = params.now ?? new Date();
    const threshold = new Date(now.getTime() - (params.graceDays ?? resolveUnpaidGraceDays()) * DAY_MS);
    const rows = await params.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: getUnpaidActiveQuery(params.systemTenantId, threshold),
        models: params.models,
        unbounded: true, // cron sweep: must see every row, not DB_MAX_QUERY_LIMIT
    });
    const candidates: SubscriptionDoc[] = [];
    for (const subscription of rows ?? []) {
        if (!isSweepCandidate(subscription, now)) continue;
        const paid = await hasVerifiedPlatformPayment({ ...params, subscription, coveringAfter: threshold });
        if (paid) {
            console.warn(`[unpaidSweep] Subscription ${subscription._id} has a verified payment but its period was not advanced; skipped`);
            continue;
        }
        candidates.push(subscription);
    }
    return candidates;
}

export interface UnpaidSweepDeps extends PaymentRequiredLapseDeps {
    systemTenantId: string;
    /** Writes the SYSTEM audit record of each lapse (skipped when absent). */
    addItemToDb?: AddItemToDb;
}

export interface UnpaidSweepResult {
    mode: UnpaidSweepMode;
    graceDays: number;
    candidates: number;
    lapsed: number;
    failed: number;
}

/** `sweep-unpaid-active` job. */
export async function sweepUnpaidActiveSubscriptions(deps: UnpaidSweepDeps, now: Date = new Date()): Promise<UnpaidSweepResult> {
    const mode = resolveUnpaidSweepMode();
    const graceDays = resolveUnpaidGraceDays();
    const candidates = await findUnpaidActiveSubscriptions({ ...deps, now, graceDays });
    const result: UnpaidSweepResult = { mode, graceDays, candidates: candidates.length, lapsed: 0, failed: 0 };
    for (const subscription of candidates) {
        const summary = describeCandidate(subscription);
        if (mode === "report") {
            console.warn("[unpaidSweep] REPORT: active paid subscription past its period without payment (no change; SUBSCRIPTION_UNPAID_SWEEP=report)", summary);
            continue;
        }
        try {
            if (await lapseUnpaidSubscription(subscription, { now, graceDays }, deps)) result.lapsed++;
        } catch (error) {
            result.failed++;
            console.error("[unpaidSweep] Failed to lapse subscription", { ...summary, error: error instanceof Error ? error.message : String(error) });
        }
    }
    console.log(`[unpaidSweep] mode=${mode} graceDays=${graceDays} candidates=${result.candidates} lapsed=${result.lapsed} failed=${result.failed}`);
    return result;
}

function describeCandidate(subscription: SubscriptionDoc) {
    return {
        subscriptionId: subscription._id.toString(),
        tenantId: subscription.parent_id.toString(),
        planName: subscription.planName,
        price: subscription.price,
        currency: subscription.currency,
        currentPeriodEnd: subscription.currentPeriodEnd,
    };
}

/**
 * Moves one candidate to `suspended`. Compare-and-set on `status: "active"`
 * and the read `currentPeriodEnd`, so a renewal that lands meanwhile wins.
 * False when the row changed (nothing else written).
 */
async function lapseUnpaidSubscription(
    subscription: SubscriptionDoc,
    ctx: { now: Date; graceDays: number },
    deps: UnpaidSweepDeps
): Promise<boolean> {
    const id = subscription._id.toString();
    const write = await deps.updateItemFromDb({
        category: "subscriptions",
        id,
        data: {},
        // Whole-object `$set` at the parent path: works whatever a previous lapse left there.
        customUpdateField: {
            $set: {
                status: "suspended",
                "meta.unpaidLapse": { at: ctx.now, periodEnd: subscription.currentPeriodEnd, graceDays: ctx.graceDays },
            },
        },
        models: deps.models,
        filterValues: { tenantId: deps.systemTenantId, status: "active", currentPeriodEnd: subscription.currentPeriodEnd },
    });
    if ((write as { matchedCount?: unknown } | null)?.matchedCount === 0) return false;
    await deps.secureBroadcast({ event: "category:itemUpdated", category: "subscriptions", itemId: id, tenantId: subscription.parent_id.toString() });
    if (!(await lapseTenantForNonPayment(subscription, "unpaid_renewal", deps))) {
        console.warn("[unpaidSweep] ENFORCE: subscription suspended for non-payment; tenant has billing off, left as is", describeCandidate(subscription));
        return true;
    }
    if (deps.addItemToDb) {
        await writeSystemAuditLog(
            {
                systemTenantId: deps.systemTenantId,
                action: SYSTEM_BILLING_AUDIT_ACTIONS.subscriptionUnpaidLapse,
                targetModel: "Subscription",
                targetId: id,
                targetTenantId: subscription.parent_id.toString(),
                reason: `Active past currentPeriodEnd + ${ctx.graceDays} day(s) grace with no verified payment`,
                before: { status: "active", currentPeriodEnd: subscription.currentPeriodEnd },
                after: { status: "suspended", tenantStatus: "paused" },
            },
            { addItemToDb: deps.addItemToDb, models: deps.models }
        );
    }
    console.warn("[unpaidSweep] ENFORCE: subscription suspended for non-payment, tenant paused", describeCandidate(subscription));
    return true;
}
