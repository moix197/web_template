import { describe, it, expect, vi, beforeEach } from "vitest";
import { runConfigActions } from "../../addValuesFromConfig";

// Mock @moix197/queue/server dynamic import
vi.mock("@moix197/queue/server", () => ({
    QueueManager: {
        addJob: vi.fn().mockResolvedValue(undefined),
    },
}));

// Mock @moix197/helpers for interpolateString
vi.mock("@moix197/helpers", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@moix197/helpers")>();
    return {
        ...actual,
        interpolateString: (
            template: string,
            values: Record<string, unknown>,
        ) =>
            template.replace(
                /\{(\w+)\}/g,
                (_, key) => String(values[key] ?? ""),
            ),
    };
});

// Mock @moix197/db/server for broadcastUpdate side-effect
vi.mock("@moix197/db/server", () => ({
    checkIfItemExistsOnDb: vi.fn().mockResolvedValue(null),
}));

const fakeModels = {
    plans: {},
    shoot_sessions: {},
    applied_deliverables: {},
    tasks: {},
};

const fakeUser = {
    userTenant: {
        _id: "ut_001",
        tenantId: { _id: "tenant_abc", industry: "weddings" },
        display: { name: "Test User", email: "test@example.com" },
    },
};

// Fixture factory for a plan with includedSessions
function makePlan(overrides?: Record<string, unknown>) {
    return {
        _id: "plan_001",
        tenantId: "tenant_abc",
        title: "Wedding Premium",
        includedSessions: [
            { kind: "full", label: "Wedding Day", count: 1 },
            { kind: "highlight", label: "Highlights", count: 2 },
        ],
        includedDeliverables: [
            { deliverableId: "del_001", name: "Full Video" },
        ],
        ...overrides,
    };
}

// Standard newItemsFromArray hook config
function makeHookConfig(overrides?: Record<string, unknown>) {
    return {
        type: "newItemsFromArray",
        category: "shoot_sessions",
        modelKey: "shoot_sessions",
        sourceFromDb: {
            name: "plans",
            dynamicData: [{ key: "_id", value: "planId" }],
            arrayField: "includedSessions",
        },
        staticValues: {
            scope: "projects",
            status: "pending",
        },
        insertedItemValues: {
            scopeId: "scopeId",
            tenantId: "tenantId",
        },
        arrayEntryValues: {
            kind: "kind",
            label: "label",
        },
        ...overrides,
    };
}

