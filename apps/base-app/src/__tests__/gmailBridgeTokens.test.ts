/**
 * Gmail tokens parked on a PWA bridge are encrypted at rest (AES-256-GCM),
 * bound to the tenant AND the bridge: a tampered blob, another tenant or
 * another bridge of the same tenant never decrypts. Revoked, never-claimed
 * tokens are revoked at Google best effort (never throws, never logs tokens).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { encryptCredentials } from "@moix197/helpers";
import {
    decryptGmailBridgeTokens,
    encryptGmailBridgeTokens,
    revokeParkedGmailTokens,
} from "../lib/gmailBridgeTokens";

const TOKENS = { accessToken: "access-token-value", refreshToken: "refresh-token-value", tokenExpiry: 1_700_000_000_000 };
const TENANT_ID = "64b000000000000000000001";
const LOGIN_SESSION_ID = "0b8f8a3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const OTHER_SESSION_ID = "1c9f8a3e-1c2d-4e5f-8a9b-0c1d2e3f4a5c";
const BINDING = { tenantId: TENANT_ID, loginSessionId: LOGIN_SESSION_ID };

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("PAYMENT_ENCRYPTION_KEY", "test-master-key");
    vi.stubEnv("PAYMENT_ENCRYPTION_SALT", "test-salt");
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

function parkedBridge(overrides: Record<string, unknown> = {}) {
    return {
        provider: "gmail",
        loginSessionId: LOGIN_SESSION_ID,
        gmailTenantId: TENANT_ID,
        gmailEmail: "owner@example.com",
        gmailCredentials: encryptGmailBridgeTokens(TOKENS, BINDING),
        ...overrides,
    };
}

describe("gmailBridgeTokens encryption", () => {
    it("round-trips and never stores the tokens in clear", () => {
        const encrypted = encryptGmailBridgeTokens(TOKENS, BINDING);
        expect(encrypted).not.toContain("access-token-value");
        expect(encrypted).not.toContain("refresh-token-value");
        expect(decryptGmailBridgeTokens(encrypted, BINDING)).toEqual(TOKENS);
    });

    it("does not decrypt under another bridge of the same tenant", () => {
        const encrypted = encryptGmailBridgeTokens(TOKENS, BINDING);
        expect(decryptGmailBridgeTokens(encrypted, { tenantId: TENANT_ID, loginSessionId: OTHER_SESSION_ID })).toBeNull();
    });

    it("returns null for another tenant, a tampered blob or nothing", () => {
        const encrypted = encryptGmailBridgeTokens(TOKENS, BINDING);
        const [iv, tag, data] = encrypted.split(":");
        const tampered = `${iv}:${tag}:${data!.slice(0, -2)}${data!.endsWith("00") ? "11" : "00"}`;

        expect(decryptGmailBridgeTokens(encrypted, { ...BINDING, tenantId: "64b000000000000000000009" })).toBeNull();
        expect(decryptGmailBridgeTokens(tampered, BINDING)).toBeNull();
        expect(decryptGmailBridgeTokens(undefined, BINDING)).toBeNull();
    });

    it("fails closed without encryption keys", () => {
        vi.stubEnv("PAYMENT_ENCRYPTION_KEY", "");
        expect(() => encryptGmailBridgeTokens(TOKENS, BINDING)).toThrow(/encryption keys/);
    });
});

describe("gmailBridgeTokens keys from APP_SECRET", () => {
    const V = "0123456789abcdef0123456789abcdef";

    it("parks and unparks with only APP_SECRET set (derived pair)", () => {
        vi.stubEnv("PAYMENT_ENCRYPTION_KEY", "");
        vi.stubEnv("PAYMENT_ENCRYPTION_SALT", "");
        vi.stubEnv("APP_SECRET", V);
        const encrypted = encryptGmailBridgeTokens(TOKENS, BINDING);
        expect(decryptGmailBridgeTokens(encrypted, BINDING)).toEqual(TOKENS);
    });

    it("tokens parked with explicit keys still unpark when APP_SECRET is added (explicit wins)", () => {
        const context = `${TENANT_ID}:${LOGIN_SESSION_ID}`;
        const parked = encryptCredentials(TOKENS, "test-master-key", "test-salt_pwa_bridge", context);
        vi.stubEnv("APP_SECRET", V);
        expect(decryptGmailBridgeTokens(parked, BINDING)).toEqual(TOKENS);
    });

    it.each([
        ["key only", "k", ""],
        ["salt only", "", "s"],
    ])("half-set pair (%s) throws even with APP_SECRET", (_case, key, salt) => {
        vi.stubEnv("PAYMENT_ENCRYPTION_KEY", key);
        vi.stubEnv("PAYMENT_ENCRYPTION_SALT", salt);
        vi.stubEnv("APP_SECRET", V);
        expect(() => encryptGmailBridgeTokens(TOKENS, BINDING)).toThrow(/Missing encryption keys/);
    });
});

describe("revokeParkedGmailTokens", () => {
    const notConnected = vi.fn(async () => false);

    it("revokes the parked grant at Google when no tenant has the mailbox connected", async () => {
        const revoke = vi.fn().mockResolvedValue(undefined);
        const isConnected = vi.fn(async () => false);
        await revokeParkedGmailTokens(parkedBridge(), revoke, isConnected);
        expect(isConnected).toHaveBeenCalledWith("owner@example.com");
        expect(revoke).toHaveBeenCalledWith("access-token-value");
    });

    it("skips the Google revoke when the mailbox is connected in any tenant (keeps the live grant)", async () => {
        const revoke = vi.fn().mockResolvedValue(undefined);
        await revokeParkedGmailTokens(parkedBridge(), revoke, vi.fn(async () => true));
        expect(revoke).not.toHaveBeenCalled();
    });

    it("skips the revoke (never throws) when the connected-mailbox lookup fails or the mailbox is unknown", async () => {
        const revoke = vi.fn().mockResolvedValue(undefined);
        await expect(
            revokeParkedGmailTokens(parkedBridge(), revoke, vi.fn().mockRejectedValue(new Error("db down"))),
        ).resolves.toBeUndefined();
        await revokeParkedGmailTokens(parkedBridge({ gmailEmail: undefined }), revoke, notConnected);
        expect(revoke).not.toHaveBeenCalled();
    });

    it("never throws and never logs token material when Google fails", async () => {
        const revoke = vi.fn().mockRejectedValue(new TypeError("access-token-value refused"));

        await expect(revokeParkedGmailTokens(parkedBridge(), revoke, notConnected)).resolves.toBeUndefined();
        const logged = JSON.stringify(consoleError.mock.calls);
        expect(logged).not.toContain("access-token-value");
        expect(logged).not.toContain("refresh-token-value");
    });

    it("does nothing for google bridges, bridges without parked tokens or a lost race", async () => {
        const revoke = vi.fn();
        await revokeParkedGmailTokens(parkedBridge({ provider: "google" }), revoke, notConnected);
        await revokeParkedGmailTokens(parkedBridge({ gmailCredentials: "" }), revoke, notConnected);
        await revokeParkedGmailTokens(null, revoke, notConnected);
        expect(revoke).not.toHaveBeenCalled();
    });
});
