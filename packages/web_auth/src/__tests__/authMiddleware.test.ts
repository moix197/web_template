/**
 * Unit tests for `authMiddleware` — the opt-in auth module that wraps
 * `requireUserWithRole` and projects the result onto `RequestContext`.
 *
 * Strategy: mock `requireUserWithRole` to assert (a) the exact
 * arguments forwarded for each resolver variant and (b) the projection
 * of its return value onto `ctx`. We do NOT exercise the real guard —
 * that is covered by guard-specific unit tests and the route-level
 * baselines in Phases 5–8.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import type { AuthConfig, RequestContext } from "@moix197/next-server";

vi.mock("../server/guard", () => ({
    requireUserWithRole: vi.fn(),
}));

// Imported AFTER vi.mock so the module sees the mocked guard.
import { authMiddleware } from "../server/middleware/authMiddleware";
import { requireUserWithRole } from "../server/guard";

const guardMock = requireUserWithRole as unknown as Mock;

function makeCtx(
    overrides: Partial<RequestContext> & {
        body?: unknown;
        searchParams?: URLSearchParams;
    } = {}
): RequestContext {
    const url = new URL("https://example.com/api/test");
    return {
        requestId: "test-req-id",
        method: "POST",
        req: new Request(url, { method: "POST" }),
        body: null,
        searchParams: overrides.searchParams ?? url.searchParams,
        startedAt: Date.now(),
        state: new Map(),
        ...overrides,
    };
}

const baseGuardResult = {
    userToken: { id: "u1", role: "owner" },
    userTenant: {
        _id: "ut1",
        role: "admin",
        tenantId: { _id: "t1", industry: "weddings" },
    },
    roles: { systemRole: "owner", tenantRole: "admin" },
    enforced: { system: ["owner"], tenant: [], action: "create" as const },
};

beforeEach(() => {
    guardMock.mockReset();
    guardMock.mockResolvedValue(baseGuardResult);
});

afterEach(() => {
    vi.clearAllMocks();
});

describe("authMiddleware — projection onto ctx", () => {
    it("populates userToken, userTenant, roles, tenantId, userTenantId on success", async () => {
        const ctx = makeCtx();
        await authMiddleware.before!(ctx, {
            action: "create",
            secret: "shh",
            models: {},
        });

        expect(ctx.userToken).toEqual(baseGuardResult.userToken);
        expect(ctx.userTenant).toEqual(baseGuardResult.userTenant);
        expect(ctx.roles).toEqual(baseGuardResult.roles);
        expect(ctx.userTenantId).toBe("ut1");
        expect(ctx.tenantId).toBe("t1");
    });

    it("stores `enforced` under ctx.state['auth.enforced'], not on top-level ctx", async () => {
        const ctx = makeCtx();
        await authMiddleware.before!(ctx, {
            action: "read",
            secret: "shh",
            models: {},
        });

        expect(ctx.state.get("auth.enforced")).toEqual(
            baseGuardResult.enforced
        );
        // `enforced` must NOT leak onto the top-level ctx until a real
        // consumer needs it.
        expect(
            (ctx as unknown as Record<string, unknown>).enforced
        ).toBeUndefined();
    });

    it("falls back to resolved tenantId when guard return omits userTenant.tenantId", async () => {
        guardMock.mockResolvedValueOnce({
            ...baseGuardResult,
            userTenant: { _id: "ut1", role: "admin" }, // no tenantId populated
        });
        const ctx = makeCtx({ body: { tenantId: "fallback-t1" } });
        await authMiddleware.before!(ctx, {
            action: "create",
            tenantIdFrom: "body.tenantId",
            secret: "shh",
            models: {},
        });

        expect(ctx.tenantId).toBe("fallback-t1");
    });
});

describe("authMiddleware — required guard arguments (CLAUDE.md invariants)", () => {
    it("always passes category: 'userTenants' regardless of resolver inputs", async () => {
        const ctx = makeCtx({ body: { category: "tasks" } });
        await authMiddleware.before!(ctx, {
            action: "create",
            permissionsFrom: "body.category",
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledOnce();
        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({ category: "userTenants" })
        );
    });

    it("applies populate: { path: 'tenantId' } default when cfg.populate is unset", async () => {
        const ctx = makeCtx();
        await authMiddleware.before!(ctx, {
            action: "read",
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({
                populate: { path: "tenantId" },
            })
        );
    });

    it("uses caller-supplied populate when provided", async () => {
        const customPopulate = { path: "tenantId", select: "industry name" };
        const ctx = makeCtx();
        await authMiddleware.before!(ctx, {
            action: "read",
            populate: customPopulate,
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({ populate: customPopulate })
        );
    });

    it("forwards injected secret and models to the guard", async () => {
        // Forwarded by identity only: an empty registry is enough.
        const fakeModels = {};
        const ctx = makeCtx();
        await authMiddleware.before!(ctx, {
            action: "read",
            secret: "ENV_SECRET",
            models: fakeModels,
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({
                secret: "ENV_SECRET",
                models: fakeModels,
            })
        );
    });

    it("never reads process.env (stays pure when cfg has no secret)", async () => {
        const ctx = makeCtx();
        await authMiddleware.before!(ctx, {
            action: "read",
            // secret intentionally omitted — middleware must forward
            // `undefined` and let the guard fall back to its own
            // default rather than reading process.env itself.
            models: {},
        });

        const call = guardMock.mock.calls[0]?.[0];
        expect(call).toBeDefined();
        expect("secret" in call).toBe(true);
        expect(call.secret).toBeUndefined();
    });
});

describe("authMiddleware — permission resolvers", () => {
    it("static cfg.requiredPermissions wins over permissionsFrom", async () => {
        const ctx = makeCtx({ body: { category: "tasks" } });
        await authMiddleware.before!(ctx, {
            action: "create",
            requiredPermissions: ["override:read"],
            permissionsFrom: "body.category", // ignored
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({
                requiredPermissions: ["override:read"],
            })
        );
    });

    it("permissionsFrom: 'body.category' builds `${cat}:${action}`", async () => {
        const ctx = makeCtx({ body: { category: "tasks" } });
        await authMiddleware.before!(ctx, {
            action: "create",
            permissionsFrom: "body.category",
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({
                requiredPermissions: ["tasks:create"],
            })
        );
    });

    it("permissionsFrom: 'query.category' builds `${cat}:${action}`", async () => {
        const ctx = makeCtx({
            searchParams: new URLSearchParams("category=projects"),
        });
        await authMiddleware.before!(ctx, {
            action: "read",
            permissionsFrom: "query.category",
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({
                requiredPermissions: ["projects:read"],
            })
        );
    });

    it("permissionsFrom: function — supports the /create tenants empty-array case", async () => {
        // Replicates the /create route's two-branch resolver.
        const resolver = (ctx: RequestContext) => {
            const cat = (ctx.body as { category?: string } | null)?.category;
            return cat === "tenants" ? [] : [`${cat}:create`];
        };

        // Branch 1: tenants → empty array
        const ctxTenants = makeCtx({ body: { category: "tenants" } });
        await authMiddleware.before!(ctxTenants, {
            action: "create",
            permissionsFrom: resolver,
            secret: "shh",
            models: {},
        });
        expect(guardMock).toHaveBeenLastCalledWith(
            expect.objectContaining({ requiredPermissions: [] })
        );

        // Branch 2: tasks → ["tasks:create"]
        const ctxTasks = makeCtx({ body: { category: "tasks" } });
        await authMiddleware.before!(ctxTasks, {
            action: "create",
            permissionsFrom: resolver,
            secret: "shh",
            models: {},
        });
        expect(guardMock).toHaveBeenLastCalledWith(
            expect.objectContaining({ requiredPermissions: ["tasks:create"] })
        );
    });

    it.each([
        ["no body", null],
        ["missing category", {}],
        ["empty category", { category: "" }],
        ["non-string category", { category: { $ne: null } }],
    ])("body.category shorthand rejects %s with a 400 before the guard runs", async (_label, body) => {
        const ctx = makeCtx({ body });
        const run = authMiddleware.before!(ctx, {
            action: "update",
            permissionsFrom: "body.category",
            secret: "shh",
            models: {},
        });

        await expect(run).rejects.toMatchObject({
            name: "UserFacingError",
            statusCode: 400,
            translationKey: "errors.invalidCategory",
        });
        expect(guardMock).not.toHaveBeenCalled();
    });

    it("query.category shorthand rejects a missing category before the guard runs", async () => {
        const ctx = makeCtx();
        const run = authMiddleware.before!(ctx, {
            action: "read",
            permissionsFrom: "query.category",
            secret: "shh",
            models: {},
        });

        await expect(run).rejects.toMatchObject({ statusCode: 400 });
        expect(guardMock).not.toHaveBeenCalled();
    });

    it("permissionsFrom: async function — awaits a Promise<string[]> return", async () => {
        const ctx = makeCtx();
        const resolver = async (): Promise<string[]> =>
            Promise.resolve(["projects:read", "tasks:read"]);

        await authMiddleware.before!(ctx, {
            action: "read",
            permissionsFrom: resolver,
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({
                requiredPermissions: ["projects:read", "tasks:read"],
            })
        );
    });

    it("default (no resolver, no static list) results in empty permissions", async () => {
        const ctx = makeCtx();
        await authMiddleware.before!(ctx, {
            action: "read",
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({ requiredPermissions: [] })
        );
    });
});

describe("authMiddleware — tenantId resolvers", () => {
    it("tenantIdFrom: 'body.tenantId' forwards as `data: { tenantId }`", async () => {
        const ctx = makeCtx({ body: { tenantId: "t-123" } });
        await authMiddleware.before!(ctx, {
            action: "create",
            tenantIdFrom: "body.tenantId",
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({ data: { tenantId: "t-123" } })
        );
    });

    it("tenantIdFrom: 'query.tenantId' forwards as `data: { tenantId }`", async () => {
        const ctx = makeCtx({
            searchParams: new URLSearchParams("tenantId=t-456"),
        });
        await authMiddleware.before!(ctx, {
            action: "read",
            tenantIdFrom: "query.tenantId",
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({ data: { tenantId: "t-456" } })
        );
    });

    it("tenantIdFrom: function — replicates /create's activeTenant._id ?? data.tenantId fallback", async () => {
        const resolver = (ctx: RequestContext) => {
            const body = ctx.body as
                | { activeTenant?: { _id?: string }; data?: { tenantId?: string } }
                | null;
            return body?.activeTenant?._id ?? body?.data?.tenantId;
        };

        // Path 1: activeTenant._id is present
        const ctxA = makeCtx({
            body: { activeTenant: { _id: "active-t" }, data: { tenantId: "data-t" } },
        });
        await authMiddleware.before!(ctxA, {
            action: "create",
            tenantIdFrom: resolver,
            secret: "shh",
            models: {},
        });
        expect(guardMock).toHaveBeenLastCalledWith(
            expect.objectContaining({ data: { tenantId: "active-t" } })
        );

        // Path 2: activeTenant._id is missing, falls back to data.tenantId
        const ctxB = makeCtx({ body: { data: { tenantId: "data-t" } } });
        await authMiddleware.before!(ctxB, {
            action: "create",
            tenantIdFrom: resolver,
            secret: "shh",
            models: {},
        });
        expect(guardMock).toHaveBeenLastCalledWith(
            expect.objectContaining({ data: { tenantId: "data-t" } })
        );
    });

    it("missing tenantId resolves to `data: {}` (not { tenantId: undefined })", async () => {
        const ctx = makeCtx({ body: null });
        await authMiddleware.before!(ctx, {
            action: "create",
            tenantIdFrom: "body.tenantId",
            secret: "shh",
            models: {},
        });

        const call = guardMock.mock.calls[0]?.[0];
        expect(call.data).toEqual({});
        // Crucial: the key must NOT be present at all — guard.ts uses
        // `typeof tid !== "string"` to detect "no tenant" vs.
        // "tenantId provided but invalid".
        expect("tenantId" in call.data).toBe(false);
    });

    it("default (no resolver) results in `data: {}`", async () => {
        const ctx = makeCtx();
        await authMiddleware.before!(ctx, {
            action: "read",
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({ data: {} })
        );
    });

    it("tenantIdFrom: async function — awaits a Promise<string> return", async () => {
        // Real-world case: /api/getFilteredConfigs resolves a tenantSlug
        // query param to tenant._id via a DB lookup before auth runs.
        const ctx = makeCtx({
            searchParams: new URLSearchParams("tenantSlug=acme"),
        });
        const resolver = async (
            c: RequestContext
        ): Promise<string | undefined> => {
            const slug = c.searchParams.get("tenantSlug");
            // Simulate async tenant lookup.
            return Promise.resolve(slug ? `tenant-id-for-${slug}` : undefined);
        };

        await authMiddleware.before!(ctx, {
            action: "read",
            tenantIdFrom: resolver,
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({
                data: { tenantId: "tenant-id-for-acme" },
            })
        );
    });

    it("tenantIdFrom: async function — propagates a thrown error to the chain", async () => {
        const ctx = makeCtx();
        const resolver = async (): Promise<string | undefined> => {
            throw new Error("Tenant not found");
        };

        await expect(
            authMiddleware.before!(ctx, {
                action: "read",
                tenantIdFrom: resolver,
                secret: "shh",
                models: {},
            })
        ).rejects.toThrow("Tenant not found");

        expect(guardMock).not.toHaveBeenCalled();
    });
});

describe("authMiddleware — role lists", () => {
    it("forwards systemRoles and tenantRoles as static lists", async () => {
        const ctx = makeCtx();
        await authMiddleware.before!(ctx, {
            action: "create",
            systemRoles: ["owner", "user"],
            tenantRoles: ["admin", "editor"],
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({
                allowedSystemRoles: ["owner", "user"],
                allowedTenantRoles: ["admin", "editor"],
            })
        );
    });

    it("tenantRolesFrom: function takes precedence over static tenantRoles", async () => {
        const ctx = makeCtx({ body: { mode: "elevated" } });
        const resolver = (ctx: RequestContext) => {
            const mode = (ctx.body as { mode?: string } | null)?.mode;
            return mode === "elevated" ? ["admin"] : ["admin", "editor"];
        };

        await authMiddleware.before!(ctx, {
            action: "update",
            tenantRoles: ["should-be-ignored"],
            tenantRolesFrom: resolver,
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({ allowedTenantRoles: ["admin"] })
        );
    });

    it("defaults systemRoles and tenantRoles to [] when neither is provided", async () => {
        const ctx = makeCtx();
        await authMiddleware.before!(ctx, {
            action: "read",
            secret: "shh",
            models: {},
        });

        expect(guardMock).toHaveBeenCalledWith(
            expect.objectContaining({
                allowedSystemRoles: [],
                allowedTenantRoles: [],
            })
        );
    });
});

describe("authMiddleware — failure propagation", () => {
    it("propagates guard rejection (missing token)", async () => {
        const err = new Error("You don't have the required system permissions.");
        guardMock.mockRejectedValueOnce(err);
        const ctx = makeCtx();

        await expect(
            authMiddleware.before!(ctx, {
                action: "create",
                systemRoles: ["owner"],
                secret: "shh",
                models: {},
            })
        ).rejects.toThrow(err.message);

        // ctx must remain un-projected on failure — downstream modules
        // and handlers must never see partial auth state.
        expect(ctx.userToken).toBeUndefined();
        expect(ctx.userTenant).toBeUndefined();
        expect(ctx.tenantId).toBeUndefined();
        expect(ctx.userTenantId).toBeUndefined();
        expect(ctx.state.has("auth.enforced")).toBe(false);
    });

    it("propagates guard rejection (insufficient permissions)", async () => {
        guardMock.mockRejectedValueOnce(
            new Error(
                "You don't have the required permissions to perform that action"
            )
        );
        const ctx = makeCtx({ body: { category: "tasks" } });

        await expect(
            authMiddleware.before!(ctx, {
                action: "create",
                permissionsFrom: "body.category",
                secret: "shh",
                models: {},
            })
        ).rejects.toThrow(/required permissions/);
    });

    it("throws when called without a config (defensive guard)", async () => {
        const ctx = makeCtx();
        await expect(
            authMiddleware.before!(ctx, undefined as unknown as AuthConfig)
        ).rejects.toThrow(/AuthConfig/);
        expect(guardMock).not.toHaveBeenCalled();
    });
});
