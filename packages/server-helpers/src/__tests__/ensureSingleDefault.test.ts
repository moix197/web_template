import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@moix197/db/server", () => ({
    updateManyInDb: vi.fn().mockResolvedValue({ modifiedCount: 1 }),
    updateItemFromDb: vi.fn(),
    updateDocument: vi.fn(),
    isTenantScopedModel: vi.fn(() => true),
}));

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

import { updateManyInDb } from "@moix197/db/server";
import type { HookAction } from "@moix197/helpers";
import type { HookUserContext, HookUserTenant } from "../hookEngineTypes";
import type { HookRead } from "../tenantPinnedRead";
import { runConfigActions } from "../../addValuesFromConfig";
import { makeFakeModel } from "./testFakes";
import { buildSingleDefaultFilter, type EnsureSingleDefaultHook } from "../ensureSingleDefault";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const OTHER_TENANT = "64b7f0c2a1b2c3d4e5f60799";
const MEMBER = "64b7f0c2a1b2c3d4e5f60720";
const PRESET = "64b7f0c2a1b2c3d4e5f60721";

const HOOK: EnsureSingleDefaultHook = {
    type: "ensureSingleDefault",
    category: "filterPresets",
    scopeFields: ["userTenantId", "tenantId", "category"],
};

function makeUser(tenantId: HookUserTenant["tenantId"] = { _id: TENANT, industry: "photography" }): HookUserContext {
    return { userTenant: { _id: MEMBER, tenantId } };
}

function makeValues(overrides: Record<string, unknown> = {}) {
    return {
        _id: PRESET,
        tenantId: TENANT,
        userTenantId: MEMBER,
        category: "tasks",
        isDefault: true,
        ...overrides,
    };
}

function run(values: Record<string, unknown>, user: HookUserContext = makeUser(), config: HookAction[] = [HOOK]) {
    return runConfigActions({
        config,
        values,
        user,
        getCb: vi.fn<HookRead>(),
        models: { filterPresets: makeFakeModel(), tasks: makeFakeModel() },
    });
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("ensureSingleDefault", () => {
    it("unsets defaults only inside the caller's server tenant and full scope", async () => {
        await run(makeValues());
        expect(updateManyInDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "filterPresets",
                filter: { isDefault: true, userTenantId: MEMBER, category: "tasks", tenantId: TENANT },
                update: { isDefault: false },
            }),
        );
    });

    it("server tenant wins over a tenantId in the item values (cross-tenant isolation)", async () => {
        await run(makeValues({ tenantId: OTHER_TENANT }));
        const { filter } = vi.mocked(updateManyInDb).mock.calls[0]![0];
        expect(filter.tenantId).toBe(TENANT);
    });

    it("targets the hook's model, not the preset's own `category` value", async () => {
        await run(makeValues({ category: "tasks" }));
        expect(vi.mocked(updateManyInDb).mock.calls[0]![0].category).toBe("filterPresets");
    });

    it("fails closed when a scope field is missing (no tenant-wide unset)", async () => {
        await expect(run(makeValues({ userTenantId: undefined }))).rejects.toThrow(/userTenantId/);
        expect(updateManyInDb).not.toHaveBeenCalled();
    });

    it("fails closed without a server tenant", async () => {
        await expect(run(makeValues(), { userTenant: {} })).rejects.toThrow(/tenant is required/);
        expect(updateManyInDb).not.toHaveBeenCalled();
    });

    it("fails closed when the hook names no model", async () => {
        await expect(
            run(makeValues(), makeUser(), [{ type: "ensureSingleDefault", scopeFields: ["userTenantId"] }]),
        ).rejects.toThrow(/no model/);
        expect(updateManyInDb).not.toHaveBeenCalled();
    });

    it("propagates write errors instead of swallowing them", async () => {
        vi.mocked(updateManyInDb).mockRejectedValueOnce(new Error("write failed"));
        await expect(run(makeValues())).rejects.toThrow("write failed");
    });

    it("does nothing when isDefault is not being set to true", async () => {
        await run(makeValues({ isDefault: false }));
        expect(updateManyInDb).not.toHaveBeenCalled();
    });

    it("accepts an unpopulated membership tenant id", () => {
        expect(buildSingleDefaultFilter(HOOK, makeValues(), makeUser(TENANT))).toEqual(
            expect.objectContaining({ tenantId: TENANT }),
        );
    });
});
