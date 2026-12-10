import type { LifecycleStatus } from "@moix197/helpers";
import { getSystemDefaultPlanId } from "@moix197/db/server";
import type {
    GetDataFromDb,
    ModelRegistry,
    SecureBroadcast,
    TenantDoc,
    UpdateItemFromDb,
} from "../documents";

/**
 * Parameters for updating tenant status based on subscription plan
 */
export interface UpdateTenantStatusFromPlanParams {
    /** The plan ID to compare against default plan */
    planId: string | null | undefined;
    /** The tenant ID to update */
    tenantId: string;
    /** Database models registry */
    models: ModelRegistry;
}

/**
 * Result of tenant status update operation
 */
export interface UpdateTenantStatusFromPlanResult {
    /** Whether an update was performed */
    updated: boolean;
    /** The new status if updated, null if no change */
    newStatus: LifecycleStatus | null;
    /** The previous status before update (if available) */
    previousStatus: LifecycleStatus | null;
    /** Error message if operation failed */
    error?: string;
    /** True when the tenant's industry has billing off (`isBillingEnabledForIndustry`): billing left it as it was. */
    billingOff?: true;
}

/**
 * Dependencies for tenant status update (dependency injection)
 */
export interface UpdateTenantStatusDeps {
    getDataFromDb: GetDataFromDb;
    updateItemFromDb: UpdateItemFromDb;
    secureBroadcast: SecureBroadcast;
    /**
     * Platform billing on for the tenant's `industry` (the app passes its
     * industry features). False: billing never changes this tenant. Absent:
     * billing applies to every tenant (today's behaviour).
     */
    isBillingEnabledForIndustry?: (industry: unknown) => boolean;
}

/**
 * Billing moves `active` <-> `paused` (the billing freeze) and freezes an
 * `inactive` (owner-chosen, still writable) tenant too, so going inactive
 * before the plan ends cannot dodge the freeze; it never turns `inactive`
 * into `active` (that is the owner's choice).
 */
function isBillingTransition(from: unknown, to: LifecycleStatus): boolean {
    if (from === "active" || from === "paused") return true;
    return from === "inactive" && to === "paused";
}

/**
 * The tenant status a plan grants: `paused` (read-only) for no plan or the
 * default plan, `active` for any other plan; null when no default plan is
 * resolved. The default plan is `SYSTEM_DEFAULT_PLAN_ID` when set, else the
 * id the system bootstrap resolved from the database.
 */
export function tenantStatusForPlan(planId: { toString(): string } | null | undefined): LifecycleStatus | null {
    const defaultPlanId = getSystemDefaultPlanId();
    if (!defaultPlanId) return null;
    return !planId || planId.toString() === defaultPlanId ? "paused" : "active";
}

/**
 * Update tenant status based on subscription plan
 *
 * Business Rules:
 * - If planId matches SYSTEM_DEFAULT_PLAN_ID (free/trial plan) → tenant should be "paused"
 * - If planId is a paid plan (not default) → tenant should be "active"
 * - If planId is null/undefined → treated as default plan (paused)
 * - `inactive` is moved to `paused` (no plan) but never to `active`
 *
 * Features:
 * - No-op if tenant is already in correct status (prevents unnecessary DB writes)
 * - Broadcasts websocket update on status change
 * - Handles tenant not found gracefully
 *
 * @example
 * // After activating a scheduled subscription
 * await updateTenantStatusFromPlan(
 *   { planId: subscription.planId, tenantId: subscription.parent_id, models },
 *   { getDataFromDb, updateItemFromDb, secureBroadcast }
 * );
 *
 * @example
 * // After trial expires (no active plan)
 * await updateTenantStatusFromPlan(
 *   { planId: null, tenantId: subscription.parent_id._id, models },
 *   { getDataFromDb, updateItemFromDb, secureBroadcast }
 * );
 */
export async function updateTenantStatusFromPlan(
    params: UpdateTenantStatusFromPlanParams,
    deps: UpdateTenantStatusDeps,
): Promise<UpdateTenantStatusFromPlanResult> {
    const { planId, tenantId, models } = params;
    const { getDataFromDb, updateItemFromDb, secureBroadcast } = deps;

    // 1. Determine target status based on plan
    const targetStatus = tenantStatusForPlan(planId);

    // If no default plan configured, we can't determine the target status
    if (!targetStatus) {
        console.warn(
            "[updateTenantStatusFromPlan] SYSTEM_DEFAULT_PLAN_ID not configured",
        );
        return { updated: false, newStatus: null, previousStatus: null };
    }
    const isDefaultPlan = targetStatus === "paused";

    // 2. Get current tenant status
    const tenants = await getDataFromDb<TenantDoc & { industry?: unknown }>({
        category: "tenants",
        data: { _id: tenantId },
        models,
    });

    if (!tenants || tenants.length === 0) {
        console.warn(
            `[updateTenantStatusFromPlan] Tenant not found: ${tenantId}`,
        );
        return {
            updated: false,
            newStatus: null,
            previousStatus: null,
            error: "Tenant not found",
        };
    }

    const tenant = tenants[0];
    const previousStatus = tenant.status;

    if (deps.isBillingEnabledForIndustry && !deps.isBillingEnabledForIndustry(tenant.industry)) {
        console.log(
            `[updateTenantStatusFromPlan] Tenant ${tenantId} (${String(tenant.industry)}) has billing off; billing does not change it`,
        );
        return { updated: false, newStatus: null, previousStatus, billingOff: true };
    }

    // 3. Only billing transitions (`isBillingTransition`): never inactive -> active.
    if (previousStatus !== targetStatus && !isBillingTransition(previousStatus, targetStatus)) {
        console.log(
            `[updateTenantStatusFromPlan] Tenant ${tenantId} is ${previousStatus}; billing does not change it`,
        );
        return { updated: false, newStatus: null, previousStatus };
    }

    // 4. Check if update is needed (no-op if already correct)
    if (previousStatus === targetStatus) {
        console.log(
            `[updateTenantStatusFromPlan] Tenant ${tenantId} already in ${targetStatus} status, skipping`,
        );
        return { updated: false, newStatus: null, previousStatus };
    }

    // 5. Update tenant status. Compare-and-set on the status read: of two
    // concurrent writers only one reports `updated` (and sends its email).
    const write = await updateItemFromDb({
        category: "tenants",
        id: tenantId.toString(),
        data: { status: targetStatus },
        models,
        filterValues: { status: previousStatus },
    });
    if ((write as { matchedCount?: unknown } | null)?.matchedCount === 0) {
        console.log(
            `[updateTenantStatusFromPlan] Tenant ${tenantId} changed meanwhile; ${targetStatus} not written`,
        );
        return { updated: false, newStatus: null, previousStatus };
    }

    // 6. Broadcast status change using standard category event format
    await secureBroadcast({
        event: "category:itemUpdated",
        category: "tenants",
        itemId: tenantId.toString(),
        tenantId: tenantId.toString(),
    });

    console.log(
        `[updateTenantStatusFromPlan] Updated tenant ${tenantId}: ${previousStatus} → ${targetStatus} (plan: ${planId || "none"}, isDefault: ${isDefaultPlan})`,
    );

    return { updated: true, newStatus: targetStatus, previousStatus };
}
