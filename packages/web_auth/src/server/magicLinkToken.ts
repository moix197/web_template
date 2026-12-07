/**
 * Magic-link token helpers. Only the SHA-256 hash of a token is stored, so a
 * leaked verificationTokens collection can't be replayed as login links.
 * Uses Web Crypto (global in Node 18+) so this module is safe to bundle anywhere.
 */

import { normalizeEmail } from "@moix197/helpers/src/normalizeEmail";

export const DEFAULT_MAGIC_LINK_TTL_MINUTES = 30;

/** Link/OTP lifetime from `MAGIC_LINK_TTL_MINUTES` (positive integer), default 30 min. */
export function resolveMagicLinkTtlMs(
    raw: string | undefined = globalThis.process?.env?.MAGIC_LINK_TTL_MINUTES,
): number {
    const minutes = Number(raw);
    const valid = Number.isInteger(minutes) && minutes > 0;
    return (valid ? minutes : DEFAULT_MAGIC_LINK_TTL_MINUTES) * 60 * 1000;
}

const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const MAX_EMAIL_LENGTH = 320;

function toHex(buffer: ArrayBuffer): string {
    return Array.from(new Uint8Array(buffer), (b) =>
        b.toString(16).padStart(2, "0"),
    ).join("");
}

export function generateMagicLinkToken(): string {
    const bytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(bytes);
    return toHex(bytes.buffer);
}

export async function hashMagicLinkToken(token: string): Promise<string> {
    const digest = await globalThis.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(token),
    );
    return toHex(digest);
}

export function constantTimeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
        diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
}

function readStringCredentials(credentials: unknown) {
    const email = (credentials as any)?.email;
    const token = (credentials as any)?.token;
    // Reject objects/arrays: they'd become Mongo operators in the lookup filter.
    if (typeof email !== "string" || typeof token !== "string") return null;
    if (!email || email.length > MAX_EMAIL_LENGTH) return null;
    if (!TOKEN_PATTERN.test(token)) return null;
    // Same canonical form send-magic-link stores (and the account is keyed by)
    return { email: normalizeEmail(email), token };
}

/**
 * Verifies an email + token pair and consumes the token (single use).
 * Returns the NextAuth user object or null.
 */
export async function authorizeMagicLink(
    credentials: unknown,
    tokenModel: any,
    now: number = Date.now(),
    ttlMs: number = resolveMagicLinkTtlMs(),
): Promise<{ id: string; email: string } | null> {
    const parsed = readStringCredentials(credentials);
    if (!parsed) return null;

    const tokenHash = await hashMagicLinkToken(parsed.token);
    const records: any[] =
        (await tokenModel.find({ identifier: parsed.email })) ?? [];
    const match = records.find(
        (r) =>
            typeof r?.token === "string" &&
            constantTimeEqual(r.token, tokenHash),
    );
    if (!match) return null;

    // Delete first so a concurrent request can't reuse the same token.
    const deleted = await tokenModel.deleteOne({ _id: match._id });
    if (deleted?.deletedCount !== 1) return null;

    const createdAt = new Date(match.createdAt).getTime();
    if (!Number.isFinite(createdAt) || now - createdAt > ttlMs) {
        return null;
    }

    return { id: parsed.email, email: parsed.email };
}
