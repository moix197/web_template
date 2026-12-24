import type { AiDraftStatus, AiIntent, LifecycleStatus } from "@moix197/helpers";
import type { DocumentId, IncomingEmail, ModelRegistry } from "@moix197/email-integrations";

// ============================================================================
// AI Pipeline Job Data — domain type owned by ai-email package
// ============================================================================

export type AiPipelineStepType =
    | "AI_CLASSIFY"
    | "AI_BUILD_CONTEXT"
    | "AI_GENERATE_DRAFT"
    | "AI_VALIDATE"
    | "AI_SEND_REPLY";

/** Per-email pipeline step payload (JSON-plain: ids are strings). */
export interface AiPipelineJobData {
    type: AiPipelineStepType;
    incomingEmailId: string;
    tenantId: string;
    integrationId: string;
    draftId?: string;
}

/** System-level scheduled job payload (stalled recovery, cleanup). */
export interface AiScheduledJobData {
    type?: undefined;
    jobType: "ai-stalled-recovery" | "ai-email-cleanup";
    jobName: string;
    tenantId: string;
    data?: Record<string, unknown>;
    incomingEmailId?: undefined;
    draftId?: undefined;
}

/** Every payload the ai_pipeline queue carries. */
export type AiPipelineWorkerJobData = AiPipelineJobData | AiScheduledJobData;

/**
 * Whether a tenant has the `aiEmail` feature (its industry's features;
 * injected by the app). False: the tenant's AI_* jobs are dropped without
 * error or retry. Rejects on a DB error, so the job retries.
 */
export type TenantFeatureCheck = (tenantId: string) => Promise<boolean>;

// ============================================================================
// AiEmailConfig — singleton config set at startup via setupAiEmail()
// ============================================================================

export interface AiEmailConfig {
    enabled: boolean;
    apiKey: string;
    baseUrl: string;
    classificationModel: string;
    draftModel: string;
    confidenceThreshold: number;
    /** Body chars for draft generation (AI_EMAIL_MAX_BODY_CHARS). */
    maxBodyChars: number;
    /** Body chars for classification (AI_EMAIL_CLASSIFY_MAX_BODY_CHARS). */
    classifyMaxBodyChars: number;
    maxItemsPerCategory: number;
    maxCharsPerItem: number;
    maxDraftRetries: number;
    rateLimitMax: number;
    rateLimitDuration: number;
}

// ============================================================================
// EmailClassificationResult — email-specific adapter over generic ClassificationResult
// Maps generic AI field names to email/MongoDB field names
// ============================================================================

export interface EmailClassificationResult {
    intent: AiIntent;
    intentConfidence: number;       // ← mapped from generic "confidence"
    detectedLanguage: string;       // ← mapped from generic "language" (ISO 639-1)
    tokensUsed: number;
}

// ============================================================================
// ContextData — assembled tenant-scoped context for draft generation
// ============================================================================

export interface ContextCategory {
    category: string;
    items: Array<Record<string, unknown>>;
}

export interface ContextData {
    tenantId: string;
    incomingEmailId: string;
    threadHistory: Array<{
        subject: string;
        /** Sender address; the stored `from` object when it has no `email`. */
        from: string | IncomingEmail["from"];
        snippet: string;
        receivedAt: Date;
    }>;
    contactInfo: Record<string, unknown> | null;
    categories: ContextCategory[];
    snapshotGeneratedAt: Date;
    aiContextContent?: string | null;
}

// ============================================================================
// DraftResult — output from draft generation
// ============================================================================

export interface DraftResult {
    draftReply: string;
    summary: string;
    suggestedActions: string[];
    confidenceScore: number;
    tokensUsed?: number;
}

// ============================================================================
// AuditLogEntry — appended on every status transition
// ============================================================================

export interface AuditLogEntry {
    status: AiDraftStatus;
    timestamp: Date;
    message?: string;
    llmTokensUsed?: number;
}

// ============================================================================
// AiEmailPipelineConfig — static routing config injected via DI
// Sourced from apps/base-app/src/data/config/aiEmailConfig.ts
// Controls intent routing, context categories, and tone instructions
// ============================================================================

export interface AiEmailPipelineConfig {
    autoDraftIntents: AiIntent[];
    skipIntents: AiIntent[];
    contextCategories: Record<string, Partial<Record<AiIntent, string[]>>>;
    toneInstructions: Record<string, string>;
    /** Per-category sender scoping; merged over DEFAULT_CONTEXT_SCOPES. */
    contextScopes?: Record<string, ContextScopeRule>;
    /** By industry, over both: the same category can hang from another parent in each. */
    industryContextScopes?: Record<string, Record<string, ContextScopeRule>>;
}

