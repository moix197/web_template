// Auth not migrated to middleware (prophylactic — no inline
// requireUserWithRole call ever existed here). Magic-link is the auth
// bootstrap: the caller has no session yet, so requireUserWithRole cannot
// be applied. The exemption note exists so future readers don't try to add
// routeConfig.auth on the assumption that "every other route has it."
// See plans/API_MIDDLEWARE_FRAMEWORK.md Phase 8.
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError } from "@moix197/next-server";
import { sendVerificationEmail } from "@moix197/mailer";
import { brand } from "@moix197/product";
import { basicModels } from "@/data/models/models";
import { connectToDatabase, addItemToDb } from "@moix197/db/server";
import crypto from "crypto";
import { isSafeRelativePath, normalizeEmail } from "@moix197/helpers";
import {
    generateMagicLinkToken,
    hashMagicLinkToken,
    resolveMagicLinkTtlMs,
} from "@moix197/auth/src/server/magicLinkToken";
import { consumeMagicLinkEmailBudget } from "@/lib/magicLinkRateLimit";
import { durableIpRateLimit, noIpSiteWideLimit } from "@/lib/durableIpRateLimit";
import { hashOtpCode } from "@/lib/otpCodeHash";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
import { parseRequestBody } from "@/lib/parseRequestBody";
import { z } from "zod";

const MAX_EMAIL_LENGTH = 320;

// callbackUrl: any type is tolerated; isSafeRelativePath below drops non-strings.
const sendMagicLinkBody = z.object({
    email: z.string().min(1),
    callbackUrl: z.unknown().optional(),
});

async function sendMagicLink(req: Request) {
    // Any failing key (or a non-object body) answers errors.emailRequired, as before.
    const { email: rawEmail, callbackUrl } = parseRequestBody(
        sendMagicLinkBody,
        await req.json(),
        () => ({ key: "errors.emailRequired" }),
    );

    // One canonical form for the stored token, the mailed link, the OTP
    // lookup (verify-otp) and the limiter keys.
    const email = normalizeEmail(rawEmail);
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (email.length > MAX_EMAIL_LENGTH || !emailRegex.test(email)) {
        throw new UserFacingError({ key: "errors.invalidEmailFormat" });
    }

    const successResponse = {
        message: serverT("success.magicLinkSent"),
        value: { email },
    };

    // Over the per-email budget: answer normally (no enumeration of limits)
    // but send nothing.
    if (!(await consumeMagicLinkEmailBudget(req, email))) {
        console.warn("[send-magic-link] Rate limited by email");
        return successResponse;
    }

    // Same check as verify-otp, which needs this secret to compare the code.
    const secret = getSessionSecret();
    if (!secret) {
        console.error("[send-magic-link] no session secret (AUTH_SECRET/NEXTAUTH_SECRET/APP_SECRET)");
        throw new UserFacingError({ key: "errors.serverConfigError", statusCode: 500 });
    }

    // Only the hash is stored; the raw token travels in the email link, so a
    // leaked verificationTokens collection can't be replayed as login links.
    const token = generateMagicLinkToken();
    const tokenHash = await hashMagicLinkToken(token);

    // 6-digit OTP for PWA standalone mode (upper bound is exclusive: 100000-999999)
    const otpCode = crypto.randomInt(100000, 1000000).toString();

    // Ensure database connection before creating token
    await connectToDatabase();

    // Earlier tokens for this email are NOT deleted: a request from anyone
    // must not invalidate the link the owner already received. They expire
    // with their TTL; the per-email ceiling bounds how many are issued, and
    // verify-otp only checks the newest one's OTP.
    // Only hashes of the token and the code are stored.
    await addItemToDb({
        category: "verificationTokens",
        data: {
            identifier: email,
            token: tokenHash,
            otpCode: hashOtpCode(email, otpCode, secret),
            failedOtpAttempts: 0,
            createdAt: new Date(),
        },
        models: basicModels,
    });

    // Create magic link URL
    const baseUrl =
        process.env.NEXTAUTH_URL ||
        `http://localhost:${process.env.PORT || 3000}`;
    // Unsafe (absolute / protocol-relative) callbacks are dropped so the
    // emailed link can't be used as an open redirect; verify falls back to /dashboard.
    const safeCallbackUrl = isSafeRelativePath(callbackUrl) ? callbackUrl : "";
    const magicLink = `${baseUrl}/auth/verify?email=${encodeURIComponent(
        email
    )}&token=${token}${safeCallbackUrl ? `&callbackUrl=${encodeURIComponent(safeCallbackUrl)}` : ""}`;

    // Send email with magic link and OTP code
    await sendVerificationEmail({
        to: email,
        magicLink: magicLink,
        otpCode: otpCode,
        expiresInMinutes: resolveMagicLinkTtlMs() / 60_000,
        appName: process.env.SYSTEM_TENANT_NAME || brand.name,
    });

    return successResponse;
}

export const POST = apiHandler(
    { POST: sendMagicLink },
    {
        rateLimit: durableIpRateLimit("auth-send-magic-link", 5, {
            noIpLimit: noIpSiteWideLimit("RATE_LIMIT_NO_IP_SEND_MAGIC_LINK", 30),
        }),
    },
);
