/**
 * Pure OTP verification logic — extracted from the route handler so it
 * can be tested with DI mocks without importing Next.js or rate-limit
 * packages.
 *
 * All DB access is through injected model methods (no direct imports
 * of @moix197/db or mongoose).
 */
import { resolveMagicLinkTtlMs } from "@moix197/auth/src/server/magicLinkToken";
import { isBannedSystemRole } from "@moix197/auth/src/server/sessionUser";

/** Maximum failed OTP attempts before the doc is deleted. */
export const MAX_FAILED_ATTEMPTS = 5;


export type VerifyOtpDeps = {
    findVerificationToken: (email: string) => Promise<any | null>;
    deleteToken: (id: string) => Promise<void>;
    incrementFailedAttempts: (id: string, newCount: number) => Promise<void>;
    findOrCreateUser: (email: string) => Promise<any | null>;
    encodeSession: (userPayload: Record<string, any>) => Promise<string>;
};

export type VerifyOtpResult =
    | { ok: true; sessionToken: string }
    | { ok: false; key: string; args?: Record<string, unknown>; statusCode: number };

/**
 * Verifies a 6-digit OTP code against the most recent verificationToken
 * doc for the given email.
 *
 * Returns either a success result with a session token, or an error
 * result with a translation key, optional interpolation args, and HTTP
 * status code.
 */
export async function verifyOtpCode(
    email: string,
    otpCode: string,
    deps: VerifyOtpDeps,
): Promise<VerifyOtpResult> {
    if (!email || typeof email !== "string") {
        return { ok: false, key: "errors.emailRequired", statusCode: 400 };
    }

    // Normalize email to prevent lookup failures from whitespace or mixed case
    email = email.trim().toLowerCase();

    if (!otpCode || typeof otpCode !== "string") {
        return { ok: false, key: "errors.otpCodeRequired", statusCode: 400 };
    }

    const tokenDoc = await deps.findVerificationToken(email);

    if (!tokenDoc) {
        return {
            ok: false,
            key: "errors.otpNoToken",
            statusCode: 400,
        };
    }

    // Same lifetime as the magic link (MAGIC_LINK_TTL_MINUTES, default 30 min)
    const tokenAge = Date.now() - new Date(tokenDoc.createdAt).getTime();
    if (!(tokenAge <= resolveMagicLinkTtlMs())) {
        await deps.deleteToken(tokenDoc._id);
        return {
            ok: false,
            key: "errors.otpTokenExpired",
            statusCode: 400,
        };
    }

    // Check if the OTP code matches
    if (tokenDoc.otpCode !== otpCode) {
        const newAttempts = (tokenDoc.failedOtpAttempts || 0) + 1;

        if (newAttempts >= MAX_FAILED_ATTEMPTS) {
            await deps.deleteToken(tokenDoc._id);
            return {
                ok: false,
                key: "errors.otpTooManyAttempts",
                statusCode: 400,
            };
        }

        await deps.incrementFailedAttempts(tokenDoc._id, newAttempts);
        return {
            ok: false,
            key: "errors.otpIncorrectCode",
            args: { remaining: MAX_FAILED_ATTEMPTS - newAttempts },
            statusCode: 400,
        };
    }

    // OTP is valid — create server-side session

    const userDbData = await deps.findOrCreateUser(email);

    if (!userDbData || !userDbData._id) {
        return {
            ok: false,
            key: "errors.userCreationFailed",
            statusCode: 500,
        };
    }

    // Same rule as the NextAuth signIn callback: no new session for a banned
    // user. The code is consumed so it cannot be retried.
    if (isBannedSystemRole(userDbData.role)) {
        await deps.deleteToken(tokenDoc._id);
        return { ok: false, key: "errors.signInNotAllowed", statusCode: 403 };
    }

    // Build the JWT payload — same shape as the jwt callback in buildAuthOptions.ts
    const jwtPayload = {
        id: userDbData._id?.toString() ?? userDbData.id,
        role: userDbData.role,
        account: userDbData.account,
        email: email,
        name: userDbData.name || email.split("@")[0],
        image: userDbData.image || "",
    };

    const sessionToken = await deps.encodeSession(jwtPayload);

    // Delete the verificationToken doc (single-use — consumed on success)
    await deps.deleteToken(tokenDoc._id);

    return { ok: true, sessionToken };
}
