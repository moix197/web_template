import { QueueManager, QUEUE_NAMES } from "@moix197/queue/server";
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

export function initializeAiPipelineWorker(config: AiPipelineWorkerConfig): void {
    QueueManager.registerWorker(
        QUEUE_NAMES.AI_PIPELINE,
        async (job: any) => {
            const jobData = job.data as AiPipelineJobData;
            const jobType = jobData.type ?? job.name;
            console.log(`[AiPipelineWorker] Processing job ${job.id}, type: ${jobType}`);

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
        },
        2, // concurrency
    );

    console.log("[AiPipelineWorker] AI pipeline worker registered");
}
