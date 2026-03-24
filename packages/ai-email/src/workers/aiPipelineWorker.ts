import { QueueManager, QUEUE_NAMES, getRedisConnection, acquireTenantSlot, releaseTenantSlot, TENANT_FAIRNESS_DEFAULTS } from "@moix197/queue/server";
import type { AiPipelineJobData } from "@moix197/queue";
import {
    runClassification,
    runContextBuild,
    runDraftGeneration,
    runValidation,
    runSendReply,
    recoverStalledDrafts,
    type OrchestratorDeps,
} from "../pipeline/pipelineOrchestrator";

export interface AiPipelineWorkerConfig extends OrchestratorDeps {}

// Job types that run at the system level (no tenantId, skip fairness)
const SYSTEM_JOB_TYPES = new Set(["ai-stalled-recovery"]);

async function processJob(jobType: string, jobData: AiPipelineJobData, config: AiPipelineWorkerConfig): Promise<void> {
    if (jobType === "AI_CLASSIFY") {
        await runClassification(jobData, config);
    } else if (jobType === "AI_BUILD_CONTEXT") {
        await runContextBuild(jobData, config);
    } else if (jobType === "AI_GENERATE_DRAFT") {
        await runDraftGeneration(jobData, config);
    } else if (jobType === "AI_VALIDATE") {
        await runValidation(jobData, config);
    } else if (jobType === "AI_SEND_REPLY") {
        await runSendReply(jobData, config);
    } else if (jobType === "ai-stalled-recovery") {
        await recoverStalledDrafts(config);
    } else {
        console.warn(`[AiPipelineWorker] Unknown job type: ${jobType}`);
    }
}

export function initializeAiPipelineWorker(config: AiPipelineWorkerConfig): void {
    const { maxConcurrentPerTenant, delayWhenThrottled, ttlSeconds } = TENANT_FAIRNESS_DEFAULTS;

    QueueManager.registerWorker(
        QUEUE_NAMES.AI_PIPELINE,
        async (job: any, token?: string) => {
            const jobData = job.data as AiPipelineJobData;
            const jobType = jobData.type ?? job.name;
            console.log(`[AiPipelineWorker] Processing job ${job.id}, type: ${jobType}`);

            // System jobs (stalled recovery) run without a tenantId — skip fairness
            if (SYSTEM_JOB_TYPES.has(jobType) || !jobData.tenantId) {
                await processJob(jobType, jobData, config);
                return;
            }

            const redis = getRedisConnection();
            const acquired = await acquireTenantSlot(redis, jobData.tenantId, maxConcurrentPerTenant, ttlSeconds);

            if (!acquired) {
                // Add jitter to spread out retries — avoids thundering herd at the 30s mark
                const jitter = Math.random() * 5000;
                const delay = delayWhenThrottled + jitter;
                console.log(`[AiPipelineWorker] Tenant ${jobData.tenantId} at max concurrency, delaying job ${job.id} by ${Math.round(delay)}ms`);
                await job.moveToDelayed(Date.now() + delay, token);
                return;
            }

            try {
                await processJob(jobType, jobData, config);
            } finally {
                await releaseTenantSlot(redis, jobData.tenantId);
            }
        },
        2, // global concurrency unchanged
    );

    console.log("[AiPipelineWorker] AI pipeline worker registered");
}
