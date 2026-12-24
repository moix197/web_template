import type { LifecycleHookAction } from "@moix197/helpers";
import { makeFakeModel } from "@moix197/server-helpers/src/__tests__/testFakes";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { computeShootSessionAggregates } from "../../../../../packages/product/weddings/shootSessionHelpers";
import { runConfigActions } from "@moix197/server-helpers/addValuesFromConfig";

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

const makeTenantId = () => "tenant_" + Math.random().toString(36).slice(2, 8);
const fakeModels = {
    tasks: makeFakeModel(),
    wedding_videography_tasks: makeFakeModel(),
    relationships: makeFakeModel(),
};

describe("computeShootSessionAggregates", () => {
    it("returns defaults for empty stops", () => {
        const result = computeShootSessionAggregates([]);
        expect(result).toEqual({
            startAt: undefined,
            endAt: undefined,
            totalHours: 0,
        });
    });

    it("computes from a single stop with all fields", () => {
        const start = new Date("2026-06-15T10:00:00Z");
        const end = new Date("2026-06-15T14:00:00Z");

        const result = computeShootSessionAggregates([
            { startAt: start, endAt: end, hours: 4 },
        ]);

        expect(result.startAt).toEqual(start);
        expect(result.endAt).toEqual(end);
        expect(result.totalHours).toBe(4);
    });

    it("computes earliest startAt, latest endAt, and sum of hours from multiple stops", () => {
        const stops = [
            {
                startAt: new Date("2026-06-15T14:00:00Z"),
                endAt: new Date("2026-06-15T18:00:00Z"),
                hours: 4,
            },
            {
                startAt: new Date("2026-06-15T08:00:00Z"),
                endAt: new Date("2026-06-15T11:00:00Z"),
                hours: 3,
            },
            {
                startAt: new Date("2026-06-15T19:00:00Z"),
                endAt: new Date("2026-06-15T23:00:00Z"),
                hours: 4,
            },
        ];

        const result = computeShootSessionAggregates(stops);

        expect(result.startAt).toEqual(new Date("2026-06-15T08:00:00Z"));
        expect(result.endAt).toEqual(new Date("2026-06-15T23:00:00Z"));
        expect(result.totalHours).toBe(11);
    });

    it("skips stops missing startAt/endAt but still computes from available data", () => {
        const stops = [
            {
                startAt: new Date("2026-06-15T10:00:00Z"),
                endAt: null,
                hours: 2,
            },
            { startAt: null, endAt: new Date("2026-06-15T18:00:00Z"), hours: 3 },
            { startAt: null, endAt: null, hours: 1.5 },
        ];

        const result = computeShootSessionAggregates(stops);

        expect(result.startAt).toEqual(new Date("2026-06-15T10:00:00Z"));
        expect(result.endAt).toEqual(new Date("2026-06-15T18:00:00Z"));
        expect(result.totalHours).toBe(6.5);
    });
});

describe("shoot_sessions afterNew hook — create filming task", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const afterNewConfig: LifecycleHookAction[] = [
        {
            type: "newItem",
            category: "wedding_videography_tasks",
            triggerAfterHooks: true,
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
                "event.startAt": "startAt",
                "event.endAt": "endAt",
                title: "{projectTitle} - {label} - shoot session",
                dueAt: "date",
            },
            userValues: {
                tenantId: "userTenant.tenantId._id",
            },
        },
    ];

    it("creates a filming task with project title prepended to label", async () => {
        const tenantId = makeTenantId();
        const sessionId = "session_abc123";
        const projectId = "project_xyz789";

        const cb = vi.fn().mockResolvedValue({
            _id: "task_new1",
            title: "Smith Wedding - Wedding Day - shoot session",
            kind: "filming",
        });

        const values = {
            _id: sessionId,
            scopeId: projectId,
            projectTitle: "Smith Wedding",
            label: "Wedding Day",
            kind: "full",
            date: new Date("2026-06-15T00:00:00Z"),
            startAt: new Date("2026-06-15T08:00:00Z"),
            endAt: new Date("2026-06-15T22:00:00Z"),
        };

        const user = {
            userTenant: {
                _id: "ut_001",
                tenantId: { _id: tenantId },
                display: { name: "Test User", email: "test@example.com" },
            },
        };

        await runConfigActions({
            config: afterNewConfig,
            values,
            user,
            getCb: vi.fn().mockResolvedValue(null),
            cb,
            models: fakeModels,
        });

        expect(cb).toHaveBeenCalledTimes(1);
        const callArgs = cb.mock.calls[0]![0];

        expect(callArgs).toEqual(
            expect.objectContaining({
                category: "wedding_videography_tasks",
            }),
        );
        expect(callArgs.data).toEqual(
            expect.objectContaining({
                scope: "projects",
                kind: "filming",
                status: "todo",
                priority: "normal",
                visibility: "private",
                meta: expect.objectContaining({
                    shootSessionId: sessionId,
                }),
                event: expect.objectContaining({
                    startAt: values.startAt,
                    endAt: values.endAt,
                }),
                tenantId,
                title: "Smith Wedding - Wedding Day - shoot session",
                dueAt: new Date("2026-06-15T00:00:00Z"),
            }),
        );
    });

    it("uses empty string for missing label in interpolated title", async () => {
        const tenantId = makeTenantId();

        const cb = vi.fn().mockResolvedValue({
            _id: "task_new2",
            title: "Smith Wedding -  - shoot session",
            kind: "filming",
        });

        const values = {
            _id: "session_no_label",
            scopeId: "project_123",
            projectTitle: "Smith Wedding",
            kind: "full",
            // label intentionally omitted
        };

        const user = {
            userTenant: {
                _id: "ut_002",
                tenantId: { _id: tenantId },
                display: { name: "Test", email: "t@e.com" },
            },
        };

        await runConfigActions({
            config: afterNewConfig,
            values,
            user,
            getCb: vi.fn().mockResolvedValue(null),
            cb,
            models: fakeModels,
        });

        expect(cb).toHaveBeenCalledTimes(1);
        expect(cb.mock.calls[0]![0].data.title).toBe("Smith Wedding -  - shoot session");
    });
});

