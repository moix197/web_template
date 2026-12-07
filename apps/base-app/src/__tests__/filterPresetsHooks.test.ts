/**
 * The filterPresets lifecycle hooks, run through the hook engine the way the
 * create route runs them (DI model / read mocks, no DB).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

import { runConfigActions } from "@moix197/helpers/server";
import filterPresets from "@/data/config/filterPresets";

const TENANT_ID = "64b000000000000000000001";
const MEMBER_ID = "64b0000000000000000000a1";

const user = { userTenant: { _id: MEMBER_ID, tenantId: { _id: TENANT_ID } } };

function makeCountingModel(count: number) {
    const query = {
        session: () => query,
        then: (resolve: (n: number) => unknown) => Promise.resolve(count).then(resolve),
    };
    return { countDocuments: vi.fn(() => query) };
}

function createPreset(models: Record<string, unknown>) {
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
