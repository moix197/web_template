import { createHmac } from "node:crypto";

/**
 * What `verificationTokens.otpCode` stores: an HMAC of the 6-digit code, bound
 * to the (normalised) address. A plain hash would not help, 900,000 codes are
 * tried in no time; without the server secret a leaked collection says nothing.
 */
export function hashOtpCode(email: string, otpCode: string, secret: string): string {
    return createHmac("sha256", secret).update(`sign-in-code:${email}:${otpCode}`).digest("hex");
}
