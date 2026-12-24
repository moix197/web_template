/**
 * Frontend-safe guard for client-supplied redirect targets (`callbackUrl`,
 * `returnTo`, ...). Only same-origin relative paths pass.
 */

// Control chars (incl. tab/newline, which browsers strip from URLs) and
// backslashes (browsers treat `\` as `/`, so `/\evil.com` is protocol-relative).
const UNSAFE_CHARS = /[\u0000-\u001F\u007F\\]/;

/** Dot segments (`/.//evil.com`, also encoded) resolve to `//evil.com`, another site. */
function resolvesToOtherSite(path: string): boolean {
    try {
        return new URL(path, "http://localhost").pathname.startsWith("//");
    } catch {
        return true;
    }
}

/** True only for a path starting with exactly one `/`, also once resolved, and no unsafe characters. */
export function isSafeRelativePath(url: unknown): url is string {
    if (typeof url !== "string" || url.length === 0) return false;
    if (!url.startsWith("/") || url.startsWith("//")) return false;
    return !UNSAFE_CHARS.test(url) && !resolvesToOtherSite(url);
}

/** Returns `url` when it is a safe relative path, otherwise `fallback`. */
export function toSafeRelativePath(url: unknown, fallback: string): string {
    return isSafeRelativePath(url) ? url : fallback;
}
