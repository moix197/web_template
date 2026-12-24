import { describe, it, expect, vi, beforeEach } from "vitest";
import type { JobProcessor, QueueJob } from "@moix197/queue";

// industry-features C03: tenant-scoped AI_* jobs skip tenants whose industry
// lacks `aiEmail` (before the fairness slot and any LLM call); system jobs
// (cleanup, stalled recovery) always run.

const q = vi.hoisted(() => ({
    registerWorker: vi.fn<(queueName: string, processor: JobProcessor, concurrency?: number) => void>(),
    acquireTenantSlot: vi.fn(),
    releaseTenantSlot: vi.fn(),
}));
const pipeline = vi.hoisted(() => ({
    runClassification: vi.fn(),
    runContextBuild: vi.fn(),
    runDraftGeneration: vi.fn(),
    runValidation: vi.fn(),
    runSendReply: vi.fn(),
    recoverStalledDrafts: vi.fn(),
}));
const cleanup = vi.hoisted(() => vi.fn());

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { registerWorker: q.registerWorker },
    getTenantFairnessRedis: () => null,
    acquireTenantSlot: q.acquireTenantSlot,
    releaseTenantSlot: q.releaseTenantSlot,
    TENANT_FAIRNESS_DEFAULTS: { maxConcurrentPerTenant: 2, delayWhenThrottled: 30_000, ttlSeconds: 300 },
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../pipeline/pipelineOrchestrator", () => pipeline);
vi.mock("../cleanup/discardedEmailCleanup", () => ({ discardedEmailCleanup: cleanup }));

import { initializeAiPipelineWorker, type AiPipelineWorkerConfig } from "../workers/aiPipelineWorker";

const AI_TENANT = "0000000000000000000000aa";
const AI_OFF_TENANT = "0000000000000000000000ab";
const SYSTEM_TENANT = "000000000000000000000001";

function makeConfig(isTenantFeatureEnabled?: (tenantId: string) => Promise<boolean>): AiPipelineWorkerConfig {
    return {
        getDataFromDb: vi.fn(),
        addItemToDb: vi.fn(),
        updateItemFromDb: vi.fn(),
        findOneAndUpdateInDb: vi.fn(),
        deleteItemFromDb: vi.fn(),
        models: {},
        pipelineConfig: {} as AiPipelineWorkerConfig["pipelineConfig"],
        ...(isTenantFeatureEnabled ? { isTenantFeatureEnabled } : {}),
    };
}

function registeredProcessor(config: AiPipelineWorkerConfig): JobProcessor {
    initializeAiPipelineWorker(config);
    return q.registerWorker.mock.calls[q.registerWorker.mock.calls.length - 1]![1];
}

function makeJob(name: string, data: unknown): QueueJob<unknown> {
    return { id: "j1", name, data, moveToDelayed: vi.fn() };
}

const classifyJob = (tenantId: string) =>
    makeJob("AI_CLASSIFY", { type: "AI_CLASSIFY", incomingEmailId: "e1", tenantId, integrationId: "i1" });

const onlyAiTenant = vi.fn(async (tenantId: string) => tenantId === AI_TENANT);

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    q.acquireTenantSlot.mockResolvedValue(true);
    q.releaseTenantSlot.mockResolvedValue(undefined);
});

describe("aiPipelineWorker — aiEmail feature gate", () => {
    it("AI_CLASSIFY for a tenant without aiEmail: no classifier, no slot, resolves", async () => {
        const processor = registeredProcessor(makeConfig(onlyAiTenant));
        await expect(processor(classifyJob(AI_OFF_TENANT))).resolves.toBeUndefined();
        expect(onlyAiTenant).toHaveBeenCalledWith(AI_OFF_TENANT);
        expect(pipeline.runClassification).not.toHaveBeenCalled();
        expect(q.acquireTenantSlot).not.toHaveBeenCalled();
    });

    it("AI_CLASSIFY for a tenant with aiEmail: the classifier runs once", async () => {
        const processor = registeredProcessor(makeConfig(onlyAiTenant));
        await processor(classifyJob(AI_TENANT));
        expect(pipeline.runClassification).toHaveBeenCalledTimes(1);
        expect(q.acquireTenantSlot).toHaveBeenCalledTimes(1);
    });

    it("ai-email-cleanup runs even when no tenant has aiEmail", async () => {
        const never = vi.fn(async () => false);
        const processor = registeredProcessor(makeConfig(never));
        await processor(makeJob("ai-email-cleanup", { jobType: "ai-email-cleanup", jobName: "ai-email-cleanup", tenantId: SYSTEM_TENANT }));
        expect(cleanup).toHaveBeenCalledTimes(1);
        expect(never).not.toHaveBeenCalled();
    });

    it("without the predicate every tenant runs (today's behaviour)", async () => {
        const processor = registeredProcessor(makeConfig());
        await processor(classifyJob(AI_OFF_TENANT));
        expect(pipeline.runClassification).toHaveBeenCalledTimes(1);
    });

    it("a predicate error rejects (the queue retries) before any slot or LLM call", async () => {
        const failing = vi.fn(async () => {
            throw new Error("db down");
        });
        const processor = registeredProcessor(makeConfig(failing));
        await expect(processor(classifyJob(AI_TENANT))).rejects.toThrow("db down");
        expect(q.acquireTenantSlot).not.toHaveBeenCalled();
        expect(pipeline.runClassification).not.toHaveBeenCalled();
    });
});
