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
 * @param fields   - Keys of `payload` to translate
 * @param tenantId - Tenant ID used to resolve the locale (falls back to "en" if unresolvable)
 * @param deps     - DI container: `{ getDataFromDb, models }`
 * @returns A new object with the specified fields resolved to plain locale strings
 */
export async function localizeFieldsForTenant<T extends Record<string, unknown>>(
    payload: T,
    fields: (keyof T)[],
    tenantId: string,
    deps: ResolveTenantLocaleByIdDeps,
): Promise<T> {
    const locale = await resolveTenantLocaleById(tenantId, deps);

    const translatedFields: Partial<T> = {};
    for (const field of fields) {
        if (payload[field] === undefined) {
            continue;
        }
        translatedFields[field] = translateString(
            payload[field] as TranslatableString | null | undefined,
            locale,
        ) as T[typeof field];
    }

    return { ...payload, ...translatedFields };
}
