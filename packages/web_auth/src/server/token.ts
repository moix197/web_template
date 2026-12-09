// Internal wrapper — all next-auth/jwt usage goes through here
import { encode as nextAuthEncode, getToken as nextAuthGetToken, type JWT } from "next-auth/jwt";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";

export const SECURE_SESSION_COOKIE_NAME = "__Secure-authjs.session-token";
export const SESSION_COOKIE_NAME = "authjs.session-token";

function resolveAuthSecret(secret?: string): string | undefined {
    return secret ?? getSessionSecret();
}

/**
 * Extract the auth token from a request.
 * Wraps next-auth's getToken so the rest of the codebase never imports next-auth/jwt directly.
 *
 * Handles two v5 requirements automatically:
 * 1. `secret` — falls back to `getSessionSecret()` (AUTH_SECRET → NEXTAUTH_SECRET → derived from APP_SECRET) if not provided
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
}): Promise<JWT | null> {
    const resolvedSecret = resolveAuthSecret(secret);
    const cookieHeader = req.headers.get("cookie") ?? "";
    const cookieName = cookieHeader.includes(SECURE_SESSION_COOKIE_NAME)
        ? SECURE_SESSION_COOKIE_NAME
        : SESSION_COOKIE_NAME;

    // Pass BOTH `cookieName` (so v5 reads the right cookie) and `salt` (so it
    // decrypts with the matching value). Omitting `cookieName` lets v5 fall back
    // to its own secureCookie heuristic, which can diverge from our sniff and
    // cause silent decryption failures on HTTPS deployments.
    const secureCookie = cookieName.startsWith("__Secure-");

    return nextAuthGetToken({
        req,
        secret: resolvedSecret,
        cookieName,
        secureCookie,
        salt: cookieName,
    });
}

/**
 * Mints a NEW session cookie value (Auth.js JWE) for `token`, readable by
 * `getAuthToken` / Auth.js. Used where a session is issued outside the
 * Auth.js callback flow (PWA bridge): never copy another browser's cookie.
 */
export async function encodeSessionToken({
    token,
    secureCookie,
    maxAgeSeconds,
    secret,
}: {
    token: JWT;
    secureCookie: boolean;
    maxAgeSeconds: number;
    secret?: string;
}): Promise<{ name: string; value: string }> {
    const resolvedSecret = resolveAuthSecret(secret);
    if (!resolvedSecret) throw new Error("Server misconfiguration: no session secret (AUTH_SECRET/NEXTAUTH_SECRET/APP_SECRET).");
    const name = secureCookie ? SECURE_SESSION_COOKIE_NAME : SESSION_COOKIE_NAME;
    const value = await nextAuthEncode({
        token,
        secret: resolvedSecret,
        salt: name,
        maxAge: maxAgeSeconds,
    });
    return { name, value };
}
