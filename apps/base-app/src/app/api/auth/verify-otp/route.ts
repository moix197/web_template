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
 *   - Deletes the verificationTokens doc (single-use).
 *   - Returns { ok: true }.
 *
 * On invalid OTP:
 *   - Increments `failedOtpAttempts` on the doc.
 *   - After 5 failed attempts, deletes the doc entirely to prevent
 *     further guessing even after the rate-limit window resets.
 *   - Returns { err: true, message: "..." }.
 *
 * Rate limit: 5 req / 60 s by IP (sliding window), plus 5-attempt
 * hard limit on the OTP doc itself.
 *
 * This endpoint does NOT use `customApiHandler` because it needs to
 * set a `Set-Cookie` response header directly. `apiHandler` wraps
 * results in a new `NextResponse.json()`, which would lose custom
 * headers. Same pattern as `pwa-bridge/complete/route.ts`.
 */
import { basicModels } from "@/data/models/models";
import { connectToDatabase, findOrCreateDocument } from "@moix197/db/server";
import { verifyOtpCode, type VerifyOtpDeps } from "@/lib/verifyOtp";
import { rateLimit } from "@moix197/rate-limit/server";
import { encode as encodeJwt } from "next-auth/jwt";
import { NextResponse } from "next/server";

/**
 * Determine the correct session cookie name for the current environment.
 * Production (HTTPS): `__Secure-authjs.session-token`
 * Dev (HTTP): `authjs.session-token`
 */
function getSessionCookieName(): string {
    const isSecure =
        process.env.NEXTAUTH_URL?.startsWith("https") ||
        process.env.AUTH_URL?.startsWith("https") ||
        process.env.NODE_ENV === "production";
    return isSecure
        ? "__Secure-authjs.session-token"
        : "authjs.session-token";
}

export async function POST(req: Request) {
    // Rate limited by IP only (not composite IP+email) — the 5-attempt
    // doc-level guard is the primary brute-force wall.
    try {
        await rateLimit(req, {
            strategy: "sliding-window",
            limit: 5,
            windowMs: 60_000,
            keyBy: ["ip"],
        });
    } catch {
        return NextResponse.json(
            { err: true, message: "Too many requests. Please try again later." },
            { status: 429 },
        );
    }

    try {
        const body = await req.json();
        const { email, otpCode } = body;

        await connectToDatabase();

        const cookieName = getSessionCookieName();
        const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;

        if (!secret) {
            console.error("[verify-otp] NEXTAUTH_SECRET is not set");
            return NextResponse.json(
                { err: true, message: "Server configuration error." },
                { status: 500 },
            );
        }

        // Wire up dependencies for the pure verification function
        const deps: VerifyOtpDeps = {
            findVerificationToken: async (emailAddr: string) => {
                const docs = await basicModels["verificationTokens"]
                    .find({ identifier: emailAddr })
                    .sort({ createdAt: -1 })
                    .limit(1)
                    .lean();
                return docs[0] ?? null;
            },
            deleteToken: async (id: string) => {
                await basicModels["verificationTokens"].deleteOne({ _id: id });
            },
            incrementFailedAttempts: async (id: string, newCount: number) => {
                await basicModels["verificationTokens"].updateOne(
                    { _id: id },
                    { $set: { failedOtpAttempts: newCount } },
                );
            },
            findOrCreateUser: async (emailAddr: string) => {
                return findOrCreateDocument(
                    basicModels["users"],
                    { account: emailAddr },
                    {
                        account: emailAddr,
                        accountType: "email",
                        name: emailAddr.split("@")[0],
                        image: "",
                    },
                );
            },
            encodeSession: async (payload: Record<string, any>) => {
                return encodeJwt({
                    token: payload,
                    secret,
                    salt: cookieName,
                });
            },
        };

        const result = await verifyOtpCode(email, otpCode, deps);

        if (!result.ok) {
            return NextResponse.json(
                { err: true, message: result.message },
                { status: result.status },
            );
        }

        // Build response with session cookie.
        // Max-Age matches NextAuth's default session.maxAge (30 days) so the
        // cookie persists across PWA restarts instead of being a session cookie.
        const SESSION_MAX_AGE = 30 * 24 * 60 * 60; // 2592000 seconds
        const isSecure = cookieName.startsWith("__Secure-");
        const cookieParts = [
            `${cookieName}=${result.sessionToken}`,
            "Path=/",
            "HttpOnly",
            "SameSite=Lax",
            `Max-Age=${SESSION_MAX_AGE}`,
        ];
        if (isSecure) {
            cookieParts.push("Secure");
        }

        const response = NextResponse.json({ ok: true });
        response.headers.set("Set-Cookie", cookieParts.join("; "));

        return response;
    } catch (error) {
        console.error("[verify-otp] Unexpected error:", error);
        return NextResponse.json(
            { err: true, message: "An unexpected error occurred." },
            { status: 500 },
        );
    }
}