describe("shoot_sessions afterUpdate hook — mirror times to task", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const afterUpdateConfig: LifecycleHookAction[] = [
        // Step 1: Resolve linked task _id
        {
            type: "addValue",
            triggerFields: [
                "startAt",
                "endAt",
                "stops",
                "kind",
                "status",
                "date",
            ],
            fromDbValues: [
                {
                    name: "wedding_videography_tasks",
                    dynamicData: [
                        { key: "meta.shootSessionId", value: "_id" },
                    ],
                    skipNotFound: true,
                    valuesToUse: [
                        { key: "linkedTaskId", value: "_id" },
                    ],
                },
            ],
        },
        // Step 2: Mirror times using resolved _id
        {
            type: "updateItem",
            category: "wedding_videography_tasks",
            modelKey: "tasks",
            triggerFields: [
                "startAt",
                "endAt",
                "stops",
                "kind",
                "status",
                "date",
            ],
            condition: { path: "linkedTaskId", exists: true },
            filter: { _id: "linkedTaskId" },
            insertedItemValues: {
                "event.startAt": "startAt",
                "event.endAt": "endAt",
                dueAt: "date",
            },
        },
    ];

    it("mirrors startAt, endAt, and date to the linked task", async () => {
        const cb = vi.fn().mockResolvedValue({ modifiedCount: 1 });
        const linkedTaskId = "task_linked_123";

        const getCb = vi.fn().mockResolvedValue({
            _id: linkedTaskId,
            meta: { shootSessionId: "session_mirror_1" },
        });

        const values = {
            _id: "session_mirror_1",
            startAt: new Date("2026-06-15T08:00:00Z"),
            endAt: new Date("2026-06-15T22:00:00Z"),
            date: new Date("2026-06-15T00:00:00Z"),
        };

        await runConfigActions({
            config: afterUpdateConfig,
            values,
            changedFields: ["startAt", "endAt"],
            getCb,
            cb,
            models: fakeModels,
        });

        expect(cb).toHaveBeenCalledTimes(1);
        const callArgs = cb.mock.calls[0]![0];

        expect(callArgs.isUpdate).toBe(true);
        expect(callArgs.filter).toEqual(
            expect.objectContaining({
                _id: linkedTaskId,
            }),
        );
        expect(callArgs.data).toEqual(
            expect.objectContaining({
                event: expect.objectContaining({
                    startAt: values.startAt,
                    endAt: values.endAt,
                }),
                dueAt: values.date,
            }),
        );
    });

    it("does not fire when unrelated fields change", async () => {
        const cb = vi.fn();
        const getCb = vi.fn();

        const values = {
            _id: "session_no_trigger",
            notes: "Updated notes only",
        };

        await runConfigActions({
            config: afterUpdateConfig,
            values,
            changedFields: ["notes"],
            getCb,
            cb,
            models: fakeModels,
        });

        expect(cb).not.toHaveBeenCalled();
        expect(getCb).not.toHaveBeenCalled();
    });

    it("skips updateItem when no linked task exists", async () => {
        const cb = vi.fn();
        const getCb = vi.fn().mockResolvedValue(null);

        const values = {
            _id: "session_no_task",
            startAt: new Date("2026-06-15T08:00:00Z"),
            endAt: new Date("2026-06-15T22:00:00Z"),
            date: new Date("2026-06-15T00:00:00Z"),
        };

        await runConfigActions({
            config: afterUpdateConfig,
            values,
            changedFields: ["startAt"],
            getCb,
            cb,
            models: fakeModels,
        });

        // getCb called for lookup, but cb never called since no task found
        expect(getCb).toHaveBeenCalled();
        expect(cb).not.toHaveBeenCalled();
    });
});
