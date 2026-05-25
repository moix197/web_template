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
