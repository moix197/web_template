import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-ui";
import { sendVerificationEmail } from "@moix197/mailer";
import { basicModels } from "@/data/models/models";
import { connectToDatabase, addItemToDb } from "@moix197/db/server";
import {
    generateMagicLinkToken,
    hashMagicLinkToken,
} from "@moix197/auth/src/server/magicLinkToken";
import { checkMagicLinkRateLimit } from "@/lib/magicLinkRateLimit";

const MAX_EMAIL_LENGTH = 320;

async function sendMagicLink(req: Request) {
    const body = await req.json();
    const { email, callbackUrl } = body;

    if (!email || typeof email !== "string") {
        throw new UserFacingError("Email is required");
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (email.length > MAX_EMAIL_LENGTH || !emailRegex.test(email)) {
        throw new UserFacingError("Invalid email format");
    }

    const successResponse = {
        message: "Magic link sent to your email",
        value: { email },
    };

    // Limited requests get the normal response (no enumeration of limits) but
    // send nothing and leave the inbox's pending links untouched.
    const limitedBy = await checkMagicLinkRateLimit(req, email);
    if (limitedBy) {
        console.warn(`[send-magic-link] Rate limited by ${limitedBy}`);
        return successResponse;
    }

    // Only the hash is stored; the raw token travels in the email link.
    const token = generateMagicLinkToken();
    const tokenHash = await hashMagicLinkToken(token);

    // Ensure database connection before creating token
    await connectToDatabase();

    // A new link invalidates any previously issued ones for this email.
    await basicModels["verificationTokens"].deleteMany({ identifier: email });

    await addItemToDb({
        category: "verificationTokens",
        data: {
            identifier: email,
            token: tokenHash,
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

    return successResponse;
}

export const POST = apiHandler({ POST: sendMagicLink });
