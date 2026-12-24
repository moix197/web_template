import type { LifecycleHookAction } from "@moix197/helpers";
import type { HookDbModels } from "@moix197/server-helpers/src/hookEngineTypes";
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

const fakeModels: HookDbModels = {
    applied_deliverables: makeFakeModel({
        findOneAndUpdate: vi.fn().mockResolvedValue(null),
    }),
    contacts: makeFakeModel(),
    tasks: makeFakeModel(),
    relationships: makeFakeModel(),
};

// --- Config snippets matching applied_deliverables.ts ---

const beforeNewConfig: LifecycleHookAction[] = [
    {
        type: "addValue",
        userValues: {
            appliedBy: "userTenant._id",
            tenantId: "userTenant.tenantId._id",
        },
        staticValues: {
            status: "draft",
            scope: "projects",
            currentVersion: 1,
        },
    },
];

const validateStatusTransitionConfig: LifecycleHookAction[] = [
    {
        type: "validateStatusTransition",
        triggerFields: ["status"],
        category: "applied_deliverables",
        field: "status",
        lookupFilter: { _id: "_id" },
        allowedTransitions: {
            draft: ["in_progress"],
            in_progress: ["sent", "draft"],
            sent: ["approved", "revision"],
            revision: ["in_progress"],
            approved: [] as string[],
        },
        errorMessage: "This status transition is not allowed.",
    },
];

const atomicVersionCreateConfig: LifecycleHookAction[] = [
    {
        type: "atomicVersionCreate",
        triggerFields: ["status"],
        condition: { path: "status", equals: "revision" },
        category: "applied_deliverables",
        modelKey: "applied_deliverables",
        maxVersions: 20,
    },
];

const afterNewV1Config: LifecycleHookAction[] = [
    {
        type: "updateItem",
        category: "applied_deliverables",
        filter: {
            _id: "_id",
        },
        staticValues: {
            $push: {
                versions: { version: 1, status: "draft" },
            },
        },
    },
];

// --- Tests ---

describe("deliverable versioning — beforeNew sets currentVersion: 1", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("sets currentVersion to 1 in beforeNew staticValues", async () => {
        const tenantId = makeTenantId();
        const user = {
            userTenant: {
                _id: "ut_001",
                tenantId: { _id: tenantId },
            },
        };

        const result = await runConfigActions({
            config: beforeNewConfig,
            values: { deliverableId: "del_1", scopeId: "proj_1" },
            user,
            getCb: vi.fn(),
            models: fakeModels,
        });

        expect(result.resultValues).toEqual(
            expect.objectContaining({
                currentVersion: 1,
                status: "draft",
            }),
        );
    });
});

describe("deliverable versioning — afterNew pushes v1 entry", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("creates an updateItem operation to push v1 into versions", async () => {
        const deliverableId = "del_v1_test";
        const cb = vi.fn().mockResolvedValue({ _id: deliverableId });

        const values = {
            _id: deliverableId,
            tenantId: makeTenantId(),
            currentVersion: 1,
        };

        await runConfigActions({
            config: afterNewV1Config,
            values,
            getCb: vi.fn(),
            cb,
            models: fakeModels,
        });

        // cb called once for the updateItem
        expect(cb).toHaveBeenCalledTimes(1);

        const updateCall = cb.mock.calls[0]![0];
        expect(updateCall).toEqual(
            expect.objectContaining({
                isUpdate: true,
                category: "applied_deliverables",
            }),
        );
        expect(updateCall.data).toEqual(
            expect.objectContaining({
                $push: {
                    versions: { version: 1, status: "draft" },
                },
            }),
        );
    });
});

describe("deliverable versioning — status transition guard", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("allows sent → revision transition", async () => {
        const getCb = vi.fn().mockResolvedValue({
            _id: "del_1",
            status: "sent",
        });

        const values = {
            _id: "del_1",
            status: "revision",
            tenantId: makeTenantId(),
        };

        await expect(
            runConfigActions({
                config: validateStatusTransitionConfig,
                values,
                changedFields: ["status"],
                getCb,
                models: fakeModels,
            }),
        ).resolves.not.toThrow();
    });

    it("rejects draft → revision transition", async () => {
        const getCb = vi.fn().mockResolvedValue({
            _id: "del_2",
            status: "draft",
        });

        const values = {
            _id: "del_2",
            status: "revision",
            tenantId: makeTenantId(),
        };

        await expect(
            runConfigActions({
                config: validateStatusTransitionConfig,
                values,
                changedFields: ["status"],
                getCb,
                models: fakeModels,
            }),
        ).rejects.toThrow("This status transition is not allowed.");
    });

    it("rejects approved → revision transition", async () => {
        const getCb = vi.fn().mockResolvedValue({
            _id: "del_3",
            status: "approved",
        });

        const values = {
            _id: "del_3",
            status: "revision",
            tenantId: makeTenantId(),
        };

        await expect(
            runConfigActions({
                config: validateStatusTransitionConfig,
                values,
                changedFields: ["status"],
                getCb,
                models: fakeModels,
            }),
        ).rejects.toThrow("This status transition is not allowed.");
    });

    it("does not fire when non-status fields change", async () => {
        const getCb = vi.fn();

        const values = {
            _id: "del_4",
            content: "Updated content",
            tenantId: makeTenantId(),
        };

        await runConfigActions({
            config: validateStatusTransitionConfig,
            values,
            changedFields: ["content"],
            getCb,
            models: fakeModels,
        });

        // getCb should not be called since triggerFields doesn't match
        expect(getCb).not.toHaveBeenCalled();
    });
});

