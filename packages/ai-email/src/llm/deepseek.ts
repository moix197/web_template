import OpenAI from "openai";
import { buildClassificationPrompt } from "../prompts/classificationPrompt";
import type { EmailInput } from "../prompts/classificationPrompt";

// Re-export so callers don't need to import from prompts directly
export type { EmailInput };

export interface RawClassificationResponse {
    intent: string;
    confidence: number;
    language: string;
    tokensUsed: number;
}

export interface RawDraftResponse {
    draftReply: string;
    summary: string;
    suggestedActions: string[];
    confidenceScore: number;
    tokensUsed: number;
}

const FALLBACK_RESPONSE: RawClassificationResponse = {
    intent: "unknown",
    confidence: 0,
    language: "en",
    tokensUsed: 0,
};

export async function classifyWithDeepSeek(
    email: EmailInput,
    availableIntents: readonly string[],
    client: OpenAI,
    model: string,
): Promise<RawClassificationResponse> {
    const { system, user } = buildClassificationPrompt(email, availableIntents);

    const completion = await client.chat.completions.create({
        model,
        messages: [
            { role: "system", content: system },
            { role: "user", content: user },
        ],
        response_format: { type: "json_object" },
        temperature: 0.1,
    });

    const content = completion.choices[0]?.message?.content ?? "";

    let parsed: unknown;
    try {
        parsed = JSON.parse(content);
    } catch {
        return { ...FALLBACK_RESPONSE };
    }

    if (
        typeof parsed !== "object" ||
        parsed === null ||
        typeof (parsed as Record<string, unknown>).intent !== "string" ||
        typeof (parsed as Record<string, unknown>).confidence !== "number" ||
        typeof (parsed as Record<string, unknown>).language !== "string"
    ) {
        return { ...FALLBACK_RESPONSE };
    }

    const result = parsed as Record<string, unknown>;
    return {
        intent: result.intent as string,
        confidence: result.confidence as number,
        language: result.language as string,
        tokensUsed: completion.usage?.total_tokens ?? 0,
    };
}

const FALLBACK_DRAFT_RESPONSE: RawDraftResponse = {
    draftReply: "",
    summary: "",
    suggestedActions: [],
    confidenceScore: 0,
    tokensUsed: 0,
};

export async function generateDraftWithDeepSeek(
    prompt: { system: string; user: string },
    client: OpenAI,
    model: string,
): Promise<RawDraftResponse> {
    const completion = await client.chat.completions.create({
        model,
        messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
        ],
        response_format: { type: "json_object" },
        temperature: 0.3,
    });

    const content = completion.choices[0]?.message?.content ?? "";

    let parsed: unknown;
    try {
        parsed = JSON.parse(content);
    } catch {
        return { ...FALLBACK_DRAFT_RESPONSE };
    }

    if (
        typeof parsed !== "object" ||
        parsed === null ||
        typeof (parsed as Record<string, unknown>).draftReply !== "string" ||
        typeof (parsed as Record<string, unknown>).summary !== "string" ||
        !Array.isArray((parsed as Record<string, unknown>).suggestedActions) ||
        typeof (parsed as Record<string, unknown>).confidenceScore !== "number"
    ) {
        return { ...FALLBACK_DRAFT_RESPONSE };
    }

    const result = parsed as Record<string, unknown>;
    return {
        draftReply: result.draftReply as string,
        summary: result.summary as string,
        suggestedActions: (result.suggestedActions as unknown[]).filter(
            (a): a is string => typeof a === "string",
        ),
        confidenceScore: result.confidenceScore as number,
        tokensUsed: completion.usage?.total_tokens ?? 0,
    };
}
