import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { getSiteUrl } from "@moix197/helpers/src/siteUrl";
import type { ResolveTenantLocaleByIdDeps } from "./resolveTenantLocaleById";

/** What a link in a hook's email needs: `{BASE_URL}` and `{tenantSlug}`. Never throws: a failed read must not stop the email. */
export async function readEmailLinkValues<TModels>(
    tenantId: string,
    { getDataFromDb, models }: ResolveTenantLocaleByIdDeps<TModels>,
): Promise<{ BASE_URL: string; tenantSlug: string }> {
    const BASE_URL = getSiteUrl() ?? "http://localhost:3000";
    try {
        const tenants = await getDataFromDb({ category: "tenants", data: { _id: tenantId }, models });
        const slug = readProperty(Array.isArray(tenants) ? tenants[0] : tenants, "slug");
        return { BASE_URL, tenantSlug: typeof slug === "string" ? slug : "" };
    } catch {
        return { BASE_URL, tenantSlug: "" };
    }
}
