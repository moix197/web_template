import { describe, it, expect, vi, beforeEach } from "vitest";
import type OpenAI from "openai";
import { generateResponse } from "../generate";
import type { GenerateInput } from "../types";

const mockCreate = vi.hoisted(() => vi.fn());

vi.mock("openai", () => ({
    default: vi.fn(),
}));

const TEST_INPUT: GenerateInput = {
    content: "Hi, I wanted to ask about the date for my event.",
    subject: "Question about my booking",
    from: "client@example.com",
    instructions: "Professional and friendly",
    businessName: "Test Corp",
    language: "en",
};

const VALID_PAYLOAD = {
    response: "Thank you for your message. We will get back to you shortly.",
    summary: "Client sent a general inquiry.",
    suggestedActions: ["Follow up in 3 days"],
    confidence: 0.88,
};

function makeMockClient(responseContent: string, totalTokens = 420): OpenAI {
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

describe("generateResponse", () => {
    it("returns parsed generation on valid response", async () => {
        const client = makeMockClient(JSON.stringify(VALID_PAYLOAD), 420);

        const result = await generateResponse(TEST_INPUT, client, "test-model");

        expect(result).toEqual({
            response: VALID_PAYLOAD.response,
            summary: VALID_PAYLOAD.summary,
            suggestedActions: VALID_PAYLOAD.suggestedActions,
            confidence: VALID_PAYLOAD.confidence,
            tokensUsed: 420,
        });
    });

    it("uses temperature 0.3 for creative generation", async () => {
        const client = makeMockClient(JSON.stringify(VALID_PAYLOAD));

        await generateResponse(TEST_INPUT, client, "test-model");

        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({ temperature: 0.3 }),
        );
    });

    it("returns fallback on malformed JSON", async () => {
        const client = makeMockClient("not valid json");

        const result = await generateResponse(TEST_INPUT, client, "test-model");

        expect(result).toEqual({
            response: "",
            summary: "",
            suggestedActions: [],
            confidence: 0,
            tokensUsed: 0,
        });
    });

    it("returns fallback when response field is missing", async () => {
        const client = makeMockClient(
            JSON.stringify({ summary: "ok", suggestedActions: [], confidence: 0.9 }),
        );

        const result = await generateResponse(TEST_INPUT, client, "test-model");

        expect(result.response).toBe("");
        expect(result.confidence).toBe(0);
    });

    it("returns fallback when summary field is missing", async () => {
        const client = makeMockClient(
            JSON.stringify({ response: "Hi", suggestedActions: [], confidence: 0.9 }),
        );

        const result = await generateResponse(TEST_INPUT, client, "test-model");

        expect(result.response).toBe("");
    });

    it("returns fallback when suggestedActions is not an array", async () => {
        const client = makeMockClient(
            JSON.stringify({ response: "Hi", summary: "ok", suggestedActions: "not array", confidence: 0.9 }),
        );

        const result = await generateResponse(TEST_INPUT, client, "test-model");

        expect(result.response).toBe("");
    });

    it("returns fallback when confidence is not a number", async () => {
        const client = makeMockClient(
            JSON.stringify({ response: "Hi", summary: "ok", suggestedActions: [], confidence: "high" }),
        );

        const result = await generateResponse(TEST_INPUT, client, "test-model");

        expect(result.response).toBe("");
    });

    it("filters non-string values from suggestedActions", async () => {
        const client = makeMockClient(
            JSON.stringify({
                response: "Hello",
                summary: "ok",
                suggestedActions: ["Valid action", 42, null, "Another action"],
                confidence: 0.9,
            }),
        );

        const result = await generateResponse(TEST_INPUT, client, "test-model");

        expect(result.suggestedActions).toEqual(["Valid action", "Another action"]);
    });

    it("propagates network errors to caller", async () => {
        mockCreate.mockRejectedValue(new Error("Service unavailable"));
        const client = {
            chat: { completions: { create: mockCreate } },
        } as unknown as OpenAI;

        await expect(
            generateResponse(TEST_INPUT, client, "test-model"),
        ).rejects.toThrow("Service unavailable");
    });

    it("includes context blocks in the prompt", async () => {
        const inputWithContext: GenerateInput = {
            ...TEST_INPUT,
            context: [
                { label: "Contact Info", content: '{"name": "John"}', trusted: true },
                { label: "Thread History", content: "Previous messages...", trusted: false },
            ],
        };
        const client = makeMockClient(JSON.stringify(VALID_PAYLOAD));

        await generateResponse(inputWithContext, client, "test-model");

        const callArgs = mockCreate.mock.calls[0]![0];
        const userMessage = callArgs.messages.find(
            (m: { role: string }) => m.role === "user",
        );
        expect(userMessage.content).toContain("[BEGIN CONTACT INFO]");
        expect(userMessage.content).toMatch(/\[BEGIN UNTRUSTED CONTENT [0-9a-f]{16} — THREAD HISTORY\]/);
    });
});
