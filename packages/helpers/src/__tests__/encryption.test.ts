import { describe, it, expect } from "vitest";
import {
    encryptCredentials,
    decryptCredentials,
    generateInviteToken,
    hashToken,
    timingSafeEqual,
    isEncrypted,
} from "../utils";

const MASTER_KEY = "test-master-key-for-unit-tests";
const SALT = "test-salt";

describe("encryptCredentials / decryptCredentials", () => {
    it("round-trips: encrypt then decrypt returns original", () => {
        const creds = { apiKey: "sk_test_123", secret: "my-secret" };
        const encrypted = encryptCredentials(creds, MASTER_KEY, SALT);
        const decrypted = decryptCredentials(encrypted, MASTER_KEY, SALT);
        expect(decrypted).toEqual(creds);
    });

    it("produces different ciphertexts for different tenantIds", () => {
        const creds = { key: "value" };
        const enc1 = encryptCredentials(creds, MASTER_KEY, SALT, "tenant-a");
        const enc2 = encryptCredentials(creds, MASTER_KEY, SALT, "tenant-b");
        expect(enc1).not.toBe(enc2);
    });

    it("decrypts correctly with matching tenantId", () => {
        const creds = { key: "value" };
        const encrypted = encryptCredentials(
            creds,
            MASTER_KEY,
            SALT,
            "tenant-x"
        );
        const decrypted = decryptCredentials(
            encrypted,
            MASTER_KEY,
            SALT,
            "tenant-x"
        );
        expect(decrypted).toEqual(creds);
    });

    it("returns {} when decrypting with wrong masterKey", () => {
        const creds = { key: "value" };
        const encrypted = encryptCredentials(creds, MASTER_KEY, SALT);
        const decrypted = decryptCredentials(encrypted, "wrong-key", SALT);
        expect(decrypted).toEqual({});
    });

    it("returns {} when decrypting with wrong tenantId", () => {
        const creds = { key: "value" };
        const encrypted = encryptCredentials(
            creds,
            MASTER_KEY,
            SALT,
            "tenant-a"
        );
        const decrypted = decryptCredentials(
            encrypted,
            MASTER_KEY,
            SALT,
            "tenant-b"
        );
        expect(decrypted).toEqual({});
    });

    it("returns empty string for empty credentials", () => {
        expect(encryptCredentials({}, MASTER_KEY, SALT)).toBe("");
    });

    it("returns {} for empty encrypted string", () => {
        expect(decryptCredentials("", MASTER_KEY, SALT)).toEqual({});
    });

    it("returns {} for invalid encrypted format", () => {
        expect(decryptCredentials("not-valid", MASTER_KEY, SALT)).toEqual({});
    });
});

describe("isEncrypted", () => {
    it("detects encrypted format (3 colon-separated parts)", () => {
        const creds = { key: "value" };
        const encrypted = encryptCredentials(creds, MASTER_KEY, SALT);
        expect(isEncrypted(encrypted)).toBe(true);
    });

    it("returns false for non-encrypted strings", () => {
        expect(isEncrypted("plain-text")).toBe(false);
        expect(isEncrypted("one:two")).toBe(false);
    });

    it("returns false for non-string values", () => {
        expect(isEncrypted(123)).toBe(false);
        expect(isEncrypted(null)).toBe(false);
        expect(isEncrypted(undefined)).toBe(false);
    });
});

describe("generateInviteToken", () => {
    it("returns token and tokenHash as strings", () => {
        const result = generateInviteToken();
        expect(typeof result.token).toBe("string");
        expect(typeof result.tokenHash).toBe("string");
    });

    it("produces a 64 hex char token", () => {
        const { token } = generateInviteToken();
        expect(token).toMatch(/^[0-9a-f]{64}$/);
    });

    it("produces a 64 hex char tokenHash", () => {
        const { tokenHash } = generateInviteToken();
        expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it("generates unique tokens on each call", () => {
        const a = generateInviteToken();
        const b = generateInviteToken();
        expect(a.token).not.toBe(b.token);
    });

    it("tokenHash matches hashing the token", () => {
        const { token, tokenHash } = generateInviteToken();
        expect(hashToken(token)).toBe(tokenHash);
    });
});

describe("hashToken", () => {
    it("is deterministic", () => {
        const hash1 = hashToken("test-token");
        const hash2 = hashToken("test-token");
        expect(hash1).toBe(hash2);
    });

    it("returns 64 hex char SHA-256 hash", () => {
        expect(hashToken("anything")).toMatch(/^[0-9a-f]{64}$/);
    });

    it("produces different hashes for different inputs", () => {
        expect(hashToken("a")).not.toBe(hashToken("b"));
    });
});

describe("timingSafeEqual", () => {
    it("returns true for equal strings", () => {
        expect(timingSafeEqual("hello", "hello")).toBe(true);
    });

    it("returns false for different strings of same length", () => {
        expect(timingSafeEqual("hello", "world")).toBe(false);
    });

    it("returns false for different lengths", () => {
        expect(timingSafeEqual("short", "longer-string")).toBe(false);
    });

    it("returns true for empty strings", () => {
        expect(timingSafeEqual("", "")).toBe(true);
    });
});
