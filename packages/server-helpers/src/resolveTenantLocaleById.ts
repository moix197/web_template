import { resolveTenantLanguage } from "@moix197/i18n/server";
import type { Locale } from "@moix197/i18n";

export interface ResolveTenantLocaleByIdDeps {
    getDataFromDb: Function;
    models: any;
}

/**
 * Fetches the tenant document by tenantId and resolves its outbound locale.
 * Returns "en" | "es". Falls back to "en" if the tenant is not found or has
 * no language set.
 *
 * Never throws — falls back to "en" on not-found or DB error.
 *
 * Backend-only — never import in a client component.
 */
export async function resolveTenantLocaleById(
    tenantId: string,
    deps: ResolveTenantLocaleByIdDeps,
): Promise<Locale> {
    const { getDataFromDb, models } = deps;
    try {
        const tenants = await getDataFromDb({
            category: "tenants",
            data: { _id: tenantId },
            models,
        });
        const tenant = Array.isArray(tenants) ? tenants[0] : tenants ?? null;
        return resolveTenantLanguage(tenant);
    } catch {
        return resolveTenantLanguage(null);
    }
}
