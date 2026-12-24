// Reusable database queries for subscription lifecycle management
// Used by subscription workers to find subscriptions needing processing

import { isTerminalStatus } from "@moix197/helpers";
import { AWAITING_ACTIVATION_STATUSES } from "./activationGuard";
import type { GetDataFromDb, ModelRegistry, SubscriptionDoc } from "../documents";

/** Subscription states that never transition back to `active` (cancelled / expired). */
export function isEndedSubscriptionStatus(status: string | undefined): boolean {
    return status === "cancelled" || (!!status && isTerminalStatus(status));
}

interface SubscriptionQuery {
    tenantId: string;
    status: string | { $in: string[] };
    [key: string]: unknown;
}

/**
 * Get subscriptions that are expired and need to be cancelled
 *
 * Criteria:
 * - status: "active"
 * - cancelAt <= now() (cancellation date has passed), OR
 * - a comp that has run out (see `expiredCompClause`)
 *
 * Used by: cancel-expired worker
 */
export function getExpiredSubscriptionsQuery(
    systemTenantId: string
): SubscriptionQuery {
    const now = new Date();

    return {
        tenantId: systemTenantId,
        status: "active",
        $or: [{ cancelAt: { $lte: now } }, expiredCompClause(now)],
    };
}

/**
 * A comp (operator `comp-subscription`) ends at `meta.compedBy.until`. It is
 * matched here rather than through `cancelAt`, so the job that cancels
 * provider subscriptions 48h before `cancelAt` never fires for a comp. A real
 * payment or a new comp replaces/clears the marker. Trial comps are left to
 * `expireTrials` (the comp moved the trial end to the same date), which also
 * freezes the tenant like any expired trial.
 */
export function expiredCompClause(now: Date): Record<string, unknown> {
    return {
        "meta.compedBy.until": { $lte: now },
        "meta.trial.isTrial": { $ne: true },
    };
}

/**
 * Get subscriptions that are scheduled and ready to be activated
 *
 * Criteria:
 * - status: "scheduled"
 * - scheduledActivationDate <= now() (activation date has arrived)
 *
 * Used by: activate-scheduled worker
 */
export function getScheduledSubscriptionsQuery(
    systemTenantId: string
): SubscriptionQuery {
    const now = new Date();

    return {
        tenantId: systemTenantId,
        status: "scheduled",
        scheduledActivationDate: { $lte: now },
    };
}

/**
 * Get subscriptions that need PayPal cancellation (48 hour grace period)
 *
 * Criteria:
 * - status: "active" (still active but scheduled for cancellation)
 * - cancelAt is set (downgrade scheduled)
 * - cancelAt - 48 hours <= now() (within 48 hour window)
 * - paypalCancelledAt is null (not already cancelled in PayPal)
 *
 * Purpose: Allow users to cancel scheduled downgrades up to 48 hours before
 * activation, while ensuring PayPal subscription is cancelled before period end
 *
 * Used by: cancel-paypal worker
 */
export function getSubscriptionsPendingPayPalCancellationQuery(
    systemTenantId: string
): SubscriptionQuery {
    const now = new Date();
    const fortyEightHoursFromNow = new Date(now.getTime() + 48 * 60 * 60 * 1000);

    return {
        tenantId: systemTenantId,
        status: "active",
        cancelAt: {
            $ne: null, // cancelAt is set
            $lte: fortyEightHoursFromNow, // cancelAt is within 48 hours or already passed
        },
        paypalCancelledAt: null, // Not already cancelled in PayPal
    };
}

/**
 * Get trial subscriptions that need processing
 *
 * Criteria:
 * - meta.trial.isTrial: true
 * - status: "active" or "pending"
 *
 * Used by: expire-trials worker
 */
export function getTrialSubscriptionsQuery(
    systemTenantId: string
): SubscriptionQuery {
    return {
        tenantId: systemTenantId,
        "meta.trial.isTrial": true,
        status: { $in: ["active", "pending"] },
    };
}

