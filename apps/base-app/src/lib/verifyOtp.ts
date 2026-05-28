/**
 * Pure OTP verification logic — extracted from the route handler so it
 * can be tested with DI mocks without importing Next.js or rate-limit
 * packages.
 *
 * All DB access is through injected model methods (no direct imports
 * of @moix197/db or mongoose).
 */

/** Maximum failed OTP attempts before the doc is deleted. */
export const MAX_FAILED_ATTEMPTS = 5;

/** 24 hours in milliseconds — same expiry as the magic link. */
export const TOKEN_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type VerifyOtpDeps = {
    findVerificationToken: (email: string) => Promise<any | null>;
    deleteToken: (id: string) => Promise<void>;
    incrementFailedAttempts: (id: string, newCount: number) => Promise<void>;
    findOrCreateUser: (email: string) => Promise<any | null>;
    encodeSession: (userPayload: Record<string, any>) => Promise<string>;
};

export type VerifyOtpResult =
    | { ok: true; sessionToken: string }
    | { ok: false; message: string; status: number };

/**
 * Verifies a 6-digit OTP code against the most recent verificationToken
 * doc for the given email.
 *
 * Returns either a success result with a session token, or an error
 * result with a user-facing message and HTTP status code.
 */
export async function verifyOtpCode(
    email: string,
    otpCode: string,
    deps: VerifyOtpDeps,
): Promise<VerifyOtpResult> {
    if (!email || typeof email !== "string") {
        return { ok: false, message: "Email is required", status: 400 };
    }

    // Normalize email to prevent lookup failures from whitespace or mixed case
    email = email.trim().toLowerCase();

    if (!otpCode || typeof otpCode !== "string") {
        return { ok: false, message: "Verification code is required", status: 400 };
    }

    const tokenDoc = await deps.findVerificationToken(email);

    if (!tokenDoc) {
        return {
            ok: false,
            message: "No verification code found. Please request a new magic link.",
            status: 400,
        };
    }

    // Check if token is expired (24 hours)
    const tokenAge = Date.now() - new Date(tokenDoc.createdAt).getTime();
    if (tokenAge > TOKEN_MAX_AGE_MS) {
        await deps.deleteToken(tokenDoc._id);
        return {
            ok: false,
            message: "Verification code has expired. Please request a new magic link.",
            status: 400,
        };
    }

    // Check if the OTP code matches
    if (tokenDoc.otpCode !== otpCode) {
        const newAttempts = (tokenDoc.failedOtpAttempts || 0) + 1;

        if (newAttempts >= MAX_FAILED_ATTEMPTS) {
            await deps.deleteToken(tokenDoc._id);
            return {
                ok: false,
                message: "Too many incorrect attempts. Your code has been invalidated. Please request a new magic link.",
                status: 400,
            };
        }

        await deps.incrementFailedAttempts(tokenDoc._id, newAttempts);
        return {
            ok: false,
            message: `Incorrect verification code. ${MAX_FAILED_ATTEMPTS - newAttempts} attempts remaining.`,
            status: 400,
        };
    }

    // OTP is valid — create server-side session

    const userDbData = await deps.findOrCreateUser(email);

    if (!userDbData || !userDbData._id) {
        return {
            ok: false,
            message: "Failed to create or find user account.",
            status: 500,
        };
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
