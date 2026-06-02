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
import { basicModels } from "@/data/models/models";
import { connectToDatabase, addItemToDb } from "@moix197/db/server";
import crypto from "crypto";

async function sendMagicLink(req: Request) {
    const body = await req.json();
    const { email, callbackUrl } = body;

    if (!email || typeof email !== "string") {
        throw new UserFacingError({ key: "errors.emailRequired" });
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        throw new UserFacingError({ key: "errors.invalidEmailFormat" });
    }

    // Generate a random token
    const token = crypto.randomBytes(32).toString("hex");

    // Generate a 6-digit OTP code for PWA standalone mode
    const otpCode = crypto.randomInt(100000, 999999).toString();

    // Ensure database connection before creating token
    await connectToDatabase();

    // Delete any existing verification token for this email to prevent
    // OTP accumulation and ensure verify-otp always finds the latest code.
    await basicModels["verificationTokens"].deleteMany({
        identifier: email,
    });

    // Store token in database with OTP code
    await addItemToDb({
        category: "verificationTokens",
        data: {
            identifier: email,
            token: token,
            otpCode: otpCode,
            failedOtpAttempts: 0,
            createdAt: new Date(),
        },
        models: basicModels,
    });

    // Create magic link URL
    const baseUrl =
        process.env.NEXTAUTH_URL ||
        `http://localhost:${process.env.PORT || 3000}`;
    const magicLink = `${baseUrl}/auth/verify?email=${encodeURIComponent(
        email
    )}&token=${token}${callbackUrl ? `&callbackUrl=${encodeURIComponent(callbackUrl)}` : ""}`;

    // Send email with magic link and OTP code
    await sendVerificationEmail({
        to: email,
        magicLink: magicLink,
        otpCode: otpCode,
        appName: process.env.SYSTEM_TENANT_NAME || "Timioo",
    });

    return {
        message: serverT("success.magicLinkSent"),
        value: { email },
    };
}

export const POST = apiHandler(
    { POST: sendMagicLink },
    {
        rateLimit: {
            strategy: "sliding-window",
            limit: 5,
            windowMs: 60_000,
            keyBy: ["ip"],
        },
    },
);
