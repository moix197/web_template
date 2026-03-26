import type { LlmClient } from "./client";
import { requestJsonCompletion } from "./completion";
import { buildClassificationPrompt } from "./prompts/classificationPrompt";
import type { ClassifyInput, ClassificationResult } from "./types";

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

    const { parsed, tokensUsed } = await requestJsonCompletion<Record<string, unknown>>(
        client,
        prompt,
        { model, temperature: 0.1 },
    );

    if (
        !parsed ||
        typeof parsed.intent !== "string" ||
        typeof parsed.confidence !== "number" ||
        typeof parsed.language !== "string"
    ) {
        return { ...FALLBACK_RESULT };
    }

    return {
        intent: parsed.intent,
        confidence: parsed.confidence,
        language: parsed.language,
        tokensUsed,
    };
}
