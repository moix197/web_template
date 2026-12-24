/** The token of the unsubscribe link: only for this purpose, this person and a limited time. */
import { createCipheriv, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deriveAppSecret, getUnsubscribeLinkKey } from "@moix197/helpers/src/server/appSecrets";
import {
    buildUnsubscribeLinks,
    createUnsubscribeToken,
    readUnsubscribeToken,
    UNSUBSCRIBE_LINK_DAYS,
} from "@/lib/dailySummaryUnsubscribe";

const SECRET = "0123456789abcdef0123456789abcdef";
const ANA = "64b0000000000000000000a1";
const BEA = "64b0000000000000000000b2";
const NOW = new Date("2026-12-24T09:00:00Z");
const DAY = 24 * 60 * 60_000;
const after = (ms: number) => new Date(NOW.getTime() + ms);

/** A token as ours would be, except for its key or its purpose. */
function forge(keyHex: string, purpose: string): string {
    const content = Buffer.alloc(16);
    content.write(ANA, "hex");
    content.writeUInt32BE(NOW.getTime() / 1000 + 3600, 12);
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), nonce).setAAD(Buffer.from(purpose));
    return Buffer.concat([nonce, cipher.update(content), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

beforeEach(() => {
    vi.stubEnv("APP_SECRET", SECRET);
    vi.stubEnv("AUTH_SECRET", undefined);
    vi.stubEnv("NEXTAUTH_SECRET", undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("unsubscribe token", () => {
    it("names the person it was made for, and nobody else", () => {
        expect(readUnsubscribeToken(createUnsubscribeToken(ANA, NOW), NOW)).toBe(ANA);
        expect(readUnsubscribeToken(createUnsubscribeToken(BEA, NOW), NOW)).toBe(BEA);
    });

    it("shows nothing about the person, and two for the same person differ", () => {
        const token = createUnsubscribeToken(ANA, NOW);
        expect(token).not.toBe(createUnsubscribeToken(ANA, NOW));
        expect(token).not.toContain(ANA);
        expect(Buffer.from(token, "base64url").toString("hex")).not.toContain(ANA);
    });

    it("is refused when any single character is changed", () => {
        const token = createUnsubscribeToken(ANA, NOW);
        for (let i = 0; i < token.length; i++) {
            const changed = `${token.slice(0, i)}${token[i] === "A" ? "B" : "A"}${token.slice(i + 1)}`;
            expect(readUnsubscribeToken(changed, NOW), `character ${i}`).toBeUndefined();
        }
    });

    it("can't be put together from the tokens of two people", () => {
        const [ana, bea] = [createUnsubscribeToken(ANA, NOW), createUnsubscribeToken(BEA, NOW)];
        for (const cut of [16, 32, 38]) expect(readUnsubscribeToken(ana.slice(0, cut) + bea.slice(cut), NOW)).toBeUndefined();
    });

    it("works for 90 days", () => {
        const token = createUnsubscribeToken(ANA, NOW);
        expect(UNSUBSCRIBE_LINK_DAYS).toBe(90);
        expect(readUnsubscribeToken(token, after(90 * DAY - 1000))).toBe(ANA);
        expect(readUnsubscribeToken(token, after(90 * DAY))).toBeUndefined();
    });

    it("is refused when made for another purpose, or with another key", () => {
        const key = getUnsubscribeLinkKey() ?? "";
        expect(readUnsubscribeToken(forge(key, "daily-summary-unsubscribe:v1"), NOW)).toBe(ANA);
        expect(readUnsubscribeToken(forge(key, "something-else:v1"), NOW)).toBeUndefined();
        expect(readUnsubscribeToken(forge(deriveAppSecret(SECRET, "auth-session"), "daily-summary-unsubscribe:v1"), NOW)).toBeUndefined();
    });

    it("stops working when the secret changes", () => {
        const token = createUnsubscribeToken(ANA, NOW);
        vi.stubEnv("APP_SECRET", "another-secret-0123456789-abcdefgh");
        expect(readUnsubscribeToken(token, NOW)).toBeUndefined();
    });

    it.each([undefined, null, "", "x", 5, ["a"], ANA, `${"A".repeat(59)}=`, "A".repeat(5000)])("refuses %j", (value) => {
        expect(readUnsubscribeToken(value, NOW)).toBeUndefined();
    });

    it("is never made without a secret", () => {
        vi.stubEnv("APP_SECRET", undefined);
        expect(() => createUnsubscribeToken(ANA, NOW)).toThrow("no secret");
    });
});

it("both links carry a token that works", () => {
    const { page, oneClick } = buildUnsubscribeLinks("https://app.example.com", ANA);
    expect(page).toMatch(/^https:\/\/app\.example\.com\/unsubscribe\/daily-summary\?token=/);
    expect(oneClick).toMatch(/^https:\/\/app\.example\.com\/api\/unsubscribe\/daily-summary\?token=/);
    for (const link of [page, oneClick]) expect(readUnsubscribeToken(new URL(link).searchParams.get("token"))).toBe(ANA);
});
