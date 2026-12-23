/**
 * POST /api/auth/verify-otp
 *
 * Verifies a 6-digit OTP code sent via the magic link email.
 * This endpoint is for PWA standalone mode — users type the code
 * into the app instead of clicking the magic link.
 *
 * Request body: { email: string, otpCode: string }
 *
 * On valid OTP:
 *   - Creates a server-side JWT session (same shape as the NextAuth
 *     jwt callback) and sets it as a session cookie.
 *   - Deletes the verificationTokens doc (single-use), then every other
 *     pending token (link / code) for the email (best effort).
 *   - The user is resolved like every other sign-in path
 *     (`findOrCreateUserByEmail`): a legacy mixed-case account is reused;
 *     several matching accounts refuse the sign-in (403).
 *   - Returns a NextResponse with { ok: true } and Set-Cookie header.
 *
 * Every attempt first atomically increments `failedOtpAttempts` while it
 * is below 5 (conditional `$inc`), so concurrent guesses can't exceed the cap.
 *
 * On invalid OTP:
 *   - At the 5th attempt (or when the cap is already reached) the OTP path
 *     of that token is exhausted (the counter stays at the cap, so no more
 *     guesses even after the rate-limit window resets). The doc is kept: the
 *     emailed magic link stays valid until its normal expiry.
 *   - Throws UserFacingError (caught by apiHandler envelope).
 *
 * Rate limit: 5 req / 60 s by IP (fixed window, durable across instances),
 * via the middleware chain registered in customApiHandler's RouteConfig.
 * With no client IP: one site-wide bucket, RATE_LIMIT_NO_IP_VERIFY_OTP
 * (default 30) / 60 s.
 */
import { customApiHandler } from "@/lib/customApiHandler";
import { durableIpRateLimit, noIpSiteWideLimit } from "@/lib/durableIpRateLimit";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import type { Model } from "mongoose";
import type { VerificationTokenRecord, OtpSessionPayload } from "@/lib/verifyOtp";
import { connectToDatabase, getDataFromDb, incrementItemFieldInDb } from "@moix197/db/server";
import { findOrCreateUserByEmail } from "@/lib/userAccountResolver";
import { userAccountDeps } from "@/lib/userAccounts";
import { hashOtpCode } from "@/lib/otpCodeHash";
import { verifyOtpCode, type VerifyOtpDeps, type VerifyOtpResult } from "@/lib/verifyOtp";
import { encode as encodeJwt } from "next-auth/jwt";
import { NextResponse } from "next/server";
import { resolveSessionMaxAgeSeconds } from "@moix197/auth/src/server/sessionPolicy";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
import { usesSecureSessionCookie } from "@moix197/auth/src/server/sessionCookie";
import { parseRequestBody } from "@/lib/parseRequestBody";
import { z } from "zod";

// Key order = check order: email is reported before otpCode.
const verifyOtpBody = z.object({
    email: z.string().min(1),
    otpCode: z.string().min(1),
});

/** Same keys/status verifyOtpCode returns for these fields (its guards stay). */
const verifyOtpBodyError = (issue: z.core.$ZodIssue) => ({
    key: issue.path[0] === "otpCode" ? "errors.otpCodeRequired" : "errors.emailRequired",
    statusCode: 400,
});

/** Same cookie name Auth.js reads for this request (https → `__Secure-`). */
function getSessionCookieName(req: Request): string {
    return usesSecureSessionCookie(req.url)
        ? "__Secure-authjs.session-token"
        : "authjs.session-token";
}

