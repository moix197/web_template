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
import { cancelProviderSubscription, findProviderSubscriptionSession, type InitializePaymentProvider, type ProviderCancelCode } from "./subscription";
import { executeSubscriptionQuery, getPendingProviderCancelQuery } from "./subscriptionQueries";
import { SYSTEM_BILLING_AUDIT_ACTIONS } from "./billingAuditActions";
import { writeSystemAuditLog } from "./systemAudit";
import type {
    AddItemToDb,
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

const MINUTE_MS = 60 * 1000;
/** Wait after the first failed attempt; doubles per further failure. */
export const PROVIDER_CANCEL_BACKOFF_BASE_MINUTES = 15;
/** Longest wait between two attempts. */
export const PROVIDER_CANCEL_BACKOFF_MAX_MINUTES = 24 * 60;

/** Minimum delay before the next attempt after `attempts` failures (0 = due now). */
export function providerCancelRetryDelayMs(attempts: number): number {
    if (!Number.isFinite(attempts) || attempts <= 0) return 0;
    const minutes = PROVIDER_CANCEL_BACKOFF_BASE_MINUTES * 2 ** Math.min(attempts - 1, 20);
    return Math.min(minutes, PROVIDER_CANCEL_BACKOFF_MAX_MINUTES) * MINUTE_MS;
}

/**
 * No provider cancel before a flag is this old: the activation that set it
 * may still miss its compare-and-set and restore the row
 * (`restoreSupersededSubscriptions`).
 */
export const PROVIDER_CANCEL_MIN_AGE_MS = 2 * MINUTE_MS;

/** False while a flagged row is younger than the minimum age or inside its backoff window after a failure. */
export function isProviderCancelDue(subscription: Pick<SubscriptionDoc, "meta">, now: Date): boolean {
    const pending = subscription.meta?.pendingProviderCancel;
    if (typeof pending !== "object" || pending === null) return true;
    const since = "since" in pending ? new Date(String(pending.since)).getTime() : NaN;
    if (Number.isFinite(since) && now.getTime() - since < PROVIDER_CANCEL_MIN_AGE_MS) return false;
    const last = "lastAttemptAt" in pending ? new Date(String(pending.lastAttemptAt)) : null;
    if (!last || Number.isNaN(last.getTime())) return true;
    const attempts = "attempts" in pending ? Number(pending.attempts) : 0;
    return now.getTime() - last.getTime() >= providerCancelRetryDelayMs(attempts);
}

interface MarkSupersededParams {
    subscription: Pick<SubscriptionDoc, "_id" | "parent_id" | "paypalCancelledAt">;
    supersededBy: DbId | null;
    reason: string;
    systemTenantId: string;
    models: ModelRegistry;
    now?: Date;
    /** Status the row must still have. Default `active`. */
    fromStatus?: SubscriptionDoc["status"];
}

/**
 * Ends a still-active subscription that another one replaces, and queues its
 * provider cancellation (`meta.pendingProviderCancel`) unless the provider
 * subscription was already cancelled (`paypalCancelledAt`). Compare-and-set on
 * `fromStatus`: false when the row no longer had it (no write).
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
        data: {},
        // Whole-object `$set` at the parent path (a nested `$set` fails under a null value).
        customUpdateField: {
            $set: {
                status: "cancelled",
                cancelAt: now,
                ...(subscription.paypalCancelledAt ? {} : { "meta.pendingProviderCancel": pending }),
            },
        },
        models,
        filterValues: { tenantId: systemTenantId, status: params.fromStatus ?? "active" },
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

interface EndRefusedPeriodSwitchParams {
    /** The never-activated row, as read by the caller. */
    subscription: SubscriptionDoc;
    /** The active plan that stays (`checkActivation().periodSwitchFrom`). */
    activeSubscription: SubscriptionDoc;
    systemTenantId: string;
    models: ModelRegistry;
}

/**
 * Keeps the checkout session past its 30-minute expiry (the TTL index skips a
 * null date): it holds the only copy of the provider subscription id, needed to
 * cancel it and to match a charge that still arrives. False when it is gone.
 */
