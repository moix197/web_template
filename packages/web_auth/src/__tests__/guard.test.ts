import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next-auth/jwt", () => ({
    getToken: vi.fn(),
}));

import { getToken } from "next-auth/jwt";
import { requireUserWithRole } from "../server/guard";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const USER = "64b7f0c2a1b2c3d4e5f60720";

function makeMembership(overrides: Record<string, unknown> = {}) {
    return { _id: "ut1", userId: USER, role: "owner", status: "active", tenantId: { _id: TENANT, industry: "system" }, ...overrides };
}

function makeParams(overrides: Record<string, unknown> = {}) {
    return {
        req: new Request("http://localhost/api/x"),
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: ["tasks:read"],
        category: "userTenants",
        configsForCategory: {},
        models: {},
        secret: "test",
        checkIfItemExistsOnDb: vi.fn().mockResolvedValue(makeMembership()),
        ...overrides,
    } as any;
}

describe("requireUserWithRole membership lookup", () => {
    beforeEach(() => {
        vi.mocked(getToken).mockResolvedValue({ id: USER, role: "owner" } as any);
    });

    it.each([
        ["missing", undefined],
        ["empty data", {}],
        ["operator object", { tenantId: { $ne: null } }],
        ["non-ObjectId string", { tenantId: "null" }],
    ])("rejects requiredPermissions without a valid tenantId (%s)", async (_label, data) => {
        const params = makeParams({ data });
        await expect(requireUserWithRole(params)).rejects.toThrow(/workspace/);
        expect(params.checkIfItemExistsOnDb).not.toHaveBeenCalled();
    });

    it("looks up only an active membership by tenantId + userId", async () => {
        const params = makeParams({ data: { tenantId: TENANT, role: "owner" } as any });
        await requireUserWithRole(params).catch(() => undefined);
        expect(params.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "userTenants", data: { tenantId: TENANT, userId: USER, status: "active" } }),
        );
    });

    it("rejects when there is no logged-in user", async () => {
        vi.mocked(getToken).mockResolvedValue(null as any);
        const params = makeParams({ allowedSystemRoles: [], allowedTenantRoles: ["owner"], data: { tenantId: TENANT } });
        await expect(requireUserWithRole(params)).rejects.toThrow(/logged in/);
        expect(params.checkIfItemExistsOnDb).not.toHaveBeenCalled();
    });

    it("skips the lookup for system-only checks", async () => {
        const params = makeParams({ requiredPermissions: [] });
        await requireUserWithRole(params);
        expect(params.checkIfItemExistsOnDb).not.toHaveBeenCalled();
    });
});
