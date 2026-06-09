/**
 * Returns the browser's preferred language tag (e.g. "en", "es", "fr").
 *
 * Trims the full locale string (e.g. "en-US") to just the primary language
 * subtag (e.g. "en") so it matches the set of supported locale values used
 * throughout the app.
 *
 * Falls back to "en" when:
 * - `navigator` is undefined (server-side rendering / test environments)
 * - `navigator.language` is an empty string
 *
 * This is a pure function with NO React dependency — safe for use in both
 * browser and server contexts.
 */
export function detectBrowserLocale(): string {
    if (typeof navigator === "undefined" || !navigator.language) {
        return "en";
    }
    return navigator.language.split("-")[0] || "en";
}

/**
 * Pure helper: given the browser's `navigator.languages` array and a list of
 * supported locale codes, returns the first language from `navigatorLanguages`
 * that (after stripping the region subtag) appears in `supportedLocales`.
 * Falls back to "en" when no match is found or inputs are empty.
 *
 * No side effects — never reads `navigator`, `window`, or `Intl` directly.
 * Callers are responsible for passing `navigator.languages` (client-side only).
 *
 * @example
 * detectBrowserLanguage(["es-MX", "en"], ["en", "es"]) // → "es"
 * detectBrowserLanguage(["fr", "de"], ["en", "es"])     // → "en"
 * detectBrowserLanguage([], ["en", "es"])               // → "en"
 */
export function detectBrowserLanguage(
    navigatorLanguages: readonly string[],
    supportedLocales: string[],
): string {
    for (const lang of navigatorLanguages) {
        const primary = lang.split("-")[0];
        if (primary && supportedLocales.includes(primary)) {
            return primary;
        }
    }
    return "en";
}
