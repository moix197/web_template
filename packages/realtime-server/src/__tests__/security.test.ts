import { describe, expect, it } from "vitest";
import {
    BROADCAST_EVENTS,
    disconnectRoomFor,
    isBroadcastAuthorized,
    isObjectIdString,
    isOriginAllowed,
    parseBroadcastRequest,
    parseDisconnectRequest,
    requireWsSecret,
    resolveAllowedOrigins,
    safeEqual,
} from "../security";

const SECRET = "a".repeat(32);
const TENANT_ID = "64b7f0c2a1b2c3d4e5f60718";
const USER_TENANT_ID = "64b7f0c2a1b2c3d4e5f60719";

function makeBroadcastBody(overrides: Record<string, unknown> = {}) {
    return {
        tenantId: TENANT_ID,
        event: "category:itemChanged",
        payload: { category: "tasks", id: "x", changeType: "updated" },
        ...overrides,
    };
}

describe("requireWsSecret", () => {
    it("returns the trimmed secret when long enough", () => {
        expect(requireWsSecret(`  ${SECRET}  `)).toBe(SECRET);
    });

    it.each([undefined, "", "   ", "a".repeat(31)])("throws for missing/short secret %j", (raw) => {
        expect(() => requireWsSecret(raw)).toThrow(/WS_SECRET/);
    });
});

describe("isBroadcastAuthorized", () => {
    it("accepts the exact secret", () => {
        expect(isBroadcastAuthorized(SECRET, SECRET)).toBe(true);
    });

    // Regression: the old check `secret !== WS_SECRET` passed when both were empty
    it("rejects when header and secret are both empty", () => {
        expect(isBroadcastAuthorized("", "")).toBe(false);
        expect(isBroadcastAuthorized(undefined, "")).toBe(false);
    });

    it("rejects a missing or wrong header", () => {
        expect(isBroadcastAuthorized(undefined, SECRET)).toBe(false);
        expect(isBroadcastAuthorized("b".repeat(32), SECRET)).toBe(false);
        expect(isBroadcastAuthorized(SECRET.slice(1), SECRET)).toBe(false);
    });
});

describe("safeEqual", () => {
    it("compares strings of different lengths without throwing", () => {
        expect(safeEqual("abc", "abcd")).toBe(false);
        expect(safeEqual("abc", "abc")).toBe(true);
    });
});

describe("isObjectIdString", () => {
    it("accepts 24-hex strings only", () => {
        expect(isObjectIdString(TENANT_ID)).toBe(true);
        expect(isObjectIdString("tenant:abc")).toBe(false);
        expect(isObjectIdString({ $ne: null })).toBe(false);
        expect(isObjectIdString(undefined)).toBe(false);
    });
});

describe("parseBroadcastRequest", () => {
    it("accepts a valid tenant-wide body", () => {
        expect(parseBroadcastRequest(makeBroadcastBody())).toEqual(
            expect.objectContaining({ tenantId: TENANT_ID, event: "category:itemChanged" })
        );
    });

    it("accepts every allowlisted event", () => {
        for (const event of BROADCAST_EVENTS) {
            expect(parseBroadcastRequest(makeBroadcastBody({ event }))).not.toBeNull();
        }
    });

    it("normalises null targets to undefined", () => {
        const parsed = parseBroadcastRequest(
            makeBroadcastBody({ targetUserTenantId: null, targetUserTenantIds: null, excludeSocketId: null })
        );
        expect(parsed).toEqual(
            expect.objectContaining({ targetUserTenantId: undefined, targetUserTenantIds: undefined, excludeSocketId: undefined })
        );
    });

    it("accepts valid user targets", () => {
        const parsed = parseBroadcastRequest(
            makeBroadcastBody({ targetUserTenantId: USER_TENANT_ID, targetUserTenantIds: [USER_TENANT_ID] })
        );
        expect(parsed?.targetUserTenantIds).toEqual([USER_TENANT_ID]);
    });

    it.each([
        ["non-object body", null],
        ["array body", []],
        ["unknown event", makeBroadcastBody({ event: "disconnect" })],
        ["missing payload", makeBroadcastBody({ payload: undefined })],
        ["string payload", makeBroadcastBody({ payload: "hi" })],
        ["invalid tenantId", makeBroadcastBody({ tenantId: "x" })],
        ["invalid targetUserTenantId", makeBroadcastBody({ targetUserTenantId: "tenant:1" })],
        ["targetUserTenantIds not array", makeBroadcastBody({ targetUserTenantIds: USER_TENANT_ID })],
        ["invalid id in targetUserTenantIds", makeBroadcastBody({ targetUserTenantIds: [USER_TENANT_ID, "x"] })],
        ["non-string excludeSocketId", makeBroadcastBody({ excludeSocketId: 1 })],
    ])("rejects %s", (_label, body) => {
        expect(parseBroadcastRequest(body)).toBeNull();
    });
});

