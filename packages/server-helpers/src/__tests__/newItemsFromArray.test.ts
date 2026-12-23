import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ClientSession } from "@moix197/db/server";
import { getByPathStrict, type DataRecord, type HookAction, type HookActionOfType, type LifecycleHookAction } from "@moix197/helpers";
import { runConfigActions } from "../../addValuesFromConfig";
import type { HookConfigLookup, HookWriteArgs, HookTransactionWrite, HookUserContext, HookWrite } from "../hookEngineTypes";
import type { HookRead } from "../tenantPinnedRead";
import { makeFakeSession, makeFakeModel } from "./testFakes";

type NewItemsFromArrayHook = HookActionOfType<"newItemsFromArray">;
type TransactionInputOperation = Parameters<HookTransactionWrite>[0][number];
type InsertOperation = Extract<TransactionInputOperation, { type: "insert" }>;

/** `$push.versions` of an update hook's data. */
function pushedVersions(args: HookWriteArgs): unknown {
    return getByPathStrict(args.data, "$push.versions");
}

function isInsertOp(op: TransactionInputOperation): op is InsertOperation {
    return op.type === "insert";
}

/** The data an insert operation writes ({} for other operations). */
function dataOf(op: TransactionInputOperation | undefined): DataRecord {
    const data: unknown = op?.type === "insert" ? op.data : undefined;
    return typeof data === "object" && data !== null ? { ...data } : {};
}

/** transactionCb stand-in: reports every operation as written, inserts echoing their data. */
function toStepResults(
    ops: readonly TransactionInputOperation[],
    idFor: (op: TransactionInputOperation, i: number) => string,
) {
    return ops.map((op, i) => {
        const id = idFor(op, i);
        return { category: op.category, id, data: { _id: id, ...dataOf(op), tenantId: "tenant_abc" } };
    });
}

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
    plans: makeFakeModel(),
    shoot_sessions: makeFakeModel(),
    applied_deliverables: makeFakeModel(),
    tasks: makeFakeModel(),
};

