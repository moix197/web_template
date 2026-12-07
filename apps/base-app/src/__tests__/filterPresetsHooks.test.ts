/**
 * The filterPresets lifecycle hooks, run through the hook engine the way the
 * create route runs them (DI model / read mocks, no DB).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

const updateManyInDb = vi.hoisted(() => vi.fn());
vi.mock("@moix197/db/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/db/server")>()),
    updateManyInDb,
}));

import { runConfigActions } from "@moix197/helpers/server";
import filterPresets from "@/data/config/filterPresets";
import type { Models } from "@moix197/db/server";
import { makeFakeModel } from "../../../../packages/db/src/__tests__/fakes";

const TENANT_ID = "64b000000000000000000001";
const MEMBER_ID = "64b0000000000000000000a1";

const user = { userTenant: { _id: MEMBER_ID, tenantId: { _id: TENANT_ID } } };

function makeCountingModel(count: number) {
    const query = {
        session: () => query,
        then: (resolve: (n: number) => unknown) => Promise.resolve(count).then(resolve),
    };
    return Object.assign(makeFakeModel(), { countDocuments: vi.fn(() => query) });
}

function createPreset(models: Models) {
    return runConfigActions({
        config: filterPresets.beforeNew,
        values: { name: "Mine", category: "tasks", filters: {}, tenantId: TENANT_ID },
        user,
        getCb: vi.fn(),
        models,
    });
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("filterPresets beforeNew: 5 presets per member per category", () => {
    it("rejects a 6th preset, counting filterPresets (not the preset's target category)", async () => {
        const presets = makeCountingModel(5);
        const tasks = makeCountingModel(0);
        await expect(createPreset({ filterPresets: presets, tasks })).rejects.toThrow("Maximum of 5 items allowed");
        expect(tasks.countDocuments).not.toHaveBeenCalled();
        expect(presets.countDocuments).toHaveBeenCalledWith({
            userTenantId: MEMBER_ID,
            category: "tasks",
            tenantId: TENANT_ID,
        });
    });

    it("allows a 5th preset", async () => {
        const presets = makeCountingModel(4);
        const { resultValues } = await createPreset({ filterPresets: presets });
        expect(resultValues).toEqual(expect.objectContaining({ userTenantId: MEMBER_ID, isDefault: false }));
    });
});

describe("filterPresets forms.update.beforeUpdate: one default per member per category", () => {
    const PRESET_A = "64b0000000000000000000p1";
    const PRESET_B = "64b0000000000000000000p2";

    /** Simulates /api/update: only the changed fields + _id + server tenantId. */
    function updatePreset(id: string, data: Record<string, unknown>, stored: Record<string, unknown>) {
        const getCb = vi.fn().mockResolvedValue(stored);
        const result = runConfigActions({
            config: filterPresets.forms.update.beforeUpdate,
            values: { ...data, _id: id, tenantId: TENANT_ID },
            changedFields: Object.keys(data),
            user,
            getCb,
            models: { filterPresets: makeFakeModel() },
        });
        return { getCb, result };
    }

    it("making a second preset default un-defaults the first (same member + category)", async () => {
        const stored = { _id: PRESET_B, userTenantId: MEMBER_ID, category: "tasks", tenantId: TENANT_ID };
        const { getCb, result } = updatePreset(PRESET_B, { isDefault: true }, stored);
        const { resultValues } = await result;
        expect(getCb).toHaveBeenCalledWith(expect.objectContaining({ category: "filterPresets", data: { _id: PRESET_B } }));
        expect(updateManyInDb).toHaveBeenCalledTimes(1);
        expect(updateManyInDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "filterPresets",
                filter: { isDefault: true, userTenantId: MEMBER_ID, category: "tasks", tenantId: TENANT_ID },
                update: { isDefault: false },
            }),
        );
        expect(resultValues).toEqual(expect.objectContaining({ isDefault: true, userTenantId: MEMBER_ID, category: "tasks" }));
    });

    it("a rename (no isDefault) touches no other preset and reads nothing", async () => {
        const { getCb, result } = updatePreset(PRESET_A, { name: "Renamed" }, {});
        await result;
        expect(getCb).not.toHaveBeenCalled();
        expect(updateManyInDb).not.toHaveBeenCalled();
    });
});
