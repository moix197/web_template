/**
 * Industry-feature checks injected into package workers and billing deps
 * (industry-features C03). Packages never import the app: they receive these
 * predicates (`isTenantFeatureEnabled`, `isBillingEnabledForIndustry`).
 *
 * One indexed tenant read per call and no module-level cache, so they behave
 * the same under the `bullmq` and `inline` queue drivers.
 */
import { isObjectIdString } from "@moix197/helpers";
import type { getDataFromDb, Models } from "@moix197/db/server";
import { billingMode, industryHasFeature, type IndustryFeature } from "@/lib/industryFeatures";

export interface TenantFeatureCheckDeps {
    getDataFromDb: typeof getDataFromDb;
    models: Models;
}

/**
 * `(tenantId) => Promise<boolean>`: whether the tenant's industry has
 * `feature`. A malformed id (no DB call) or a missing tenant is false; a DB
 * error rejects, so the job is retried (jobs are idempotent).
 */
export function createTenantFeatureCheck(
    feature: IndustryFeature,
    { getDataFromDb, models }: TenantFeatureCheckDeps,
): (tenantId: string) => Promise<boolean> {
    return async (tenantId) => {
        if (!isObjectIdString(tenantId)) return false;
        const tenants = await getDataFromDb<{ industry?: string | null }>({
            category: "tenants",
            data: { _id: tenantId },
            select: "industry",
            limit: 1,
            models,
        });
        return industryHasFeature(tenants?.[0]?.industry, feature);
    };
}

/**
 * Platform billing applies to the industry. Legacy and unknown industries
 * count as billing on (README decision 4): only a known billing-off industry
 * is exempt from the billing status writers and operator actions.
 */
export function isBillingEnabledForIndustry(industry: unknown): boolean {
    return billingMode(typeof industry === "string" ? industry : null) !== "off";
}
