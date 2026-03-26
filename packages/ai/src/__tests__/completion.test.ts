import { describe, it, expect, vi, beforeEach } from "vitest";
import type OpenAI from "openai";
import { requestJsonCompletion } from "../completion";
import type { LlmPrompt } from "../types";

const mockCreate = vi.hoisted(() => vi.fn());

vi.mock("openai", () => ({
    default: vi.fn(),
}));

const TEST_PROMPT: LlmPrompt = {
    system: "You are a helpful assistant.",
    user: "Classify this content.",
};

function makeMockClient(responseContent: string, totalTokens = 100): OpenAI {
    return {
        chat: {
            completions: {
                create: mockCreate.mockResolvedValue({
                    choices: [{ message: { content: responseContent } }],
                    usage: { total_tokens: totalTokens },
                }),
            },
        },
    } as unknown as OpenAI;
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("requestJsonCompletion", () => {
    it("parses valid JSON response and returns parsed object", async () => {
        const payload = { intent: "inquiry", confidence: 0.9, language: "en" };
        const client = makeMockClient(JSON.stringify(payload), 150);

        const result = await requestJsonCompletion(client, TEST_PROMPT, {
            model: "test-model",
            temperature: 0.1,
        });

        expect(result.parsed).toEqual(payload);
        expect(result.tokensUsed).toBe(150);
        expect(result.raw).toBe(JSON.stringify(payload));
    });

    it("returns parsed: null on malformed JSON", async () => {
        const client = makeMockClient("not valid json");

        const result = await requestJsonCompletion(client, TEST_PROMPT, {
            model: "test-model",
        });

        expect(result.parsed).toBeNull();
        expect(result.raw).toBe("not valid json");
    });

    it("returns parsed: null on empty response content", async () => {
        const client = makeMockClient("");

        const result = await requestJsonCompletion(client, TEST_PROMPT, {
            model: "test-model",
        });

        expect(result.parsed).toBeNull();
        expect(result.raw).toBe("");
    });

    it("passes model, messages, and temperature to client", async () => {
        const client = makeMockClient(JSON.stringify({ ok: true }));

        await requestJsonCompletion(client, TEST_PROMPT, {
            model: "deepseek-chat",
            temperature: 0.3,
        });

        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                model: "deepseek-chat",
                temperature: 0.3,
                response_format: { type: "json_object" },
                messages: [
                    { role: "system", content: TEST_PROMPT.system },
                    { role: "user", content: TEST_PROMPT.user },
                ],
            }),
        );
    });

    it("uses json_object response format", async () => {
        const client = makeMockClient(JSON.stringify({ ok: true }));

        await requestJsonCompletion(client, TEST_PROMPT, { model: "test-model" });

        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                response_format: { type: "json_object" },
            }),
        );
    });

    it("returns tokensUsed: 0 when usage is not provided", async () => {
        mockCreate.mockResolvedValue({
            choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
        });
        const client = {
            chat: { completions: { create: mockCreate } },
        } as unknown as OpenAI;

        const result = await requestJsonCompletion(client, TEST_PROMPT, {
            model: "test-model",
        });

        expect(result.tokensUsed).toBe(0);
    });

    it("returns parsed: null when choices array is empty", async () => {
        mockCreate.mockResolvedValue({ choices: [], usage: { total_tokens: 0 } });
        const client = {
            chat: { completions: { create: mockCreate } },
        } as unknown as OpenAI;

        const result = await requestJsonCompletion(client, TEST_PROMPT, {
            model: "test-model",
        });

        expect(result.parsed).toBeNull();
        expect(result.raw).toBe("");
    });

    it("propagates network errors as thrown errors", async () => {
        mockCreate.mockRejectedValue(new Error("429 Too Many Requests"));
        const client = {
            chat: { completions: { create: mockCreate } },
        } as unknown as OpenAI;

        await expect(
            requestJsonCompletion(client, TEST_PROMPT, { model: "test-model" }),
        ).rejects.toThrow("429 Too Many Requests");
    });

    it("propagates timeout errors as thrown errors", async () => {
        mockCreate.mockRejectedValue(new Error("Request timed out"));
        const client = {
            chat: { completions: { create: mockCreate } },
        } as unknown as OpenAI;

        await expect(
            requestJsonCompletion(client, TEST_PROMPT, { model: "test-model" }),
        ).rejects.toThrow("Request timed out");
    });
});
