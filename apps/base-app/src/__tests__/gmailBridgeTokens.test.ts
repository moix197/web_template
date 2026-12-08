/**
 * Gmail tokens parked on a PWA bridge are encrypted at rest (AES-256-GCM,
 * tenant-bound) and a tampered / other-tenant blob never decrypts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { decryptGmailBridgeTokens, encryptGmailBridgeTokens } from "../lib/gmailBridgeTokens";

const TOKENS = { accessToken: "access-token-value", refreshToken: "refresh-token-value", tokenExpiry: 1_700_000_000_000 };
const TENANT_ID = "64b000000000000000000001";

beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("PAYMENT_ENCRYPTION_KEY", "test-master-key");
    vi.stubEnv("PAYMENT_ENCRYPTION_SALT", "test-salt");
});
afterEach(() => vi.unstubAllEnvs());

describe("gmailBridgeTokens", () => {
    it("round-trips and never stores the tokens in clear", () => {
        const encrypted = encryptGmailBridgeTokens(TOKENS, TENANT_ID);
        expect(encrypted).not.toContain("access-token-value");
        expect(encrypted).not.toContain("refresh-token-value");
        expect(decryptGmailBridgeTokens(encrypted, TENANT_ID)).toEqual(TOKENS);
    });

    it("returns null for another tenant, a tampered blob or nothing", () => {
        const encrypted = encryptGmailBridgeTokens(TOKENS, TENANT_ID);
        const [iv, tag, data] = encrypted.split(":");
        const tampered = `${iv}:${tag}:${data.slice(0, -2)}${data.endsWith("00") ? "11" : "00"}`;

        expect(decryptGmailBridgeTokens(encrypted, "64b000000000000000000009")).toBeNull();
        expect(decryptGmailBridgeTokens(tampered, TENANT_ID)).toBeNull();
        expect(decryptGmailBridgeTokens(undefined, TENANT_ID)).toBeNull();
    });

    it("fails closed without encryption keys", () => {
        vi.stubEnv("PAYMENT_ENCRYPTION_KEY", "");
        expect(() => encryptGmailBridgeTokens(TOKENS, TENANT_ID)).toThrow(/encryption keys/);
    });
});
