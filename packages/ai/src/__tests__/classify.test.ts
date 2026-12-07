import { describe, it, expect, vi, beforeEach } from "vitest";
import type OpenAI from "openai";
import { classify } from "../classify";
import type { ClassifyInput, IntentDefinition } from "../types";

const mockCreate = vi.hoisted(() => vi.fn());

vi.mock("openai", () => ({
    default: vi.fn(),
}));

const TEST_INTENTS: IntentDefinition[] = [
    { name: "inquiry", description: "Asking about services" },
    { name: "booking_request", description: "Wanting to book" },
    { name: "spam", description: "Unsolicited commercial content" },
    { name: "unknown", description: "Genuinely unclassifiable" },
];

const TEST_INPUT: ClassifyInput = {
    text: "Hi, I wanted to ask about the date for my event.",
    from: "client@example.com",
    subject: "Question about my booking",
    intents: TEST_INTENTS,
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

describe("classify", () => {
    it("returns parsed classification on valid response", async () => {
        const payload = { intent: "inquiry", confidence: 0.92, language: "en" };
        const client = makeMockClient(JSON.stringify(payload), 80);

        const result = await classify(TEST_INPUT, client, "test-model");

        expect(result).toEqual({
            intent: "inquiry",
            confidence: 0.92,
            language: "en",
            tokensUsed: 80,
        });
    });

    it("uses temperature 0.1 for deterministic classification", async () => {
        const client = makeMockClient(
            JSON.stringify({ intent: "inquiry", confidence: 0.9, language: "en" }),
        );

        await classify(TEST_INPUT, client, "test-model");

        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({ temperature: 0.1 }),
        );
    });

    it("returns fallback on malformed JSON", async () => {
        const client = makeMockClient("not json");

        const result = await classify(TEST_INPUT, client, "test-model");

        expect(result).toEqual({
            intent: "unknown",
            confidence: 0,
            language: "en",
            tokensUsed: 0,
        });
    });

    it("returns fallback when intent field is missing", async () => {
        const client = makeMockClient(JSON.stringify({ confidence: 0.9, language: "en" }));

        const result = await classify(TEST_INPUT, client, "test-model");

        expect(result.intent).toBe("unknown");
        expect(result.confidence).toBe(0);
    });

    it("returns fallback when confidence field is missing", async () => {
        const client = makeMockClient(JSON.stringify({ intent: "inquiry", language: "en" }));

        const result = await classify(TEST_INPUT, client, "test-model");

        expect(result.intent).toBe("unknown");
        expect(result.confidence).toBe(0);
    });

    it("returns fallback when language field is missing", async () => {
        const client = makeMockClient(JSON.stringify({ intent: "inquiry", confidence: 0.9 }));

        const result = await classify(TEST_INPUT, client, "test-model");

        expect(result.intent).toBe("unknown");
    });

    it("propagates detected language correctly", async () => {
        const client = makeMockClient(
            JSON.stringify({ intent: "inquiry", confidence: 0.85, language: "es" }),
        );

        const result = await classify(TEST_INPUT, client, "test-model");

        expect(result.language).toBe("es");
    });

    it("propagates network errors to caller", async () => {
        mockCreate.mockRejectedValue(new Error("Network error"));
        const client = {
            chat: { completions: { create: mockCreate } },
        } as unknown as OpenAI;

        await expect(classify(TEST_INPUT, client, "test-model")).rejects.toThrow("Network error");
    });

    it("returns fallback when choices array is empty", async () => {
        mockCreate.mockResolvedValue({ choices: [], usage: { total_tokens: 0 } });
        const client = {
            chat: { completions: { create: mockCreate } },
        } as unknown as OpenAI;

        const result = await classify(TEST_INPUT, client, "test-model");

        expect(result.intent).toBe("unknown");
        expect(result.confidence).toBe(0);
    });
});

describe("classify output clamping", () => {
    it("maps an intent outside the caller's list to unknown with zero confidence", async () => {
        const client = makeMockClient(JSON.stringify({ intent: "wire_transfer_approved", confidence: 1, language: "es" }), 50);

        const result = await classify(TEST_INPUT, client, "test-model");

        expect(result).toEqual({ intent: "unknown", confidence: 0, language: "es", tokensUsed: 50 });
    });

    it("clamps confidence into 0..1", async () => {
        const high = await classify(TEST_INPUT, makeMockClient(JSON.stringify({ intent: "spam", confidence: 7, language: "en" })), "m");
        const low = await classify(TEST_INPUT, makeMockClient(JSON.stringify({ intent: "spam", confidence: -2, language: "en" })), "m");

        expect(high.confidence).toBe(1);
        expect(low.confidence).toBe(0);
    });
});
