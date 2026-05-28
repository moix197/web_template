/**
 * Locale-aware validation message dictionary.
 *
 * Keyed by a stable message identifier, then by locale code.
 * Covers all hardcoded validation strings found in
 * `packages/forms/src/components/InputText.tsx`.
 *
 * Usage:
 * ```ts
 * const msg = validationMessages["duplicateAdmin"][locale]
 *          ?? validationMessages["duplicateAdmin"]["en"];
 * ```
 */
export const validationMessages: Record<string, Record<string, string>> = {
    duplicateAdmin: {
        en: "That address is already an admin",
        es: "Esa dirección ya es un administrador",
    },
};
