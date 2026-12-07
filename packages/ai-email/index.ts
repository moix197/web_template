/**
 * Client-safe exports from @moix197/ai-email
 *
 * Only types are exported here — safe to import in both client and server code.
 *
 * For server-only functionality (pipeline workers, orchestrator),
 * import from @moix197/ai-email/server instead.
 */

export type {
    AiEmailConfig,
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
