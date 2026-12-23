import type { LlmClient } from "./client";
import { asReplyObject, requestJsonCompletion } from "./completion";
import { buildClassificationPrompt } from "./prompts/classificationPrompt";
import type { ClassifyInput, ClassificationResult } from "./types";

/** Classification replies are a tiny JSON object. */
const CLASSIFY_MAX_TOKENS = 256;

const FALLBACK_RESULT: ClassificationResult = {
    intent: "unknown",
    confidence: 0,
    language: "en",
    tokensUsed: 0,
};

export async function classify(
    input: ClassifyInput,
    client: LlmClient,
    model: string,
): Promise<ClassificationResult> {
    const prompt = buildClassificationPrompt(input, input.intents);

    const { parsed, tokensUsed } = await requestJsonCompletion(
        client,
        prompt,
        { model, temperature: 0.1, maxTokens: CLASSIFY_MAX_TOKENS },
    );

    const reply = asReplyObject(parsed);
    if (
        !reply ||
        typeof reply.intent !== "string" ||
        typeof reply.confidence !== "number" ||
        typeof reply.language !== "string"
    ) {
        return { ...FALLBACK_RESULT };
    }

    // The model's output is clamped to the caller's enum: anything else is "unknown".
    if (!input.intents.some((i) => i.name === reply.intent)) {
        return { ...FALLBACK_RESULT, language: reply.language, tokensUsed };
    }

    return {
        intent: reply.intent,
        confidence: Number.isFinite(reply.confidence) ? Math.min(Math.max(reply.confidence, 0), 1) : 0,
        language: reply.language,
        tokensUsed,
    };
}
