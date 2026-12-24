/**
 * A platform subscription that ends (cancelled at period end, comp expired,
 * suspended for a failed payment or a refund, expired at the provider,
 * cancelled by an operator) makes the workspace read-only exactly like an
 * expired trial: the tenant is re-derived from its active SYSTEM
 * subscription (`updateTenantStatusFromPlan`; none → `paused`).
 *
 * Crash safety: the write that ends the subscription also sets
 * `meta.pendingTenantSync = { at, reason, notBefore }` (`pendingTenantSyncMarker`);
 * `resolveTenantStatusForEndedSubscription` removes it once the tenant is
 * synced. The `cancel-expired` job finishes every due marker
 * (`syncPendingTenantStatuses`), so a run that died between the two writes,
 * or a failed-payment pause deferred by the unpaid grace, is completed by the
 * next run under either queue driver.
 *
 * @package @moix197/payments
 */
import { tenantStatusForPlan, updateTenantStatusFromPlan, type UpdateTenantStatusFromPlanResult } from "./tenantStatus";
import { sendPaymentRequiredEmail } from "./paymentRequiredLapse";
import { resolveUnpaidGraceDays } from "./unpaidActiveSweep";
import { latestVerifiedPaidPeriodEnd } from "./platformPaymentVerification";
import {
    toDate,
    type GetDataFromDb,
    type ModelRegistry,
    type SecureBroadcast,
    type SubscriptionDoc,
    type UpdateItemFromDb,
} from "../documents";
import type { SendLifecycleEmails } from "./subscriptionLifecycle";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Why the subscription stopped granting access. */
export type TenantSyncReason = "payment_failed" | "refund" | "cancelled" | "expired";

/** `meta.pendingTenantSync`: the tenant still has to be re-derived (not before `notBefore`). */
export interface PendingTenantSync {
    at: Date;
    reason: TenantSyncReason;
    notBefore: Date;
}

export interface EndedSubscriptionDeps {
    getDataFromDb: GetDataFromDb;
    updateItemFromDb: UpdateItemFromDb;
    secureBroadcast: SecureBroadcast;
    models: ModelRegistry;
    systemTenantId: string;
    /** Lapse email (`@moix197/mailer/server`); skipped (logged) when absent. */
    sendEmails?: SendLifecycleEmails;
}

export function pendingTenantSyncMarker(reason: TenantSyncReason, notBefore: Date, now: Date = new Date()): PendingTenantSync {
    return { at: now, reason, notBefore };
}

/**
 * When a failed-payment / provider suspension pauses the tenant: the unpaid
 * sweep's grace (`SUBSCRIPTION_UNPAID_GRACE_DAYS`) after the end of the
 * latest period a VERIFIED payment paid for (`latestVerifiedPaidPeriodEnd`).
 * The row's own `currentPeriodEnd` is not used (a comp or an operator edit
 * can move it without money). No verified payment, or that date has passed:
 * now.
 */
export async function failedPaymentPauseDate(
    subscription: SubscriptionDoc,
    deps: Pick<EndedSubscriptionDeps, "getDataFromDb" | "models" | "systemTenantId">,
    now: Date = new Date(),
    graceDays: number = resolveUnpaidGraceDays()
): Promise<Date> {
    const paidThrough = await latestVerifiedPaidPeriodEnd({
        subscription,
        systemTenantId: deps.systemTenantId,
        getDataFromDb: deps.getDataFromDb,
        models: deps.models,
    });
    if (!paidThrough) return now;
    const end = paidThrough.getTime() + graceDays * DAY_MS;
    return end > now.getTime() ? new Date(end) : now;
}

/**
 * Only a row that was `active` or `suspended` (inside its unpaid grace) gave
 * the tenant access, so only ending one of those re-derives the tenant: ending
 * a `pending` / `scheduled` / `payment_session_pending` row never pauses it.
 */
export function grantedTenantAccess(previousStatus: unknown): boolean {
    return previousStatus === "active" || previousStatus === "suspended";
}

