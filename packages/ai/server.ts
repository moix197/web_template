// Server-only exports — LLM client, AI functions, and all types

export { setAiConfig, getAiConfig } from "./src/config";
export { createLlmClient } from "./src/client";
export type { LlmClient } from "./src/client";
export { requestJsonCompletion } from "./src/completion";
export {
    resolveMaxOutputTokens,
    resolveLlmTimeoutMs,
    resolveMaxInputChars,
    promptChars,
    DEFAULT_MAX_INPUT_CHARS,
    MIN_MAX_INPUT_CHARS,
    MAX_MAX_INPUT_CHARS,
    DEFAULT_MAX_OUTPUT_TOKENS,
    DEFAULT_LLM_TIMEOUT_MS,
} from "./src/limits";
export { classify } from "./src/classify";
export { generateResponse } from "./src/generate";
export { validateResponse } from "./src/validate";
export { runPipeline } from "./src/pipeline";
export { buildClassificationPrompt } from "./src/prompts/classificationPrompt";
export { buildGenerationPrompt } from "./src/prompts/generationPrompt";
export { neutralizePromptMarkers, wrapUntrustedContent, UNTRUSTED_SECTIONS_RULE } from "./src/prompts/untrusted";

// Re-export all types
export type {
    AiConfig,
    LlmPrompt,
    LlmJsonResult,
    IntentDefinition,
    ClassifyInput,
    ClassificationResult,
    ContextBlock,
    GenerateInput,
    GenerationResult,
    PolicyViolation,
    ValidationConfig,
} from "./src/types";

export type { PipelineInput, PipelineResult } from "./src/pipeline";
