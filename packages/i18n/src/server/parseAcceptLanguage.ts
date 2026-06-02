import { SUPPORTED_LOCALES } from "../supportedLocales";

/**
 * Parses an `Accept-Language` header value and returns the best-match
 * locale from `SUPPORTED_LOCALES` (currently `["en", "es"]`).
 *
 * Matching strategy:
 * 1. Split on `,` to get weighted tokens (e.g. `"es-MX;q=0.9"`).
 * 2. Sort descending by `q` weight (absent `q` defaults to 1.0).
 * 3. For each token, strip the region subtag and check against the supported list.
 * 4. Return the first match, or `"en"` if none match.
 *
 * @example
 * parseAcceptLanguage("es-MX,es;q=0.9,en;q=0.8") // → "es"
 * parseAcceptLanguage("fr,de")                     // → "en"  (unsupported)
 * parseAcceptLanguage("")                          // → "en"
 * parseAcceptLanguage("en-US")                     // → "en"
 */
export function parseAcceptLanguage(header: string): string {
    if (!header) return "en";

    const tokens = header
        .split(",")
        .map((part) => {
            const [langRaw, qPart] = part.trim().split(";");
            const lang = langRaw?.trim() ?? "";
            const q = qPart ? parseFloat(qPart.replace(/^\s*q=/, "")) : 1.0;
            return { lang, q: isNaN(q) ? 1.0 : q };
        })
        .sort((a, b) => b.q - a.q);

    for (const { lang } of tokens) {
        // Normalise: "es-MX" → "es"
        const base = lang.split("-")[0]?.toLowerCase() ?? "";
        if ((SUPPORTED_LOCALES as readonly string[]).includes(base)) {
            return base;
        }
    }

    return "en";
}