describe("resolveAllowedOrigins", () => {
    it("prefers REALTIME_ALLOWED_ORIGINS and normalises to origins", () => {
        expect(
            resolveAllowedOrigins({
                REALTIME_ALLOWED_ORIGINS: "https://app.example.com/, https://admin.example.com/path",
                NEXTAUTH_URL: "https://other.example.com",
                NODE_ENV: "production",
            })
        ).toEqual(["https://app.example.com", "https://admin.example.com"]);
    });

    it("falls back to NEXTAUTH_URL", () => {
        expect(resolveAllowedOrigins({ NEXTAUTH_URL: "https://app.example.com/", NODE_ENV: "production" })).toEqual([
            "https://app.example.com",
        ]);
    });

    it("throws in production when nothing is configured", () => {
        expect(() => resolveAllowedOrigins({ NODE_ENV: "production" })).toThrow(/REALTIME_ALLOWED_ORIGINS/);
        expect(() => resolveAllowedOrigins({ NODE_ENV: "staging", REALTIME_ALLOWED_ORIGINS: "not a url" })).toThrow();
    });

    it("allows any origin in development when nothing is configured", () => {
        expect(resolveAllowedOrigins({ NODE_ENV: "development" })).toBeNull();
        expect(resolveAllowedOrigins({})).toBeNull();
    });
});

describe("isOriginAllowed", () => {
    const allowed = ["https://app.example.com"];

    it("allows listed origins and requests without Origin", () => {
        expect(isOriginAllowed("https://app.example.com", allowed)).toBe(true);
        expect(isOriginAllowed(undefined, allowed)).toBe(true);
    });

    it("rejects unlisted origins", () => {
        expect(isOriginAllowed("https://evil.example.com", allowed)).toBe(false);
    });

    it("allows anything when the allowlist is null (dev)", () => {
        expect(isOriginAllowed("https://evil.example.com", null)).toBe(true);
    });
});

describe("parseDisconnectRequest", () => {
    const USER_ID = "64b7f0c2a1b2c3d4e5f6071a";

    it("accepts a single userId, userTenantId or tenantId target", () => {
        expect(parseDisconnectRequest({ userId: USER_ID })).toEqual({ userId: USER_ID });
        expect(parseDisconnectRequest({ userTenantId: USER_TENANT_ID })).toEqual({
            userTenantId: USER_TENANT_ID,
        });
        expect(parseDisconnectRequest({ tenantId: TENANT_ID })).toEqual({ tenantId: TENANT_ID });
    });

    it.each([
        null,
        [],
        {},
        { userId: "not-an-id" },
        { userTenantId: { $ne: null } },
        { userId: USER_ID, userTenantId: USER_TENANT_ID },
        { userTenantId: USER_TENANT_ID, tenantId: TENANT_ID },
        { tenantId: "not-an-id" },
        { tenantId: [TENANT_ID] },
    ])("rejects malformed or ambiguous body %j", (body) => {
        expect(parseDisconnectRequest(body)).toBeNull();
    });

    it("maps a ban to the user room and a membership change to the membership room", () => {
        expect(disconnectRoomFor({ userId: USER_ID })).toBe(`uid:${USER_ID}`);
        expect(disconnectRoomFor({ userTenantId: USER_TENANT_ID })).toBe(`user:${USER_TENANT_ID}`);
    });

    it("maps a tenant deletion to the tenant room", () => {
        expect(disconnectRoomFor({ tenantId: TENANT_ID })).toBe(`tenant:${TENANT_ID}`);
    });
});
