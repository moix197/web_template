import { describe, it, expect, vi } from "vitest";

vi.mock("next-auth/jwt", () => ({ getToken: vi.fn() }));

import { getToken } from "next-auth/jwt";
import { isPublicHttpError } from "@moix197/next-server";
import {
    SessionRejectedError,
    getVerifiedSessionUser,
    isBannedSystemRole,
    sessionUserFilter,
    verifySessionUser,
} from "../server/sessionUser";
import type { SessionUserRecord } from "../types";
import { makeItemLookup } from "./lookupMocks";

const USER = "64b7f0c2a1b2c3d4e5f60720";

function makeToken(overrides: Record<string, unknown> = {}) {
    return { id: USER, account: "member@example.com", role: "owner", ...overrides };
}

function makeLookup(user: SessionUserRecord | null) {
    return makeItemLookup(async () => user);
}

describe("sessionUserFilter", () => {
    it("keys on the token's ObjectId only", () => {
        expect(sessionUserFilter(makeToken())).toEqual({ _id: USER });
        expect(sessionUserFilter(makeToken({ id: { $ne: null } }))).toBeNull();
        expect(sessionUserFilter(makeToken({ id: undefined }))).toBeNull();
        expect(sessionUserFilter(null)).toBeNull();
    });
});

describe("verifySessionUser", () => {
    it("replaces the token role with the current DB role", async () => {
        const lookup = makeLookup({ _id: USER, role: "user" });
        const verified = await verifySessionUser({ token: makeToken(), models: {}, checkIfItemExistsOnDb: lookup });

        expect(verified).toEqual(expect.objectContaining({ id: USER, account: "member@example.com", role: "user" }));
        expect(lookup).toHaveBeenCalledWith(
            expect.objectContaining({ category: "users", data: { _id: USER }, skipNotFound: true }),
        );
    });

    it.each<[string, SessionUserRecord | null]>([
        ["banned", { _id: USER, role: "banned" }],
        ["deleted", null],
    ])("rejects a %s user", async (_label, user) => {
        await expect(
            verifySessionUser({ token: makeToken(), models: {}, checkIfItemExistsOnDb: makeLookup(user) }),
        ).rejects.toThrow(/logged in/);
    });

    // Regression: the client signs out only on 401 + code "session_invalid".
    it.each<[string, SessionUserRecord | null]>([
        ["banned", { _id: USER, role: "banned" }],
        ["deleted", null],
    ])("rejects a %s user with a 401 session_invalid error", async (_label, user) => {
        await expect(
            verifySessionUser({ token: makeToken(), models: {}, checkIfItemExistsOnDb: makeLookup(user) }),
        ).rejects.toMatchObject({
            expose: true,
            statusCode: 401,
            code: "session_invalid",
            translationKey: "errors.sessionInvalid",
        });
    });

    it("answers a DB outage without the session_invalid code (no mass sign-out)", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const lookup = makeItemLookup(async () => { throw new Error("db down"); });
        const error = await verifySessionUser({ token: makeToken(), models: {}, checkIfItemExistsOnDb: lookup }).catch(
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(Error);
        expect((error as { code?: string }).code).toBeUndefined();
        expect((error as { statusCode?: number }).statusCode).toBeUndefined();
    });

    it("fails closed when the lookup throws", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const lookup = makeItemLookup(async () => { throw new Error("db down"); });
        await expect(
            verifySessionUser({ token: makeToken(), models: {}, checkIfItemExistsOnDb: lookup }),
        ).rejects.toThrow(/logged in/);
    });

    it("fails closed without a lookup function", async () => {
        await expect(
            verifySessionUser({ token: makeToken(), models: {}, checkIfItemExistsOnDb: undefined }),
        ).rejects.toThrow(/misconfiguration/);
    });
});

describe("getVerifiedSessionUser", () => {
    it("rejects requests without a session cookie without querying", async () => {
        vi.mocked(getToken).mockResolvedValue(null);
        const lookup = makeLookup({ _id: USER, role: "owner" });

        await expect(
            getVerifiedSessionUser({ req: new Request("http://x"), secret: "s", models: {}, checkIfItemExistsOnDb: lookup }),
        ).rejects.toThrow(/logged in/);
        expect(lookup).not.toHaveBeenCalled();
    });
});

describe("isBannedSystemRole", () => {
    it("only matches the banned role", () => {
        expect(isBannedSystemRole("banned")).toBe(true);
        expect(isBannedSystemRole("user")).toBe(false);
        expect(isBannedSystemRole(undefined)).toBe(false);
    });
});

describe("SessionRejectedError", () => {
    // Regression: next-server only exposes branded errors; an unbranded rejection would turn into a 500 and skip sign-out.
    it("carries the next-server public HTTP error brand", () => {
        expect(isPublicHttpError(new SessionRejectedError())).toBe(true);
    });
});
