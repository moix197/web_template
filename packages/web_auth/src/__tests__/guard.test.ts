import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next-auth/jwt", () => ({
    getToken: vi.fn(),
}));

import { getToken } from "next-auth/jwt";
import { requireDeletePermission, requireUserWithRole, type RequireParams } from "../server/guard";
import { ForbiddenError } from "../server/forbiddenError";
import { setAuthConfig } from "../../config";
import type { AuthenticatedUserTenant, SessionUserRecord } from "../types";
import type { MembershipStatus } from "@moix197/helpers/src/types/statusTypes";
import {
    TEST_TENANT_ID as TENANT,
    TEST_USER_ID as USER,
    lookedUpCategories,
    makeItemLookup,
    makeMembership,
    makeUser,
} from "./lookupMocks";

/** DI lookup that answers `users` and `userTenants` like the real db helper. */
function makeLookup({
    user = makeUser(),
    membership = makeMembership(),
}: { user?: SessionUserRecord | null; membership?: AuthenticatedUserTenant | null } = {}) {
    return makeItemLookup(async ({ category }) => {
        if (category === "users") return user;
        if (category === "userTenants") return membership;
        throw new Error(`unexpected category ${category}`);
    });
}

function makeParams(overrides: Partial<RequireParams> = {}): RequireParams {
    return {
        req: new Request("http://localhost/api/x"),
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: ["tasks:read"],
        category: "userTenants",
        configsForCategory: {},
        models: {},
        secret: "test",
        checkIfItemExistsOnDb: makeLookup(),
        ...overrides,
    };
}

beforeEach(() => {
    vi.mocked(getToken).mockResolvedValue({ id: USER, role: "owner", account: "member@example.com" });
});

const NO_ACCESS = { name: "ForbiddenError", statusCode: 403, message: "You don't have access to this workspace.", translationKey: "errors.workspaceAccessDenied" };

describe("requireUserWithRole membership lookup", () => {
    // "*" lets every role in, not somebody without a membership.
    it.each([
        ["a permission", {}],
        ["any role", { requiredPermissions: [], allowedTenantRoles: ["*"] }],
        ["one role", { requiredPermissions: [], allowedTenantRoles: ["owner"] }],
    ])("answers somebody without a membership 403 where %s is asked for", async (_what, asked) => {
        const params = makeParams({ checkIfItemExistsOnDb: makeLookup({ membership: null }), data: { tenantId: TENANT }, ...asked });
        await expect(requireUserWithRole(params)).rejects.toMatchObject(NO_ACCESS);
        expect(params.checkIfItemExistsOnDb).toHaveBeenLastCalledWith(expect.objectContaining({ category: "userTenants", skipNotFound: true }));
    });

    it("answers a workspace id that is none the same way", async () => {
        await expect(requireUserWithRole(makeParams({ data: { tenantId: "null" } }))).rejects.toMatchObject(NO_ACCESS);
    });

    it("a lookup that fails is no refusal: its own error comes through", async () => {
        const lookup = makeItemLookup(async ({ category }) => {
            if (category === "users") return makeUser();
            throw new Error("db down");
        });
        const error: unknown = await requireUserWithRole(makeParams({ checkIfItemExistsOnDb: lookup, data: { tenantId: TENANT } })).catch((thrown: unknown) => thrown);
        expect(error).not.toBeInstanceOf(ForbiddenError);
        expect((error as Error).message).toBe("db down");
    });

    it.each([
        ["missing", undefined],
        ["empty data", {}],
        ["operator object", { tenantId: { $ne: null } }],
        ["non-ObjectId string", { tenantId: "null" }],
    ])("rejects requiredPermissions without a valid tenantId (%s)", async (_label, data) => {
        const params = makeParams({ data });
        await expect(requireUserWithRole(params)).rejects.toThrow(/workspace/);
        expect(lookedUpCategories(params.checkIfItemExistsOnDb)).not.toContain("userTenants");
    });

    it("looks up only an active membership by tenantId + userId", async () => {
        // Extra client keys in `data` must not reach the membership query.
        const data = { tenantId: TENANT, role: "owner" };
        const params = makeParams({ data });
        await requireUserWithRole(params).catch(() => undefined);
        expect(params.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "userTenants", data: { tenantId: TENANT, userId: USER, status: "active" } }),
        );
    });

    it.each<MembershipStatus>(["banned", "paused", "invited"])(
        "rejects a %s membership on the very next request",
        async (status) => {
            // The active-status filter is part of the query, so a non-active
            // membership resolves to "not found".
            const lookup = makeItemLookup(async ({ category, data }) => {
                if (category === "users") return makeUser();
                return data.status === status ? makeMembership({ status }) : null;
            });
            const params = makeParams({ checkIfItemExistsOnDb: lookup, data: { tenantId: TENANT } });
            await expect(requireUserWithRole(params)).rejects.toMatchObject(NO_ACCESS);
        },
    );

    it("rejects when there is no logged-in user", async () => {
        vi.mocked(getToken).mockResolvedValue(null);
        const params = makeParams({ allowedSystemRoles: [], allowedTenantRoles: ["owner"], data: { tenantId: TENANT } });
        await expect(requireUserWithRole(params)).rejects.toThrow(/logged in/);
        expect(params.checkIfItemExistsOnDb).not.toHaveBeenCalled();
    });

    it("refuses a tenantId that no tenant role or permission check would use", async () => {
        const params = makeParams({ requiredPermissions: [], data: { tenantId: TENANT } });
        await expect(requireUserWithRole(params)).rejects.toThrow(/misconfiguration.*tenantId/);
        expect(lookedUpCategories(params.checkIfItemExistsOnDb)).not.toContain("userTenants");
    });

    it("skips the membership lookup for system-only checks", async () => {
        const params = makeParams({ requiredPermissions: [] });
        await requireUserWithRole(params);
        expect(lookedUpCategories(params.checkIfItemExistsOnDb)).toEqual(["users"]);
    });
});

