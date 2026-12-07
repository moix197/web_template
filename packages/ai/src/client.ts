import OpenAI from "openai";
import type { AiConfig } from "./types";
import { resolveLlmTimeoutMs } from "./limits";

export type LlmClient = OpenAI;

export function createLlmClient(config: Pick<AiConfig, "apiKey" | "baseUrl">): LlmClient {
    return new OpenAI({ baseURL: config.baseUrl, apiKey: config.apiKey, timeout: resolveLlmTimeoutMs() });
}
