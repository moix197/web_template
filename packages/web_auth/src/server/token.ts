// Internal wrapper — all next-auth/jwt usage goes through here
import { getToken as nextAuthGetToken } from "next-auth/jwt";

/**
 * Extract the auth token from a request.
 * Wraps next-auth's getToken so the rest of the codebase never imports next-auth/jwt directly.
 *
 * Handles two v5 requirements automatically:
 * 1. `secret` — falls back to AUTH_SECRET / NEXTAUTH_SECRET if not provided
 * 2. `salt` — must match the cookie name. v5 uses two possible names:
 *    - HTTP:  "authjs.session-token"
 *    - HTTPS: "__Secure-authjs.session-token"
 *    We detect which one the browser actually sent by inspecting the Cookie
 *    header — no reliance on NODE_ENV or any other env-based guess, so this
 *    works identically in dev, staging, preview, and production.
 */
export async function getAuthToken({
    req,
    secret,
}: {
    req: Request;
    secret?: string;
}): Promise<any> {
    const resolvedSecret =
        secret ?? process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
    const cookieHeader = req.headers.get("cookie") ?? "";
    const cookieName = cookieHeader.includes("__Secure-authjs.session-token")
        ? "__Secure-authjs.session-token"
        : "authjs.session-token";

    // Pass BOTH `cookieName` (so v5 reads the right cookie) and `salt` (so it
    // decrypts with the matching value). Omitting `cookieName` lets v5 fall back
    // to its own secureCookie heuristic, which can diverge from our sniff and
    // cause silent decryption failures on HTTPS deployments.
    const secureCookie = cookieName.startsWith("__Secure-");

    return nextAuthGetToken({
        req: req as any,
        secret: resolvedSecret,
        cookieName,
        secureCookie,
        salt: cookieName,
    } as any);
}
