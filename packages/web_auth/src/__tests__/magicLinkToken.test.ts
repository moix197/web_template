import { describe, it, expect, vi } from "vitest";
import {
    authorizeMagicLink,
    generateMagicLinkToken,
    hashMagicLinkToken,
    constantTimeEqual,
    DEFAULT_MAGIC_LINK_TTL_MINUTES,
    resolveMagicLinkTtlMs,
} from "../server/magicLinkToken";

const EMAIL = "user@example.com";
const NOW = Date.UTC(2026, 0, 1);

async function makeTokenModel(overrides: { createdAt?: number; deletedCount?: number } = {}) {
    const token = generateMagicLinkToken();
    const record = {
        _id: "tok1",
        identifier: EMAIL,
        token: await hashMagicLinkToken(token),
        createdAt: new Date(overrides.createdAt ?? NOW - 1000),
    };
    const model = {
        find: vi.fn().mockResolvedValue([record]),
        deleteOne: vi
            .fn()
            .mockResolvedValue({ deletedCount: overrides.deletedCount ?? 1 }),
    };
    return { token, model };
}

describe("authorizeMagicLink", () => {
    it("accepts a valid token and consumes it", async () => {
        const { token, model } = await makeTokenModel();
        const user = await authorizeMagicLink({ email: EMAIL, token }, model, NOW);
        expect(user).toEqual({ id: EMAIL, email: EMAIL });
        expect(model.find).toHaveBeenCalledWith({ identifier: EMAIL });
        expect(model.deleteOne).toHaveBeenCalledWith({ _id: "tok1" });
    });

    // Regression: the raw-case email from the link was looked up while
    // send-magic-link / verify-otp use the normalised address.
    it("looks up and returns the normalised email", async () => {
        const { token, model } = await makeTokenModel();
        const user = await authorizeMagicLink({ email: `  ${EMAIL.toUpperCase()} `, token }, model, NOW);
        expect(model.find).toHaveBeenCalledWith({ identifier: EMAIL });
        expect(user).toEqual({ id: EMAIL, email: EMAIL });
    });

    it.each([
        ["operator object token", { email: EMAIL, token: { $ne: null } }],
        ["operator object email", { email: { $ne: null }, token: "a".repeat(64) }],
        ["array token", { email: EMAIL, token: ["a".repeat(64)] }],
        ["malformed token", { email: EMAIL, token: "not-hex" }],
        ["missing credentials", undefined],
    ])("rejects %s without querying the DB", async (_label, credentials) => {
        const { model } = await makeTokenModel();
        expect(await authorizeMagicLink(credentials, model, NOW)).toBeNull();
        expect(model.find).not.toHaveBeenCalled();
        expect(model.deleteOne).not.toHaveBeenCalled();
    });

    it("rejects a token whose hash doesn't match", async () => {
        const { model } = await makeTokenModel();
        const other = generateMagicLinkToken();
        expect(await authorizeMagicLink({ email: EMAIL, token: other }, model, NOW)).toBeNull();
        expect(model.deleteOne).not.toHaveBeenCalled();
    });

    it("does not accept the stored hash itself as a token", async () => {
        const { token, model } = await makeTokenModel();
        const storedHash = await hashMagicLinkToken(token);
        expect(await authorizeMagicLink({ email: EMAIL, token: storedHash }, model, NOW)).toBeNull();
    });

    it("rejects an expired token (and still deletes it)", async () => {
        const { token, model } = await makeTokenModel({
            createdAt: NOW - resolveMagicLinkTtlMs() - 1,
        });
        expect(await authorizeMagicLink({ email: EMAIL, token }, model, NOW)).toBeNull();
        expect(model.deleteOne).toHaveBeenCalled();
    });

    it("expires links after 30 minutes by default (not 24h)", async () => {
        const { token, model } = await makeTokenModel({
            createdAt: NOW - 31 * 60 * 1000,
        });
        expect(await authorizeMagicLink({ email: EMAIL, token }, model, NOW)).toBeNull();
    });

    it("honours an explicit TTL", async () => {
        const { token, model } = await makeTokenModel({
            createdAt: NOW - 31 * 60 * 1000,
        });
        const oneHour = 60 * 60 * 1000;
        expect(
            await authorizeMagicLink({ email: EMAIL, token }, model, NOW, oneHour),
        ).toEqual({ id: EMAIL, email: EMAIL });
    });
});

describe("resolveMagicLinkTtlMs", () => {
    it("defaults to 30 minutes and accepts positive integer minutes", () => {
        expect(DEFAULT_MAGIC_LINK_TTL_MINUTES).toBe(30);
        expect(resolveMagicLinkTtlMs(undefined)).toBe(30 * 60 * 1000);
        expect(resolveMagicLinkTtlMs("10")).toBe(10 * 60 * 1000);
        expect(resolveMagicLinkTtlMs("0")).toBe(30 * 60 * 1000);
        expect(resolveMagicLinkTtlMs("abc")).toBe(30 * 60 * 1000);
    });

    it("rejects a token already consumed by a concurrent request", async () => {
        const { token, model } = await makeTokenModel({ deletedCount: 0 });
        expect(await authorizeMagicLink({ email: EMAIL, token }, model, NOW)).toBeNull();
    });
});

describe("constantTimeEqual", () => {
    it("compares strings", () => {
        expect(constantTimeEqual("abc", "abc")).toBe(true);
        expect(constantTimeEqual("abc", "abd")).toBe(false);
        expect(constantTimeEqual("abc", "abcd")).toBe(false);
    });
});