/** A platform subscription (SYSTEM tenant, billed to a tenant); tenant-owned customer subscriptions never are. */
export function isPlatformSubscription(subscription: Pick<SubscriptionDoc, "tenantId" | "parentModel">, systemTenantId: string): boolean {
    return String(subscription.tenantId) === systemTenantId && subscription.parentModel === "Tenant";
}

/** The tenant's active platform subscription (at most one: partial unique index). */
export async function findActivePlatformSubscription(
    tenantId: string,
    deps: Pick<EndedSubscriptionDeps, "getDataFromDb" | "models" | "systemTenantId">
): Promise<SubscriptionDoc | null> {
    const rows = await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: { tenantId: deps.systemTenantId, parentModel: "Tenant", parent_id: tenantId, status: "active" },
        models: deps.models,
    });
    return rows?.[0] ?? null;
}

/**
 * True while the workspace still has another active plan that has not run out,
 * such as a free one an operator gave it: a scheduled plan then waits
 * instead of pausing a workspace that has a plan. `cancel-expired` ends a plan
 * at its date, and the scheduled one takes over in the next run.
 */
export async function hasRunningActivePlan(
    scheduled: SubscriptionDoc,
    deps: Pick<EndedSubscriptionDeps, "getDataFromDb" | "models" | "systemTenantId">,
    now: Date = new Date()
): Promise<boolean> {
    const active = await findActivePlatformSubscription(scheduled.parent_id.toString(), deps);
    if (!active || String(active._id) === String(scheduled._id)) return false;
    return ![active.cancelAt, active.meta?.compedBy?.until].some((end) => end && toDate(end).getTime() <= now.getTime());
}

/** A trial that has not run out yet: `expireTrials` owns its tenant, never this module. */
function isRunningTrial(subscription: SubscriptionDoc, now: Date): boolean {
    const trial = subscription.meta?.trial;
    if (trial?.isTrial !== true || trial.expiredAt) return false;
    return !trial.endDate || toDate(trial.endDate).getTime() > now.getTime();
}

/**
 * A downgrade whose start date has come: the tenant's `scheduled` platform
 * subscription. It can only activate once the old row has ended (one active
 * per tenant, unique index), so the tenant is left to `activate-scheduled`
 * (free plan → active; paid plan → `requireCheckoutForScheduledPlan`, which
 * pauses and emails once) instead of being paused and emailed here first.
 */
async function hasDueScheduledSuccessor(tenantId: string, deps: EndedSubscriptionDeps, now: Date): Promise<boolean> {
    const rows = await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: {
            tenantId: deps.systemTenantId,
            parentModel: "Tenant",
            parent_id: tenantId,
            status: "scheduled",
            scheduledActivationDate: { $lte: now },
        },
        models: deps.models,
    });
    return (rows?.length ?? 0) > 0;
}

function syncTenantFrom(active: SubscriptionDoc | null, tenantId: string, deps: EndedSubscriptionDeps) {
    return updateTenantStatusFromPlan({ planId: active?.planId?.toString() ?? null, tenantId, models: deps.models }, deps);
}

/** Unconditional: callers usually pass the row as read before they wrote the marker. */
async function clearPendingTenantSync(subscription: SubscriptionDoc, deps: EndedSubscriptionDeps): Promise<void> {
    await deps.updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: {},
        customUpdateField: { $unset: { "meta.pendingTenantSync": "" } },
        models: deps.models,
        filterValues: { tenantId: deps.systemTenantId },
    });
}

/**
 * Re-derives the tenant of a platform subscription that stopped granting
 * access: its active platform subscription's plan decides (none → `paused`,
 * read-only). On the transition to `paused` the subscription is read again
 * (an activation racing this one may have read the tenant before the write;
 * it is then unpaused) and otherwise the bill-to contact gets the lapse email
 * once: the tenant write is a compare-and-set, so a replay or a concurrent
 * run sees the tenant paused already and sends nothing. Idempotent; removes
 * `meta.pendingTenantSync`. Null, with no tenant write, for a non-platform
 * subscription, while the tenant is on a running trial (`expireTrials` owns
 * it), or while a due downgrade waits for `activate-scheduled`
 * (`hasDueScheduledSuccessor`: the marker stays, so a later run finishes it).
 * Callers only call this for a row that granted access (`grantedTenantAccess`).
 */
