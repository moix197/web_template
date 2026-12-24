/**
 * The unsubscribe link of the daily summary email (server-only). It works
 * without signing in, so its token is all the proof there is: it can only turn
 * this one email off, for the person it was made for.
 *
 * Token: AES-256-GCM over user id and expiry. Whoever holds it can read nothing
 * from it, and any change makes it invalid. Its key serves only this purpose
 * (`getUnsubscribeLinkKey`), so neither a session nor any other link passes as one.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { getUnsubscribeLinkKey } from "@moix197/helpers/src/server/appSecrets";

/** How long the link in an email works. */
export const UNSUBSCRIBE_LINK_DAYS = 90;
export const UNSUBSCRIBE_PAGE_PATH = "/unsubscribe/daily-summary";
export const UNSUBSCRIBE_API_PATH = "/api/unsubscribe/daily-summary";

const ALGORITHM = "aes-256-gcm";
const PURPOSE = Buffer.from("daily-summary-unsubscribe:v1", "utf8");
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const USER_ID_BYTES = 12;
const EXPIRY_BYTES = 4;
const TOKEN_BYTES = NONCE_BYTES + USER_ID_BYTES + EXPIRY_BYTES + TAG_BYTES;
const TOKEN_SHAPE = new RegExp(`^[A-Za-z0-9_-]{${Math.ceil((TOKEN_BYTES * 4) / 3)}}$`);

function requireKey(): Buffer {
    const key = getUnsubscribeLinkKey();
    if (!key) throw new Error("no secret to make unsubscribe links with (APP_SECRET, AUTH_SECRET or NEXTAUTH_SECRET)");
    return Buffer.from(key, "hex");
}

export function createUnsubscribeToken(userId: string, now: Date = new Date()): string {
    const content = Buffer.alloc(USER_ID_BYTES + EXPIRY_BYTES);
    content.write(userId, "hex");
    content.writeUInt32BE(Math.floor(now.getTime() / 1000) + UNSUBSCRIBE_LINK_DAYS * 24 * 60 * 60, USER_ID_BYTES);
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, requireKey(), nonce, { authTagLength: TAG_BYTES }).setAAD(PURPOSE);
    return Buffer.concat([nonce, cipher.update(content), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

/** The user id a token was made for, or undefined when it is changed, foreign or expired. No database access. */
export function readUnsubscribeToken(token: unknown, now: Date = new Date()): string | undefined {
    if (typeof token !== "string" || !TOKEN_SHAPE.test(token)) return undefined;
    const bytes = Buffer.from(token, "base64url");
    // The last character has spare bits: only the spelling we made counts
    if (bytes.toString("base64url") !== token) return undefined;
    const key = requireKey();
    try {
        const decipher = createDecipheriv(ALGORITHM, key, bytes.subarray(0, NONCE_BYTES), { authTagLength: TAG_BYTES })
            .setAAD(PURPOSE)
            .setAuthTag(bytes.subarray(-TAG_BYTES));
        const content = Buffer.concat([decipher.update(bytes.subarray(NONCE_BYTES, -TAG_BYTES)), decipher.final()]);
        const expiresAt = content.readUInt32BE(USER_ID_BYTES) * 1000;
        return now.getTime() < expiresAt ? content.toString("hex", 0, USER_ID_BYTES) : undefined;
    } catch {
        return undefined;
    }
}

/** `page` for the person to open; `oneClick` for mail programs, which POST to it (RFC 8058). */
export function buildUnsubscribeLinks(siteUrl: string, userId: string): { page: string; oneClick: string } {
    const query = `?token=${createUnsubscribeToken(userId)}`;
    return { page: `${siteUrl}${UNSUBSCRIBE_PAGE_PATH}${query}`, oneClick: `${siteUrl}${UNSUBSCRIBE_API_PATH}${query}` };
}
