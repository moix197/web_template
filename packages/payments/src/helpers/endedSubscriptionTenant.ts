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
 * sweep's grace (`SUBSCRIPTION_UNPAID_GRACE_DAYS`) after `currentPeriodEnd`,
 * or now when that has passed (or the period end is unknown).
 */
export function failedPaymentPauseDate(
    subscription: Pick<SubscriptionDoc, "currentPeriodEnd">,
    now: Date = new Date(),
    graceDays: number = resolveUnpaidGraceDays()
): Date {
    if (!subscription.currentPeriodEnd) return now;
    const end = toDate(subscription.currentPeriodEnd).getTime() + graceDays * DAY_MS;
    return Number.isFinite(end) && end > now.getTime() ? new Date(end) : now;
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
 * `meta.pendingTenantSync`. Null for a non-platform subscription (no write).
 */
export async function resolveTenantStatusForEndedSubscription(
    subscription: SubscriptionDoc,
    deps: EndedSubscriptionDeps
): Promise<UpdateTenantStatusFromPlanResult | null> {
    if (!isPlatformSubscription(subscription, deps.systemTenantId)) return null;
    const tenantId = subscription.parent_id.toString();
    const result = await syncTenantFrom(await findActivePlatformSubscription(tenantId, deps), tenantId, deps);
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
    return { tenantId: systemTenantId, parentModel: "Tenant", "meta.pendingTenantSync.notBefore": { $lte: now } };
}

/**
 * Finishes every due `meta.pendingTenantSync` (run by `cancel-expired`).
 * Returns how many were synced and the failures (each row on its own).
 */
export async function syncPendingTenantStatuses(
    deps: EndedSubscriptionDeps,
    now: Date = new Date()
): Promise<{ synced: number; errors: Array<{ subscriptionId: SubscriptionDoc["_id"]; error: string }> }> {
    const rows = await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: getPendingTenantSyncQuery(deps.systemTenantId, now),
        models: deps.models,
        unbounded: true,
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
