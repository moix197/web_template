import type { LlmClient } from "./client";
import type { LlmPrompt, LlmJsonResult } from "./types";
import { resolveMaxOutputTokens } from "./limits";

export async function requestJsonCompletion<T = unknown>(
    client: LlmClient,
    prompt: LlmPrompt,
    options: { model: string; temperature?: number; maxTokens?: number },
): Promise<LlmJsonResult<T>> {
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

    let parsed: T | null;
    try {
        parsed = JSON.parse(raw) as T;
    } catch {
        parsed = null;
    }

    return { parsed, tokensUsed, raw };
}
