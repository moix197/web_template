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
 * that (after lowercase-normalizing and stripping the region subtag) appears
 * in `supportedLocales`. Falls back to "en" when no match is found or
 * `navigatorLanguages` is empty, `null`, or `undefined`.
 *
 * Matching is case-insensitive on the language side: `["ES"]` and `["es-MX"]`
 * both resolve to `"es"`. Preference order is preserved — the first match wins.
 *
 * No side effects — never reads `navigator`, `window`, or `Intl` directly.
 * Callers are responsible for passing `navigator.languages` (client-side) or
 * a parsed Accept-Language list (server-side).
 *
 * @example
 * detectBrowserLanguage(["es-MX", "en"], ["en", "es"]) // → "es"
 * detectBrowserLanguage(["ES"], ["en", "es"])          // → "es"
 * detectBrowserLanguage(["fr", "de"], ["en", "es"])    // → "en"
 * detectBrowserLanguage(undefined, ["en", "es"])       // → "en"
 */
export function detectBrowserLanguage(
    navigatorLanguages: readonly string[] | null | undefined,
    supportedLocales: readonly string[],
): string {
    for (const lang of navigatorLanguages ?? []) {
        const primary = lang.toLowerCase().split("-")[0];
        if (primary && supportedLocales.includes(primary)) {
            return primary;
        }
    }
    return "en";
}

/**
 * Detects the browser's current IANA timezone and returns it when it appears
 * in `supported`; returns `"UTC"` in every other case.
 *
 * SSR-safe by construction: all global access (`Intl`) happens inside the
 * helper behind `typeof` checks and a try-catch, so it never throws — on the
 * server, on legacy runtimes, or when `resolvedOptions().timeZone` is
 * unavailable, it simply returns `"UTC"`.
 *
 * @param supported - Allowed timezone values (e.g. `TENANT_TIMEZONES`)
 * @returns The detected zone when supported, otherwise "UTC"
 */
export function detectBrowserTimezone(supported: readonly string[]): string {
    try {
        if (typeof Intl === "undefined" || typeof Intl.DateTimeFormat !== "function") {
            return "UTC";
        }
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return tz && supported.includes(tz) ? tz : "UTC";
    } catch {
        return "UTC";
    }
}
