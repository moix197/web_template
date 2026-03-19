/**
 * Server-only exports from @moix197/ai-email
 *
 * Never import this in client components or any file that runs in the browser.
 * This file imports openai, queue, and DB utilities.
 */

export { setAiEmailConfig, getAiEmailConfig } from "./src/config";
export { classifyWithDeepSeek } from "./src/llm/deepseek";
export { buildClassificationPrompt } from "./src/prompts/classificationPrompt";
export { classifyIntent } from "./src/pipeline/intentClassifier";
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
export type {
    AiEmailConfig,
    AiEmailPipelineConfig,
    ClassificationResult,
    ContextData,
    ContextCategory,
    DraftResult,
    AuditLogEntry,
} from "./src/types";
export type { EmailInput, RawClassificationResponse } from "./src/llm/deepseek";
export type { ClassificationPrompt } from "./src/prompts/classificationPrompt";
