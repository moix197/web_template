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
import { normalizeEmail } from "@moix197/helpers/src/normalizeEmail";
import { timingSafeEqual } from "@moix197/helpers/src/utils";
import { callToString, readProperty } from "@moix197/helpers/src/propertyAccess";
import { AmbiguousAccountError, type UserAccountRecord } from "@/lib/userAccountResolver";

/**
 * Maximum OTP attempts per token (`failedOtpAttempts` counts every attempt,
 * including a final correct one). At the cap only the OTP path is exhausted:
 * the doc is kept, so the emailed magic link (same doc) stays valid until
 * its normal expiry. Deleting it let anyone who knew the address kill the
 * victim's email login with 5 wrong guesses.
 */
export const MAX_FAILED_ATTEMPTS = 5;


/**
 * The `verificationTokens` fields read here. `_id` is only handed back to
 * the deps (`deleteToken` / `consumeOtpAttempt`), which put it in Mongo filters.
 */
export type VerificationTokenRecord = {
    _id: string;
    /** Keyed hash (`hashOtpCode`), never the code itself. */
    otpCode?: string | null;
    createdAt: Date | string;
};

/** Session JWT claims, same shape as the jwt callback in buildAuthOptions.ts. */
export type OtpSessionPayload = {
    id: string | undefined;
    role: string | undefined;
    account: unknown;
    email: string;
    name: string;
    image: string;
};

export type VerifyOtpDeps = {
    /** `hashOtpCode` with the session secret; must match what send-magic-link stored. */
    hashOtpCode: (email: string, otpCode: string) => string;
    /** Newest (`createdAt` desc) verificationToken for the email, or null. */
    findVerificationToken: (email: string) => Promise<VerificationTokenRecord | null>;
    deleteToken: (id: string) => Promise<void>;
    /** Deletes every remaining token (link + OTP) issued for the email. */
    deleteTokensForIdentifier: (email: string) => Promise<void>;
    /**
     * Atomically counts one attempt on the token if fewer than `max` were
     * made (conditional `$inc` on `failedOtpAttempts`). Returns the new
     * count, or null when the token is at the cap or gone.
     */
    consumeOtpAttempt: (id: string, max: number) => Promise<number | null>;
    /** Shared resolver (`findOrCreateUserByEmail`); throws `AmbiguousAccountError` on a collision. */
    findOrCreateUser: (email: string) => Promise<UserAccountRecord | null>;
    encodeSession: (userPayload: OtpSessionPayload) => Promise<string>;
};

export type VerifyOtpResult =
    | { ok: true; sessionToken: string }
    | { ok: false; key: string; args?: Record<string, unknown>; statusCode: number };

const TOO_MANY_ATTEMPTS: VerifyOtpResult = { ok: false, key: "errors.otpTooManyAttempts", statusCode: 400 };
const SIGN_IN_NOT_ALLOWED: VerifyOtpResult = { ok: false, key: "errors.signInNotAllowed", statusCode: 403 };

/** The user for the email, or SIGN_IN_NOT_ALLOWED when several legacy accounts match. */
async function resolveUser(
    email: string,
    deps: VerifyOtpDeps,
): Promise<{ user: Awaited<ReturnType<VerifyOtpDeps["findOrCreateUser"]>> } | VerifyOtpResult> {
    try {
        return { user: await deps.findOrCreateUser(email) };
    } catch (error) {
        if (error instanceof AmbiguousAccountError) return SIGN_IN_NOT_ALLOWED;
        throw error;
    }
}

/**
 * After a successful sign-in, other links / codes still pending for the
 * email are revoked. Best effort: a failure is logged, never fails sign-in.
 */
async function revokeOtherTokens(email: string, deps: VerifyOtpDeps): Promise<void> {
    try {
        await deps.deleteTokensForIdentifier(email);
    } catch (error) {
        console.error("[verify-otp] could not revoke the other pending tokens:", readProperty(error, "name"));
    }
}

/**
 * Counts the attempt BEFORE comparing, with one atomic conditional update,
 * so concurrent guesses get at most MAX_FAILED_ATTEMPTS comparisons per
 * token (a read-then-write counter let parallel requests past the cap).
 * The comparison is constant-time. Returns the failure result, or null when
 * the code matches.
 */
async function checkOtpAttempt(
    tokenDoc: { _id: string; otpCode?: string | null },
    otpHash: string,
    deps: VerifyOtpDeps,
): Promise<VerifyOtpResult | null> {
    const attempts = await deps.consumeOtpAttempt(tokenDoc._id, MAX_FAILED_ATTEMPTS);
    if (attempts === null) return TOO_MANY_ATTEMPTS;
    const storedHash = typeof tokenDoc.otpCode === "string" ? tokenDoc.otpCode : "";
    if (storedHash && timingSafeEqual(storedHash, otpHash)) return null;
    if (attempts >= MAX_FAILED_ATTEMPTS) return TOO_MANY_ATTEMPTS;
    return {
        ok: false,
        key: "errors.otpIncorrectCode",
        args: { remaining: MAX_FAILED_ATTEMPTS - attempts },
        statusCode: 400,
    };
}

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

    // Same normalisation as send-magic-link, so mixed-case input finds the token
    email = normalizeEmail(email);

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

    const attemptFailure = await checkOtpAttempt(tokenDoc, deps.hashOtpCode(email, otpCode), deps);
    if (attemptFailure) return attemptFailure;

    // OTP is valid — create server-side session

    const resolved = await resolveUser(email, deps);
    if (!("user" in resolved)) return resolved;
    const userDbData = resolved.user;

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
        return SIGN_IN_NOT_ALLOWED;
    }

    // Build the JWT payload — same shape as the jwt callback in buildAuthOptions.ts
    // `_id` is truthy here (checked above), so the optional call always ran.
    const jwtPayload: OtpSessionPayload = {
        id: callToString(userDbData._id),
        role: userDbData.role,
        account: userDbData.account,
        email: email,
        name: userDbData.name || (email.split("@")[0] ?? email),
        image: userDbData.image || "",
    };

    const sessionToken = await deps.encodeSession(jwtPayload);

    // Delete the verificationToken doc (single-use — consumed on success)
    await deps.deleteToken(tokenDoc._id);
    await revokeOtherTokens(email, deps);

    return { ok: true, sessionToken };
}
