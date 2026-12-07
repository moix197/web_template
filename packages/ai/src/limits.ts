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
