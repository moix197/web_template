import { parseCookie } from "cookie";

/**
 * Picks the Auth.js session token from a raw `Cookie` header.
 * Auth.js v5 names first (HTTP, then HTTPS); v4 names kept as fallback so
 * in-flight sessions from before the v5 migration don't get disconnected.
 * Returns null when no session cookie carries a value.
 */
export function getSessionTokenFromCookieHeader(
    cookieHeader: string | undefined
): string | null {
    if (!cookieHeader) return null;
    const cookies = parseCookie(cookieHeader);
    return (
        cookies["authjs.session-token"] ||              // v5 HTTP (dev)
        cookies["__Secure-authjs.session-token"] ||     // v5 HTTPS (prod)
        cookies["next-auth.session-token"] ||           // v4 fallback
        cookies["__Secure-next-auth.session-token"] ||  // v4 HTTPS fallback
        null
    );
}