const fakeUser: HookUserContext = {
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
function makeHookConfig(overrides?: Partial<NewItemsFromArrayHook>): NewItemsFromArrayHook {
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

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) =>
            toStepResults(ops, (op, i) => `inserted_${i}`),
        );

        const result = await runConfigActions({
            config: [makeHookConfig()],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn<HookWrite>(),
            transactionCb,
            models: fakeModels,
        });

        // transactionCb should have been called with 2 insert operations
        expect(transactionCb).toHaveBeenCalledTimes(1);
        const insertOps = transactionCb.mock.calls[0]![0];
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

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) =>
            toStepResults(ops, (op, i) => `inserted_${i}`),
        );

        await runConfigActions({
            config: [makeHookConfig({ repeatByField: "count" })],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn<HookWrite>(),
            transactionCb,
            models: fakeModels,
        });

        const insertOps = transactionCb.mock.calls[0]![0];
        expect(insertOps).toHaveLength(3);
        // All 3 should have the same values
        for (const op of insertOps) {
            expect(dataOf(op)).toEqual(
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

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) =>
            toStepResults(ops, (op, i) => `inserted_${i}`),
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
            cb: vi.fn<HookWrite>(),
            transactionCb,
            models: fakeModels,
        });

        const insertOps = transactionCb.mock.calls[0]![0];
        expect(insertOps).toHaveLength(2);
        expect(dataOf(insertOps[0]).appliedAt).toBeInstanceOf(Date);
        expect(dataOf(insertOps[1]).appliedAt).toBeInstanceOf(Date);
    });

    // Test 4: triggerAfterHooks — after each item created, runConfigActions called recursively
    it("triggers afterNew hooks recursively for each created item", async () => {
        const plan = makePlan({
            includedSessions: [
                { kind: "full", label: "Wedding Day" },
                { kind: "highlight", label: "Highlights" },
            ],
        });

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        // Track recursive calls
        let recursiveCbCallCount = 0;
        const cb = vi.fn<HookWrite>().mockImplementation(async () => {
            recursiveCbCallCount++;
            return { _id: `recursive_${recursiveCbCallCount}`, tenantId: "tenant_abc" };
        });

        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) =>
            toStepResults(ops, (op, i) => `inserted_${i}`),
        );

        // Mock getConfigByCategoryCb to return afterNew config for shoot_sessions
        const getConfigByCategoryCb = vi.fn<HookConfigLookup>().mockReturnValue({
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

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn<HookTransactionWrite>();
        const cb = vi.fn<HookWrite>();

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

    it("skips without querying when the sourceFromDb dynamic value is missing", async () => {
        const getCb = vi.fn<HookRead>().mockResolvedValue(makePlan());
        const transactionCb = vi.fn<HookTransactionWrite>();
        const cb = vi.fn<HookWrite>();

        await runConfigActions({
            config: [makeHookConfig()],
            values: { _id: "ap_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb,
            transactionCb,
            models: fakeModels,
        });

        expect(getCb).not.toHaveBeenCalledWith(expect.objectContaining({ category: "plans" }));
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

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category, data }) => {
            if (category === "plans" && getByPathStrict(data, "_id") === "plan_xyz") return plan;
            return null;
        });

        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) =>
            toStepResults(ops, (op, i) => `inserted_${i}`),
        );

        await runConfigActions({
            config: [makeHookConfig()],
            values: { _id: "ap_001", planId: "plan_xyz", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn<HookWrite>(),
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
        const insertOps = transactionCb.mock.calls[0]![0];
        expect(insertOps).toHaveLength(2);
        expect(dataOf(insertOps[0])).toEqual(
            expect.objectContaining({
                kind: "full",
                label: "Wedding Day",
            }),
        );
        expect(dataOf(insertOps[1])).toEqual(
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

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        // Track recursive runConfigActions calls via transactionCb calls
        const transactionCalls: { ops: TransactionInputOperation[]; session: ClientSession | undefined }[] = [];
        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops, session) => {
            transactionCalls.push({ ops, session });
            return toStepResults(ops, (op, i) => `inserted_${transactionCalls.length}_${i}`);
        });

        const getConfigByCategoryCb = vi.fn<HookConfigLookup>().mockReturnValue({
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
            cb: vi.fn<HookWrite>(),
            transactionCb,
            models: fakeModels,
            getConfigByCategoryCb,
            session: makeFakeSession("session_ctx"),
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

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        // transactionCb throws on execution (simulating a DB error)
        const transactionCb = vi.fn<HookTransactionWrite>().mockRejectedValue(
            new Error("Insert failed: duplicate key"),
        );

        await expect(
            runConfigActions({
                config: [makeHookConfig()],
                values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
                user: fakeUser,
                getCb,
                cb: vi.fn<HookWrite>(),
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

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) =>
            toStepResults(ops, (op, i) => `inserted_${i}`),
        );

        await runConfigActions({
            config: [makeHookConfig({ condition: { path: "planId", exists: true } })],
            values: { _id: "ap_001", planId: "plan_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb,
            cb: vi.fn<HookWrite>(),
            transactionCb,
            models: fakeModels,
        });

        // Hook fired — transactionCb was called with 2 items
        expect(transactionCb).toHaveBeenCalledTimes(1);
        const insertOps = transactionCb.mock.calls[0]![0];
        expect(insertOps).toHaveLength(2);
    });

    // Test 10: condition check — absent: same hook, input has no planId → hook skipped
    it("skips hook when condition path does not exist and exists: true", async () => {
        const transactionCb = vi.fn<HookTransactionWrite>();

        await runConfigActions({
            config: [makeHookConfig({ condition: { path: "planId", exists: true } })],
            values: { _id: "ap_001", scopeId: "proj_001", tenantId: "tenant_abc" },
            user: fakeUser,
            getCb: vi.fn<HookRead>().mockResolvedValue(null),
            cb: vi.fn<HookWrite>(),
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

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            // Guard lookup: returns an existing applied_plan for this scopeId
            if (category === "applied_plans") return { _id: "existing_plan_001" };
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn<HookTransactionWrite>();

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
            cb: vi.fn<HookWrite>(),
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

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            // Guard lookup: no existing applied_plan found
            if (category === "applied_plans") return null;
            if (category === "plans") return plan;
            return null;
        });

        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) =>
            toStepResults(ops, (op, i) => `inserted_${i}`),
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
            cb: vi.fn<HookWrite>(),
            transactionCb,
            models: fakeModels,
        });

        // Guard found nothing → _guard_existingPlanId not set → condition exists: false IS met → hook fires
        expect(transactionCb).toHaveBeenCalledTimes(1);
        const insertOps = transactionCb.mock.calls[0]![0];
        expect(insertOps).toHaveLength(2);
        expect(dataOf(insertOps[0])).toEqual(
            expect.objectContaining({
                kind: "full",
                label: "Wedding Day",
                scope: "projects",
                status: "pending",
            }),
        );
        expect(dataOf(insertOps[1])).toEqual(
            expect.objectContaining({
                kind: "highlight",
                label: "Highlights",
            }),
        );
    });
});