async function handleVerifyOtp(req: Request) {
    const body: unknown = await req.json();

    await connectToDatabase();

    const cookieName = getSessionCookieName(req);
    const sessionMaxAge = resolveSessionMaxAgeSeconds(
        process.env.AUTH_SESSION_MAX_AGE_SECONDS,
    );
    const secret = getSessionSecret();

    if (!secret) {
        console.error("[verify-otp] no session secret (AUTH_SECRET/NEXTAUTH_SECRET/APP_SECRET)");
        throw new UserFacingError({ key: "errors.serverConfigError", statusCode: 500 });
    }

    // After the secret check, so a config error keeps precedence.
    const { email, otpCode } = parseRequestBody(verifyOtpBody, body, verifyOtpBodyError);

    // basicModels values form a union of heterogeneous Model types,
    // so indexing widens method overloads into an incompatible union.
    // Narrow to a single Model type for these raw deletes (no db helper
    // deletes by an arbitrary filter / many documents).
    const verificationTokens =
        basicModels["verificationTokens"] as Model<VerificationTokenRecord>;

    // Wire up dependencies for the pure verification function
    const deps: VerifyOtpDeps = {
        hashOtpCode: (emailAddr, code) => hashOtpCode(emailAddr, code, secret),
        findVerificationToken: async (emailAddr: string) => {
            const docs = await getDataFromDb<VerificationTokenRecord>({
                category: "verificationTokens",
                data: { identifier: emailAddr },
                models: basicModels,
                sort: { createdAt: -1 },
                limit: 1,
            });
            return docs[0] ?? null;
        },
        deleteToken: async (id: string) => {
            await verificationTokens.deleteOne({ _id: id });
        },
        deleteTokensForIdentifier: async (emailAddr: string) => {
            await verificationTokens.deleteMany({ identifier: emailAddr });
        },
        consumeOtpAttempt: async (id: string, max: number) => {
            const updated = await incrementItemFieldInDb({
                category: "verificationTokens",
                // null also matches docs created without the field
                filter: {
                    _id: String(id),
                    $or: [{ failedOtpAttempts: { $lt: max } }, { failedOtpAttempts: null }],
                },
                field: "failedOtpAttempts",
                models: basicModels,
            });
            return updated ? (updated.failedOtpAttempts as number) : null;
        },
        findOrCreateUser: async (emailAddr: string) =>
            findOrCreateUserByEmail(
                emailAddr,
                { accountType: "email", name: emailAddr.split("@")[0], image: "" },
                userAccountDeps,
            ),
        encodeSession: async (payload: OtpSessionPayload) => {
            return encodeJwt({
                token: payload,
                secret,
                salt: cookieName,
                maxAge: sessionMaxAge,
            });
        },
    };

    const result = await verifyOtpCode(email, otpCode, deps);

    if (!result.ok) {
        const failure = result as Extract<VerifyOtpResult, { ok: false }>;
        throw new UserFacingError({ key: failure.key, args: failure.args, statusCode: failure.statusCode });
    }

    // Build response with session cookie.
    // Max-Age matches the NextAuth session.maxAge (AUTH_SESSION_MAX_AGE_SECONDS,
    // default 7 days) so the cookie persists across PWA restarts.
    // This handler returns a NextResponse directly — apiHandler passes it
    // through unchanged so Set-Cookie and other headers survive the chain.
    // See: packages/next-server/src/api/handlers/handler.ts (instanceof Response branch).
    // Also see: packages/next-server/src/middleware/builtin/requestId.ts for the
    // documented precedent of handlers returning a Response directly.
    const isSecure = cookieName.startsWith("__Secure-");
    const cookieParts = [
        `${cookieName}=${result.sessionToken}`,
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        `Max-Age=${sessionMaxAge}`,
    ];
    if (isSecure) {
        cookieParts.push("Secure");
    }

    const response = NextResponse.json({ ok: true });
    response.headers.set("Set-Cookie", cookieParts.join("; "));

    return response;
}

export const POST = customApiHandler(
    { POST: handleVerifyOtp },
    {
        rateLimit: durableIpRateLimit("auth-verify-otp", 5, {
            noIpLimit: noIpSiteWideLimit("RATE_LIMIT_NO_IP_VERIFY_OTP", 30),
        }),
    },
);
