import { describe, it, expect, vi, beforeEach } from "vitest";
import type OpenAI from "openai";

// Hoist and mock @moix197/ai/server so intentClassifier uses the stub
const mockClassify = vi.hoisted(() => vi.fn());

vi.mock("@moix197/ai/server", () => ({
    classify: mockClassify,
}));

// Mock openai module (imported transitively)
vi.mock("openai", () => ({ default: vi.fn() }));

import { classifyIntent } from "../pipeline/intentClassifier";
import type { EmailInput } from "../pipeline/intentClassifier";

const TEST_EMAIL: EmailInput = {
    subject: "Question about booking",
    from: "client@example.com",
    snippet: "Hi, I have a question about my upcoming booking.",
};

const STUB_CLIENT = {} as OpenAI;
const STUB_MODEL = "deepseek-chat";

beforeEach(() => {
    vi.clearAllMocks();
});

describe("classifyIntent", () => {
    it("returns valid intent and language when LLM response is correct", async () => {
        mockClassify.mockResolvedValue({
            intent: "inquiry",
            confidence: 0.92,
            language: "en",
            tokensUsed: 80,
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result).toEqual({
            intent: "inquiry",
            intentConfidence: 0.92,
            detectedLanguage: "en",
            tokensUsed: 80,
        });
    });

    it("extracts supported language from LLM response", async () => {
        mockClassify.mockResolvedValue({
            intent: "booking_request",
            confidence: 0.85,
            language: "es",
            tokensUsed: 75,
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result.detectedLanguage).toBe("es");
        expect(result.intent).toBe("booking_request");
    });

    it("falls back to 'en' when LLM returns an unsupported language code", async () => {
        mockClassify.mockResolvedValue({
            intent: "inquiry",
            confidence: 0.8,
            language: "xx",
            tokensUsed: 60,
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result.detectedLanguage).toBe("en");
    });

    it("falls back to 'en' when language is an empty string", async () => {
        mockClassify.mockResolvedValue({
            intent: "inquiry",
            confidence: 0.8,
            language: "",
            tokensUsed: 60,
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result.detectedLanguage).toBe("en");
    });

    it("falls back to intent 'unknown' with confidence 0 when LLM returns invalid intent", async () => {
        mockClassify.mockResolvedValue({
            intent: "not_a_real_intent",
            confidence: 0.99,
            language: "en",
            tokensUsed: 50,
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result.intent).toBe("unknown");
        expect(result.intentConfidence).toBe(0);
    });

    it("preserves confidence when LLM returns 'unknown' intent (valid enum value)", async () => {
        mockClassify.mockResolvedValue({
            intent: "unknown",
            confidence: 0.3,
            language: "en",
            tokensUsed: 40,
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result.intent).toBe("unknown");
        expect(result.intentConfidence).toBe(0.3);
    });

    it("handles classify fallback response (garbage input path)", async () => {
        mockClassify.mockResolvedValue({
            intent: "unknown",
            confidence: 0,
            language: "en",
            tokensUsed: 0,
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result).toEqual({
            intent: "unknown",
            intentConfidence: 0,
            detectedLanguage: "en",
            tokensUsed: 0,
        });
    });

    it("passes EMAIL_INTENT_DEFINITIONS with descriptions to classify", async () => {
        mockClassify.mockResolvedValue({
            intent: "feedback",
            confidence: 0.75,
            language: "fr",
            tokensUsed: 90,
        });

        await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(mockClassify).toHaveBeenCalledWith(
            expect.objectContaining({
                text: TEST_EMAIL.snippet,
                from: TEST_EMAIL.from,
                subject: TEST_EMAIL.subject,
                intents: expect.arrayContaining([
                    expect.objectContaining({ name: "inquiry", description: expect.any(String) }),
                    expect.objectContaining({ name: "booking_request", description: expect.any(String) }),
                    expect.objectContaining({ name: "unknown", description: expect.any(String) }),
                    expect.objectContaining({ name: "spam", description: expect.any(String) }),
                ]),
            }),
            STUB_CLIENT,
            STUB_MODEL,
        );
    });

    it("passes all 14 email intent definitions", async () => {
        mockClassify.mockResolvedValue({
            intent: "inquiry",
            confidence: 0.9,
            language: "en",
            tokensUsed: 70,
        });

        await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        const callArgs = mockClassify.mock.calls[0][0];
        expect(callArgs.intents).toHaveLength(14);

        const intentNames = callArgs.intents.map((i: { name: string }) => i.name);
        expect(intentNames).toEqual(expect.arrayContaining([
            "inquiry", "booking_request", "cancellation", "complaint",
            "payment_question", "rescheduling", "feedback", "follow_up",
            "vendor_outreach", "calendar_invite", "newsletter", "unrelated",
            "spam", "unknown",
        ]));
    });

    it("accepts all supported language codes without fallback", async () => {
        const supported = ["en", "es", "fr", "de", "it", "pt", "nl", "ru", "zh", "ja", "ko", "ar", "hi", "pl", "sv", "da", "no", "fi", "tr"];

        for (const lang of supported) {
            mockClassify.mockResolvedValue({
                intent: "inquiry",
                confidence: 0.9,
                language: lang,
                tokensUsed: 50,
            });
            const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);
            expect(result.detectedLanguage).toBe(lang);
        }
    });
});
