import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@moix197/helpers/src/roleHelpers", () => ({
    roleHasGlobalVisibilityForCategory: (role: string) => role === "owner",
}));
import {
    assertParentItemUpdateAccess,
    getParentCategoryConfig,
} from "../lib/fileSystemParentAccess";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const MEMBER = "64b7f0c2a1b2c3d4e5f6071a";
const USER = "64b7f0c2a1b2c3d4e5f6071b";

function makeUserTenant(overrides: Partial<AuthenticatedUserTenant> = {}): AuthenticatedUserTenant {
    return { _id: MEMBER, userId: USER, role: "member", tenantId: { _id: TENANT, industry: "default" }, ...overrides };
}

function makeDeps(overrides: Record<string, unknown> = {}) {
    return {
        getConfigs: vi.fn().mockReturnValue({ books: { data: { model: "books" } } }),
        getDataFromDb: vi.fn().mockResolvedValue([{ _id: ITEM, tenantId: TENANT }]),
        checkUpdatePermission: vi.fn().mockResolvedValue(true),
        models: {},
        ...overrides,
    };
}

describe("getParentCategoryConfig", () => {
    it("returns the config for an own config key", () => {
        expect(getParentCategoryConfig("books", { books: { a: 1 } })).toEqual({ a: 1 });
    });

    it.each(["unknown", "__proto__", "toString", "../books", { $ne: 1 }])("rejects %s", (category) => {
        expect(() => getParentCategoryConfig(category, { books: {} })).toThrow("Invalid parent category");
    });
});

describe("assertParentItemUpdateAccess", () => {
    let deps: ReturnType<typeof makeDeps>;
    beforeEach(() => {
        deps = makeDeps();
    });

    it("loads the item pinned to the membership tenant and data scope and checks update access", async () => {
        const item = await assertParentItemUpdateAccess(
            { category: "books", itemId: ITEM, userTenant: makeUserTenant() },
            deps,
        );
        expect(item).toEqual(expect.objectContaining({ _id: ITEM }));
        // books has no data.scope: user-scoped, like a getData read by this member.
        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "books",
                modelKey: "books",
                data: { _id: ITEM, tenantId: TENANT, userTenantId: MEMBER },
            }),
        );
        expect(deps.checkUpdatePermission).toHaveBeenCalledWith(
            expect.objectContaining({ category: "books", itemId: ITEM, tenantId: TENANT, userId: MEMBER }),
        );
    });

    it("rejects an unknown category without touching the DB", async () => {
        await expect(
            assertParentItemUpdateAccess({ category: "nope", itemId: ITEM, userTenant: makeUserTenant() }, deps),
        ).rejects.toThrow("Invalid parent category");
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects a non-ObjectId item id without touching the DB", async () => {
        await expect(
            assertParentItemUpdateAccess({ category: "books", itemId: { $ne: null }, userTenant: makeUserTenant() }, deps),
        ).rejects.toThrow("Invalid parent item");
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects another tenant's item (not found in the caller's tenant)", async () => {
        deps.getDataFromDb.mockResolvedValue([]);
        await expect(
            assertParentItemUpdateAccess({ category: "books", itemId: ITEM, userTenant: makeUserTenant() }, deps),
        ).rejects.toThrow("Parent item not found");
        expect(deps.checkUpdatePermission).not.toHaveBeenCalled();
    });

    it("rejects when the caller lacks update access to the item", async () => {
        deps.checkUpdatePermission.mockResolvedValue(false);
        await expect(
            assertParentItemUpdateAccess({ category: "books", itemId: ITEM, userTenant: makeUserTenant() }, deps),
        ).rejects.toThrow("access");
    });

    // Regression: the parent lookup ignored read visibility, so a member could
    // upload into the folder of an item getData hides from them.
    it("rejects a parent hidden by visibility rules, without the update check", async () => {
        const projects = {
            data: { model: "projects", scope: "all" },
            visibility: { rules: { private: { allowCreator: true } } },
        };
        const noMemberships = { find: vi.fn(() => ({ distinct: async () => [] })) };
        deps = makeDeps({
            getConfigs: vi.fn().mockReturnValue({ projects }),
            models: { memberships: noMemberships },
            // Fake DB: the visibility clause (no membership, not the creator) hides the item.
            getDataFromDb: vi.fn(async ({ data }: { data: Record<string, unknown> }) => (data.$and ? [] : [{ _id: ITEM, tenantId: TENANT }])),
        });

        await expect(
            assertParentItemUpdateAccess({ category: "projects", itemId: ITEM, userTenant: makeUserTenant() }, deps),
        ).rejects.toThrow("Parent item not found");
        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ _id: ITEM, tenantId: TENANT, $and: expect.any(Array) }) }),
        );
        expect(deps.checkUpdatePermission).not.toHaveBeenCalled();
    });
});
