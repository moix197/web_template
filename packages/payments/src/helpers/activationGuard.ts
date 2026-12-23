/**
 * Who may become (or stay) `active`. Governing rule: a platform
 * subscription's status follows verified money for the CURRENT period, not
 * the order provider events arrive in.
 *
 * - `checkActivation`: whether an activation (provider authorization,
 *   verified payment, `activate-paid` cron) may activate this row now.
 * - `coversCurrentPeriod`: a verified paid platform invoice whose period
 *   has not run out (`periodEnd > now`).
 *
 * @package @moix197/payments
 */
import { isObjectIdString, type SubscriptionStatus } from "@moix197/helpers";
import { isPaidPeriodSwitch } from "@moix197/helpers/src/billingPeriod";
import { hasVerifiedPlatformPayment } from "./platformPaymentVerification";
import type { GetDataFromDb, ModelRegistry, SubscriptionDoc } from "../documents";

/** A subscription that was never activated: payment failures leave it here. */
export const AWAITING_ACTIVATION_STATUSES: readonly SubscriptionStatus[] = [
    "pending",
    "payment_session_pending",
    "pending_activation",
];

export function isAwaitingActivation(status: unknown): boolean {
    return AWAITING_ACTIVATION_STATUSES.some((awaiting) => awaiting === status);
}

interface GuardDeps {
    getDataFromDb: GetDataFromDb;
    models: ModelRegistry;
}

/** Creation time (createdAt, else the ObjectId timestamp); 0 when unknown. */
function createdAtMs(subscription: SubscriptionDoc): number {
    const created = subscription.createdAt ? new Date(subscription.createdAt).getTime() : NaN;
    if (!Number.isNaN(created)) return created;
    const id = subscription._id?.toString() ?? "";
    return isObjectIdString(id) ? parseInt(id.slice(0, 8), 16) * 1000 : 0;
}

/** True when a verified paid platform invoice covers a period ending after `now`. */
export function coversCurrentPeriod(
    subscription: SubscriptionDoc,
    systemTenantId: string,
    deps: GuardDeps,
    now: Date = new Date()
): Promise<boolean> {
    return hasVerifiedPlatformPayment({
        subscription,
        systemTenantId,
        getDataFromDb: deps.getDataFromDb,
        models: deps.models,
        coveringAfter: now,
    });
}

/** The tenant's other `active` platform subscriptions. */
export async function findOtherActiveSubscriptions(
    subscription: SubscriptionDoc,
    systemTenantId: string,
    deps: GuardDeps
): Promise<SubscriptionDoc[]> {
    const rows = await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: {
            tenantId: systemTenantId,
            parent_id: subscription.parent_id,
            parentModel: "Tenant",
            status: "active",
            _id: { $ne: subscription._id },
        },
        models: deps.models,
    });
    return rows ?? [];
}

/**
 * Whether an activation may (re)activate this subscription (`refusal`
 * null), plus the tenant's other active subscriptions, which the activation
 * then supersedes. Allowed: a never-activated row (it supersedes the older
 * plan it replaces), an already-`active` one (idempotent re-notify, e.g. a
 * trial gaining its provider subscription), or a `suspended` one when the
 * tenant has no other active subscription (the caller then also requires a
 * payment covering the current period). A newer active subscription of the
 * tenant always wins; ended / paused / scheduled rows are refused.
 *
 * A never-activated row that would change a paid plan between monthly and
 * yearly is refused too, with `periodSwitchFrom` = the plan that stays: the
 * caller must end the row (`endRefusedPeriodSwitch`), because the provider
 * may already have accepted its checkout.
 */
export async function checkActivation(
    subscription: SubscriptionDoc,
    systemTenantId: string,
    deps: GuardDeps
): Promise<{ refusal: string | null; others: SubscriptionDoc[]; periodSwitchFrom?: SubscriptionDoc }> {
    const status = subscription.status;
    if (!isAwaitingActivation(status) && status !== "active" && status !== "suspended") {
        return { refusal: `Subscription is ${status}; activation refused`, others: [] };
    }
    const others = await findOtherActiveSubscriptions(subscription, systemTenantId, deps);
    if (status === "suspended" && others.length > 0) {
        return { refusal: "Suspended subscription while the tenant has another active one; activation refused", others };
    }
    const periodSwitchFrom = isAwaitingActivation(status)
        ? others.find((other) => isPaidPeriodSwitch(other, subscription))
        : undefined;
    if (periodSwitchFrom) {
        return { refusal: "Switching between monthly and yearly billing is not available; activation refused", others, periodSwitchFrom };
    }
    const mine = createdAtMs(subscription);
    if (others.some((other) => createdAtMs(other) > mine)) {
        return { refusal: "The tenant has a newer active subscription; activation refused", others };
    }
    return { refusal: null, others };
}
