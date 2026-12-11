/**
 * Whether Auth.js uses the `__Secure-` session cookie for this request.
 *
 * Mirrors next-auth v5 / @auth/core (no `useSecureCookies` override is
 * configured here): `reqWithEnvURL` swaps the request origin for
 * `AUTH_URL ?? NEXTAUTH_URL` when that is non-empty, then `init` picks secure
 * cookies iff the resulting URL protocol is `https:`. NODE_ENV plays no part.
 * Sessions minted outside the Auth.js flow (OTP, PWA bridge) must use this so
 * Auth.js can read the cookie they set.
 */
export function usesSecureSessionCookie(requestUrl: string): boolean {
    const envUrl = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
    try {
        return new URL(envUrl || requestUrl).protocol === "https:";
    } catch {
        return false;
    }
}
