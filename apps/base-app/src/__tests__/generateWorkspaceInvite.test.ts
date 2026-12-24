import { describe, it, expect, vi, beforeEach } from "vitest";
import type { RouteConfig } from "@moix197/next-server";

const TENANT_ID = "64b000000000000000000001";

const mocks = vi.hoisted(() => ({
    ctx: {} as Record<string, unknown>,
    routeConfig: undefined as RouteConfig | undefined,
    /** The route's POST handler, captured from the customApiHandler mock. */
    handler: undefined as (() => unknown) | undefined,
    addItemToDb: vi.fn(),
    getDataFromDb: vi.fn(),
    findOneAndUpdateInDb: vi.fn(),
    sendWorkspaceInviteEmail: vi.fn(),
    consumeWorkspaceInviteBudget: vi.fn(),
    validate: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: () => unknown }, config: RouteConfig) => {
        mocks.routeConfig = config;
        mocks.handler = handlers.POST;
        return handlers.POST;
    },
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@moix197/next-server", () => ({
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string }) {
            super(params.key);
        }
    },
    getRequestContext: () => mocks.ctx,
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/db/server", () => ({
    addItemToDb: mocks.addItemToDb,
    checkIfItemExistsOnDb: vi.fn(),
    getDataFromDb: mocks.getDataFromDb,
    findOneAndUpdateInDb: mocks.findOneAndUpdateInDb,
}));
vi.mock("@moix197/validation", () => ({
    validateValuesFromDataModelAndReturnOnlyValidOnes: mocks.validate,
}));
vi.mock("@/data/config/configs", () => ({
    getConfigByCategory: () => ({ invites: { forms: { create: { values: [] } } } }),
}));
vi.mock("@/data/roles/utils", () => ({ buildOptionsResolver: () => () => undefined }));
vi.mock("@moix197/helpers", async () => ({
    ...(await import("@moix197/helpers/src/configHelpers/readFormFields")),
    generateInviteToken: () => ({ token: "raw", tokenHash: "hash" }),
    normalizeEmail: (email: string) => email.trim().toLowerCase(),
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/helpers/server", () => ({
    runFieldListHooks: vi.fn(),
    runConfigActions: vi.fn(async ({ values }: { values: Record<string, unknown> }) => ({
        resultValues: { ...values },
    })),
}));
vi.mock("@moix197/mailer", () => ({
    sendWorkspaceInviteEmail: mocks.sendWorkspaceInviteEmail,
    buildInviteEmailContent: () => ({ subject: "s", body: "b" }),
}));
vi.mock("@/lib/inviteRateLimit", () => ({
    consumeWorkspaceInviteBudget: mocks.consumeWorkspaceInviteBudget,
}));

import "../app/api/generateWorkspaceInvite/route";

const invoke = async (): Promise<unknown> => {
    if (!mocks.handler) throw new Error("generateWorkspaceInvite route did not register a POST handler");
    return mocks.handler();
};

function makeCtx(bodyOverrides: Record<string, unknown> = {}) {
    return {
        req: new Request("http://localhost/api/generateWorkspaceInvite", { method: "POST" }),
        body: {
            category: "userTenants",
            data: { account: "new@example.com", role: "member" },
            activeTenant: { _id: TENANT_ID },
            ...bodyOverrides,
        },
        userToken: { id: "user-1", account: "owner@example.com" },
        userTenant: { _id: "ut-1", tenantId: { _id: TENANT_ID, industry: "base", name: "Acme" } },
        tenantId: TENANT_ID,
    };
}

describe("POST /api/generateWorkspaceInvite", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.ctx = makeCtx();
        mocks.validate.mockImplementation(({ values }) => ({ ...values }));
        mocks.getDataFromDb.mockResolvedValue([]);
        mocks.sendWorkspaceInviteEmail.mockResolvedValue({ messageId: "m1" });
        mocks.addItemToDb.mockResolvedValue({ _id: "inv-1" });
        mocks.consumeWorkspaceInviteBudget.mockResolvedValue(undefined);
    });

    it("always inserts into invites, ignoring a client-sent category", async () => {
        await invoke();

        expect(mocks.validate).toHaveBeenCalledWith(expect.objectContaining({ category: "invites" }));
        expect(mocks.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invites",
                data: expect.objectContaining({ tenantId: TENANT_ID, tokenHash: "hash" }),
            }),
        );
    });

    it("consumes the per-tenant and per-user budget before sending mail", async () => {
        await invoke();
        expect(mocks.consumeWorkspaceInviteBudget).toHaveBeenCalledWith(mocks.ctx.req, {
            tenantId: TENANT_ID,
            userId: "user-1",
        });
    });

    it("sends nothing and inserts nothing when over budget", async () => {
        mocks.consumeWorkspaceInviteBudget.mockRejectedValueOnce(new Error("Rate limit exceeded"));

        await expect(invoke()).rejects.toThrow("Rate limit exceeded");
        expect(mocks.sendWorkspaceInviteEmail).not.toHaveBeenCalled();
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
    });

    it("always requires the owner tenant role (no category-based bypass)", () => {
        const auth = mocks.routeConfig?.auth;
        if (!auth) throw new Error("route registered without an auth config");
        expect(auth.tenantRolesFrom).toBeUndefined();
        expect(auth.tenantRoles).toEqual(["owner"]);
    });

    // Regression: a mixed-case invite email was matched exactly against
    // memberships whose display.email may hold another case.
    it("normalises the invited email and matches existing members case-insensitively", async () => {
        mocks.ctx = makeCtx({ data: { account: "  New@Example.COM ", role: "member" } });

        await invoke();

        const guardFilter = mocks.getDataFromDb.mock.calls[0]![0].data["display.email"];
        expect(guardFilter).toEqual({ $regex: expect.any(String), $options: "i" });
        expect(new RegExp(guardFilter.$regex, guardFilter.$options).test("NEW@example.com")).toBe(true);
        expect(mocks.findOneAndUpdateInDb).toHaveBeenCalledWith(
            expect.objectContaining({ filter: expect.objectContaining({ account: "new@example.com" }) }),
        );
        expect(mocks.sendWorkspaceInviteEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "new@example.com" }));
        expect(mocks.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ account: "new@example.com" }) }),
        );
    });

    it("refuses to invite an existing member whatever the case", async () => {
        mocks.getDataFromDb.mockResolvedValueOnce([{ _id: "ut-9", display: { email: "New@Example.com" } }]);

        await expect(invoke()).rejects.toThrow("errors.alreadyWorkspaceMember");
        expect(mocks.sendWorkspaceInviteEmail).not.toHaveBeenCalled();
    });
});
