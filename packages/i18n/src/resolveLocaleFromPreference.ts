import { type Locale } from "./context";
import { SUPPORTED_LOCALES } from "./supportedLocales";

/**
 * Resolves a raw locale string from user preferences into a valid `Locale`.
 *
 * Contract:
 * - `""`, `null`, `undefined` → `"en"` (no preference / default)
 * - A recognized locale code (e.g. `"en"`, `"es"`) → that locale
 * - Any unknown / garbage string → `"en"` (safe fallback)
 */
export function resolveLocaleFromPreference(
    raw: string | null | undefined,
): Locale {
    if (!raw) return "en";
    return (SUPPORTED_LOCALES as readonly string[]).includes(raw)
        ? (raw as Locale)
        : "en";
}
