import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@moix197/helpers", () => ({
    roleHasGlobalVisibilityForCategory: vi.fn((role: string) => role === "owner"),
}));
vi.mock("@moix197/helpers/src/membershipOperations", () => ({
    hasUserMembership: vi.fn().mockResolvedValue(true),
}));

import { checkUpdatePermission } from "../server/membershipCheck";
import type { ModelRegistry } from "@moix197/helpers/src/types/modelTypes";
import { hasUserMembership } from "@moix197/helpers/src/membershipOperations";

const TENANT_A = "64b7f0c2a1b2c3d4e5f60718";
const TENANT_B = "64b7f0c2a1b2c3d4e5f60799";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";

type CheckArgs = Parameters<typeof checkUpdatePermission>[0];

function makeArgs(overrides: Partial<CheckArgs> = {}): CheckArgs {
    const models: ModelRegistry = {};
    return {
        userId: "ut1",
        category: "tasks",
        itemId: ITEM,
        tenantId: TENANT_A,
        models,
        item: { _id: ITEM, tenantId: TENANT_A, createdBy: "someone", status: "active" },
        userRole: "owner",
        industry: "system",
        ...overrides,
    };
}

describe("checkUpdatePermission tenant match", () => {
    beforeEach(() => vi.clearAllMocks());

    it("allows the owner on an item of their tenant", async () => {
        expect(await checkUpdatePermission(makeArgs())).toBe(true);
    });

    it("denies the owner bypass for another tenant's item", async () => {
        const args = makeArgs({ item: { _id: ITEM, tenantId: TENANT_B, createdBy: "ut1" } });
        expect(await checkUpdatePermission(args)).toBe(false);
        expect(hasUserMembership).not.toHaveBeenCalled();
    });

    it("denies when the item has no tenant", async () => {
        expect(await checkUpdatePermission(makeArgs({ item: { _id: ITEM } }))).toBe(false);
        expect(await checkUpdatePermission(makeArgs({ item: null }))).toBe(false);
    });

    it("treats a tenants doc as owned by itself", async () => {
        const args = makeArgs({ category: "tenants", item: { _id: TENANT_A } });
        expect(await checkUpdatePermission(args)).toBe(true);
    });
});
