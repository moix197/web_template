import { describe, it, expect, vi, beforeEach } from "vitest";
import { readProperty } from "@moix197/helpers/src/propertyAccess";

const TENANT_ID = "64b000000000000000000001";
const INVITE_ID = "64b0000000000000000000aa";

const mocks = vi.hoisted(() => ({
    requireUserWithRole: vi.fn(),
    checkIfItemExistsOnDb: vi.fn(),
    findOneAndUpdateInDb: vi.fn(),
    addItemToDb: vi.fn(),
    /** The route's POST handler, captured from the customApiHandler mock. */
    handler: undefined as ((req: Request) => unknown) | undefined,
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: (req: Request) => unknown }) => {
        mocks.handler = handlers.POST;
        return handlers.POST;
    },
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@moix197/next-server", () => ({
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string; statusCode?: number }) {
            super(params.key);
        }
    },
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/web_auth", () => ({ requireUserWithRole: mocks.requireUserWithRole }));
vi.mock("@moix197/db/server", () => ({
    addItemToDb: mocks.addItemToDb,
    checkIfItemExistsOnDb: mocks.checkIfItemExistsOnDb,
    findOneAndUpdateInDb: mocks.findOneAndUpdateInDb,
}));
vi.mock("@moix197/validation", () => ({ checkDateIsAfterToday: () => true }));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));

import "../app/api/acceptinvite/route";

const accept = async (body: unknown): Promise<unknown> => {
    if (!mocks.handler) throw new Error("acceptinvite route did not register a POST handler");
    return mocks.handler(
        new Request("http://localhost/api/acceptinvite", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
        }),
    );
};

function makeInvite(overrides: Record<string, unknown> = {}) {
    return {
        _id: INVITE_ID,
        tenantId: { _id: TENANT_ID, name: "Acme", slug: "acme" },
        account: "member@example.com",
        role: "member",
        status: "pending",
        expiresAt: new Date(Date.now() + 60_000),
        ...overrides,
    };
}

/** checkIfItemExistsOnDb: invites lookup -> invite, userTenants lookup -> membership. */
function mockLookups(invite: unknown, membership: unknown = null) {
    mocks.checkIfItemExistsOnDb.mockImplementation(async ({ category }: { category: string }) =>
        category === "invites" ? invite : membership,
    );
}

describe("POST /api/acceptinvite", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.requireUserWithRole.mockResolvedValue({
            userToken: { id: "user-1", account: "member@example.com", name: "Member" },
        });
        mockLookups(makeInvite());
        mocks.findOneAndUpdateInDb.mockResolvedValue(makeInvite());
        mocks.addItemToDb.mockResolvedValue({ _id: "ut-1" });
    });

    it("claims the invite atomically, then creates the membership", async () => {
        const res = await accept({ token: "raw-token", tenantId: TENANT_ID });

        expect(mocks.findOneAndUpdateInDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invites",
                filter: { _id: INVITE_ID, tenantId: TENANT_ID, status: "pending" },
                update: { status: "accepted" },
            }),
        );
        expect(mocks.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "userTenants",
                data: expect.objectContaining({ userId: "user-1", status: "active" }),
            }),
        );
        expect(readProperty(res, "value")).toEqual({ tenantSlug: "acme", tenantId: TENANT_ID });
    });

    it.each([
        [{ token: { $ne: null }, tenantId: TENANT_ID }],
        [{ token: "raw-token", tenantId: { $ne: null } }],
        [{ token: "raw-token", tenantId: "not-an-id" }],
        [{ tenantId: TENANT_ID }],
    ])("rejects malformed input %j before auth or DB", async (body) => {
        await expect(accept(body)).rejects.toThrow("errors.invalidId");
        expect(mocks.requireUserWithRole).not.toHaveBeenCalled();
        expect(mocks.checkIfItemExistsOnDb).not.toHaveBeenCalled();
    });

    // Characterization (zod-validation Phase 8): every malformed body answers
    // 400 errors.invalidId before auth or any DB access, as before the schema.
    it.each([
        ["object token", { token: {}, tenantId: TENANT_ID }],
        ["empty token", { token: "", tenantId: TENANT_ID }],
        ["numeric token", { token: 5, tenantId: TENANT_ID }],
        ["malformed tenantId", { token: "t", tenantId: "zz" }],
        ["numeric tenantId", { token: "t", tenantId: 123 }],
        ["missing tenantId", { token: "t" }],
        ["empty object", {}],
        ["null body", null],
        ["string body", "token"],
        ["array body", [TENANT_ID]],
    ])("characterization: %s -> 400 errors.invalidId, no auth or DB", async (_label, body) => {
        const err = await accept(body).then(
            () => { throw new Error("expected a rejection"); },
            (e: unknown) => e,
        );
        expect(readProperty(err, "params")).toEqual({ key: "errors.invalidId", statusCode: 400 });
        expect(mocks.requireUserWithRole).not.toHaveBeenCalled();
        expect(mocks.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expect(mocks.findOneAndUpdateInDb).not.toHaveBeenCalled();
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
    });

    it("characterization: ignores extra body keys and uses the verified token and tenantId", async () => {
        await accept({ token: "raw-token", tenantId: TENANT_ID, role: "owner", account: "x@y.z" });

        // Not a member yet: the guard only identifies the user, so it gets no tenant.
        expect(mocks.requireUserWithRole).toHaveBeenCalledWith(
            expect.not.objectContaining({ data: expect.anything() }),
        );
        expect(mocks.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ role: "member" }) }),
        );
    });

    it("throws a clean not-found error when the invite is missing", async () => {
        mockLookups(null);
        await expect(accept({ token: "raw-token", tenantId: TENANT_ID })).rejects.toThrow(
            "errors.itemNotFound",
        );
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
    });

    it("refuses when the user is already a member", async () => {
        mockLookups(makeInvite(), { _id: "ut-existing" });
        await expect(accept({ token: "raw-token", tenantId: TENANT_ID })).rejects.toThrow(
            "errors.alreadyWorkspaceMember",
        );
        expect(mocks.findOneAndUpdateInDb).not.toHaveBeenCalled();
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
    });

    it("a concurrent second accept loses the claim and creates no membership", async () => {
        mocks.findOneAndUpdateInDb.mockResolvedValueOnce(null);
        await expect(accept({ token: "raw-token", tenantId: TENANT_ID })).rejects.toThrow(
            "errors.itemNotFound",
        );
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
    });

    it("releases the claim when the membership insert fails", async () => {
        mocks.addItemToDb.mockRejectedValueOnce(new Error("insert failed"));
        await expect(accept({ token: "raw-token", tenantId: TENANT_ID })).rejects.toThrow(
            "insert failed",
        );
        expect(mocks.findOneAndUpdateInDb).toHaveBeenLastCalledWith(
            expect.objectContaining({
                filter: { _id: INVITE_ID, tenantId: TENANT_ID, status: "accepted" },
                update: { status: "pending" },
            }),
        );
    });

    // A session issued before emails were normalised may carry the account
    // with its original case; invites are stored lowercase.
    it("looks the invite up by the normalised session account", async () => {
        mocks.requireUserWithRole.mockResolvedValueOnce({
            userToken: { id: "user-1", account: " Member@Example.com", name: "Member" },
        });

        await accept({ token: "raw-token", tenantId: TENANT_ID });

        expect(mocks.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invites",
                data: expect.objectContaining({ account: "member@example.com" }),
            }),
        );
    });
});