describe("requireUserWithRole per-request user verification", () => {
    it("loads the current user by _id on every request (happy path unchanged)", async () => {
        const params = makeParams({ allowedTenantRoles: ["owner"], requiredPermissions: [], data: { tenantId: TENANT } });
        const result = await requireUserWithRole(params);

        expect(params.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "users", data: { _id: USER }, skipNotFound: true }),
        );
        expect(result.roles.systemRole).toBe("owner");
        expect(result.userTenant).toEqual(expect.objectContaining({ role: "owner" }));
    });

    it("rejects a banned user holding a still-valid owner token, before any membership lookup", async () => {
        const lookup = makeLookup({ user: makeUser({ role: "banned" }) });
        const params = makeParams({ checkIfItemExistsOnDb: lookup, data: { tenantId: TENANT } });

        await expect(requireUserWithRole(params)).rejects.toThrow(/logged in/);
        expect(lookedUpCategories(lookup)).toEqual(["users"]);
    });

    it("rejects a banned user even on routes with no role lists", async () => {
        const lookup = makeLookup({ user: makeUser({ role: "banned" }) });
        const params = makeParams({ checkIfItemExistsOnDb: lookup, allowedSystemRoles: [], requiredPermissions: [] });

        await expect(requireUserWithRole(params)).rejects.toThrow(/logged in/);
    });

    it("uses the CURRENT DB role for system-role gates (demotion is immediate)", async () => {
        const lookup = makeLookup({ user: makeUser({ role: "user" }) });
        const params = makeParams({ checkIfItemExistsOnDb: lookup, allowedSystemRoles: ["owner"], requiredPermissions: [] });

        await expect(requireUserWithRole(params)).rejects.toThrow(/system permissions/);
    });

    it("returns the DB role on userToken so downstream visibility checks agree", async () => {
        const lookup = makeLookup({ user: makeUser({ role: "user" }) });
        const params = makeParams({ checkIfItemExistsOnDb: lookup, requiredPermissions: [] });

        const result = await requireUserWithRole(params);
        expect(result.userToken.role).toBe("user");
        expect(result.roles.systemRole).toBe("user");
    });

    it("rejects a deleted user", async () => {
        const lookup = makeLookup({ user: null });
        const params = makeParams({ checkIfItemExistsOnDb: lookup, data: { tenantId: TENANT } });

        await expect(requireUserWithRole(params)).rejects.toThrow(/logged in/);
        expect(lookedUpCategories(lookup)).toEqual(["users"]);
    });

    it("fails closed when the user lookup throws", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const lookup = makeItemLookup(async () => { throw new Error("db down"); });
        const params = makeParams({ checkIfItemExistsOnDb: lookup, data: { tenantId: TENANT } });

        await expect(requireUserWithRole(params)).rejects.toThrow(/logged in/);
        expect(lookup).toHaveBeenCalledTimes(1);
    });

    it("rejects a token without a valid user id without querying", async () => {
        vi.mocked(getToken).mockResolvedValue({ account: "member@example.com", role: "owner" });
        const params = makeParams({ data: { tenantId: TENANT } });

        await expect(requireUserWithRole(params)).rejects.toThrow(/logged in/);
        expect(params.checkIfItemExistsOnDb).not.toHaveBeenCalled();
    });
});

