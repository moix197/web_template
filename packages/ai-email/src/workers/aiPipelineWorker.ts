import { QueueManager, getTenantFairnessRedis, acquireTenantSlot, releaseTenantSlot, TENANT_FAIRNESS_DEFAULTS } from "@moix197/queue/server";
import { AI_PIPELINE_QUEUE } from "../constants";
import type { AiPipelineJobData } from "../types";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import {
    runClassification,
    runContextBuild,
    runDraftGeneration,
    runValidation,
    runSendReply,
    recoverStalledDrafts,
    type OrchestratorDeps,
} from "../pipeline/pipelineOrchestrator";
import { discardedEmailCleanup } from "../cleanup/discardedEmailCleanup";

export interface AiPipelineWorkerConfig extends OrchestratorDeps {
    deleteItemFromDb: (args: any) => Promise<any>;
}

// Job types that run at the system level (no tenantId, skip fairness)
const SYSTEM_JOB_TYPES = new Set(["ai-stalled-recovery", "ai-email-cleanup"]);

const INBOX_BROADCAST_JOB_TYPES = new Set(["AI_VALIDATE", "AI_SEND_REPLY"]);
const DRAFT_BROADCAST_JOB_TYPES = new Set(["AI_GENERATE_DRAFT", "AI_VALIDATE", "AI_SEND_REPLY"]);

async function broadcastPipelineJobResult(jobType: string, jobData: AiPipelineJobData): Promise<void> {
    if (SYSTEM_JOB_TYPES.has(jobType) || !jobData.tenantId || !jobData.incomingEmailId) return;
    const { tenantId, incomingEmailId, draftId } = jobData;
    if (INBOX_BROADCAST_JOB_TYPES.has(jobType)) {
        await secureBroadcast({ event: "category:itemUpdated", category: "incomingEmails", itemId: incomingEmailId, tenantId }).catch(() => {});
    }
    if (draftId && DRAFT_BROADCAST_JOB_TYPES.has(jobType)) {
        await secureBroadcast({ event: "category:itemUpdated", category: "aiEmailDrafts", itemId: draftId, tenantId }).catch(() => {});
    }
}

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
    } else if (jobType === "ai-email-cleanup") {
        await discardedEmailCleanup({
            getDataFromDb: config.getDataFromDb,
            deleteItemFromDb: config.deleteItemFromDb,
            models: config.models,
        });
    } else {
        console.warn(`[AiPipelineWorker] Unknown job type: ${jobType}`);
    }
}

export function initializeAiPipelineWorker(config: AiPipelineWorkerConfig): void {
    const { maxConcurrentPerTenant, delayWhenThrottled, ttlSeconds } = TENANT_FAIRNESS_DEFAULTS;

    QueueManager.registerWorker(
        AI_PIPELINE_QUEUE,
        async (job: any, token?: string) => {
            const jobData = job.data as AiPipelineJobData;
            const jobType = jobData.type ?? job.name;
            console.log(`[AiPipelineWorker] Processing job ${job.id}, type: ${jobType}`);

            // System jobs (stalled recovery) run without a tenantId — skip fairness
            if (SYSTEM_JOB_TYPES.has(jobType) || !jobData.tenantId) {
                try {
                    await processJob(jobType, jobData, config);
                } finally {
                    await broadcastPipelineJobResult(jobType, jobData);
                }
                return;
            }

            // null with QUEUE_DRIVER=inline: fairness is bypassed
            const redis = getTenantFairnessRedis();
            const acquired = await acquireTenantSlot(redis, "ai_pipeline", jobData.tenantId, maxConcurrentPerTenant, ttlSeconds);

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
                await releaseTenantSlot(redis, "ai_pipeline", jobData.tenantId);
                await broadcastPipelineJobResult(jobType, jobData);
            }
        },
        2, // global concurrency unchanged
    );

    console.log("[AiPipelineWorker] AI pipeline worker registered");
}
