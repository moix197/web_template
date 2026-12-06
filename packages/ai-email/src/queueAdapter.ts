import { QueueManager, getTenantFairnessRedis, releaseTenantSlot } from "@moix197/queue/server";
import { AI_PIPELINE_QUEUE } from "./constants";
import type { AiPipelineJobData } from "./types";

export async function enqueueAiClassify(params: {
    incomingEmailId: string;
    tenantId: string;
    integrationId: string;
}): Promise<void> {
    const { incomingEmailId, tenantId, integrationId } = params;
    const jobData: AiPipelineJobData = {
        type: "AI_CLASSIFY",
        incomingEmailId,
        tenantId,
        integrationId,
    };

    await QueueManager.addJob(
        AI_PIPELINE_QUEUE,
        "AI_CLASSIFY",
        jobData,
        {
            jobId: `ai_classify_${incomingEmailId}_${Date.now()}`,
            attempts: 4,
            backoff: { type: "exponential", delay: 15000 },
        },
    );
}

export async function enqueueAiBuildContext(params: {
    incomingEmailId: string;
    tenantId: string;
    integrationId: string;
    draftId: string;
}): Promise<void> {
    const jobData: AiPipelineJobData = {
        type: "AI_BUILD_CONTEXT",
        ...params,
    };

    await QueueManager.addJob(
        AI_PIPELINE_QUEUE,
        "AI_BUILD_CONTEXT",
        jobData,
        {
            jobId: `ai_build_context_${params.incomingEmailId}_${Date.now()}`,
            attempts: 2,
            backoff: { type: "exponential", delay: 15000 },
        },
    );
}

export async function enqueueAiGenerateDraft(params: {
    incomingEmailId: string;
    tenantId: string;
    integrationId: string;
    draftId: string;
}): Promise<void> {
    const jobData: AiPipelineJobData = {
        type: "AI_GENERATE_DRAFT",
        ...params,
    };

    await QueueManager.addJob(
        AI_PIPELINE_QUEUE,
        "AI_GENERATE_DRAFT",
        jobData,
        {
            jobId: `ai_generate_draft_${params.incomingEmailId}_${Date.now()}`,
            attempts: 4,
            backoff: { type: "exponential", delay: 15000 },
        },
    );
}

export async function enqueueAiValidate(params: {
    incomingEmailId: string;
    tenantId: string;
    integrationId: string;
    draftId: string;
}): Promise<void> {
    const jobData: AiPipelineJobData = {
        type: "AI_VALIDATE",
        ...params,
    };

    await QueueManager.addJob(
        AI_PIPELINE_QUEUE,
        "AI_VALIDATE",
        jobData,
        {
            jobId: `ai_validate_${params.incomingEmailId}_${Date.now()}`,
            attempts: 2,
            backoff: { type: "exponential", delay: 15000 },
        },
    );
}

export async function enqueueAiSendReply(params: {
    incomingEmailId: string;
    tenantId: string;
    integrationId: string;
    draftId: string;
}): Promise<void> {
    const jobData: AiPipelineJobData = {
        type: "AI_SEND_REPLY",
        ...params,
    };

    await QueueManager.addJob(
        AI_PIPELINE_QUEUE,
        "AI_SEND_REPLY",
        jobData,
        {
            jobId: `ai_send_reply_${params.draftId}_${Date.now()}`,
            attempts: 3,
            backoff: { type: "exponential", delay: 15000 },
        },
    );
}

/**
 * Release the AI pipeline tenant fairness slot for a given tenant.
 * Called by stalled recovery before re-enqueueing a recovered draft so the
 * re-enqueued job can acquire the slot without waiting for the TTL to expire.
 */
export async function releaseAiPipelineTenantSlot(tenantId: string): Promise<void> {
    const redis = getTenantFairnessRedis();
    await releaseTenantSlot(redis, "ai_pipeline", tenantId);
}
