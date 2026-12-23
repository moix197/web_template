/** LLM connection config */
export interface AiConfig {
    apiKey: string;
    baseUrl: string;
}

/** A system+user prompt pair — universal LLM input */
export interface LlmPrompt {
    system: string;
    user: string;
}

/** Result of a structured JSON completion. `parsed` is unvalidated model output, null when it is not JSON. */
export interface LlmJsonResult {
    parsed: unknown;
    tokensUsed: number;
    raw: string;
}

/** Consumer-defined intent for classification */
export interface IntentDefinition {
    name: string;
    description: string;
}

/** Input for the classify function */
export interface ClassifyInput {
    text: string;
    from?: string;
    subject?: string;
    hints?: string[];
    intents: IntentDefinition[];
}

/** Output from classification */
export interface ClassificationResult {
    intent: string;
    confidence: number;
    language: string;
    tokensUsed: number;
}

/**
 * A block of context data passed by the consumer. Blocks are wrapped as
 * untrusted data unless `trusted: true` (use only for text the operator wrote).
 */
export interface ContextBlock {
    label: string;
    content: string;
    trusted?: boolean;
}

/** Input for the generate function */
export interface GenerateInput {
    content: string;
    subject?: string;
    from?: string;
    context?: ContextBlock[];
    instructions: string;
    businessName?: string;
    language?: string;
    attachmentNote?: string;
    userContext?: string;
}

/** Output from response generation */
export interface GenerationResult {
    response: string;
    summary: string;
    suggestedActions: string[];
    confidence: number;
    tokensUsed: number;
}

/** Policy violation found during validation */
export interface PolicyViolation {
    type: string;
    message: string;
}

/** Config for the validate function */
export interface ValidationConfig {
    confidenceThreshold: number;
    minResponseLength?: number;
    maxResponseLength?: number;
    bannedPhrases?: string[];
}
