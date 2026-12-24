/**
 * List of locale codes the platform actively supports.
 *
 * Used by `isLocaleObject` to distinguish real locale objects
 * (e.g. `{ en: "Name", es: "Nombre" }`) from non-locale plain objects
 * whose keys happen to be 2–3 lowercase letters (e.g. `{ iv: "abc" }`).
 *
 * Core languages only: an app adds its own with `registerLanguages`. The
 * `Locale` type is derived from this literal.
 */
const LOCALE_VALUES = ["en", "es"] as const;

/** Union of supported locale codes, derived from the runtime array. */
export type Locale = (typeof LOCALE_VALUES)[number];

const supported: string[] = [...LOCALE_VALUES];

/** The built-in languages plus the ones the app registered (`registerLanguages`); one live array. */
export const SUPPORTED_LOCALES: readonly string[] = supported;

export function isCoreLocale(code: string): boolean {
    return LOCALE_VALUES.some((locale) => locale === code);
}

export function addSupportedLocale(code: string): void {
    if (!supported.includes(code)) supported.push(code);
}

/**
 * Narrows a raw string to `Locale` (membership in `SUPPORTED_LOCALES`). A language
 * the app added passes too: every shared text has a value for it.
 */
export function isLocale(value: string): value is Locale {
    return SUPPORTED_LOCALES.includes(value);
}
