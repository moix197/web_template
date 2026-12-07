import type { LlmPrompt } from "./types";

/**
 * Spend/latency limits for outbound LLM calls, configurable via env.
 * Invalid or non-positive values fall back to the defaults.
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 1500;
export const DEFAULT_LLM_TIMEOUT_MS = 30_000;

function readPositiveIntEnv(name: string, fallback: number): number {
    const parsed = Number.parseInt(process.env[name] ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** `AI_LLM_MAX_OUTPUT_TOKENS` — cap on completion tokens per LLM request. */
export function resolveMaxOutputTokens(): number {
    return readPositiveIntEnv("AI_LLM_MAX_OUTPUT_TOKENS", DEFAULT_MAX_OUTPUT_TOKENS);
}

/** `AI_LLM_TIMEOUT_MS` — per-request timeout for the LLM HTTP call. */
export function resolveLlmTimeoutMs(): number {
    return readPositiveIntEnv("AI_LLM_TIMEOUT_MS", DEFAULT_LLM_TIMEOUT_MS);
}

/** `AI_LLM_MAX_INPUT_CHARS` bounds: the default and the accepted range. */
export const DEFAULT_MAX_INPUT_CHARS = 40_000;
export const MIN_MAX_INPUT_CHARS = 8_000;
export const MAX_MAX_INPUT_CHARS = 400_000;

/**
 * `AI_LLM_MAX_INPUT_CHARS` — cap on one request's prompt (system + user
 * characters). Anything but an integer in [MIN, MAX] falls back to the
 * default (warned).
 */
export function resolveMaxInputChars(raw: string | undefined = process.env.AI_LLM_MAX_INPUT_CHARS): number {
    if (raw === undefined || raw.trim() === "") return DEFAULT_MAX_INPUT_CHARS;
    const value = Number(raw.trim());
    if (Number.isInteger(value) && value >= MIN_MAX_INPUT_CHARS && value <= MAX_MAX_INPUT_CHARS) return value;
    console.warn(
        `[ai] AI_LLM_MAX_INPUT_CHARS must be an integer in ${MIN_MAX_INPUT_CHARS}..${MAX_MAX_INPUT_CHARS}; using ${DEFAULT_MAX_INPUT_CHARS}`,
    );
    return DEFAULT_MAX_INPUT_CHARS;
}

/** Size of a prompt as counted against AI_LLM_MAX_INPUT_CHARS. */
export function promptChars(prompt: LlmPrompt): number {
    return prompt.system.length + prompt.user.length;
}
