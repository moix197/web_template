/**
 * Google sign-in through the PWA bridge: the browser's session is NEVER
 * copied. `complete` records the profile claims of a sign-in made inside
 * this bridge flow (authTime after the bridge was created); `poll` mints a
 * brand-new session cookie for the poll-secret holder from those claims.
 */
import { encodeSessionToken, resolveSessionMaxAgeSeconds } from "@moix197/auth";
import type { PwaBridgeSessionClaims } from "@/data/models/PwaLoginSession.model";

function optionalString(value: unknown): string | undefined {
    return typeof value === "string" && value ? value : undefined;
}

/** Claims of a verified session token, or null when it lacks an id or a sign-in time. */
export function sessionClaimsFromToken(token: Record<string, unknown>): PwaBridgeSessionClaims | null {
    const userId = optionalString(token.id);
    const authTime = token.authTime;
    if (!userId || typeof authTime !== "number" || !Number.isFinite(authTime)) return null;
    return {
        userId,
        authTime,
        email: optionalString(token.email),
        name: optionalString(token.name),
        image: optionalString(token.image),
        account: optionalString(token.account),
    };
}

/**
 * True only for a sign-in performed after the bridge was created: a session
 * that already existed in the browser (opened through someone else's link,
 * or simply older) can never be exported through the bridge.
 */
export function isFreshBridgeSignIn(claims: PwaBridgeSessionClaims, bridgeCreatedAt: Date | string): boolean {
    const createdAt = new Date(bridgeCreatedAt).getTime();
    return Number.isFinite(createdAt) && claims.authTime > createdAt;
}

/** Same env-based choice the app uses for the Auth.js cookie name. */
export function usesSecureSessionCookie(): boolean {
    return Boolean(
        process.env.NEXTAUTH_URL?.startsWith("https") ||
            process.env.AUTH_URL?.startsWith("https") ||
            process.env.NODE_ENV === "production",
    );
}

/** New Auth.js session cookie for the PWA (same claims shape as the jwt callback). */
export async function mintBridgeSessionCookie(
    claims: PwaBridgeSessionClaims,
    role: string | null,
    now: number = Date.now(),
): Promise<{ name: string; value: string; maxAge: number; secure: boolean }> {
    const maxAge = resolveSessionMaxAgeSeconds(process.env.AUTH_SESSION_MAX_AGE_SECONDS);
    const secure = usesSecureSessionCookie();
    const { name, value } = await encodeSessionToken({
        token: {
            sub: claims.userId,
            id: claims.userId,
            email: claims.email,
            name: claims.name,
            image: claims.image,
            account: claims.account,
            role,
            roleCheckedAt: now,
            authTime: claims.authTime,
        },
        secureCookie: secure,
        maxAgeSeconds: maxAge,
    });
    return { name, value, maxAge, secure };
}
