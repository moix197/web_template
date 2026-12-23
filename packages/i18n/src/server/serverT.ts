import { getByPath } from "@moix197/helpers";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { interpolate } from "../interpolate";
import { uiStrings } from "../uiStrings";
import { getRequestLocale } from "./als";

/**
 * Server-side translation function.
 *
 * `uiStrings` entries are `{ en: string; es: string }` objects (LocaleValue).
 * `serverT` resolves the key to a LocaleValue, picks the requested locale leaf,
 * falls back to `"en"` if the locale leaf is absent, then interpolates
 * `{{token}}` placeholders with `args`.
 *
 * Resolution order:
 * 1. If `localeOverride` is provided, use it directly (no ALS read).
 * 2. Otherwise call `getRequestLocale()` to read from the ALS context.
 * 3. Look up `uiStrings.<key>` via `getByPath` → returns a `LocaleValue`.
 * 4. Pick `localeValue[locale]`, fall back to `localeValue["en"]`.
 * 5. Interpolate `{{token}}` placeholders with `args`.
 * 6. If the key is not found, return the key itself as a readable last resort.
 *
 * The `localeOverride` parameter allows callers outside an ALS context
 * (e.g. `sanitizeDbError`) to pass `locale` explicitly without side-effecting
 * the ALS store.
 *
 * @param key            - Dot-separated path into `uiStrings`, e.g. `"errors.itemIdRequired"`
 * @param args           - Optional interpolation variables
 * @param localeOverride - When provided, bypasses the ALS store entirely
 */
export function serverT(
    key: string,
    args?: Record<string, unknown>,
    localeOverride?: string,
): string {
    const locale = localeOverride ?? getRequestLocale();

    const localeValue = getByPath(uiStrings, key);

    if (!localeValue || typeof localeValue !== "object") return key;

    const raw = readProperty(localeValue, locale) ?? readProperty(localeValue, "en");

    if (typeof raw !== "string") return key;

    if (!args || Object.keys(args).length === 0) return raw;

    return interpolate(raw, args);
}