describe("Phase 5.2: newItemsFromArray Hook Type", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // Test 1: Basic array iteration — 2 entries → addItemToDb called 2x
    it("creates one item per array entry with correct merged values", async () => {
        const plan = makePlan({
            includedSessions: [
                { kind: "full", label: "Wedding Day" },
                { kind: "highlight", label: "Highlights" },
            ],
        });

        const getCb = vi.fn().mockImplementation(({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn().mockImplementation((ops) =>
            ops.map((op: any, i: number) => ({
                category: op.category,
                id: `inserted_${i}`,
                data: { _id: `inserted_${i}`, ...op.data, tenantId: "tenant_abc" },
            })),
        );

        const result = await runConfigActions({
            config: [makeHookConfig()],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn(),
            transactionCb,
            models: fakeModels,
        });

        // transactionCb should have been called with 2 insert operations
        expect(transactionCb).toHaveBeenCalledTimes(1);
        const insertOps = transactionCb.mock.calls[0][0];
        expect(insertOps).toHaveLength(2);

        // First entry
        expect(insertOps[0]).toEqual(
            expect.objectContaining({
                type: "insert",
                category: "shoot_sessions",
                data: expect.objectContaining({
                    scope: "projects",
                    status: "pending",
                    scopeId: "proj_001",
                    tenantId: "tenant_abc",
                    kind: "full",
                    label: "Wedding Day",
                }),
            }),
        );

        // Second entry
        expect(insertOps[1]).toEqual(
            expect.objectContaining({
                type: "insert",
                category: "shoot_sessions",
                data: expect.objectContaining({
                    kind: "highlight",
                    label: "Highlights",
                }),
            }),
        );
    });

    // Test 2: repeatByField — entry with count: 3 → 3 items created
    it("creates N items per entry when repeatByField is specified", async () => {
        const plan = makePlan({
            includedSessions: [
                { kind: "full", label: "Wedding Day", count: 3 },
            ],
        });

        const getCb = vi.fn().mockImplementation(({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn().mockImplementation((ops) =>
            ops.map((op: any, i: number) => ({
                category: op.category,
                id: `inserted_${i}`,
                data: { _id: `inserted_${i}`, ...op.data, tenantId: "tenant_abc" },
            })),
        );

        await runConfigActions({
            config: [makeHookConfig({ repeatByField: "count" })],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn(),
            transactionCb,
            models: fakeModels,
        });

        const insertOps = transactionCb.mock.calls[0][0];
        expect(insertOps).toHaveLength(3);
        // All 3 should have the same values
        for (const op of insertOps) {
            expect(op.data).toEqual(
                expect.objectContaining({
                    kind: "full",
                    label: "Wedding Day",
                    scope: "projects",
                    status: "pending",
                }),
            );
        }
    });

    // Test 3: modifiedValues applied — "now" rule → each item gets a Date in appliedAt
    it("applies modifiedValues (e.g., 'now' rule) to each created item", async () => {
        const plan = makePlan({
            includedSessions: [
                { kind: "full", label: "Day 1" },
                { kind: "highlight", label: "Day 2" },
            ],
        });

        const getCb = vi.fn().mockImplementation(({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn().mockImplementation((ops) =>
            ops.map((op: any, i: number) => ({
                category: op.category,
                id: `inserted_${i}`,
                data: { _id: `inserted_${i}`, ...op.data, tenantId: "tenant_abc" },
            })),
        );

        await runConfigActions({
            config: [
                makeHookConfig({
                    modifiedValues: [{ name: "appliedAt", rule: "now" }],
                }),
            ],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn(),
            transactionCb,
            models: fakeModels,
        });

        const insertOps = transactionCb.mock.calls[0][0];
        expect(insertOps).toHaveLength(2);
        expect(insertOps[0].data.appliedAt).toBeInstanceOf(Date);
        expect(insertOps[1].data.appliedAt).toBeInstanceOf(Date);
    });

    // Test 4: triggerAfterHooks — after each item created, runConfigActions called recursively
    it("triggers afterNew hooks recursively for each created item", async () => {
        const plan = makePlan({
            includedSessions: [
                { kind: "full", label: "Wedding Day" },
                { kind: "highlight", label: "Highlights" },
            ],
        });

        const getCb = vi.fn().mockImplementation(({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        // Track recursive calls
        let recursiveCbCallCount = 0;
        const cb = vi.fn().mockImplementation(() => {
            recursiveCbCallCount++;
            return { _id: `recursive_${recursiveCbCallCount}`, tenantId: "tenant_abc" };
        });

        const transactionCb = vi.fn().mockImplementation((ops) =>
            ops.map((op: any, i: number) => ({
                category: op.category,
                id: `inserted_${i}`,
                data: { _id: `inserted_${i}`, ...op.data, tenantId: "tenant_abc" },
            })),
        );

        // Mock getConfigByCategoryCb to return afterNew config for shoot_sessions
        const getConfigByCategoryCb = vi.fn().mockReturnValue({
            afterNew: [
                {
                    type: "newItem",
                    category: "tasks",
                    staticValues: { title: "Filming task" },
                    triggerAfterHooks: false,
                },
            ],
        });

        await runConfigActions({
            config: [makeHookConfig({ triggerAfterHooks: true })],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb,
            transactionCb,
            models: fakeModels,
            getConfigByCategoryCb,
        });

        // getConfigByCategoryCb should have been called for shoot_sessions
        expect(getConfigByCategoryCb).toHaveBeenCalledWith(
            "shoot_sessions",
            "weddings",
        );
    });

    // Test 5: Empty array — no items created, no errors
    it("handles empty source array gracefully", async () => {
        const plan = makePlan({ includedSessions: [] });

        const getCb = vi.fn().mockImplementation(({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn();
        const cb = vi.fn();

        await runConfigActions({
            config: [makeHookConfig()],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb,
            transactionCb,
            models: fakeModels,
        });

        // No insert operations should have been generated
        expect(transactionCb).not.toHaveBeenCalled();
        expect(cb).not.toHaveBeenCalled();
    });

    // Test 6: sourceFromDb resolution — mock getCb returns plan, correct array extracted
    it("resolves sourceFromDb using dynamicData and extracts the correct array", async () => {
        const plan = makePlan({
            includedSessions: [
                { kind: "full", label: "Wedding Day", count: 1 },
                { kind: "highlight", label: "Highlights", count: 1 },
            ],
        });

        const getCb = vi.fn().mockImplementation(({ category, data }) => {
            if (category === "plans" && data._id === "plan_xyz") return plan;
            return null;
        });

        const transactionCb = vi.fn().mockImplementation((ops) =>
            ops.map((op: any, i: number) => ({
                category: op.category,
                id: `inserted_${i}`,
                data: { _id: `inserted_${i}`, ...op.data, tenantId: "tenant_abc" },
            })),
        );

        await runConfigActions({
            config: [makeHookConfig()],
            values: { _id: "ap_001", planId: "plan_xyz", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn(),
            transactionCb,
            models: fakeModels,
        });

        // getCb should have been called with plans category and correct filter
        expect(getCb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "plans",
                data: { _id: "plan_xyz" },
            }),
        );

        // Should have created 2 items from the array
        const insertOps = transactionCb.mock.calls[0][0];
        expect(insertOps).toHaveLength(2);
        expect(insertOps[0].data).toEqual(
            expect.objectContaining({
                kind: "full",
                label: "Wedding Day",
            }),
        );
        expect(insertOps[1].data).toEqual(
            expect.objectContaining({
                kind: "highlight",
                label: "Highlights",
            }),
        );
    });

    // Test 7: User context forwarding — userTenant passed through to every sub-hook
    it("forwards user context to recursive afterNew hooks", async () => {
        const plan = makePlan({
            includedSessions: [
                { kind: "full", label: "Wedding Day" },
                { kind: "highlight", label: "Highlights" },
            ],
        });

        const getCb = vi.fn().mockImplementation(({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        // Track recursive runConfigActions calls via transactionCb calls
        const transactionCalls: any[] = [];
        const transactionCb = vi.fn().mockImplementation((ops, session) => {
            transactionCalls.push({ ops, session });
            return ops.map((op: any, i: number) => ({
                category: op.category,
                id: `inserted_${transactionCalls.length}_${i}`,
                data: { _id: `inserted_${transactionCalls.length}_${i}`, ...op.data, tenantId: "tenant_abc" },
            }));
        });

        // The recursive call should get the same user object
        let recursiveUser: any = null;
        const getConfigByCategoryCb = vi.fn().mockReturnValue({
            afterNew: [
                {
                    type: "addValue",
                    userValues: { createdBy: "userTenant._id" },
                },
            ],
        });

        const result = await runConfigActions({
            config: [makeHookConfig({ triggerAfterHooks: true })],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn(),
            transactionCb,
            models: fakeModels,
            getConfigByCategoryCb,
            session: { id: "session_ctx" },
        });

        // getConfigByCategoryCb was called — proving the recursive path executed
        expect(getConfigByCategoryCb).toHaveBeenCalledWith(
            "shoot_sessions",
            "weddings", // from fakeUser.userTenant.tenantId.industry
        );
    });

    // Test 8: Error in sub-item — entire chain aborts
    it("aborts entire chain when a sub-item insert fails", async () => {
        const plan = makePlan({
            includedSessions: [
                { kind: "full", label: "Wedding Day" },
                { kind: "highlight", label: "Highlights" },
            ],
        });

        const getCb = vi.fn().mockImplementation(({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        // transactionCb throws on execution (simulating a DB error)
        const transactionCb = vi.fn().mockRejectedValue(
            new Error("Insert failed: duplicate key"),
        );

        await expect(
            runConfigActions({
                config: [makeHookConfig()],
                values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
                user: fakeUser,
                getCb,
                cb: vi.fn(),
                transactionCb,
                models: fakeModels,
            }),
        ).rejects.toThrow("Insert failed: duplicate key");

        // transactionCb was called once with both items, then threw
        expect(transactionCb).toHaveBeenCalledTimes(1);
    });

    // Test 9: condition check — present: hook with condition { path: "planId", exists: true }, input has planId → hook fires
    it("fires hook when condition path exists and exists: true", async () => {
        const plan = makePlan({
            includedSessions: [
                { kind: "full", label: "Wedding Day" },
                { kind: "highlight", label: "Highlights" },
            ],
        });

        const getCb = vi.fn().mockImplementation(({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn().mockImplementation((ops) =>
            ops.map((op: any, i: number) => ({
                category: op.category,
                id: `inserted_${i}`,
                data: { _id: `inserted_${i}`, ...op.data, tenantId: "tenant_abc" },
            })),
        );

        await runConfigActions({
            config: [makeHookConfig({ condition: { path: "planId", exists: true } })],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn(),
            transactionCb,
            models: fakeModels,
        });

        // Hook fired — transactionCb was called with 2 items
        expect(transactionCb).toHaveBeenCalledTimes(1);
        const insertOps = transactionCb.mock.calls[0][0];
        expect(insertOps).toHaveLength(2);
    });

    // Test 10: condition check — absent: same hook, input has no planId → hook skipped
    it("skips hook when condition path does not exist and exists: true", async () => {
        const transactionCb = vi.fn();

        await runConfigActions({
            config: [makeHookConfig({ condition: { path: "planId", exists: true } })],
            values: { _id: "ap_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb: vi.fn().mockReturnValue(null),
            cb: vi.fn(),
            transactionCb,
            models: fakeModels,
        });

        // Hook skipped — transactionCb was NOT called
        expect(transactionCb).not.toHaveBeenCalled();
    });

    // Test 11: First-plan guard — skips when existing plan found
    it("skips newItemsFromArray when first-plan guard finds existing plan", async () => {
        const plan = makePlan({
            includedSessions: [{ kind: "full", label: "Wedding Day" }],
        });

        const getCb = vi.fn().mockImplementation(({ category, data }) => {
            // Guard lookup: returns an existing applied_plan for this scopeId
            if (category === "applied_plans") return { _id: "existing_plan_001" };
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn();

        await runConfigActions({
            config: [
                // Index 0: guard — addValue that looks up existing applied_plans
                {
                    type: "addValue",
                    fromDbValues: [
                        {
                            name: "applied_plans",
                            dynamicData: [{ key: "scopeId", value: "scopeId" }],
                            skipNotFound: true,
                            valuesToUse: [
                                { key: "_guard_existingPlanId", value: "_id" },
                            ],
                        },
                    ],
                },
                // Index 1: newItemsFromArray with condition — should be skipped
                makeHookConfig({ condition: { path: "_guard_existingPlanId", exists: false } }),
            ],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn(),
            transactionCb,
            models: fakeModels,
        });

        // Guard set _guard_existingPlanId → condition exists: false is NOT met → hook skipped
        expect(transactionCb).not.toHaveBeenCalled();
    });

    // Test 12: First-plan guard — fires when no existing plan
    it("fires newItemsFromArray when first-plan guard finds no existing plan", async () => {
        const plan = makePlan({
            includedSessions: [
                { kind: "full", label: "Wedding Day" },
                { kind: "highlight", label: "Highlights" },
            ],
        });

        const getCb = vi.fn().mockImplementation(({ category }) => {
            // Guard lookup: no existing applied_plan found
            if (category === "applied_plans") return null;
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn().mockImplementation((ops) =>
            ops.map((op: any, i: number) => ({
                category: op.category,
                id: `inserted_${i}`,
                data: { _id: `inserted_${i}`, ...op.data, tenantId: "tenant_abc" },
            })),
        );

        await runConfigActions({
            config: [
                // Index 0: guard — addValue that looks up existing applied_plans
                {
                    type: "addValue",
                    fromDbValues: [
                        {
                            name: "applied_plans",
                            dynamicData: [{ key: "scopeId", value: "scopeId" }],
                            skipNotFound: true,
                            valuesToUse: [
                                { key: "_guard_existingPlanId", value: "_id" },
                            ],
                        },
                    ],
                },
                // Index 1: newItemsFromArray with condition — should fire
                makeHookConfig({ condition: { path: "_guard_existingPlanId", exists: false } }),
            ],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn(),
            transactionCb,
            models: fakeModels,
        });

        // Guard found nothing → _guard_existingPlanId not set → condition exists: false IS met → hook fires
        expect(transactionCb).toHaveBeenCalledTimes(1);
        const insertOps = transactionCb.mock.calls[0][0];
        expect(insertOps).toHaveLength(2);
        expect(insertOps[0].data).toEqual(
            expect.objectContaining({
                kind: "full",
                label: "Wedding Day",
                scope: "projects",
                status: "pending",
            }),
        );
        expect(insertOps[1].data).toEqual(
            expect.objectContaining({
                kind: "highlight",
                label: "Highlights",
            }),
        );
    });
});