/**
 * How a context category is narrowed to the sender. The LLM only ever sees
 * records that belong to the sender's contact (or tenant catalog data), so a
 * crafted inbound email cannot pull other customers' data into the draft.
 *
 * - `contact`: the sender's contact record itself.
 * - `contactRef`: records whose `field` holds the sender's contact `_id`.
 * - `senderEmail`: records whose `field` equals the sender contact's email.
 * - `scopedTo`: records attached (`scope`/`scopeId`) to the sender's
 *   `parentCategory` records (the parent must use a contact-based rule). Needs
 *   exactly one contact with the sender's address. `details` adds fields of the
 *   catalog record whose id is in `idField`.
 * - `catalog`: tenant-wide, non-customer data (plans, add-ons).
 *
 * With `fields`, only those reach the AI provider. Without, everything but
 * notes, ids and the workspace does, so list them wherever possible: notes and
 * ids are known by their name, so a `remarks` field is sent. `omit` is never
 * sent, named or not.
 *
 * Categories without a rule are never queried (fail closed). All rules except
 * `catalog` need a known sender contact.
 */
export type ContextScopeRule = { omit?: readonly string[] } & (
    | { kind: "contact"; fields?: readonly string[] }
    | { kind: "contactRef"; field: string; fields?: readonly string[] }
    | { kind: "senderEmail"; field: string; fields?: readonly string[] }
    | { kind: "scopedTo"; parentCategory: string; fields?: readonly string[]; details?: ContextDetails }
    | { kind: "catalog"; fields?: readonly string[] }
);

/** What a catalog record (a plan) adds to the sender's record that points to it. */
export interface ContextDetails {
    readonly category: string;
    readonly idField: string;
    /** The record's own field with a copy of them; the catalog is asked only for a record without one. */
    readonly savedIn?: string;
    readonly fields: readonly string[];
}

// ============================================================================
// Stored documents (shape of the base-app Mongoose models, read via lean())
// ============================================================================

/** `aiEmailDrafts` document. */
export type AiEmailDraft = {
    _id: DocumentId;
    tenantId: DocumentId;
    incomingEmailId: DocumentId;
    integrationId: DocumentId;
    threadId: string | null;
    intent: AiIntent | null;
    intentConfidence: number | null;
    detectedLanguage: string | null;
    contextSnapshot: ContextData | null;
    snapshotGeneratedAt: Date | null;
    draftReply: string | null;
    summary: string | null;
    confidenceScore: number | null;
    suggestedActions: string[];
    status: AiDraftStatus;
    policyViolations: string[];
    auditLog: AuditLogEntry[];
    llmProvider: string | null;
    llmModel: string | null;
    llmTokensUsed: number | null;
    llmClassificationTokens: number;
    llmDraftTokens: number;
    approvedBy: DocumentId | null;
    approvedAt: Date | null;
    sentAt: Date | null;
    sentMessageId: string | null;
    sendClaimedAt: Date | null;
    editedReply: string | null;
    preClassified: boolean;
    preClassifyRule: string | null;
    errorMessage: string | null;
    retryCount: number;
    /** Pipeline status that `retryCount` counts stalled-recovery retries for. */
    retryStage: AiDraftStatus | null;
    /** Stalled-recovery retries across all stages (absent on drafts created before it existed). */
    totalRetryCount?: number;
    createdAt?: Date;
    updatedAt?: Date;
};

/** `aiContexts` document: owner-written context for one scoped record. */
export type AiContext = {
    _id: DocumentId;
    tenantId: DocumentId;
    scope: string;
    scopeId: DocumentId;
    content: string;
    status: LifecycleStatus;
    createdBy?: DocumentId;
    createdAt?: Date;
    updatedAt?: Date;
};

// ============================================================================
// Injected DB functions beyond the ones shared with email-integrations
// ============================================================================

export interface DbFindOneAndUpdateArgs {
    category: string;
    filter: Record<string, unknown>;
    /** Applied with $set; resolves to the pre-update document or null. */
    update: object;
    models: ModelRegistry;
}

// The db implementations require a registry of models with specific methods,
// which this package keeps opaque (`ModelRegistry`). Method syntax makes the
// argument check bivariant (same pattern as @moix197/queue `JobProcessor`), so
// the real functions stay assignable without this package depending on @moix197/db.

/** `findOneAndUpdateInDb`. */
export type FindOneAndUpdateInDbFn = {
    bivarianceHack(args: DbFindOneAndUpdateArgs): Promise<unknown>;
}["bivarianceHack"];

export interface DbDeleteArgs {
    id: string;
    category: string;
    models: ModelRegistry;
    filterValues?: Record<string, unknown>;
}

/** `deleteItemFromDb`. */
export type DeleteItemFromDbFn = {
    bivarianceHack(args: DbDeleteArgs): Promise<unknown>;
}["bivarianceHack"];
