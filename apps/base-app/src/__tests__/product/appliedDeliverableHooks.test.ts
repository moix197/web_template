import type { LifecycleHookAction } from "@moix197/helpers";
import { makeFakeModel } from "@moix197/server-helpers/src/__tests__/testFakes";
import { describe, it, expect, vi, beforeEach } from "vitest";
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
    contacts: makeFakeModel(),
};

const afterNewConfig: LifecycleHookAction[] = [
    // Auto-create linked edit task
    {
        type: "newItem",
        category: "wedding_videography_tasks",
        modelKey: "tasks",
        triggerAfterHooks: true,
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
    // Create relationship deliverable → project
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

const beforeUpdateConfig = [
    {
        type: "addValue",
        triggerFields: ["assignedTo"],
        fromDbValues: [
            {
                name: "contacts",
                dynamicData: [
                    { key: "_id", value: "assignedTo" },
                    { key: "tenantId", value: "tenantId" },
                ],
                valuesToUse: [
                    { key: "assignedToDisplay.name", value: "displayName" },
                    { key: "assignedToDisplay.email", value: "email" },
                ],
            },
        ],
    },
] satisfies LifecycleHookAction[];

describe("applied_deliverables afterNew — create edit task", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("creates an edit task with correct meta.deliverableId and title", async () => {
        const tenantId = makeTenantId();
        const deliverableId = "del_abc123";
        const projectId = "project_xyz789";

        const cb = vi.fn().mockResolvedValue({
            _id: "task_edit_1",
            title: "Smith Wedding - Highlight Film",
            kind: "edit",
        });

        const values = {
            _id: deliverableId,
            scopeId: projectId,
            projectTitle: "Smith Wedding",
            deliverableName: "Highlight Film",
            scope: "projects",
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

        // cb called 2x: once for task, once for relationship
        expect(cb).toHaveBeenCalledTimes(2);

        const taskCall = cb.mock.calls[0]![0];
        expect(taskCall).toEqual(
            expect.objectContaining({
                category: "wedding_videography_tasks",
            }),
        );
        expect(taskCall.data).toEqual(
            expect.objectContaining({
                scope: "projects",
                kind: "edit",
                status: "todo",
                priority: "normal",
                visibility: "private",
                scopeId: projectId,
                title: "Smith Wedding - Highlight Film",
                tenantId,
                meta: expect.objectContaining({
                    deliverableId,
                }),
            }),
        );
    });

    it("also creates the relationship hook alongside the task", async () => {
        const tenantId = makeTenantId();

        const cb = vi.fn().mockResolvedValue({
            _id: "rel_1",
        });

        const values = {
            _id: "del_rel_test",
            scopeId: "project_rel_test",
            projectTitle: "Smith Wedding",
            deliverableName: "Documentary",
            scope: "projects",
        };

        const user = {
            userTenant: {
                _id: "ut_003",
                tenantId: { _id: tenantId },
                display: { name: "PM", email: "pm@example.com" },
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

        expect(cb).toHaveBeenCalledTimes(2);

        const relCall = cb.mock.calls[1]![0];
        expect(relCall).toEqual(
            expect.objectContaining({
                category: "relationships",
            }),
        );
        expect(relCall.data).toEqual(
            expect.objectContaining({
                rel: "applied_to",
            }),
        );
        expect(relCall.data.from).toEqual(
            expect.objectContaining({
                id: "del_rel_test",
            }),
        );
        expect(relCall.data.to).toEqual(
            expect.objectContaining({
                id: "project_rel_test",
                kind: "projects",
            }),
        );
    });
});

describe("applied_deliverables beforeUpdate — assignedTo display snapshot", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("snapshots assignedToDisplay from userTenants when assignedTo changes", async () => {
        const tenantId = makeTenantId();
        const assignedToId = "ut_editor_1";

        const getCb = vi.fn().mockResolvedValue({
            _id: assignedToId,
            tenantId,
            displayName: "Jane Editor",
            email: "jane@studio.com",
        });

        const values = {
            assignedTo: assignedToId,
            tenantId,
        };

        const result = await runConfigActions({
            config: beforeUpdateConfig,
            values,
            changedFields: ["assignedTo"],
            getCb,
            cb: vi.fn(),
            models: fakeModels,
        });

        expect(result.resultValues).toEqual(
            expect.objectContaining({
                assignedToDisplay: expect.objectContaining({
                    name: "Jane Editor",
                    email: "jane@studio.com",
                }),
            }),
        );
    });

    it("does not fire when unrelated fields change", async () => {
        const getCb = vi.fn();

        const values = {
            content: "Updated content",
            tenantId: makeTenantId(),
        };

        await runConfigActions({
            config: beforeUpdateConfig,
            values,
            changedFields: ["content"],
            getCb,
            cb: vi.fn(),
            models: fakeModels,
        });

        expect(getCb).not.toHaveBeenCalled();
    });

    it("includes tenantId in dynamicData for cross-tenant guard on contacts", () => {
        const fromDbConfig = beforeUpdateConfig[0]!.fromDbValues![0]!;

        expect(fromDbConfig.name).toBe("contacts");

        const hasTenantFilter = fromDbConfig.dynamicData.some(
            (d: { key: string; value: string }) =>
                d.key === "tenantId" && d.value === "tenantId",
        );

        expect(hasTenantFilter).toBe(true);
    });
});