export async function resolveTenantStatusForEndedSubscription(
    subscription: SubscriptionDoc,
    deps: EndedSubscriptionDeps,
    now: Date = new Date()
): Promise<UpdateTenantStatusFromPlanResult | null> {
    if (!isPlatformSubscription(subscription, deps.systemTenantId)) return null;
    const tenantId = subscription.parent_id.toString();
    const active = await findActivePlatformSubscription(tenantId, deps);
    if (!active && (await hasDueScheduledSuccessor(tenantId, deps, now))) return null;
    if (active && isRunningTrial(active, now)) {
        await clearPendingTenantSync(subscription, deps);
        return null;
    }
    const result = await syncTenantFrom(active, tenantId, deps);
    if (result.updated && result.newStatus === "paused") {
        const raced = await findActivePlatformSubscription(tenantId, deps);
        if (raced) {
            await syncTenantFrom(raced, tenantId, deps);
        } else if (deps.sendEmails) {
            await sendPaymentRequiredEmail(subscription, "unpaid_renewal", { ...deps, sendEmails: deps.sendEmails });
        } else {
            console.warn("[endedSubscription] Tenant paused; no mailer injected, lapse email not sent", { subscriptionId: subscription._id.toString(), tenantId });
        }
    }
    await clearPendingTenantSync(subscription, deps);
    return result;
}

/** Subscriptions whose tenant sync is due (see the module comment). */
export function getPendingTenantSyncQuery(systemTenantId: string, now: Date): Record<string, unknown> {
    // `$exists: true` is the partial index's filter expression, so the planner can use it.
    return { tenantId: systemTenantId, parentModel: "Tenant", "meta.pendingTenantSync.notBefore": { $exists: true, $lte: now } };
}

/** Due markers finished per `cancel-expired` run; the rest wait for the next run. */
export const PENDING_TENANT_SYNC_BATCH = 100;

/**
 * Finishes due `meta.pendingTenantSync` markers (run by `cancel-expired`), at
 * most `batchSize` per run, oldest `notBefore` first (index: `tenantId` + `meta.pendingTenantSync.notBefore`,
 * partial on rows with a marker). Each finished marker is removed, so the next
 * run reads the rest. Returns how many were synced and the failures (each row
 * on its own).
 */
export async function syncPendingTenantStatuses(
    deps: EndedSubscriptionDeps,
    now: Date = new Date(),
    batchSize: number = PENDING_TENANT_SYNC_BATCH
): Promise<{ synced: number; errors: Array<{ subscriptionId: SubscriptionDoc["_id"]; error: string }> }> {
    const rows = await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: getPendingTenantSyncQuery(deps.systemTenantId, now),
        models: deps.models,
        sort: { "meta.pendingTenantSync.notBefore": 1 }, // oldest due first
        limit: batchSize,
    });
    const outcome = { synced: 0, errors: [] as Array<{ subscriptionId: SubscriptionDoc["_id"]; error: string }> };
    for (const row of rows ?? []) {
        try {
            await resolveTenantStatusForEndedSubscription(row, deps);
            outcome.synced++;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[endedSubscription] Tenant sync failed for subscription ${row._id}:`, message);
            outcome.errors.push({ subscriptionId: row._id, error: message });
        }
    }
    return outcome;
}

/** True when the plan of the tenant's active platform subscription grants an active (writable) workspace. */
export async function hasActivePaidPlatformSubscription(
    tenantId: string,
    deps: Pick<EndedSubscriptionDeps, "getDataFromDb" | "models" | "systemTenantId">
): Promise<boolean> {
    const active = await findActivePlatformSubscription(tenantId, deps);
    return !!active && tenantStatusForPlan(active.planId) !== "paused";
}
