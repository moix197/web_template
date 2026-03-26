import type { LlmClient } from "./client";
import { requestJsonCompletion } from "./completion";
import { buildGenerationPrompt } from "./prompts/generationPrompt";
import type { GenerateInput, GenerationResult } from "./types";

const FALLBACK_RESULT: GenerationResult = {
    response: "",
    summary: "",
    suggestedActions: [],
    confidence: 0,
    tokensUsed: 0,
};

export async function generateResponse(
    input: GenerateInput,
    client: LlmClient,
    model: string,
): Promise<GenerationResult> {
    const prompt = buildGenerationPrompt(input);

    const { parsed, tokensUsed } = await requestJsonCompletion<Record<string, unknown>>(
        client,
        prompt,
        { model, temperature: 0.3 },
    );

    if (
        !parsed ||
        typeof parsed.response !== "string" ||
        typeof parsed.summary !== "string" ||
        !Array.isArray(parsed.suggestedActions) ||
        typeof parsed.confidence !== "number"
    ) {
        return { ...FALLBACK_RESULT };
    }

    return {
        response: parsed.response,
        summary: parsed.summary,
        suggestedActions: (parsed.suggestedActions as unknown[]).filter(
            (a): a is string => typeof a === "string",
        ),
        confidence: parsed.confidence,
        tokensUsed,
    };
}