/**
 * Get never-activated subscriptions that need an activation check
 *
 * Criteria:
 * - status: "pending_activation", OR
 * - still waiting for a payment, but the payer already authorized it: the
 *   provider will bill it, so it must end once a newer plan is active
 *
 * Used by: activate-paid worker (fallback for webhook failures)
 */
export function getPendingActivationSubscriptionsQuery(
    systemTenantId: string
): SubscriptionQuery {
    return {
        tenantId: systemTenantId,
        status: { $in: [...AWAITING_ACTIVATION_STATUSES] },
        $or: [{ status: "pending_activation" }, { "providerSubscription.authorizedAt": { $ne: null } }],
    };
}

/**
 * Get all active subscriptions for duplicate detection
 *
 * Criteria:
 * - status: "active"
 *
 * Used by: cleanup-duplicate-active worker
 */
export function getAllActiveSubscriptionsQuery(
    systemTenantId: string
): SubscriptionQuery {
    return {
        tenantId: systemTenantId,
        status: "active",
    };
}

/**
 * Superseded subscriptions whose provider subscription is not confirmed
 * cancelled yet (`meta.pendingProviderCancel`, see supersededSubscriptions.ts).
 * Also those an earlier release gave up on because the provider id was gone,
 * once that id has been recovered.
 *
 * Used by: cancel-superseded worker
 */
export function getPendingProviderCancelQuery(
    systemTenantId: string
): SubscriptionQuery {
    return {
        tenantId: systemTenantId,
        status: { $in: ["cancelled", "expired"] },
        $or: [
            { "meta.pendingProviderCancel.since": { $ne: null } },
            {
                "meta.providerCancel.code": "no_provider_subscription",
                "providerSubscription.id": { $ne: null },
                paypalCancelledAt: null,
            },
        ],
    };
}

/** Suspended paid subscriptions: ended once another plan of the tenant is active. Used by: cancel-superseded worker. */
export function getSuspendedPaidQuery(systemTenantId: string): Record<string, unknown> {
    return { tenantId: systemTenantId, parentModel: "Tenant", status: "suspended", price: { $gt: 0 } };
}

/**
 * Paid subscriptions whose provider subscription id is lost and that nobody
 * confirmed as ended at the provider (`providerSubscriptionState` "missing"),
 * without the checkouts nobody completed.
 */
export function getMissingProviderIdQuery(systemTenantId: string): Record<string, unknown> {
    return {
        tenantId: systemTenantId,
        price: { $gt: 0 },
        status: { $nin: ["scheduled", "pending", "payment_session_pending"] },
        "providerSubscription.id": null,
        paypalCancelledAt: null,
        "meta.awaitingCheckout": null,
        "meta.trial.isTrial": { $ne: true },
    };
}

/**
 * Ended subscriptions that were authorized or billed and have a provider id, but no
 * confirmed cancellation at the provider and none queued.
 */
export function getUnconfirmedProviderCancelQuery(systemTenantId: string): Record<string, unknown> {
    return {
        tenantId: systemTenantId,
        status: { $in: ["cancelled", "expired"] },
        $or: [{ lastBilledAt: { $ne: null } }, { "providerSubscription.authorizedAt": { $ne: null } }],
        "providerSubscription.id": { $ne: null },
        paypalCancelledAt: null,
        "meta.pendingProviderCancel": null,
    };
}

/**
 * Helper to execute subscription queries with getDataFromDb
 *
 * @param queryBuilder - Function that returns the query object
 * @param systemTenantId - System tenant ID
 * @param getDataFromDb - Database query function
 * @param models - Model registry
 * @returns Array of matching subscriptions
 */
export async function executeSubscriptionQuery(
    queryBuilder: (systemTenantId: string) => SubscriptionQuery | Record<string, unknown>,
    systemTenantId: string,
    getDataFromDb: GetDataFromDb,
    models: ModelRegistry
): Promise<SubscriptionDoc[]> {
    const query = queryBuilder(systemTenantId);

    const subscriptions = await getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: query,
        models,
        unbounded: true, // cron sweeps: must see every row, not DB_MAX_QUERY_LIMIT
    });

    return subscriptions || [];
}
