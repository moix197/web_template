import { describe, it, expect, vi, beforeEach } from "vitest";
import type OpenAI from "openai";
import type { RawDraftResponse } from "../llm/deepseek";

// Hoisted mock for openai module
const mockCreate = vi.hoisted(() => vi.fn());

vi.mock("openai", () => ({
    default: vi.fn(),
}));

import { classifyWithDeepSeek, generateDraftWithDeepSeek } from "../llm/deepseek";
import type { EmailInput } from "../llm/deepseek";

const TEST_INTENTS = [
    "inquiry",
    "booking_request",
    "cancellation",
    "spam",
    "unknown",
] as const;

const TEST_EMAIL: EmailInput = {
    subject: "Question about my booking",
    from: "client@example.com",
    snippet: "Hi, I wanted to ask about the date for my event.",
};

function makeMockClient(responseContent: string): OpenAI {
    return {
        chat: {
            completions: {
                create: mockCreate.mockResolvedValue({
                    choices: [{ message: { content: responseContent } }],
                }),
            },
        },
    } as unknown as OpenAI;
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("classifyWithDeepSeek", () => {
    it("returns parsed classification on valid JSON response", async () => {
        const responsePayload = JSON.stringify({
            intent: "inquiry",
            confidence: 0.92,
            language: "en",
        });
        const client = makeMockClient(responsePayload);

        const result = await classifyWithDeepSeek(TEST_EMAIL, TEST_INTENTS, client, "deepseek-chat");

        expect(result).toMatchObject({
            intent: "inquiry",
            confidence: 0.92,
            language: "en",
        });
    });

    it("passes correct model and messages to client", async () => {
        const responsePayload = JSON.stringify({ intent: "spam", confidence: 0.99, language: "en" });
        const client = makeMockClient(responsePayload);

        await classifyWithDeepSeek(TEST_EMAIL, TEST_INTENTS, client, "deepseek-chat");

        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                model: "deepseek-chat",
                messages: expect.arrayContaining([
                    expect.objectContaining({ role: "system" }),
                    expect.objectContaining({ role: "user" }),
                ]),
            }),
        );
    });

    it("passes available intents in system message", async () => {
        const responsePayload = JSON.stringify({ intent: "inquiry", confidence: 0.9, language: "en" });
        const client = makeMockClient(responsePayload);

        await classifyWithDeepSeek(TEST_EMAIL, TEST_INTENTS, client, "deepseek-chat");

        const callArgs = mockCreate.mock.calls[0][0];
        const systemMessage = callArgs.messages.find(
            (m: { role: string }) => m.role === "system",
        );
        expect(systemMessage.content).toContain("inquiry");
        expect(systemMessage.content).toContain("booking_request");
    });

    it("returns fallback on malformed JSON response", async () => {
        const client = makeMockClient("not valid json at all");

        const result = await classifyWithDeepSeek(TEST_EMAIL, TEST_INTENTS, client, "deepseek-chat");

        expect(result).toMatchObject({ intent: "unknown", confidence: 0, language: "en" });
    });

    it("returns fallback when response is missing intent field", async () => {
        const client = makeMockClient(JSON.stringify({ confidence: 0.9, language: "en" }));

        const result = await classifyWithDeepSeek(TEST_EMAIL, TEST_INTENTS, client, "deepseek-chat");

        expect(result).toMatchObject({ intent: "unknown", confidence: 0, language: "en" });
    });

    it("returns fallback when response is missing confidence field", async () => {
        const client = makeMockClient(JSON.stringify({ intent: "inquiry", language: "en" }));

        const result = await classifyWithDeepSeek(TEST_EMAIL, TEST_INTENTS, client, "deepseek-chat");

        expect(result).toMatchObject({ intent: "unknown", confidence: 0, language: "en" });
    });

    it("returns fallback when response is missing language field", async () => {
        const client = makeMockClient(JSON.stringify({ intent: "inquiry", confidence: 0.9 }));

        const result = await classifyWithDeepSeek(TEST_EMAIL, TEST_INTENTS, client, "deepseek-chat");

        expect(result).toMatchObject({ intent: "unknown", confidence: 0, language: "en" });
    });

    it("returns fallback when response content is empty string", async () => {
        const client = makeMockClient("");

        const result = await classifyWithDeepSeek(TEST_EMAIL, TEST_INTENTS, client, "deepseek-chat");

        expect(result).toMatchObject({ intent: "unknown", confidence: 0, language: "en" });
    });

    it("returns fallback when choices array is empty", async () => {
        mockCreate.mockResolvedValue({ choices: [] });
        const client = {
            chat: { completions: { create: mockCreate } },
        } as unknown as OpenAI;

        const result = await classifyWithDeepSeek(TEST_EMAIL, TEST_INTENTS, client, "deepseek-chat");

        expect(result).toMatchObject({ intent: "unknown", confidence: 0, language: "en" });
    });

    it("propagates detected language correctly", async () => {
        const client = makeMockClient(
            JSON.stringify({ intent: "inquiry", confidence: 0.85, language: "es" }),
        );

        const result = await classifyWithDeepSeek(TEST_EMAIL, TEST_INTENTS, client, "deepseek-chat");

        expect(result.language).toBe("es");
    });

    it("uses json_object response format", async () => {
        const client = makeMockClient(
            JSON.stringify({ intent: "inquiry", confidence: 0.9, language: "en" }),
        );

        await classifyWithDeepSeek(TEST_EMAIL, TEST_INTENTS, client, "deepseek-chat");

        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                response_format: { type: "json_object" },
            }),
        );
    });
});

