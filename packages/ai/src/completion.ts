import type { LlmClient } from "./client";
import type { LlmPrompt, LlmJsonResult } from "./types";
import { promptChars, resolveMaxInputChars, resolveMaxOutputTokens } from "./limits";

/** The parsed reply when it is a JSON object (or array), else null; its fields are still unchecked. */
export function asReplyObject(parsed: unknown): Record<string, unknown> | null {
    return isObject(parsed) ? parsed : null;
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/**
 * Throws, without calling the provider, when the prompt is larger than
 * `AI_LLM_MAX_INPUT_CHARS`: callers fit their input first, this is the backstop.
 */
export async function requestJsonCompletion(
    client: LlmClient,
    prompt: LlmPrompt,
    options: { model: string; temperature?: number; maxTokens?: number },
): Promise<LlmJsonResult> {
    const size = promptChars(prompt);
    const maxInputChars = resolveMaxInputChars();
    if (size > maxInputChars) {
        throw new Error(`[ai] prompt of ${size} chars exceeds AI_LLM_MAX_INPUT_CHARS (${maxInputChars})`);
    }

    const completion = await client.chat.completions.create({
        model: options.model,
        messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
        ],
        response_format: { type: "json_object" },
        temperature: options.temperature,
        // Always bounded: an unbounded completion is an unbounded bill.
        max_tokens: Math.min(options.maxTokens ?? Infinity, resolveMaxOutputTokens()),
    });

    const raw = completion.choices[0]?.message?.content ?? "";
    const tokensUsed = completion.usage?.total_tokens ?? 0;

    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        parsed = null;
    }

    return { parsed, tokensUsed, raw };
}
