import { translateString } from "@moix197/i18n";
import type { TranslatableString } from "@moix197/i18n";
import { resolveTenantLocaleById } from "./resolveTenantLocaleById";
import type { ResolveTenantLocaleByIdDeps } from "./resolveTenantLocaleById";

/**
 * Resolves the tenant's locale once, then maps over the specified fields,
 * replacing each value with its locale-resolved plain string via `translateString`.
 *
 * - Fields not present in `payload` are left unchanged (no throw).
 * - Plain string values are passed through unchanged (backward-compatible).
 * - Returns a NEW object — never mutates the input payload.
 *
 * Backend-only — never import in a client component.
 *
 * @param payload  - The source object whose fields should be translated
 * @param fields   - Keys of `payload` to translate (each a string or a per-locale map)
 * @param tenantId - Tenant ID used to resolve the locale (falls back to "en" if unresolvable)
 * @param deps     - DI container: `{ getDataFromDb, models }`
 * @returns A new object with the specified fields resolved to plain locale strings
 */
export async function localizeFieldsForTenant<
    K extends string,
    T extends { readonly [P in K]?: TranslatableString | null },
    TModels,
>(
    payload: T,
    fields: readonly K[],
    tenantId: string,
    deps: ResolveTenantLocaleByIdDeps<TModels>,
): Promise<T & { [P in K]?: string }> {
    const locale = await resolveTenantLocaleById(tenantId, deps);

    const translatedFields: { [P in K]?: string } = {};
    for (const field of fields) {
        const value = payload[field];
        if (value == null) {
            continue;
        }
        translatedFields[field] = translateString(value, locale);
    }

    return { ...payload, ...translatedFields };
}
