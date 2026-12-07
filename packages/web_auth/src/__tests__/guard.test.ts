import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next-auth/jwt", () => ({
    getToken: vi.fn(),
}));

import { getToken } from "next-auth/jwt";
import { requireUserWithRole, type RequireParams } from "../server/guard";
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

describe("requireUserWithRole membership lookup", () => {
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
            // membership resolves to "not found" and the real helper throws.
            const lookup = makeItemLookup(async ({ category, data }) => {
                if (category === "users") return makeUser();
                if (data.status !== status) throw new Error("The item doesn't exists, please contact a system admin");
                return makeMembership({ status });
            });
            const params = makeParams({ checkIfItemExistsOnDb: lookup, data: { tenantId: TENANT } });
            await expect(requireUserWithRole(params)).rejects.toThrow(/doesn't exist/);
        },
    );

    it("rejects when there is no logged-in user", async () => {
        vi.mocked(getToken).mockResolvedValue(null);
        const params = makeParams({ allowedSystemRoles: [], allowedTenantRoles: ["owner"], data: { tenantId: TENANT } });
        await expect(requireUserWithRole(params)).rejects.toThrow(/logged in/);
        expect(params.checkIfItemExistsOnDb).not.toHaveBeenCalled();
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
