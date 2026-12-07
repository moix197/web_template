import { describe, it, expect, vi } from "vitest";
import {
    authorizeMagicLink,
    generateMagicLinkToken,
    hashMagicLinkToken,
    constantTimeEqual,
    MAGIC_LINK_TTL_MS,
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
            createdAt: NOW - MAGIC_LINK_TTL_MS - 1,
        });
        expect(await authorizeMagicLink({ email: EMAIL, token }, model, NOW)).toBeNull();
        expect(model.deleteOne).toHaveBeenCalled();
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