describe("role and permission refusals are 403 ForbiddenError", () => {
    const registry = {
        guardtest: {
            owner: { key: "owner", permissions: ["*"] },
            member: { key: "member", permissions: [] },
            commenter: {
                key: "commenter",
                permissions: ["comments:delete"],
                fieldPermissions: { comments: { delete: { tasks: ["*"], projects: [] } } },
            },
            scopedReader: {
                key: "scopedReader",
                permissions: [],
                fieldPermissions: { comments: { read: { tasks: ["*"], projects: [] } } },
            },
            narrowHeir: { key: "narrowHeir", inherits: ["scopedReader"], permissions: [], fieldPermissions: { comments: { read: ["body"] } } },
            heirReader: { key: "heirReader", inherits: ["scopedReader"], permissions: [] },
        },
    };
    setAuthConfig({
        checkIfItemExistsOnDb: null,
        basicModels: null,
        basicConfigs: null,
        industryRoleRegistry: registry,
        secret: "",
    });
    const guardMembership = (role: string) =>
        makeMembership({ role, tenantId: { _id: TENANT, industry: "guardtest" } });

    async function refusal(params: RequireParams): Promise<unknown> {
        return requireUserWithRole(params).then(
            () => { throw new Error("expected a refusal"); },
            (error: unknown) => error,
        );
    }

    function expectForbidden(error: unknown, message: RegExp) {
        expect(error).toBeInstanceOf(ForbiddenError);
        expect(error).toEqual(expect.objectContaining({ statusCode: 403, code: "forbidden" }));
        expect((error as Error).message).toMatch(message);
    }

    it("system-role refusal", async () => {
        const params = makeParams({
            checkIfItemExistsOnDb: makeLookup({ user: makeUser({ role: "user" }) }),
            allowedSystemRoles: ["owner"],
            requiredPermissions: [],
        });
        const error = await refusal(params);
        expectForbidden(error, /^You don't have the required system permissions\.$/);
    });

    it("workspace-role refusal", async () => {
        const params = makeParams({
            checkIfItemExistsOnDb: makeLookup({ membership: guardMembership("member") }),
            allowedSystemRoles: [],
            allowedTenantRoles: ["owner"],
            requiredPermissions: [],
            data: { tenantId: TENANT },
        });
        expectForbidden(await refusal(params), /^You don't have the required permissions in this workspace\.$/);
    });

    it("permission refusal", async () => {
        const params = makeParams({
            checkIfItemExistsOnDb: makeLookup({ membership: guardMembership("member") }),
            allowedSystemRoles: [],
            requiredPermissions: ["tasks:read"],
            data: { tenantId: TENANT },
        });
        expectForbidden(await refusal(params), /^You don't have the required permissions to perform that action$/);
    });

    const asScopedReader = (requiredPermissions: string[]) => makeParams({
        checkIfItemExistsOnDb: makeLookup({ membership: guardMembership("scopedReader") }),
        allowedSystemRoles: [],
        action: "read",
        requiredPermissions,
        data: { tenantId: TENANT },
    });

    it("a grant limited to some parents passes for exactly that permission", async () => {
        await expect(requireUserWithRole(asScopedReader(["comments:read"]))).resolves.toMatchObject({ userTenant: { role: "scopedReader" } });
    });

    // Regression: only the role's own field limits were read, so a role that inherits them was refused.
    it("admits a role that inherits the parent-limited right, and only for that action", async () => {
        const asHeir = (requiredPermissions: string[], role = "heirReader") => ({
            ...asScopedReader(requiredPermissions),
            checkIfItemExistsOnDb: makeLookup({ membership: guardMembership(role) }),
        });
        await expect(requireUserWithRole(asHeir(["comments:read"]))).resolves.toMatchObject({ userTenant: { role: "heirReader" } });
        expectForbidden(await refusal(asHeir(["comments:delete"])), /required permissions/);
        expectForbidden(await refusal(asHeir(["visits:read"])), /required permissions/);
        // Its own list replaces the inherited one
        expectForbidden(await refusal(asHeir(["comments:read"], "narrowHeir")), /required permissions/);
    });

    it.each([[["comments:read", "visits:delete"]], [["visits:delete", "comments:read"]], [["comments:delete"]]])(
        "a grant limited to some parents does not stand in for another permission: %j",
        async (requiredPermissions) => {
            expectForbidden(await refusal(asScopedReader(requiredPermissions)), /required permissions to perform that action$/);
        },
    );

    it("a route that checks the parent itself can name what such a grant covers, and only that", async () => {
        const covers = { scopedGrantCovers: ["comments:create"] };
        await expect(requireUserWithRole({ ...asScopedReader(["comments:create"]), ...covers })).resolves.toMatchObject({ userTenant: { role: "scopedReader" } });
        expectForbidden(await refusal({ ...asScopedReader(["comments:create", "comments:delete"]), ...covers }), /required permissions/);
        expectForbidden(await refusal({ ...asScopedReader(["visits:create"]), scopedGrantCovers: ["visits:create"] }), /required permissions/);
    });

    it("category delete refusal", () => {
        const error = (() => {
            try {
                requireDeletePermission({}, { categoryName: "tasks", industry: "guardtest", tenantRoleKey: "member" });
            } catch (e) {
                return e;
            }
            throw new Error("expected a refusal");
        })();
        expectForbidden(error, /^You don't have permission to delete this item$/);
    });

    it("scope delete refusal", () => {
        const scoped = { data: { scope: "related" } };
        const run = (parentCategory: string) => () =>
            requireDeletePermission(scoped, {
                categoryName: "comments",
                industry: "guardtest",
                tenantRoleKey: "commenter",
                parentCategory,
            });
        expect(run("tasks")).not.toThrow();
        const error = (() => {
            try {
                run("projects")();
            } catch (e) {
                return e;
            }
            throw new Error("expected a refusal");
        })();
        expectForbidden(error, /^You don't have permission to delete this item$/);
    });

    it("missing industry stays a plain Error", async () => {
        const params = makeParams({
            checkIfItemExistsOnDb: makeLookup({ membership: makeMembership({ tenantId: { _id: TENANT, industry: "" } }) }),
            allowedSystemRoles: [],
            requiredPermissions: ["tasks:read"],
            data: { tenantId: TENANT },
        });
        const error = await refusal(params);
        expect((error as Error).message).toMatch(/Missing industry/);
        expect(error).not.toBeInstanceOf(ForbiddenError);
    });

    it("not logged in is never a ForbiddenError", async () => {
        vi.mocked(getToken).mockResolvedValue(null);
        const params = makeParams({ allowedSystemRoles: ["owner"], requiredPermissions: [] });
        const error = await refusal(params);
        expect((error as Error).message).toMatch(/logged in/);
        expect(error).not.toBeInstanceOf(ForbiddenError);
    });
});
