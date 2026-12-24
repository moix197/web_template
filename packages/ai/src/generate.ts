import type { LlmClient } from "./client";
import { asReplyObject, requestJsonCompletion } from "./completion";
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

    const { parsed, tokensUsed } = await requestJsonCompletion(
        client,
        prompt,
        { model, temperature: 0.3 },
    );

    const reply = asReplyObject(parsed);
    if (
        !reply ||
        typeof reply.response !== "string" ||
        typeof reply.summary !== "string" ||
        !Array.isArray(reply.suggestedActions) ||
        typeof reply.confidence !== "number"
    ) {
        return { ...FALLBACK_RESULT };
    }

    const suggestedActions: unknown[] = reply.suggestedActions;
    return {
        response: reply.response,
        summary: reply.summary,
        suggestedActions: suggestedActions.filter(
            (a): a is string => typeof a === "string",
        ),
        confidence: reply.confidence,
        tokensUsed,
    };
}
