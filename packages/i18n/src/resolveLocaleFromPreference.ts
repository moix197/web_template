import { type Locale } from "./context";
import { isLocale } from "./supportedLocales";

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
    return isLocale(raw) ? raw : "en";
}
