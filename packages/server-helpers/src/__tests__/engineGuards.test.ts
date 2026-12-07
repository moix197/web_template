/** Validation hook actions of the engine (`validateItemsLimit`, ...). */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { HookAction } from "@moix197/helpers";
import type { Filter } from "@moix197/db/server";
import { runConfigActions } from "../../addValuesFromConfig";
import type { HookUserContext } from "../hookEngineTypes";
import type { HookRead } from "../tenantPinnedRead";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const OTHER_TENANT = "64b7f0c2a1b2c3d4e5f60799";
const MEMBER = "64b7f0c2a1b2c3d4e5f60720";

function makeUser(): HookUserContext {
    return { userTenant: { _id: MEMBER, tenantId: { _id: TENANT, industry: "weddings" } } };
}

/** A model whose countDocuments resolves to `count` (thenable query with `.session`). */
function makeCountingModel(count: number) {
    const countDocuments = vi.fn((filter: Filter) => {
        void filter;
        const query = {
            session: () => query,
            then: (resolve: (n: number) => unknown) => Promise.resolve(count).then(resolve),
        };
        return query;
    });
    return { countDocuments };
}

const LIMIT_HOOK: HookAction = {
    type: "validateItemsLimit",
    category: "filterPresets",
    maxItems: 5,
    scopeFields: ["userTenantId", "tenantId", "category"],
};

function makePresetValues(overrides: Record<string, unknown> = {}) {
    return { name: "Mine", userTenantId: MEMBER, tenantId: TENANT, category: "tasks", ...overrides };
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("validateItemsLimit", () => {
    it("counts the action's model, never the model named by the item's `category` field", async () => {
        const presets = makeCountingModel(5);
        const tasks = makeCountingModel(0);
        await expect(
            runConfigActions({
                config: [LIMIT_HOOK],
                values: makePresetValues(),
                user: makeUser(),
                getCb: vi.fn<HookRead>(),
                models: { filterPresets: presets, tasks },
            }),
        ).rejects.toThrow("Maximum of 5 items allowed");
        expect(tasks.countDocuments).not.toHaveBeenCalled();
        expect(presets.countDocuments).toHaveBeenCalledWith({
            userTenantId: MEMBER,
            category: "tasks",
            tenantId: TENANT,
        });
    });

    it("allows the create under the limit", async () => {
        const presets = makeCountingModel(4);
        await runConfigActions({
            config: [LIMIT_HOOK],
            values: makePresetValues(),
            user: makeUser(),
            getCb: vi.fn<HookRead>(),
            models: { filterPresets: presets },
        });
        expect(presets.countDocuments).toHaveBeenCalledTimes(1);
    });

    it("pins the count to the server tenant, ignoring a client tenantId", async () => {
        const presets = makeCountingModel(0);
        await runConfigActions({
            config: [LIMIT_HOOK],
            values: makePresetValues({ tenantId: OTHER_TENANT }),
            user: makeUser(),
            getCb: vi.fn<HookRead>(),
            models: { filterPresets: presets },
        });
        expect(presets.countDocuments).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT }));
    });

    it("throws instead of widening when the server tenant is missing", async () => {
        const presets = makeCountingModel(0);
        await expect(
            runConfigActions({
                config: [LIMIT_HOOK],
                values: makePresetValues(),
                user: { userTenant: { _id: MEMBER } },
                getCb: vi.fn<HookRead>(),
                models: { filterPresets: presets },
            }),
        ).rejects.toThrow("A tenant is required");
        expect(presets.countDocuments).not.toHaveBeenCalled();
    });

    it("throws when a scope field is missing", async () => {
        const presets = makeCountingModel(0);
        await expect(
            runConfigActions({
                config: [LIMIT_HOOK],
                values: makePresetValues({ category: "" }),
                user: makeUser(),
                getCb: vi.fn<HookRead>(),
                models: { filterPresets: presets },
            }),
        ).rejects.toThrow('scope field "category" is missing');
        expect(presets.countDocuments).not.toHaveBeenCalled();
    });

    it("throws when the action's model is not registered", async () => {
        await expect(
            runConfigActions({
                config: [LIMIT_HOOK],
                values: makePresetValues(),
                user: makeUser(),
                getCb: vi.fn<HookRead>(),
                models: { tasks: makeCountingModel(0) },
            }),
        ).rejects.toThrow('no model for "filterPresets"');
    });
});
