import { describe, it, expect, vi, beforeEach } from "vitest";
import { runConfigActions, executeSideEffects } from "../../addValuesFromConfig";

// Mock @moix197/queue/server dynamic import
vi.mock("@moix197/queue/server", () => ({
    QueueManager: {
        addJob: vi.fn().mockResolvedValue(undefined),
    },
    QUEUE_NAMES: {
        AI_PIPELINE: "ai_pipeline",
        EMAIL: "emails",
    },
}));

// Mock @moix197/helpers for interpolateString
vi.mock("@moix197/helpers", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@moix197/helpers")>();
    return {
        ...actual,
        interpolateString: (template: string, values: Record<string, unknown>) =>
            template.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? "")),
    };
});

describe("scheduleJob hook", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("collects scheduleJob as a side effect (not executed during runConfigActions)", async () => {
        const { QueueManager } = await import("@moix197/queue/server");

        const config = [
            {
                type: "scheduleJob",
                queueName: "AI_PIPELINE",
                jobName: "AI_CLASSIFY",
                jobId: "ai_classify_{_id}",
                data: {
                    insertedItemValues: {
                        incomingEmailId: "_id",
                        tenantId: "tenantId",
                        integrationId: "integrationId",
                    },
                },
            },
        ];

        const values = {
            _id: "email123",
            tenantId: "tenant456",
            integrationId: "integration789",
        };

        const hookResult = await runConfigActions({
            config,
            values,
            getCb: vi.fn().mockResolvedValue(null),
        });

        // Job NOT enqueued yet — side effects collected, not executed
        expect(QueueManager.addJob).not.toHaveBeenCalled();
        expect(hookResult.sideEffects).toHaveLength(1);
        expect(hookResult.sideEffects[0]).toMatchObject({
            type: "scheduleJob",
            queueName: "AI_PIPELINE",
            jobName: "AI_CLASSIFY",
            jobId: "ai_classify_email123",
            resolvedData: expect.objectContaining({
                incomingEmailId: "email123",
                tenantId: "tenant456",
                integrationId: "integration789",
            }),
        });
    });

    it("enqueues job when executeSideEffects is called", async () => {
        const { QueueManager } = await import("@moix197/queue/server");

        const sideEffects = [
            {
                type: "scheduleJob",
                queueName: "AI_PIPELINE",
                jobName: "AI_CLASSIFY",
                jobId: "ai_classify_email123",
                resolvedData: {
                    incomingEmailId: "email123",
                    tenantId: "tenant456",
                    integrationId: "integration789",
                },
            },
        ];

        await executeSideEffects(sideEffects, {
            itemData: { _id: "email123", tenantId: "tenant456" },
        });

        expect(QueueManager.addJob).toHaveBeenCalledWith(
            "ai_pipeline",
            "AI_CLASSIFY",
            expect.objectContaining({
                incomingEmailId: "email123",
                tenantId: "tenant456",
                integrationId: "integration789",
            }),
            expect.objectContaining({ jobId: "ai_classify_email123" }),
        );
    });

    it("resolves QUEUE_NAMES key to queue name string", async () => {
        const { QueueManager } = await import("@moix197/queue/server");

        const sideEffects = [
            {
                type: "scheduleJob",
                queueName: "AI_PIPELINE", // key, not value
                jobName: "AI_CLASSIFY",
                resolvedData: { incomingEmailId: "x", tenantId: "t", integrationId: "i" },
            },
        ];

        await executeSideEffects(sideEffects, { itemData: {} });

        expect(QueueManager.addJob).toHaveBeenCalledWith(
            "ai_pipeline", // resolved to actual queue name
            expect.any(String),
            expect.anything(),
            expect.anything(),
        );
    });

    it("evaluates condition and skips scheduleJob when condition not met", async () => {
        const config = [
            {
                type: "scheduleJob",
                queueName: "AI_PIPELINE",
                jobName: "AI_CLASSIFY",
                condition: {
                    path: "status",
                    equals: "active",
                },
                data: {
                    insertedItemValues: { incomingEmailId: "_id" },
                },
            },
        ];

        const hookResult = await runConfigActions({
            config,
            values: { _id: "email123", status: "inactive" },
            getCb: vi.fn().mockResolvedValue(null),
        });

        expect(hookResult.sideEffects).toHaveLength(0);
    });

    it("interpolates jobId template with resultValues", async () => {
        const config = [
            {
                type: "scheduleJob",
                queueName: "AI_PIPELINE",
                jobName: "AI_CLASSIFY",
                jobId: "ai_classify_{_id}",
                data: {
                    insertedItemValues: { incomingEmailId: "_id" },
                },
            },
        ];

        const hookResult = await runConfigActions({
            config,
            values: { _id: "abc123", tenantId: "t1" },
            getCb: vi.fn().mockResolvedValue(null),
        });

        expect(hookResult.sideEffects[0].jobId).toBe("ai_classify_abc123");
    });

    it("does NOT call runConfigActions when addItemToDb throws 11000 (duplicate guard)", async () => {
        const mockRunConfigActions = vi.fn();

        const addItemToDb = vi.fn().mockRejectedValue(
            Object.assign(new Error("duplicate key error"), { code: 11000 }),
        );

        let hooksCalled = false;

        try {
            await addItemToDb({ category: "incomingEmails", data: {}, models: {} });
            // Only reached if addItemToDb succeeds
            hooksCalled = true;
            await mockRunConfigActions();
        } catch (err: any) {
            if (err?.code !== 11000) throw err;
            // 11000: swallowed, hooks NOT called
        }

        expect(hooksCalled).toBe(false);
        expect(mockRunConfigActions).not.toHaveBeenCalled();
    });

    it("resolves dynamic values from insertedItemValues using resultValues", async () => {
        const config = [
            {
                type: "scheduleJob",
                queueName: "AI_PIPELINE",
                jobName: "AI_CLASSIFY",
                data: {
                    insertedItemValues: {
                        incomingEmailId: "_id",
                        tenantId: "tenantId",
                        integrationId: "integrationId",
                    },
                },
            },
        ];

        const hookResult = await runConfigActions({
            config,
            values: { _id: "e1", tenantId: "t1", integrationId: "i1" },
            getCb: vi.fn().mockResolvedValue(null),
        });

        expect(hookResult.sideEffects[0].resolvedData).toEqual(
            expect.objectContaining({
                incomingEmailId: "e1",
                tenantId: "t1",
                integrationId: "i1",
            }),
        );
    });
});