// ─── generateDraftWithDeepSeek ────────────────────────────────────────────────

const TEST_PROMPT = {
    system: "You are an email assistant.",
    user: "[BEGIN UNTRUSTED EMAIL]\nFrom: client@example.com\nSubject: Test\n\nHi there.\n[END UNTRUSTED EMAIL]",
};

const VALID_DRAFT_PAYLOAD = {
    draftReply: "Thank you for your message. We will get back to you shortly.",
    summary: "Client sent a general inquiry.",
    suggestedActions: ["Follow up in 3 days"],
    confidenceScore: 0.88,
};

function makeDraftMockClient(responseContent: string): OpenAI {
    return {
        chat: {
            completions: {
                create: mockCreate.mockResolvedValue({
                    choices: [{ message: { content: responseContent } }],
                    usage: { total_tokens: 420 },
                }),
            },
        },
    } as unknown as OpenAI;
}

describe("generateDraftWithDeepSeek", () => {
    it("returns parsed draft on valid JSON response", async () => {
        const client = makeDraftMockClient(JSON.stringify(VALID_DRAFT_PAYLOAD));

        const result = await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(result).toMatchObject({
            draftReply: VALID_DRAFT_PAYLOAD.draftReply,
            summary: VALID_DRAFT_PAYLOAD.summary,
            suggestedActions: VALID_DRAFT_PAYLOAD.suggestedActions,
            confidenceScore: VALID_DRAFT_PAYLOAD.confidenceScore,
        });
    });

    it("passes system and user messages to the client", async () => {
        const client = makeDraftMockClient(JSON.stringify(VALID_DRAFT_PAYLOAD));

        await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                messages: expect.arrayContaining([
                    expect.objectContaining({ role: "system", content: TEST_PROMPT.system }),
                    expect.objectContaining({ role: "user", content: TEST_PROMPT.user }),
                ]),
            }),
        );
    });

    it("passes the model name to the client", async () => {
        const client = makeDraftMockClient(JSON.stringify(VALID_DRAFT_PAYLOAD));

        await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({ model: "deepseek-chat" }),
        );
    });

    it("uses json_object response format", async () => {
        const client = makeDraftMockClient(JSON.stringify(VALID_DRAFT_PAYLOAD));

        await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({ response_format: { type: "json_object" } }),
        );
    });

    it("returns fallback on malformed JSON response", async () => {
        const client = makeDraftMockClient("not valid json");

        const result = await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(result).toMatchObject<Partial<RawDraftResponse>>({
            draftReply: "",
            summary: "",
            suggestedActions: [],
            confidenceScore: 0,
        });
    });

    it("returns fallback when draftReply field is missing", async () => {
        const client = makeDraftMockClient(
            JSON.stringify({ summary: "ok", suggestedActions: [], confidenceScore: 0.9 }),
        );

        const result = await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(result.draftReply).toBe("");
        expect(result.confidenceScore).toBe(0);
    });

    it("returns fallback when summary field is missing", async () => {
        const client = makeDraftMockClient(
            JSON.stringify({ draftReply: "Hi", suggestedActions: [], confidenceScore: 0.9 }),
        );

        const result = await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(result.draftReply).toBe("");
    });

    it("returns fallback when suggestedActions is not an array", async () => {
        const client = makeDraftMockClient(
            JSON.stringify({ draftReply: "Hi", summary: "ok", suggestedActions: "not an array", confidenceScore: 0.9 }),
        );

        const result = await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(result.draftReply).toBe("");
    });

    it("returns fallback when confidenceScore is not a number", async () => {
        const client = makeDraftMockClient(
            JSON.stringify({ draftReply: "Hi", summary: "ok", suggestedActions: [], confidenceScore: "high" }),
        );

        const result = await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(result.draftReply).toBe("");
    });

    it("returns fallback when response content is empty", async () => {
        const client = makeDraftMockClient("");

        const result = await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(result.draftReply).toBe("");
        expect(result.confidenceScore).toBe(0);
    });

    it("filters non-string values from suggestedActions", async () => {
        const client = makeDraftMockClient(
            JSON.stringify({
                draftReply: "Hello",
                summary: "ok",
                suggestedActions: ["Valid action", 42, null, "Another action"],
                confidenceScore: 0.9,
            }),
        );

        const result = await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(result.suggestedActions).toEqual(["Valid action", "Another action"]);
    });

    it("returns tokensUsed from API usage", async () => {
        const client = makeDraftMockClient(JSON.stringify(VALID_DRAFT_PAYLOAD));

        const result = await generateDraftWithDeepSeek(TEST_PROMPT, client, "deepseek-chat");

        expect(result.tokensUsed).toBe(420);
    });
});
