/**
 * Client-safe exports from @moix197/ai-email
 *
 * Only types are exported here — safe to import in both client and server code.
 *
 * For server-only functionality (pipeline workers, DeepSeek client, orchestrator),
 * import from @moix197/ai-email/server instead.
 */

export type {
    AiEmailConfig,
    ClassificationResult,
    ContextData,
    ContextCategory,
    DraftResult,
    AuditLogEntry,
} from "./src/types";
