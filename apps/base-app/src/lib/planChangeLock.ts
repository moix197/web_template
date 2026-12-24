import { UserFacingError } from "@moix197/next-server";
import { getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { withClaim } from "@moix197/payments/server";
import { basicModels } from "@/data/models/models";

/** Far longer than the few writes of a plan change: an older lock belongs to a request that died. */
const STALE_LOCK_MS = 2 * 60 * 1000;

/**
 * Runs `change` while no other request makes or cancels a plan change of
 * this active subscription. Both touch two records (its end date and the
 * scheduled plan), which must agree. A new plan opens its checkout under it as
 * well, since it excludes a scheduled plan. `change` must read them again itself.
 * Answers 409 when another change is running or the plan stopped being active.
 */
export async function withPlanChangeLock<T>(
    activeSubscriptionId: string,
    systemTenantId: string,
    change: () => Promise<T>,
): Promise<T> {
    const result = await withClaim(
        {
            category: "subscriptions",
            id: activeSubscriptionId,
            field: "planChangeClaim",
            filter: { tenantId: systemTenantId, status: "active" },
        },
        STALE_LOCK_MS,
        { getDataFromDb, updateItemFromDb, models: basicModels },
        change,
    );
    if (!result.done) throw new UserFacingError({ key: "errors.planChangeInProgress", statusCode: 409 });
    return result.value;
}
