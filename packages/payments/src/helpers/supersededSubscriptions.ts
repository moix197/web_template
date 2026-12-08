/**
 * Superseded platform subscriptions (an upgrade / plan switch activated a
 * new one, or the duplicate-active cleanup kept another) must also stop
 * billing at the provider, or the customer is charged twice.
 *
 * The old row is ended in the DB at once (only one `active` per tenant: the
 * new one needs the slot) and carries `meta.pendingProviderCancel` until the
 * provider confirms the cancellation. The `cancel-superseded` lifecycle job
 * (`@moix197/queue` recurring job, so it runs under both the BullMQ and the
 * inline / cron-tick driver) retries every flagged row on each run until
 * `cancelProviderSubscription` succeeds. Until then a charge on the old row is
 * recorded, never advances it, and is flagged for refund review (see
 * `createRecurringInvoiceAndTransaction` and the webhook dispatcher), so a
 * provider failure never leaves a double charge unnoticed.
 *
 * @package @moix197/payments
 */
import { cancelProviderSubscription, type InitializePaymentProvider, type ProviderCancelCode } from "./subscription";
import { executeSubscriptionQuery, getPendingProviderCancelQuery } from "./subscriptionQueries";
import type {
    DbId,
    GetDataFromDb,
    ModelRegistry,
    SecureBroadcast,
    SubscriptionDoc,
    UpdateItemFromDb,
} from "../documents";

/** `meta.pendingProviderCancel` of a superseded subscription. */
export interface PendingProviderCancel {
    since: Date;
    supersededBy: string | null;
    reason: string;
    attempts?: number;
    lastAttemptAt?: Date;
    lastError?: string;
}

/** Failed attempts after which every further failure is logged as an alert. */
export const PROVIDER_CANCEL_ALERT_ATTEMPTS = 5;

interface MarkSupersededParams {
    subscription: Pick<SubscriptionDoc, "_id" | "parent_id" | "paypalCancelledAt">;
    supersededBy: DbId | null;
    reason: string;
    systemTenantId: string;
    models: ModelRegistry;
    now?: Date;
}

/**
 * Ends a still-active subscription that another one replaces, and queues its
 * provider cancellation (`meta.pendingProviderCancel`) unless the provider
 * subscription was already cancelled (`paypalCancelledAt`). Compare-and-set on
 * `status: "active"`: false when the row was no longer active (no write).
 */
export async function markSubscriptionSuperseded(
    params: MarkSupersededParams,
    deps: { updateItemFromDb: UpdateItemFromDb; secureBroadcast: SecureBroadcast }
): Promise<boolean> {
    const { subscription, systemTenantId, models } = params;
    const now = params.now ?? new Date();
    const pending: PendingProviderCancel = {
        since: now,
        supersededBy: params.supersededBy === null ? null : String(params.supersededBy),
        reason: params.reason,
        attempts: 0,
    };
    const result = await deps.updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: {
            status: "cancelled",
            cancelAt: now,
            ...(subscription.paypalCancelledAt ? {} : { meta: { pendingProviderCancel: pending } }),
        },
        models,
        filterValues: { tenantId: systemTenantId, status: "active" },
    });
    if (readMatchedCount(result) === 0) return false;
    await deps.secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: subscription._id.toString(),
        tenantId: subscription.parent_id.toString(),
    });
    return true;
}

function readMatchedCount(result: unknown): number | null {
    const matched = (result as { matchedCount?: unknown } | null | undefined)?.matchedCount;
    return typeof matched === "number" ? matched : null;
}

interface CancelSupersededDeps {
    getDataFromDb: GetDataFromDb;
    updateItemFromDb: UpdateItemFromDb;
    initializePaymentProvider: InitializePaymentProvider;
    models: ModelRegistry;
    systemTenantId: string;
}

/** Provider outcomes after which nothing is left to cancel. */
const DONE_CODES: ReadonlySet<ProviderCancelCode> = new Set(["cancelled", "already_ended", "no_provider_subscription"]);

/**
 * `cancel-superseded` job: cancels the provider subscription of every flagged
 * superseded row. Success (or nothing to cancel) clears the flag and sets
 * `paypalCancelledAt`; a failure keeps the flag (retried next run) and records
 * the attempt. Idempotent: a provider "already cancelled" counts as done.
 */
export async function cancelSupersededProviderSubscriptions(
    deps: CancelSupersededDeps
): Promise<{ processed: number; failed: number; errors: Array<{ subscriptionId: DbId; error: string }> }> {
    const result = { processed: 0, failed: 0, errors: [] as Array<{ subscriptionId: DbId; error: string }> };
    const rows = await executeSubscriptionQuery(getPendingProviderCancelQuery, deps.systemTenantId, deps.getDataFromDb, deps.models);
    for (const subscription of rows) {
        const outcome = await cancelOneSuperseded(subscription, deps);
        if (outcome.ok) {
            result.processed++;
        } else {
            result.failed++;
            result.errors.push({ subscriptionId: subscription._id, error: outcome.error });
        }
    }
    return result;
}

async function cancelOneSuperseded(
    subscription: SubscriptionDoc,
    deps: CancelSupersededDeps
): Promise<{ ok: true } | { ok: false; error: string }> {
    const { systemTenantId, models } = deps;
    const id = subscription._id.toString();
    const cancel = await cancelProviderSubscription(
        { subscriptionId: id, systemTenantId, reason: "Superseded by a new subscription", updateCancelAt: false, models },
        deps
    );
    const now = new Date();
    if (cancel.code && DONE_CODES.has(cancel.code)) {
        await deps.updateItemFromDb({
            category: "subscriptions",
            id,
            data: {
                ...(cancel.code === "no_provider_subscription" ? {} : { paypalCancelledAt: now }),
                "meta.pendingProviderCancel": null,
                "meta.providerCancel": { at: now, code: cancel.code },
            },
            models,
            filterValues: { tenantId: systemTenantId },
        });
        console.log(`[cancelSuperseded] Provider subscription of ${id}: ${cancel.code}`);
        return { ok: true };
    }
    return recordFailedAttempt(subscription, cancel.message ?? "Unknown error", now, deps);
}

async function recordFailedAttempt(
    subscription: SubscriptionDoc,
    error: string,
    now: Date,
    deps: CancelSupersededDeps
): Promise<{ ok: false; error: string }> {
    const pending = subscription.meta?.pendingProviderCancel;
    const previous = typeof pending === "object" && pending !== null && "attempts" in pending ? Number(pending.attempts) : 0;
    const attempts = (Number.isFinite(previous) ? previous : 0) + 1;
    await deps.updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: {
            "meta.pendingProviderCancel.attempts": attempts,
            "meta.pendingProviderCancel.lastAttemptAt": now,
            "meta.pendingProviderCancel.lastError": error.slice(0, 500),
        },
        models: deps.models,
        filterValues: { tenantId: deps.systemTenantId },
    });
    const log = {
        subscriptionId: subscription._id.toString(),
        tenantId: subscription.parent_id.toString(),
        attempts,
        error,
    };
    if (attempts >= PROVIDER_CANCEL_ALERT_ATTEMPTS) {
        console.error("[cancelSuperseded] ALERT: provider still bills a superseded subscription; cancel it by hand", log);
    } else {
        console.error("[cancelSuperseded] Provider cancellation failed; will retry next run", log);
    }
    return { ok: false, error };
}