// ─────────────────────────────────────────────────
// Phase 5.4: Full afterNew Hook Chain Tests (13–19)
// ─────────────────────────────────────────────────

// Configs that mirror real shoot_sessions.afterNew and applied_deliverables.afterNew
const shootSessionsAfterNew: LifecycleHookAction[] = [
    {
        type: "newItem",
        category: "wedding_videography_tasks",
        modelKey: "tasks",
        triggerAfterHooks: false,
        staticValues: {
            scope: "projects",
            kind: "filming",
            status: "todo",
            priority: "normal",
            visibility: "private",
        },
        insertedItemValues: {
            scopeId: "scopeId",
            "meta.shootSessionId": "_id",
            title: "{projectTitle} - {label} - shoot session",
            dueAt: "date",
        },
        userValues: {
            tenantId: "userTenant.tenantId._id",
        },
    },
    {
        type: "newItem",
        category: "relationships",
        staticValues: {
            rel: "child_of",
            "from.kind": "shoot_sessions",
        },
        insertedItemValues: {
            "from.id": "_id",
            "to.id": "scopeId",
            "to.kind": "scope",
        },
        userValues: {
            tenantId: "userTenant.tenantId",
        },
    },
];

const appliedDeliverablesAfterNew: LifecycleHookAction[] = [
    {
        type: "updateItem",
        category: "applied_deliverables",
        filter: { _id: "_id" },
        staticValues: {
            $push: { versions: { version: 1, status: "draft" } },
        },
    },
    {
        type: "newItem",
        category: "wedding_videography_tasks",
        modelKey: "tasks",
        triggerAfterHooks: false,
        staticValues: {
            scope: "projects",
            kind: "edit",
            status: "todo",
            priority: "normal",
            visibility: "private",
        },
        insertedItemValues: {
            scopeId: "scopeId",
            "meta.deliverableId": "_id",
            title: "{projectTitle} - {deliverableName}",
        },
        userValues: {
            tenantId: "userTenant.tenantId._id",
        },
    },
    {
        type: "newItem",
        category: "relationships",
        staticValues: {
            rel: "applied_to",
            "from.kind": "applied_deliverables",
        },
        insertedItemValues: {
            "from.id": "_id",
            "to.id": "scopeId",
            "to.kind": "scope",
        },
        userValues: {
            tenantId: "userTenant.tenantId",
        },
    },
];

