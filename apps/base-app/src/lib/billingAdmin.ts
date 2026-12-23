// Auth + dependency wiring for the operator billing routes
// (/api/admin/billing/*). Logic lives in @moix197/payments
// (billingAdminActions); this file only resolves the caller and the db deps.
import { Types } from "mongoose";
import { requireUserWithRole } from "@moix197/web_auth";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
import { addItemsWithTransaction, checkIfItemExistsOnDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { idToString } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { sendEmails } from "@moix197/mailer/server";
import { requireSystemTenantId } from "@/lib/systemTenant";
import {
    BILLING_OPERATOR_ROLES,
    initializePaymentProvider,
    type BillingActionDeps,
    type BillingOperator,
    type BillingReadDeps,
    type UpdateTenantStatusDeps,
} from "@moix197/payments/server";
import { basicModels } from "@/data/models/models";
import { isBillingEnabledForIndustry } from "@/lib/tenantFeatureCheck";

export { requireSystemTenantId };

/**
 * Caller must hold the top system role both as `users.role` and as an active
 * membership of the SYSTEM tenant (the guard DB-verifies both per request).
 * Returns the full guard result for routes that act as the caller
 * (`/api/admin/workspaces` runs the create lifecycle with it).
 */
export async function requireSystemOwner(req: Request) {
    return requireUserWithRole({
        req,
        allowedSystemRoles: [...BILLING_OPERATOR_ROLES],
        allowedTenantRoles: [...BILLING_OPERATOR_ROLES],
        secret: getSessionSecret(),
        category: "userTenants",
        models: basicModels,
        // Passed here: the billing page calls this outside any API route, where setupAuth never ran.
        checkIfItemExistsOnDb,
        data: { tenantId: requireSystemTenantId() },
        populate: { path: "tenantId" },
    });
}

export type SystemOwnerAuth = Pick<Awaited<ReturnType<typeof requireSystemOwner>>, "userToken" | "userTenant" | "roles">;

/** The guard result as the operator identity `assertBillingOperator` re-checks. */
export function toBillingOperator({ userToken, userTenant, roles }: SystemOwnerAuth): BillingOperator {
    return {
        userId: idToString(userToken?.id) ?? "",
        userTenantId: idToString(userTenant?._id) ?? "",
        systemRole: roles?.systemRole ?? null,
        membershipRole: userTenant?.role ?? null,
        membershipTenantId: idToString(userTenant?.tenantId) ?? "",
    };
}

export async function requireBillingOperator(req: Request): Promise<BillingOperator> {
    return toBillingOperator(await requireSystemOwner(req));
}

/** Deps for the operator read routes (billingAdminReads). */
export function billingReadDeps(): BillingReadDeps {
    return { getDataFromDb, models: basicModels, systemTenantId: requireSystemTenantId() };
}

export function billingActionDeps(): BillingActionDeps & Pick<UpdateTenantStatusDeps, "isBillingEnabledForIndustry"> {
    return {
        getDataFromDb,
        addItemsWithTransaction,
        generateId: () => new Types.ObjectId().toHexString(),
        initializePaymentProvider,
        updateItemFromDb,
        secureBroadcast,
        models: basicModels,
        systemTenantId: requireSystemTenantId(),
        sendEmails,
        isBillingEnabledForIndustry,
    };
}
