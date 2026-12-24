import { SUPPORTED_LOCALES } from "./supportedLocales";

const LOCALE_KEY_PATTERN = /^[a-z]{2,3}$/;

/**
 * Returns `true` when `value` is a locale-keyed translation object
 * (e.g. `{ en: "Name", es: "Nombre" }`).
 *
 * Detection heuristic — ALL must hold:
 * - `value` is a non-null, non-array plain object
 * - At least one key exists
 * - Every key matches `/^[a-z]{2,3}$/` (ISO 639-1/3 codes)
 * - Every value is a `string`
 * - At least one key is a known supported locale
 */
export function isLocaleObject(value: unknown): value is Record<string, string> {
    if (value == null || typeof value !== "object" || Array.isArray(value)) {
        return false;
    }

    const entries: [string, unknown][] = Object.entries(value);
    if (entries.length === 0) return false;

    let hasKnownLocale = false;

    for (const [key, val] of entries) {
        if (!LOCALE_KEY_PATTERN.test(key)) return false;
        if (typeof val !== "string") return false;
        if (!hasKnownLocale && SUPPORTED_LOCALES.includes(key)) {
            hasKnownLocale = true;
        }
    }

    return hasKnownLocale;
}