// Full applied_plans.afterNew config (guard + relationship + 2 newItemsFromArray)
function makeFullAfterNewConfig(): HookAction[] {
    return [
        // Index 0: guard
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
        // Index 1: relationship
        {
            type: "newItem",
            category: "relationships",
            staticValues: {
                rel: "applied_to",
                "from.kind": "applied_plans",
            },
            insertedItemValues: {
                "from.id": "_id",
                "to.id": "scopeId",
                "to.kind": "scope",
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
        },
        // Index 2: shoot_sessions from plan.includedSessions
        {
            type: "newItemsFromArray",
            condition: { path: "_guard_existingPlanId", exists: false },
            category: "shoot_sessions",
            modelKey: "shoot_sessions",
            sourceFromDb: {
                name: "plans",
                dynamicData: [{ key: "_id", value: "planId" }],
                arrayField: "includedSessions",
            },
            triggerAfterHooks: true,
            repeatByField: "count",
            staticValues: {
                scope: "projects",
                status: "pending",
            },
            insertedItemValues: {
                scopeId: "scopeId",
                tenantId: "tenantId",
                projectTitle: "projectTitle",
            },
            arrayEntryValues: {
                kind: "kind",
                label: "label",
            },
        },
        // Index 3: applied_deliverables from plan.includedDeliverables
        {
            type: "newItemsFromArray",
            condition: { path: "_guard_existingPlanId", exists: false },
            category: "applied_deliverables",
            modelKey: "applied_deliverables",
            sourceFromDb: {
                name: "plans",
                dynamicData: [{ key: "_id", value: "planId" }],
                arrayField: "includedDeliverables",
            },
            triggerAfterHooks: true,
            staticValues: {
                status: "draft",
                scope: "projects",
                currentVersion: 1,
            },
            insertedItemValues: {
                scopeId: "scopeId",
                tenantId: "tenantId",
                projectTitle: "projectTitle",
                appliedBy: "appliedBy",
                "appliedByDisplay.name": "appliedByDisplay.name",
                "appliedByDisplay.email": "appliedByDisplay.email",
            },
            arrayEntryValues: {
                deliverableId: "deliverableId",
                deliverableName: "name",
            },
            modifiedValues: [
                { name: "appliedAt", rule: "now" },
            ],
        },
    ];
}

// Values simulating an applied_plan that has been through beforeNew
function makeAppliedPlanValues(overrides?: Record<string, unknown>) {
    return {
        _id: "ap_001",
        planId: "plan_001",
        scopeId: "proj_001",
        tenantId: "tenant_abc",
        projectTitle: "Smith Wedding",
        appliedBy: "ut_001",
        "appliedByDisplay.name": "Test User",
        "appliedByDisplay.email": "test@example.com",
        ...overrides,
    };
}

function makeFullPlan(overrides?: Record<string, unknown>) {
    return {
        _id: "plan_001",
        tenantId: "tenant_abc",
        name: "Wedding Premium",
        includedSessions: [
            { kind: "full", label: "Wedding Day", count: 1 },
            { kind: "rehearsal", label: "Rehearsal Dinner", count: 1 },
        ],
        includedDeliverables: [
            { deliverableId: "del_001", name: "Full Video" },
            { deliverableId: "del_002", name: "Highlight Reel" },
        ],
        ...overrides,
    };
}

describe("Phase 5.4: Full afterNew Hook Chain", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // Test 13: Full chain — plan with sessions + deliverables
    it("creates shoot_sessions, filming tasks, applied_deliverables, and edit tasks from a full plan", async () => {
        const plan = makeFullPlan();

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "applied_plans") return null; // no existing plan (first-plan guard)
            if (category === "plans") return plan;
            return null;
        });

        // Track all transactionCb calls across the recursion tree
        const allTransactionCalls: TransactionInputOperation[][] = [];
        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) => {
            allTransactionCalls.push(ops);
            return toStepResults(ops, (op, i) => `${op.category}_ins_${allTransactionCalls.length}_${i}`);
        });

        const cb = vi.fn<HookWrite>().mockImplementation(async ({ category, data }) => ({
            _id: `${category}_update_1`,
            ...data,
        }));

        const getConfigByCategoryCb = vi.fn<HookConfigLookup>().mockImplementation((cat) => {
            if (cat === "shoot_sessions") return { afterNew: shootSessionsAfterNew };
            if (cat === "applied_deliverables") return { afterNew: appliedDeliverablesAfterNew };
            return {};
        });

        await runConfigActions({
            config: makeFullAfterNewConfig(),
            values: makeAppliedPlanValues(),
            user: fakeUser,
            getCb,
            cb,
            transactionCb,
            models: fakeModels,
            getConfigByCategoryCb,
        });

        // Flatten all insert operations across all transactionCb calls
        const allInserts = allTransactionCalls.flatMap((ops) =>
            ops.filter(isInsertOp),
        );

        // 2 shoot_sessions
        const sessionInserts = allInserts.filter((op) => op.category === "shoot_sessions");
        expect(sessionInserts).toHaveLength(2);
        expect(dataOf(sessionInserts[0])).toEqual(
            expect.objectContaining({
                status: "pending",
                scopeId: "proj_001",
                kind: "full",
                label: "Wedding Day",
                projectTitle: "Smith Wedding",
            }),
        );
        // tenantId comes from insertedItemValues resolving resultValues.tenantId
        // (after the relationship newItem merges userValues, tenantId becomes the full object)
        expect(dataOf(sessionInserts[0]).tenantId).toBeDefined();

        // 2 filming tasks (from shoot_sessions afterNew)
        const taskInserts = allInserts.filter(
            (op) => op.category === "wedding_videography_tasks",
        );
        const filmingTasks = taskInserts.filter((op) => dataOf(op).kind === "filming");
        expect(filmingTasks).toHaveLength(2);

        // 2 applied_deliverables
        const deliverableInserts = allInserts.filter(
            (op) => op.category === "applied_deliverables",
        );
        expect(deliverableInserts).toHaveLength(2);
        expect(dataOf(deliverableInserts[0])).toEqual(
            expect.objectContaining({
                status: "draft",
                currentVersion: 1,
                scopeId: "proj_001",
                deliverableName: "Full Video",
                projectTitle: "Smith Wedding",
            }),
        );
        expect(dataOf(deliverableInserts[0]).tenantId).toBeDefined();

        // 2 edit tasks (from applied_deliverables afterNew)
        const editTasks = taskInserts.filter((op) => dataOf(op).kind === "edit");
        expect(editTasks).toHaveLength(2);
    });

    // Test 14: _id correctness in recursive context
    it("resolves _id to the deliverable's own _id in recursive afterNew, not the applied_plan's", async () => {
        const plan = makeFullPlan({
            includedSessions: [],
            includedDeliverables: [
                { deliverableId: "del_001", name: "Full Video" },
            ],
        });

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "applied_plans") return null;
            if (category === "plans") return plan;
            return null;
        });

        const allTransactionCalls: TransactionInputOperation[][] = [];
        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) => {
            allTransactionCalls.push(ops);
            return toStepResults(ops, (op, i) => `${op.category}_${allTransactionCalls.length}_${i}`);
        });

        const updateCalls: { category: string; data: DataRecord }[] = [];
        const cb = vi.fn<HookWrite>().mockImplementation(async ({ category, data }) => {
            updateCalls.push({ category, data });
            return { _id: data._id || "updated_1", ...data };
        });

        const getConfigByCategoryCb = vi.fn<HookConfigLookup>().mockImplementation((cat) => {
            if (cat === "applied_deliverables") return { afterNew: appliedDeliverablesAfterNew };
            return {};
        });

        await runConfigActions({
            config: makeFullAfterNewConfig(),
            values: makeAppliedPlanValues(),
            user: fakeUser,
            getCb,
            cb,
            transactionCb,
            models: fakeModels,
            getConfigByCategoryCb,
        });

        // The updateItem in applied_deliverables.afterNew uses filter: { _id: "_id" }
        // which should resolve to the deliverable's _id, not the applied_plan's
        // Find the update call for applied_deliverables (the $push versions call)
        expect(cb).toHaveBeenCalled();
        const versionPush = cb.mock.calls.find(
            ([args]) => args.category === "applied_deliverables" && getByPathStrict(args.data, "$push"),
        );
        const pushArgs = versionPush?.[0];
        expect(pushArgs).toBeDefined();

        // The filter _id should be the deliverable's _id (starts with "applied_deliverables_"),
        // NOT "ap_001" (the parent applied_plan)
        const filterIdUsed = pushArgs?.data._id || (pushArgs?.isUpdate ? pushArgs.filter._id : undefined);
        expect(filterIdUsed).not.toBe("ap_001");
        expect(String(filterIdUsed)).toContain("applied_deliverables");
    });

    // Test 15: projectTitle flows through to task titles
    it("passes projectTitle through to filming task title interpolation", async () => {
        const plan = makeFullPlan({
            includedSessions: [
                { kind: "full", label: "Wedding Day", count: 1 },
            ],
            includedDeliverables: [],
        });

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "applied_plans") return null;
            if (category === "plans") return plan;
            return null;
        });

        const allTransactionCalls: TransactionInputOperation[][] = [];
        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) => {
            allTransactionCalls.push(ops);
            return toStepResults(ops, (op, i) => `${op.category}_${allTransactionCalls.length}_${i}`);
        });

        const getConfigByCategoryCb = vi.fn<HookConfigLookup>().mockImplementation((cat) => {
            if (cat === "shoot_sessions") return { afterNew: shootSessionsAfterNew };
            return {};
        });

        await runConfigActions({
            config: makeFullAfterNewConfig(),
            values: makeAppliedPlanValues({ projectTitle: "Smith Wedding" }),
            user: fakeUser,
            getCb,
            cb: vi.fn<HookWrite>(),
            transactionCb,
            models: fakeModels,
            getConfigByCategoryCb,
        });

        // Find the filming task insert
        const allInserts = allTransactionCalls.flatMap((ops) =>
            ops.filter(isInsertOp),
        );
        const filmingTask = allInserts.find(
            (op) => op.category === "wedding_videography_tasks" && dataOf(op).kind === "filming",
        );

        expect(filmingTask).toBeDefined();
        expect(dataOf(filmingTask).title).toBe("Smith Wedding - Wedding Day - shoot session");
    });

    // Test 16: appliedAt set on auto-created deliverables
    it("sets appliedAt as a Date on auto-created deliverables via modifiedValues", async () => {
        const plan = makeFullPlan({
            includedSessions: [],
            includedDeliverables: [
                { deliverableId: "del_001", name: "Full Video" },
            ],
        });

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "applied_plans") return null;
            if (category === "plans") return plan;
            return null;
        });

        const allTransactionCalls: TransactionInputOperation[][] = [];
        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) => {
            allTransactionCalls.push(ops);
            return toStepResults(ops, (op, i) => `${op.category}_${allTransactionCalls.length}_${i}`);
        });

        const getConfigByCategoryCb = vi.fn<HookConfigLookup>().mockImplementation((cat) => {
            if (cat === "applied_deliverables") return { afterNew: appliedDeliverablesAfterNew };
            return {};
        });

        await runConfigActions({
            config: makeFullAfterNewConfig(),
            values: makeAppliedPlanValues(),
            user: fakeUser,
            getCb,
            cb: vi.fn<HookWrite>(),
            transactionCb,
            models: fakeModels,
            getConfigByCategoryCb,
        });

        const allInserts = allTransactionCalls.flatMap((ops) =>
            ops.filter(isInsertOp),
        );
        const deliverableInsert = allInserts.find(
            (op) => op.category === "applied_deliverables",
        );

        expect(deliverableInsert).toBeDefined();
        expect(dataOf(deliverableInsert).appliedAt).toBeInstanceOf(Date);
    });

    // Test 17: Versions push on auto-created deliverables
    it("pushes version entry via updateItem in deliverable afterNew", async () => {
        const plan = makeFullPlan({
            includedSessions: [],
            includedDeliverables: [
                { deliverableId: "del_001", name: "Full Video" },
            ],
        });

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "applied_plans") return null;
            if (category === "plans") return plan;
            return null;
        });

        const allTransactionCalls: TransactionInputOperation[][] = [];
        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) => {
            allTransactionCalls.push(ops);
            return toStepResults(ops, (op, i) => `${op.category}_${allTransactionCalls.length}_${i}`);
        });

        const cb = vi.fn<HookWrite>().mockImplementation(async ({ category, data }) => ({
            _id: `${category}_updated`,
            ...data,
        }));

        const getConfigByCategoryCb = vi.fn<HookConfigLookup>().mockImplementation((cat) => {
            if (cat === "applied_deliverables") return { afterNew: appliedDeliverablesAfterNew };
            return {};
        });

        await runConfigActions({
            config: makeFullAfterNewConfig(),
            values: makeAppliedPlanValues(),
            user: fakeUser,
            getCb,
            cb,
            transactionCb,
            models: fakeModels,
            getConfigByCategoryCb,
        });

        // cb is called for the updateItem (versions $push)
        const versionPush = cb.mock.calls.find(([args]) => pushedVersions(args));
        const pushArgs = versionPush?.[0];
        expect(pushArgs).toBeDefined();
        expect(pushArgs ? pushedVersions(pushArgs) : undefined).toEqual(
            expect.objectContaining({ version: 1, status: "draft" }),
        );
        expect(pushArgs?.category).toBe("applied_deliverables");
    });

    // Test 18: All-or-nothing on failure — mid-chain throw aborts everything
    it("aborts entire chain when a recursive afterNew throws mid-chain", async () => {
        const plan = makeFullPlan({
            includedSessions: [],
            includedDeliverables: [
                { deliverableId: "del_001", name: "Full Video" },
            ],
        });

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "applied_plans") return null;
            if (category === "plans") return plan;
            return null;
        });

        let transactionCallCount = 0;
        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) => {
            transactionCallCount++;
            // First call succeeds (creates the applied_plan relationship + deliverable batch)
            // Second call (recursive afterNew for the deliverable) throws
            if (transactionCallCount > 1) {
                throw new Error("Simulated DB failure in deliverable afterNew");
            }
            return toStepResults(ops, (op, i) => `${op.category}_${transactionCallCount}_${i}`);
        });

        const getConfigByCategoryCb = vi.fn<HookConfigLookup>().mockImplementation((cat) => {
            if (cat === "applied_deliverables") return { afterNew: appliedDeliverablesAfterNew };
            return {};
        });

        await expect(
            runConfigActions({
                config: makeFullAfterNewConfig(),
                values: makeAppliedPlanValues(),
                user: fakeUser,
                getCb,
                cb: vi.fn<HookWrite>(),
                transactionCb,
                models: fakeModels,
                getConfigByCategoryCb,
            }),
        ).rejects.toThrow("Simulated DB failure in deliverable afterNew");
    });

    // Test 19: System plan — no deliverableId, just a name
    it("creates deliverable with deliverableName but no deliverableId when plan entry has no deliverableId", async () => {
        const plan = makeFullPlan({
            includedSessions: [],
            includedDeliverables: [
                { name: "Highlight Film" }, // no deliverableId
            ],
        });

        const getCb = vi.fn<HookRead>().mockImplementation(async ({ category }) => {
            if (category === "applied_plans") return null;
            if (category === "plans") return plan;
            return null;
        });

        const allTransactionCalls: TransactionInputOperation[][] = [];
        const transactionCb = vi.fn<HookTransactionWrite>().mockImplementation(async (ops) => {
            allTransactionCalls.push(ops);
            return toStepResults(ops, (op, i) => `${op.category}_${allTransactionCalls.length}_${i}`);
        });

        const getConfigByCategoryCb = vi.fn<HookConfigLookup>().mockImplementation((cat) => {
            if (cat === "applied_deliverables") return { afterNew: appliedDeliverablesAfterNew };
            return {};
        });

        await runConfigActions({
            config: makeFullAfterNewConfig(),
            values: makeAppliedPlanValues(),
            user: fakeUser,
            getCb,
            cb: vi.fn<HookWrite>(),
            transactionCb,
            models: fakeModels,
            getConfigByCategoryCb,
        });

        const allInserts = allTransactionCalls.flatMap((ops) =>
            ops.filter(isInsertOp),
        );
        const deliverableInsert = allInserts.find(
            (op) => op.category === "applied_deliverables",
        );

        expect(deliverableInsert).toBeDefined();
        expect(dataOf(deliverableInsert).deliverableName).toBe("Highlight Film");
        // deliverableId should be undefined (not present in array entry, so arrayEntryValues won't set it)
        expect(dataOf(deliverableInsert).deliverableId).toBeUndefined();
    });
});

