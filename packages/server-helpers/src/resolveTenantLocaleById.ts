import { resolveTenantLanguage } from "@moix197/i18n/server";
import type { Locale } from "@moix197/i18n";
import type { Filter } from "@moix197/db/server";
import { readProperty } from "@moix197/helpers/src/propertyAccess";

/**
 * Injected reads. `TModels` is the caller's model registry type, handed back
 * to its own `getDataFromDb` unchanged.
 */
export interface ResolveTenantLocaleByIdDeps<TModels = unknown> {
    getDataFromDb: (args: { category: string; data: Filter; models: TModels }) => Promise<unknown>;
    models: TModels;
}

/** The tenant row's `language` as `resolveTenantLanguage` reads it (non-strings never match a locale). */
function readTenantLanguage(tenant: unknown): { language?: string } {
    const language = readProperty(tenant, "language");
    return typeof language === "string" ? { language } : {};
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
export async function resolveTenantLocaleById<TModels>(
    tenantId: string,
    deps: ResolveTenantLocaleByIdDeps<TModels>,
): Promise<Locale> {
    const { getDataFromDb, models } = deps;
    try {
        const tenants = await getDataFromDb({
            category: "tenants",
            data: { _id: tenantId },
            models,
        });
        const tenant: unknown = Array.isArray(tenants) ? tenants[0] : tenants ?? null;
        return resolveTenantLanguage(readTenantLanguage(tenant));
    } catch {
        return resolveTenantLanguage(null);
    }
}