async function keepProviderSession(
    params: EndRefusedPeriodSwitchParams,
    deps: { getDataFromDb: GetDataFromDb; updateItemFromDb: UpdateItemFromDb }
): Promise<boolean> {
    const { subscription, systemTenantId, models } = params;
    const session = await findProviderSubscriptionSession(subscription._id, systemTenantId, deps.getDataFromDb, models);
    if (!session) return false;
    const write = await deps.updateItemFromDb({
        category: "checkoutSessions",
        id: session._id.toString(),
        data: {},
        customUpdateField: { $set: { expiresAt: null, ...(session.status === "pending" ? { status: "approved" } : {}) } },
        filterValues: { tenantId: systemTenantId },
        models,
    });
    return readMatchedCount(write) !== 0;
}

/**
 * Ends a checkout that `checkActivation` refused because it would change a
 * paid plan between monthly and yearly. Like a superseded row: the
 * `cancel-superseded` job stops the provider subscription, and a charge that
 * still arrives is recorded and flagged for refund review. The audit record
 * (the customer may have paid already) is written before the row ends, so a
 * failure in between is retried instead of losing it.
 */
export async function endRefusedPeriodSwitch(
    params: EndRefusedPeriodSwitchParams,
    deps: {
        getDataFromDb: GetDataFromDb;
        updateItemFromDb: UpdateItemFromDb;
        secureBroadcast: SecureBroadcast;
        addItemToDb?: AddItemToDb;
    }
): Promise<void> {
    const { subscription, activeSubscription, systemTenantId, models } = params;
    const providerSessionKept = await keepProviderSession(params, deps);
    const todo = providerSessionKept
        ? "refund any payment"
        : "refund any payment and cancel the subscription at the provider by hand (its provider id is no longer stored)";
    console.error(`[payments] ALERT: monthly/yearly switch refused after checkout; ${todo}`, {
        subscriptionId: subscription._id.toString(),
        activeSubscriptionId: activeSubscription._id.toString(),
    });
    if (deps.addItemToDb) {
        await writeSystemAuditLog(
            {
                systemTenantId,
                action: SYSTEM_BILLING_AUDIT_ACTIONS.periodSwitchRefused,
                targetModel: "Subscription",
                targetId: subscription._id.toString(),
                targetTenantId: subscription.parent_id.toString(),
                reason: `Switching between monthly and yearly billing is not available, checkout refused: ${todo}`,
                before: { status: subscription.status },
                after: { status: "cancelled", activeSubscriptionId: activeSubscription._id.toString() },
            },
            { addItemToDb: deps.addItemToDb, models }
        );
    }
    await markSubscriptionSuperseded(
        {
            subscription,
            supersededBy: activeSubscription._id,
            reason: "billing_period_switch_refused",
            systemTenantId,
            models,
            fromStatus: subscription.status,
        },
        deps
    );
}

interface RestoreSupersededParams {
    /** The rows as read before `markSubscriptionSuperseded` ended them (and that it did end). */
    subscriptions: Array<Pick<SubscriptionDoc, "_id" | "parent_id" | "paypalCancelledAt" | "cancelAt">>;
    supersededBy: DbId;
    /** The `now` passed to `markSubscriptionSuperseded` (its `cancelAt`). */
    now: Date;
    systemTenantId: string;
    models: ModelRegistry;
}

/**
 * Undo of `markSubscriptionSuperseded` when the activation of `supersededBy`
 * missed its compare-and-set: each row ended by it (CAS: `cancelled`, the
 * same `cancelAt` and, when flagged, `supersededBy`) is active again with its
 * former `cancelAt` and no provider-cancel flag. Nothing is restored when
 * `supersededBy` is active after all (a concurrent writer activated it and
 * the rows stay superseded). Returns the number of rows restored.
 */
export async function restoreSupersededSubscriptions(
    params: RestoreSupersededParams,
    deps: { getDataFromDb: GetDataFromDb; updateItemFromDb: UpdateItemFromDb; secureBroadcast: SecureBroadcast }
): Promise<number> {
    const { systemTenantId, models, now } = params;
    if (params.subscriptions.length === 0) return 0;
    const replacement = (await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: { _id: params.supersededBy, tenantId: systemTenantId },
        models,
    }))?.[0];
    if (replacement?.status === "active") return 0;
    let restored = 0;
    for (const subscription of params.subscriptions) {
        const previousCancelAt = subscription.cancelAt ?? null;
        const result = await deps.updateItemFromDb({
            category: "subscriptions",
            id: subscription._id.toString(),
            data: {},
            customUpdateField: {
                $set: { status: "active", ...(previousCancelAt ? { cancelAt: previousCancelAt } : {}) },
                $unset: { "meta.pendingProviderCancel": "", ...(previousCancelAt ? {} : { cancelAt: "" }) },
            },
            models,
            filterValues: {
                tenantId: systemTenantId,
                status: "cancelled",
                cancelAt: now,
                ...(subscription.paypalCancelledAt ? {} : { "meta.pendingProviderCancel.supersededBy": String(params.supersededBy) }),
            },
        });
        if (readMatchedCount(result) === 0) continue;
        restored++;
        console.warn("[supersede] Activation missed; superseded subscription restored", {
            subscriptionId: subscription._id.toString(),
            supersededBy: String(params.supersededBy),
        });
        await deps.secureBroadcast({
            event: "category:itemUpdated",
            category: "subscriptions",
            itemId: subscription._id.toString(),
            tenantId: subscription.parent_id.toString(),
        });
    }
    return restored;
}

