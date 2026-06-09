/**
 * Curated list of IANA timezones offered on tenant create/update forms.
 *
 * Single source of truth for every tenant-facing timezone list (config form
 * options, browser preselect on the create page, etc.). The Mongoose model
 * intentionally validates against the FULL IANA database via
 * `isValidIanaTimezone` — not this list — so existing tenants with other
 * valid zones never break if the curated list changes.
 *
 * Spanish market is Argentina-only for now (USER DECISION 2026-06-09):
 * `America/Argentina/Buenos_Aires` is included; no other LatAm zones.
 */
export const TENANT_TIMEZONES = [
    "UTC",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "America/Sao_Paulo",
    "America/Argentina/Buenos_Aires",
    "Europe/London",
    "Europe/Madrid",
    "Europe/Paris",
    "Europe/Berlin",
    "Asia/Tokyo",
    "Asia/Shanghai",
    "Asia/Kolkata",
    "Australia/Sydney",
] as const;

/** Module-level memo: probing Intl.DateTimeFormat is not free. */
const ianaValidityCache = new Map<string, boolean>();

/**
 * Checks whether a string is a valid IANA timezone identifier.
 *
 * Uses an `Intl.DateTimeFormat` construction probe instead of
 * `Intl.supportedValuesOf("timeZone")` because the latter does NOT include
 * `"UTC"` (or `Etc/*` aliases) — V8 returns canonical location zones only —
 * and `supportedValuesOf` is missing on pre-ES2023 runtimes.
 *
 * Isomorphic — safe in both server and client contexts. Results are memoized
 * in a module-level Map.
 *
 * @param tz - Candidate timezone string (e.g. "UTC", "America/New_York")
 * @returns true when the runtime accepts `tz` as a timezone, false otherwise
 */
export function isValidIanaTimezone(tz: string): boolean {
    if (typeof tz !== "string" || tz === "") return false;

    const cached = ianaValidityCache.get(tz);
    if (cached !== undefined) return cached;

    let isValid: boolean;
    try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        isValid = true;
    } catch {
        isValid = false;
    }

    ianaValidityCache.set(tz, isValid);
    return isValid;
}
