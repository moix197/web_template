// Internal wrapper — all next-auth/jwt usage goes through here
import { getToken as nextAuthGetToken } from "next-auth/jwt";

/**
 * Extract the auth token from a request.
 * Wraps next-auth's getToken so the rest of the codebase never imports next-auth/jwt directly.
 *
 * Handles two v5 requirements automatically:
 * 1. `secret` — falls back to AUTH_SECRET / NEXTAUTH_SECRET if not provided
 * 2. `salt` — must match the cookie name, which differs between HTTP and HTTPS:
 *    - HTTP  (dev):  "authjs.session-token"
 *    - HTTPS (prod): "__Secure-authjs.session-token"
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
    const isSecure =
        req.headers.get("x-forwarded-proto") === "https" ||
        process.env.NODE_ENV === "production";
    const cookieName = isSecure
        ? "__Secure-authjs.session-token"
        : "authjs.session-token";

    return nextAuthGetToken({
        req: req as any,
        secret: resolvedSecret,
        salt: cookieName,
    } as any);
}