function readMatchedCount(result: unknown): number | null {
    const matched = (result as { matchedCount?: unknown } | null | undefined)?.matchedCount;
    return typeof matched === "number" ? matched : null;
}

interface CancelSupersededDeps {
    getDataFromDb: GetDataFromDb;
    updateItemFromDb: UpdateItemFromDb;
    /** Audit record when there was no provider subscription to cancel. */
    addItemToDb: AddItemToDb;
    initializePaymentProvider: InitializePaymentProvider;
    models: ModelRegistry;
    systemTenantId: string;
}

/** Provider outcomes after which nothing is left to cancel. */
const DONE_CODES: ReadonlySet<ProviderCancelCode> = new Set(["cancelled", "already_ended", "no_provider_subscription"]);

/**
 * `cancel-superseded` job: cancels the provider subscription of every flagged
 * superseded row. Success clears the flag and sets `paypalCancelledAt`;
 * nothing to cancel clears it with a SYSTEM audit record; a failure keeps the
 * flag and records the attempt, and the row is skipped until its backoff
 * (`providerCancelRetryDelayMs`: 15 min doubling, max 24 h) has passed.
 * Idempotent: a provider "already cancelled" counts as done.
 */
export async function cancelSupersededProviderSubscriptions(
    deps: CancelSupersededDeps,
    now: Date = new Date()
): Promise<{ processed: number; failed: number; skipped: number; errors: Array<{ subscriptionId: DbId; error: string }> }> {
    const result = { processed: 0, failed: 0, skipped: 0, errors: [] as Array<{ subscriptionId: DbId; error: string }> };
    const rows = await executeSubscriptionQuery(getPendingProviderCancelQuery, deps.systemTenantId, deps.getDataFromDb, deps.models);
    for (const subscription of rows) {
        if (!isProviderCancelDue(subscription, now)) {
            result.skipped++;
            continue;
        }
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
        if (cancel.code === "no_provider_subscription") await auditNoProviderSubscription(subscription, deps);
        await deps.updateItemFromDb({
            category: "subscriptions",
            id,
            data: {},
            customUpdateField: {
                $set: {
                    ...(cancel.code === "no_provider_subscription" ? {} : { paypalCancelledAt: now }),
                    "meta.providerCancel": { at: now, code: cancel.code },
                },
                $unset: { "meta.pendingProviderCancel": "" },
            },
            models,
            filterValues: { tenantId: systemTenantId },
        });
        console.log(`[cancelSuperseded] Provider subscription of ${id}: ${cancel.code}`);
        return { ok: true };
    }
    return recordFailedAttempt(subscription, cancel.message ?? "Unknown error", now, deps);
}

/** Leaves a trace of a flag cleared without any provider call. */
async function auditNoProviderSubscription(subscription: SubscriptionDoc, deps: CancelSupersededDeps): Promise<void> {
    const pending = subscription.meta?.pendingProviderCancel;
    await writeSystemAuditLog(
        {
            systemTenantId: deps.systemTenantId,
            action: SYSTEM_BILLING_AUDIT_ACTIONS.subscriptionProviderCancelSkipped,
            targetModel: "Subscription",
            targetId: subscription._id.toString(),
            targetTenantId: subscription.parent_id.toString(),
            reason: "Superseded subscription has no provider subscription to cancel",
            before: { pendingProviderCancel: pending ?? null },
            after: { providerCancel: "no_provider_subscription" },
        },
        deps
    );
    console.warn(`[cancelSuperseded] No provider subscription for ${subscription._id.toString()}; flag cleared (audited)`);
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
