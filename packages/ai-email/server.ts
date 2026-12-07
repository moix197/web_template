/**
 * Server-only exports from @moix197/ai-email
 *
 * Never import this in client components or any file that runs in the browser.
 * This file imports @moix197/ai, queue, and DB utilities.
 */

export { AI_PIPELINE_QUEUE } from "./src/constants";
export { setAiEmailConfig, getAiEmailConfig } from "./src/config";
export { classifyIntent } from "./src/pipeline/intentClassifier";
export {
    resolveMaxBodyChars,
    resolveClassifyMaxBodyChars,
    DEFAULT_MAX_BODY_CHARS,
    DEFAULT_CLASSIFY_MAX_BODY_CHARS,
} from "./src/pipeline/emailBody";
export { DEFAULT_CONTEXT_SCOPES } from "./src/pipeline/contextBuilder";
export {
    runClassification,
    runContextBuild,
    runDraftGeneration,
    runValidation,
    recoverStalledDrafts,
} from "./src/pipeline/pipelineOrchestrator";
export { initializeAiPipelineWorker } from "./src/workers/aiPipelineWorker";
export {
    enqueueAiClassify,
    enqueueAiBuildContext,
    enqueueAiGenerateDraft,
    enqueueAiValidate,
} from "./src/queueAdapter";
export type { OrchestratorDeps } from "./src/pipeline/pipelineOrchestrator";
export type { AiPipelineWorkerConfig } from "./src/workers/aiPipelineWorker";
export type { EmailInput } from "./src/pipeline/intentClassifier";
export type {
    AiEmailConfig,
    AiEmailPipelineConfig,
    ContextScopeRule,
    EmailClassificationResult,
    ContextData,
    ContextCategory,
    DraftResult,
    AuditLogEntry,
    AiPipelineStepType,
    AiPipelineJobData,
    AiScheduledJobData,
    AiPipelineWorkerJobData,
    AiEmailDraft,
    AiContext,
    DbFindOneAndUpdateArgs,
    FindOneAndUpdateInDbFn,
    DbDeleteArgs,
    DeleteItemFromDbFn,
} from "./src/types";
