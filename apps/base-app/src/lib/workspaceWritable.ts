/**
 * The read-only (billing freeze) gate of every mutating API route. Routes call
 * this, never `assertTenantActive` directly (`writeGuardInventory.test.ts`).
 *
 * Only a known industry with `billing` off is exempt: its workspaces are never
 * frozen. Legacy and unknown industries (`billingMode` "unknown") stay subject
 * to the freeze exactly as today. A known industry outside `ENABLED_INDUSTRIES`
 * is refused outright (403 `errors.industryNotAvailable`).
 */
import { assertTenantActive, readProperty, type UserTenantContext } from "@moix197/helpers";
import { UserFacingError } from "@moix197/next-server";
import { billingMode, isIndustryDisabled } from "./industryFeatures";

const UNVERIFIED_MESSAGE = "Workspace status could not be verified. Please try again.";

/** The populated tenant's industry, or throws when the tenant (or its status) is missing. */
function readVerifiedIndustry(userTenant: UserTenantContext | null | undefined): unknown {
    const tenant: unknown = userTenant?.tenantId;
    if (typeof tenant !== "object" || tenant === null) throw new Error(UNVERIFIED_MESSAGE);
    if (typeof readProperty(tenant, "status") !== "string") throw new Error(UNVERIFIED_MESSAGE);
    return readProperty(tenant, "industry");
}

/**
 * Throws unless the workspace may be written. Fails closed first: an
 * unpopulated tenant (no `populate: { path: "tenantId" }`) is refused even for
 * a billing-off industry, since the industry itself is then unverified.
 */
export function assertWorkspaceWritable(
    userTenant: UserTenantContext | null | undefined,
    category?: string,
    skipCategories?: string[],
): void {
    const industry = readVerifiedIndustry(userTenant);
    if (typeof industry === "string" && isIndustryDisabled(industry)) {
        throw new UserFacingError({ key: "errors.industryNotAvailable", statusCode: 403 });
    }
    if (typeof industry === "string" && billingMode(industry) === "off") return;
    assertTenantActive(userTenant, category, skipCategories);
}
