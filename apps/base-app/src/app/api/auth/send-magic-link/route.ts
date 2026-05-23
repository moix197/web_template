// Auth not migrated to middleware (prophylactic — no inline
// requireUserWithRole call ever existed here). Magic-link is the auth
// bootstrap: the caller has no session yet, so requireUserWithRole cannot
// be applied. The exemption note exists so future readers don't try to add
// routeConfig.auth on the assumption that "every other route has it."
// See plans/API_MIDDLEWARE_FRAMEWORK.md Phase 8.
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-server";
import { sendVerificationEmail } from "@moix197/mailer";
import { basicModels } from "@/data/models/models";
import { connectToDatabase, addItemToDb } from "@moix197/db/server";
import crypto from "crypto";

async function sendMagicLink(req: Request) {
    const body = await req.json();
    const { email, callbackUrl } = body;

    if (!email || typeof email !== "string") {
        throw new UserFacingError("Email is required");
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        throw new UserFacingError("Invalid email format");
    }

    // Generate a random token
    const token = crypto.randomBytes(32).toString("hex");

    // Ensure database connection before creating token
    await connectToDatabase();

    // Store token in database
    await addItemToDb({
        category: "verificationTokens",
        data: {
            identifier: email,
            token: token,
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

    // Send email
    await sendVerificationEmail({
        to: email,
        magicLink: magicLink,
        appName: process.env.SYSTEM_TENANT_NAME || "Timioo",
    });

    return {
        message: "Magic link sent to your email",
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
