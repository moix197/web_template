// NOTE: `Locale` is imported as a TYPE only. `context.ts` is a "use client"
// module (it calls React.createContext/useContext). Keeping `import type` here
// erases the import at compile time so no client/React code is dragged into the
// backend-only `@moix197/i18n/server` bundle. Do not drop the `type` keyword.
import type { Locale } from "../context";
import { SUPPORTED_LOCALES } from "../supportedLocales";
import { parseAcceptLanguage } from "./parseAcceptLanguage";

/**
 * Resolves the initial locale for a server-rendered pre-auth page from the
 * request's `Accept-Language` header value.
 *
 * Thin wrapper over `parseAcceptLanguage` that normalises the nullable input
 * (`headers().get("accept-language")` returns `string | null`). All matching
 * logic — weighted q-value ordering, region stripping, unsupported fallback —
 * lives in `parseAcceptLanguage`; this only handles the `null`/`undefined` case
 * and narrows the result to `Locale`.
 *
 * @example
 * resolveInitialLocale("es-MX,es;q=0.9,en;q=0.8") // → "es"
 * resolveInitialLocale(null)                       // → "en"  (absent header / bot)
 * resolveInitialLocale("fr")                       // → "en"  (unsupported)
 */
export function resolveInitialLocale(header: string | null | undefined): Locale {
    const parsed = parseAcceptLanguage(header ?? "");
    // `parseAcceptLanguage` returns `string`, while `Locale` (context.ts) and
    // `SUPPORTED_LOCALES` (supportedLocales.ts) are independent sources of truth.
    // Guard the narrowing against drift: if the two ever diverge, fall back to
    // "en" instead of asserting an invalid `Locale`.
    return (SUPPORTED_LOCALES as readonly string[]).includes(parsed) ? (parsed as Locale) : "en";
}
