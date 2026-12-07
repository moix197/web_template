import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    routeConfig: {} as Record<string, any>,
    checkIfItemExistsOnDb: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { GET: () => unknown }, config: Record<string, any>) => {
        mocks.routeConfig = config;
        return handlers.GET;
    },
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@moix197/next-server", () => ({
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string }) {
            super(params.key);
        }
    },
    getRequestContext: vi.fn(),
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/data/config/configs", () => ({ getConfigByCategory: vi.fn() }));
vi.mock("@moix197/web_auth", () => ({ filterConfigsForUser: vi.fn() }));
vi.mock("@/data/roles/registry", () => ({ industryRoleRegistry: {} }));
vi.mock("@moix197/db/server/crud", () => ({
    checkIfItemExistsOnDb: mocks.checkIfItemExistsOnDb,
}));

import "../app/api/getFilteredConfigs/route";

const resolveTenantId = (slug: string | null) =>
    mocks.routeConfig.auth.tenantIdFrom({
        searchParams: new URLSearchParams(slug ? { tenantSlug: slug } : {}),
    });

describe("GET /api/getFilteredConfigs tenantIdFrom", () => {
    beforeEach(() => {
        mocks.checkIfItemExistsOnDb.mockReset();
    });

    it("resolves a known slug to its tenant id", async () => {
        mocks.checkIfItemExistsOnDb.mockResolvedValue({ _id: "64b000000000000000000001" });
        await expect(resolveTenantId("acme")).resolves.toBe("64b000000000000000000001");
        expect(mocks.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "tenants", data: { slug: "acme" }, skipNotFound: true }),
        );
    });

    it("does not reveal unknown slugs before auth (leaves rejection to the guard)", async () => {
        mocks.checkIfItemExistsOnDb.mockResolvedValue(null);
        await expect(resolveTenantId("does-not-exist")).resolves.toBeUndefined();
    });

    it("still requires a slug", async () => {
        await expect(resolveTenantId(null)).rejects.toThrow("errors.tenantSlugRequired");
    });
});