describe("deliverable versioning — atomic version creation", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("calls findOneAndUpdate with aggregation pipeline on status → revision", async () => {
        const mockFindOneAndUpdate = vi.fn().mockResolvedValue(null);
        const models = {
            ...fakeModels,
            applied_deliverables: makeFakeModel({
                findOneAndUpdate: mockFindOneAndUpdate,
            }),
        };

        const tenantId = makeTenantId();
        const values = {
            _id: "del_atomic_1",
            status: "revision",
            currentVersion: 1,
            // a tenantId in the item values never wins over the caller's tenant
            tenantId: "tenant_other",
        };

        await runConfigActions({
            config: atomicVersionCreateConfig,
            values,
            changedFields: ["status"],
            user: { userTenant: { _id: "ut_001", tenantId: { _id: tenantId } } },
            getCb: vi.fn(),
            models,
        });

        expect(mockFindOneAndUpdate).toHaveBeenCalledTimes(1);

        const [filter, pipeline] = mockFindOneAndUpdate.mock.calls[0]!;
        expect(filter).toEqual({ _id: "del_atomic_1", tenantId });

        // Verify pipeline shape — $add for currentVersion, $concatArrays for versions
        expect(pipeline).toHaveLength(2);

        // First stage: increment currentVersion
        expect(pipeline[0].$set.currentVersion).toEqual({
            $add: ["$currentVersion", 1],
        });

        // Second stage: push new version entry
        const concatArgs = pipeline[1].$set.versions.$concatArrays;
        expect(concatArgs[0]).toBe("$versions");
        expect(concatArgs[1]).toHaveLength(1);
        expect(concatArgs[1][0]).toEqual(
            expect.objectContaining({
                status: "draft",
                createdAt: "$$NOW",
            }),
        );
        // Version number uses $add
        expect(concatArgs[1][0].version).toEqual({
            $add: ["$currentVersion", 1],
        });
    });

    it("does not fire when status is not revision", async () => {
        const mockFindOneAndUpdate = vi.fn();
        const models = {
            ...fakeModels,
            applied_deliverables: makeFakeModel({
                findOneAndUpdate: mockFindOneAndUpdate,
            }),
        };

        const values = {
            _id: "del_no_revision",
            status: "sent",
            currentVersion: 1,
            tenantId: makeTenantId(),
        };

        await runConfigActions({
            config: atomicVersionCreateConfig,
            values,
            changedFields: ["status"],
            getCb: vi.fn(),
            models,
        });

        expect(mockFindOneAndUpdate).not.toHaveBeenCalled();
    });

    it("rejects when version cap of 20 is reached", async () => {
        const mockFindOneAndUpdate = vi.fn();
        const models = {
            ...fakeModels,
            applied_deliverables: makeFakeModel({
                findOneAndUpdate: mockFindOneAndUpdate,
            }),
        };

        const values = {
            _id: "del_maxed",
            status: "revision",
            currentVersion: 20,
            tenantId: makeTenantId(),
        };

        await expect(
            runConfigActions({
                config: atomicVersionCreateConfig,
                values,
                changedFields: ["status"],
                getCb: vi.fn(),
                models,
            }),
        ).rejects.toThrow("Maximum of 20 versions reached");

        // Should not have called findOneAndUpdate
        expect(mockFindOneAndUpdate).not.toHaveBeenCalled();
    });

    it("fails closed without a server tenant (no unscoped raw write)", async () => {
        const mockFindOneAndUpdate = vi.fn();
        const models = { ...fakeModels, applied_deliverables: makeFakeModel({ findOneAndUpdate: mockFindOneAndUpdate }) };

        await expect(
            runConfigActions({
                config: atomicVersionCreateConfig,
                values: { _id: "del_x", status: "revision", currentVersion: 1, tenantId: makeTenantId() },
                changedFields: ["status"],
                getCb: vi.fn(),
                models,
            }),
        ).rejects.toThrow(/tenant is required/);
        expect(mockFindOneAndUpdate).not.toHaveBeenCalled();
    });
});
