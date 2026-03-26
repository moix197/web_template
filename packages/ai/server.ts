// Server-only exports — LLM client, AI functions, and all types

export { setAiConfig, getAiConfig } from "./src/config";
export { createLlmClient } from "./src/client";
export type { LlmClient } from "./src/client";
export { requestJsonCompletion } from "./src/completion";
export { classify } from "./src/classify";
export { generateResponse } from "./src/generate";
export { validateResponse } from "./src/validate";
export { runPipeline } from "./src/pipeline";
export { buildClassificationPrompt } from "./src/prompts/classificationPrompt";
export { buildGenerationPrompt } from "./src/prompts/generationPrompt";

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
