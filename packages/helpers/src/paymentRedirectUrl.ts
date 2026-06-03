/**
 * Pure URL-resolution helpers for payment redirect (`back_url`) handling.
 *
 * These functions are **frontend-safe** — they import nothing from Node
 * built-ins, mongoose, or any `@moix197/*` package, and rely only on the
 * standard `URL` constructor (available in both browser and server runtimes).
 *
 * The helper never reads `process.env` itself; callers (e.g. API routes) read
 * environment variables and pass the resolved candidate strings in. This keeps
 * the helper a pure function of its inputs and trivially testable.
 */

/**
 * Returns `true` only when `url` parses as an absolute URL whose protocol is
 * `http:` or `https:`.
 *
 * - An empty string, whitespace-only string, relative path, or garbage value
 *   makes `new URL(url)` throw, which is caught and reported as `false`.
 * - An absolute URL with an unrecognised scheme (e.g. `ftp://example.com`)
 *   parses successfully but is rejected because only `http:`/`https:` qualify.
 */
export function isAbsoluteHttpUrl(url: string): boolean {
    try {
        const parsed = new URL(url);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
        return false;
    }
}

/** Candidate sources for the payment redirect base URL, in precedence order. */
export interface ResolvePaymentBaseUrlSources {
    /** Explicit override (e.g. `PAYMENTS_PUBLIC_BASE_URL`). Highest precedence. */
    override?: string;
    /** Configured app URL (e.g. `NEXT_PUBLIC_APP_URL`). */
    envUrl?: string;
    /** Request `origin` header. */
    origin?: string;
    /** Request `x-forwarded-proto` header (used only with `host`). */
    forwardedProto?: string;
    /** Request `host` header (used only with `forwardedProto`). */
    host?: string;
}

/**
 * Resolves the first absolute `http:`/`https:` base URL from the supplied
 * candidate sources, with the trailing slash stripped.
 *
 * Precedence: `override` → `envUrl` → `origin` → `` `${forwardedProto}://${host}` ``.
 * The proto+host composite is only built when BOTH `forwardedProto` and `host`
 * are truthy and non-empty — a bare `host` without a forwarded protocol is
 * skipped entirely (protocol defaulting is the caller's concern, not this
 * pure helper's).
 *
 * Candidates that fail {@link isAbsoluteHttpUrl} (empty strings, relative
 * paths, unrecognised schemes, garbage) fall through to the next candidate.
 *
 * @throws Error when no candidate qualifies.
 */
export function resolvePaymentBaseUrl(
    sources: ResolvePaymentBaseUrlSources,
): string {
    const { override, envUrl, origin, forwardedProto, host } = sources;

    const candidates: string[] = [];
    if (override) candidates.push(override);
    if (envUrl) candidates.push(envUrl);
    if (origin) candidates.push(origin);
    if (forwardedProto && host) candidates.push(`${forwardedProto}://${host}`);

    for (const candidate of candidates) {
        if (isAbsoluteHttpUrl(candidate)) {
            return candidate.replace(/\/$/, "");
        }
    }

    throw new Error(
        "Cannot resolve an absolute base URL for payment redirect (back_url). Set PAYMENTS_PUBLIC_BASE_URL to an absolute https URL.",
    );
}
