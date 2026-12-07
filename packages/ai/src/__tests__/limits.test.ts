import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type OpenAI from "openai";

const OpenAIMock = vi.hoisted(() => vi.fn());
vi.mock("openai", () => ({ default: OpenAIMock }));

import { requestJsonCompletion } from "../completion";
import { createLlmClient } from "../client";
import { classify } from "../classify";
import {
    resolveMaxOutputTokens,
    resolveLlmTimeoutMs,
    DEFAULT_MAX_OUTPUT_TOKENS,
    DEFAULT_LLM_TIMEOUT_MS,
    resolveMaxInputChars,
    promptChars,
    DEFAULT_MAX_INPUT_CHARS,
    MIN_MAX_INPUT_CHARS,
    MAX_MAX_INPUT_CHARS,
} from "../limits";

const PROMPT = { system: "s", user: "u" };

function makeClient() {
    const create = vi.fn().mockResolvedValue({
        choices: [{ message: { content: JSON.stringify({ intent: "inquiry", confidence: 1, language: "en" }) } }],
        usage: { total_tokens: 10 },
    });
    return { client: { chat: { completions: { create } } } as unknown as OpenAI, create };
}

beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.AI_LLM_MAX_OUTPUT_TOKENS;
    delete process.env.AI_LLM_TIMEOUT_MS;
});

afterEach(() => {
    delete process.env.AI_LLM_MAX_OUTPUT_TOKENS;
    delete process.env.AI_LLM_TIMEOUT_MS;
});

describe("LLM limits", () => {
    it("requestJsonCompletion always sends max_tokens (default cap)", async () => {
        const { client, create } = makeClient();
        await requestJsonCompletion(client, PROMPT, { model: "m" });
        expect(create).toHaveBeenCalledWith(expect.objectContaining({ max_tokens: DEFAULT_MAX_OUTPUT_TOKENS }));
    });

    it("AI_LLM_MAX_OUTPUT_TOKENS overrides the default", async () => {
        process.env.AI_LLM_MAX_OUTPUT_TOKENS = "400";
        const { client, create } = makeClient();
        await requestJsonCompletion(client, PROMPT, { model: "m" });
        expect(create).toHaveBeenCalledWith(expect.objectContaining({ max_tokens: 400 }));
    });

    it("a caller-requested maxTokens cannot exceed the env cap", async () => {
        process.env.AI_LLM_MAX_OUTPUT_TOKENS = "100";
        const { client, create } = makeClient();
        await requestJsonCompletion(client, PROMPT, { model: "m", maxTokens: 5000 });
        expect(create).toHaveBeenCalledWith(expect.objectContaining({ max_tokens: 100 }));
    });

    it("classification uses a small output budget", async () => {
        const { client, create } = makeClient();
        await classify({ text: "t", intents: [] }, client, "m");
        expect(create).toHaveBeenCalledWith(expect.objectContaining({ max_tokens: 256 }));
    });

    it("invalid env values fall back to defaults", () => {
        process.env.AI_LLM_MAX_OUTPUT_TOKENS = "-5";
        process.env.AI_LLM_TIMEOUT_MS = "abc";
        expect(resolveMaxOutputTokens()).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
        expect(resolveLlmTimeoutMs()).toBe(DEFAULT_LLM_TIMEOUT_MS);
    });

    it("createLlmClient sets a request timeout", () => {
        process.env.AI_LLM_TIMEOUT_MS = "1234";
        createLlmClient({ apiKey: "k", baseUrl: "https://llm.example.com" });
        expect(OpenAIMock).toHaveBeenCalledWith(expect.objectContaining({ timeout: 1234 }));
    });
});

describe("AI_LLM_MAX_INPUT_CHARS", () => {
    afterEach(() => {
        delete process.env.AI_LLM_MAX_INPUT_CHARS;
    });

    it("defaults, accepts in-range integers and rejects the rest", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(resolveMaxInputChars(undefined)).toBe(DEFAULT_MAX_INPUT_CHARS);
        expect(resolveMaxInputChars(String(MIN_MAX_INPUT_CHARS))).toBe(MIN_MAX_INPUT_CHARS);
        expect(resolveMaxInputChars(String(MAX_MAX_INPUT_CHARS))).toBe(MAX_MAX_INPUT_CHARS);
        for (const bad of ["0", "-1", "abc", "1.5", String(MIN_MAX_INPUT_CHARS - 1), String(MAX_MAX_INPUT_CHARS + 1)]) {
            expect(resolveMaxInputChars(bad)).toBe(DEFAULT_MAX_INPUT_CHARS);
        }
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it("requestJsonCompletion refuses an oversized prompt without calling the provider", async () => {
        process.env.AI_LLM_MAX_INPUT_CHARS = String(MIN_MAX_INPUT_CHARS);
        const { client, create } = makeClient();
        const prompt = { system: "s".repeat(MIN_MAX_INPUT_CHARS), user: "u" };

        await expect(requestJsonCompletion(client, prompt, { model: "m" })).rejects.toThrow(/AI_LLM_MAX_INPUT_CHARS/);
        expect(create).not.toHaveBeenCalled();
    });

    it("sends a prompt exactly at the limit", async () => {
        process.env.AI_LLM_MAX_INPUT_CHARS = String(MIN_MAX_INPUT_CHARS);
        const { client, create } = makeClient();
        const prompt = { system: "s".repeat(MIN_MAX_INPUT_CHARS - 1), user: "u" };

        await requestJsonCompletion(client, prompt, { model: "m" });
        expect(promptChars(prompt)).toBe(MIN_MAX_INPUT_CHARS);
        expect(create).toHaveBeenCalledTimes(1);
    });
});
