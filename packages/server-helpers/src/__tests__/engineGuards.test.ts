/** Validation hook actions of the engine (`validateItemsLimit`, ...). */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { HookAction } from "@moix197/helpers";
import type { Filter } from "@moix197/db/server";
import { runConfigActions } from "../../addValuesFromConfig";
import type { HookUserContext } from "../hookEngineTypes";
import type { HookRead } from "../tenantPinnedRead";
import { makeFakeModel } from "./testFakes";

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
    return Object.assign(makeFakeModel(), { countDocuments });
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

describe("preventDuplicateCreate", () => {
    const DUP_HOOK: HookAction = {
        type: "preventDuplicateCreate",
        category: "interests",
        matchFields: { userTenantId: "userTenantId", scopeId: "scopeId", scope: "scope" },
        errorMessage: "You already have an interest for this item",
    };
    const SCOPE_ID = "64b7f0c2a1b2c3d4e5f60740";

    function runDup(values: Record<string, unknown>, getCb = vi.fn<HookRead>().mockResolvedValue(null)) {
        return {
            getCb,
            result: runConfigActions({ config: [DUP_HOOK], values, user: makeUser(), getCb, models: {} }),
        };
    }

    it("matches on the resolved values", async () => {
        const { getCb, result } = runDup(
            { userTenantId: MEMBER, scopeId: SCOPE_ID, scope: "projects", tenantId: TENANT },
            vi.fn<HookRead>().mockResolvedValue({ _id: "existing" }),
        );
        await expect(result).rejects.toThrow("You already have an interest for this item");
        expect(getCb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "interests",
                data: { userTenantId: MEMBER, scopeId: SCOPE_ID, scope: "projects" },
            }),
        );
    });

    it("rejects when a match field is absent instead of comparing against the path string", async () => {
        const { getCb, result } = runDup({ userTenantId: MEMBER, scope: "projects", tenantId: TENANT });
        await expect(result).rejects.toThrow('match field "scopeId" (scopeId) is missing');
        expect(getCb).not.toHaveBeenCalled();
    });

    it("rejects an empty-string match field", async () => {
        const { getCb, result } = runDup({ userTenantId: MEMBER, scopeId: "", scope: "projects", tenantId: TENANT });
        await expect(result).rejects.toThrow('match field "scopeId"');
        expect(getCb).not.toHaveBeenCalled();
    });
});

describe("validateStatusTransition", () => {
    const TRANSITION_HOOK: HookAction = {
        type: "validateStatusTransition",
        category: "invoices",
        lookupFilter: { _id: "_id", tenantId: "tenantId", kind: "one_time" },
        allowedTransitions: { draft: ["sent"] },
    };
    const INVOICE = "64b7f0c2a1b2c3d4e5f60750";

    it("keeps literal strings (kind) and resolves paths", async () => {
        const getCb = vi.fn<HookRead>().mockResolvedValue({ _id: INVOICE, status: "draft" });
        await runConfigActions({
            config: [TRANSITION_HOOK],
            values: { _id: INVOICE, tenantId: TENANT, status: "sent" },
            user: makeUser(),
            getCb,
            models: {},
        });
        expect(getCb).toHaveBeenCalledWith(
            expect.objectContaining({ data: { _id: INVOICE, tenantId: TENANT, kind: "one_time" } }),
        );
    });

    it("fails closed with an error naming the unresolved lookup keys", async () => {
        const getCb = vi.fn<HookRead>().mockResolvedValue(null);
        await expect(
            runConfigActions({
                config: [TRANSITION_HOOK],
                values: { tenantId: TENANT, status: "sent" },
                user: makeUser(),
                getCb,
                models: {},
            }),
        ).rejects.toThrow(/not found for status transition validation on "invoices" \(.*used as literals: _id, kind\)/);
    });

    it("rejects before any read when the default {_id} lookup has no _id", async () => {
        const getCb = vi.fn<HookRead>();
        await expect(
            runConfigActions({
                config: [{ type: "validateStatusTransition", category: "tenants", allowedTransitions: {} }],
                values: { status: "active" },
                user: makeUser(),
                getCb,
                models: {},
            }),
        ).rejects.toThrow('Status transition validation on "tenants" needs the item _id.');
        expect(getCb).not.toHaveBeenCalled();
    });
});
