/**
 * List of locale codes the platform actively supports.
 *
 * Used by `isLocaleObject` to distinguish real locale objects
 * (e.g. `{ en: "Name", es: "Nombre" }`) from non-locale plain objects
 * whose keys happen to be 2–3 lowercase letters (e.g. `{ iv: "abc" }`).
 *
 * Add new locale codes here when the platform expands to additional
 * languages — the `Locale` type is derived from this literal, so the type
 * can never drift from the runtime array.
 */
const LOCALE_VALUES = ["en", "es"] as const;

/** Union of supported locale codes, derived from the runtime array. */
export type Locale = (typeof LOCALE_VALUES)[number];

export const SUPPORTED_LOCALES: readonly string[] = LOCALE_VALUES;

/** Narrows a raw string to `Locale` (membership in `SUPPORTED_LOCALES`). */
export function isLocale(value: string): value is Locale {
    return SUPPORTED_LOCALES.includes(value);
}
