import type { AiDraftStatus, AiIntent } from "@moix197/helpers";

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
    maxBodyChars: number;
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
    items: Array<Record<string, any>>;
}

export interface ContextData {
    tenantId: string;
    incomingEmailId: string;
    threadHistory: Array<{
        subject: string;
        from: string;
        snippet: string;
        receivedAt: Date;
    }>;
    contactInfo: Record<string, any> | null;
    categories: ContextCategory[];
    snapshotGeneratedAt: Date;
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
}
