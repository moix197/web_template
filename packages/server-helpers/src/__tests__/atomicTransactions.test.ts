import { describe, it, expect, vi, beforeEach } from "vitest";
import { runConfigActions, executeSideEffects } from "../../addValuesFromConfig";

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
    checkIfItemExistsOnDb: vi.fn().mockResolvedValue({
        _id: "updated_doc_1",
        tenantId: "tenant_abc",
        title: "Updated Item",
    }),
}));

const makeTenantId = () => "tenant_" + Math.random().toString(36).slice(2, 8);
const fakeModels = { tasks: {}, memberships: {}, notifications: {} };

const fakeUser = {
    userTenant: {
        _id: "ut_001",
        tenantId: { _id: "tenant_abc", industry: "weddings" },
        display: { name: "Test User", email: "test@example.com" },
    },
};

describe("Phase 5.1: Atomic Transaction Threading", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // Test 1: Session passed to insertMultipleDocumentsWithTransaction
    it("passes external session to transactionCb", async () => {
        const fakeSession = { id: "session_external" };
        const transactionCb = vi.fn().mockResolvedValue([
            {
                category: "tasks",
                id: "main_id_1",
                data: { _id: "main_id_1", title: "Main Item", tenantId: "tenant_abc" },
            },
        ]);

        const afterNewConfig = [
            {
                type: "addValue",
                staticValues: { status: "active" },
            },
        ];

        await runConfigActions({
            config: afterNewConfig,
            values: { _id: "pre_gen_id", title: "Test" },
            user: fakeUser,
            getCb: vi.fn().mockResolvedValue(null),
            cb: vi.fn().mockResolvedValue({ _id: "new_1" }),
            transactionCb,
            models: fakeModels,
            mainOperation: {
                type: "insert",
                category: "tasks",
                data: { _id: "pre_gen_id", title: "Test" },
            },
            session: fakeSession,
        });

        // transactionCb should receive the session as second argument
        expect(transactionCb).toHaveBeenCalledTimes(1);
        expect(transactionCb).toHaveBeenCalledWith(
            expect.any(Array),
            fakeSession,
        );
    });

    // Test 2: No session → backward compatible (transactionCb gets undefined session)
    it("works without session (backward compat)", async () => {
        const transactionCb = vi.fn().mockResolvedValue([
            {
                category: "tasks",
                id: "main_id_2",
                data: { _id: "main_id_2", title: "Main Item", tenantId: "tenant_abc" },
            },
        ]);

        await runConfigActions({
            config: [{ type: "addValue", staticValues: { status: "active" } }],
            values: { _id: "id_2", title: "Test" },
            user: fakeUser,
            getCb: vi.fn().mockResolvedValue(null),
            transactionCb,
            models: fakeModels,
            mainOperation: {
                type: "insert",
                category: "tasks",
                data: { _id: "id_2", title: "Test" },
            },
            // No session passed
        });

        expect(transactionCb).toHaveBeenCalledTimes(1);
        // Second argument (session) should be undefined
        expect(transactionCb).toHaveBeenCalledWith(
            expect.any(Array),
            undefined,
        );
    });

    // Test 3: Session threaded through recursive runConfigActions
    it("threads session through recursive afterNew hooks", async () => {
        const fakeSession = { id: "session_recursive" };
        let recursiveTransactionCbSession: any = undefined;

        // The main transactionCb creates an item that has triggerAfterHooks
        const transactionCb = vi.fn().mockImplementation((ops, sess) => {
            recursiveTransactionCbSession = sess;
            return [
                {
                    category: "memberships",
                    id: "membership_1",
                    data: { _id: "membership_1", tenantId: "tenant_abc" },
                },
                {
                    category: "tasks",
                    id: "main_id_3",
                    data: { _id: "main_id_3", tenantId: "tenant_abc" },
                    isMainOperation: true,
                },
            ];
        });

        // Track what session the recursive cb receives
        let recursiveCbSession: any = "not_called";
        const cb = vi.fn().mockImplementation((args) => {
            recursiveCbSession = args.session;
            return { _id: "recursive_item_1" };
        });

        const mainConfig = [
            {
                type: "newItem",
                category: "memberships",
                triggerAfterHooks: true,
                staticValues: { role: "member" },
            },
        ];

        // Mock getConfigByCategoryCb to return a config with afterNew for memberships
        const getConfigByCategoryCb = vi.fn().mockReturnValue({
            afterNew: [
                {
                    type: "newItem",
                    category: "notifications",
                    staticValues: { message: "Welcome!" },
                },
            ],
        });

        await runConfigActions({
            config: mainConfig,
            values: { _id: "main_3", title: "Test" },
            user: fakeUser,
            cb,
            getCb: vi.fn().mockResolvedValue(null),
            transactionCb,
            models: fakeModels,
            mainOperation: {
                type: "insert",
                category: "tasks",
                data: { _id: "main_3", title: "Test" },
            },
            getConfigByCategoryCb,
            session: fakeSession,
        });

        // transactionCb received the session
        expect(recursiveTransactionCbSession).toBe(fakeSession);
        // The recursive cb also received the session
        expect(recursiveCbSession).toBe(fakeSession);
    });

    // Test 4: Updates use session
    it("passes session to cb for update operations", async () => {
        const fakeSession = { id: "session_update" };
        const cb = vi.fn().mockResolvedValue({ modifiedCount: 1 });

        const transactionCb = vi.fn().mockResolvedValue([
            {
                category: "tasks",
                id: "main_id_4",
                data: { _id: "main_id_4", tenantId: "tenant_abc" },
            },
        ]);

        const config = [
            {
                type: "updateItem",
                category: "tasks",
                itemId: "_id",
                staticValues: { status: "completed" },
            },
        ];

        await runConfigActions({
            config,
            values: { _id: "item_4", tenantId: "tenant_abc" },
            user: fakeUser,
            cb,
            getCb: vi.fn().mockResolvedValue(null),
            transactionCb,
            models: fakeModels,
            mainOperation: {
                type: "insert",
                category: "tasks",
                data: { _id: "item_4" },
            },
            session: fakeSession,
        });

        // cb should have been called for the update with session in args
        const updateCall = cb.mock.calls.find(
            (call: any[]) => call[0].isUpdate,
        );
        expect(updateCall).toBeDefined();
        expect(updateCall![0].session).toBe(fakeSession);
    });

    // Test 5: Committed reads do NOT use session (fromDbValues lookups)
    it("does NOT pass session to getCb for fromDbValues lookups", async () => {
        const fakeSession = { id: "session_read" };
        const getCb = vi.fn().mockResolvedValue({
            _id: "project_1",
            title: "My Project",
        });

        const config = [
            {
                type: "addValue",
                fromDbValues: [
                    {
                        name: "tasks",
                        dynamicData: [{ key: "_id", value: "taskId" }],
                        valuesToUse: [{ key: "projectTitle", value: "title" }],
                    },
                ],
            },
        ];

        await runConfigActions({
            config,
            values: { taskId: "task_123" },
            user: fakeUser,
            getCb,
            models: fakeModels,
            session: fakeSession,
        });

        // getCb should be called WITHOUT session (committed data reads)
        expect(getCb).toHaveBeenCalled();
        const callArgs = getCb.mock.calls[0][0];
        expect(callArgs.session).toBeUndefined();
    });

    // Test 5b: Constraint guards DO use session (preventDuplicateCreate)
    it("passes session to getCb for preventDuplicateCreate checks", async () => {
        const fakeSession = { id: "session_constraint" };
        const getCb = vi.fn().mockResolvedValue(null); // No duplicate found

        const config = [
            {
                type: "preventDuplicateCreate",
                category: "tasks",
                matchFields: { tenantId: "tenantId", title: "title" },
                errorMessage: "Duplicate task",
            },
        ];

        await runConfigActions({
            config,
            values: { tenantId: "tenant_abc", title: "Test Task" },
            user: fakeUser,
            getCb,
            models: fakeModels,
            session: fakeSession,
        });

        // getCb should be called WITH session for constraint guards
        expect(getCb).toHaveBeenCalled();
        const callArgs = getCb.mock.calls[0][0];
        expect(callArgs.session).toBe(fakeSession);
    });

    // Test 6: All-or-nothing on failure (session abort)
    it("propagates errors from recursive hooks for transaction abort", async () => {
        const fakeSession = { id: "session_fail" };

        const transactionCb = vi.fn().mockResolvedValue([
            {
                category: "memberships",
                id: "membership_fail",
                data: { _id: "membership_fail", tenantId: "tenant_abc" },
            },
            {
                category: "tasks",
                id: "main_fail",
                data: { _id: "main_fail", tenantId: "tenant_abc" },
                isMainOperation: true,
            },
        ]);

        // The recursive cb throws an error (simulating depth-2 failure)
        const cb = vi.fn().mockRejectedValue(new Error("DB write failed at depth 2"));

        const getConfigByCategoryCb = vi.fn().mockReturnValue({
            afterNew: [
                {
                    type: "newItem",
                    category: "notifications",
                    staticValues: { message: "fail" },
                },
            ],
        });

        await expect(
            runConfigActions({
                config: [
                    {
                        type: "newItem",
                        category: "memberships",
                        triggerAfterHooks: true,
                        staticValues: { role: "member" },
                    },
                ],
                values: { _id: "main_fail", title: "Test" },
                user: fakeUser,
                cb,
                getCb: vi.fn().mockResolvedValue(null),
                transactionCb,
                models: fakeModels,
                mainOperation: {
                    type: "insert",
                    category: "tasks",
                    data: { _id: "main_fail" },
                },
                getConfigByCategoryCb,
                session: fakeSession,
            }),
        ).rejects.toThrow("DB write failed at depth 2");

        // The error propagates up — the route can then call session.abortTransaction()
    });

    // Test 7: Side-effects bubble from recursive calls
    it("bubbles side-effects from recursive runConfigActions", async () => {
        const fakeSession = { id: "session_bubble" };

        const transactionCb = vi.fn().mockResolvedValue([
            {
                category: "memberships",
                id: "m_bubble",
                data: { _id: "m_bubble", tenantId: "tenant_abc" },
            },
            {
                category: "tasks",
                id: "main_bubble",
                data: { _id: "main_bubble", tenantId: "tenant_abc" },
                isMainOperation: true,
            },
        ]);

        // Recursive cb creates an item (single-op path) which generates a broadcast side-effect
        const cb = vi.fn().mockResolvedValue({
            _id: "notif_1",
            tenantId: "tenant_abc",
        });

        const getConfigByCategoryCb = vi.fn().mockReturnValue({
            afterNew: [
                {
                    type: "newItem",
                    category: "notifications",
                    staticValues: { message: "Hello" },
                },
            ],
        });

        const result = await runConfigActions({
            config: [
                {
                    type: "newItem",
                    category: "memberships",
                    triggerAfterHooks: true,
                    staticValues: { role: "member" },
                },
            ],
            values: { _id: "main_bubble", title: "Test" },
            user: fakeUser,
            cb,
            getCb: vi.fn().mockResolvedValue(null),
            transactionCb,
            models: fakeModels,
            mainOperation: {
                type: "insert",
                category: "tasks",
                data: { _id: "main_bubble" },
            },
            getConfigByCategoryCb,
            session: fakeSession,
        });

        // Side-effects from depth 0 (membership broadcast) + depth 1 (notification broadcast) should bubble up
        const broadcastEffects = result.sideEffects.filter(
            (se: any) => se.type === "broadcast",
        );
        // At minimum, the membership insert at depth 0 generates a broadcast side-effect
        expect(broadcastEffects.length).toBeGreaterThanOrEqual(1);
        // All side-effects should be collected, not executed during runConfigActions
        expect(result.sideEffects.length).toBeGreaterThanOrEqual(1);
    });

    // Test 8: Broadcasts deferred to after commit
    it("defers broadcasts to side-effects instead of calling broadcastCb during execution", async () => {
        const fakeSession = { id: "session_defer" };
        const broadcastCb = vi.fn().mockResolvedValue(undefined);

        // transactionCb returns results matching the insertOps order:
        // index 0 = mainOperation (tasks), index 1 = newItem (memberships)
        const transactionCb = vi.fn().mockResolvedValue([
            {
                category: "tasks",
                id: "main_defer",
                data: { _id: "main_defer", tenantId: "tenant_abc" },
            },
            {
                category: "memberships",
                id: "m_defer",
                data: { _id: "m_defer", tenantId: "tenant_abc" },
            },
        ]);

        const result = await runConfigActions({
            config: [
                {
                    type: "newItem",
                    category: "memberships",
                    staticValues: { role: "member" },
                },
            ],
            values: { _id: "main_defer", title: "Test" },
            user: fakeUser,
            cb: vi.fn().mockResolvedValue({ _id: "fallback" }),
            getCb: vi.fn().mockResolvedValue(null),
            transactionCb,
            models: fakeModels,
            mainOperation: {
                type: "insert",
                category: "tasks",
                data: { _id: "main_defer" },
            },
            broadcastCb,
            session: fakeSession,
        });

        // broadcastCb should NOT have been called during runConfigActions
        expect(broadcastCb).not.toHaveBeenCalled();

        // Instead, broadcasts should be collected as side-effects
        const broadcastEffects = result.sideEffects.filter(
            (se: any) => se.type === "broadcast",
        );
        expect(broadcastEffects.length).toBeGreaterThanOrEqual(1);
        // The membership insert (non-main) should have a broadcast side-effect
        expect(broadcastEffects[0]).toEqual(
            expect.objectContaining({
                type: "broadcast",
                category: "memberships",
                itemId: "m_defer",
            }),
        );

        // Now simulate what the route does: execute side-effects after commit
        await executeSideEffects(result.sideEffects, {
            itemData: { _id: "main_defer", tenantId: "tenant_abc" },
            user: fakeUser,
            models: fakeModels,
            broadcastCb,
        });

        // NOW broadcastCb should have been called
        expect(broadcastCb).toHaveBeenCalled();
    });
});
