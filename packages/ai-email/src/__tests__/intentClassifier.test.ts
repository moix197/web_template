import { describe, it, expect, vi, beforeEach } from "vitest";
import type OpenAI from "openai";

// Hoist and mock classifyWithDeepSeek so intentClassifier uses the stub
const mockClassifyWithDeepSeek = vi.hoisted(() => vi.fn());

vi.mock("../llm/deepseek", () => ({
    classifyWithDeepSeek: mockClassifyWithDeepSeek,
}));

// Mock openai module (imported transitively)
vi.mock("openai", () => ({ default: vi.fn() }));

import { classifyIntent } from "../pipeline/intentClassifier";
import type { EmailInput } from "../llm/deepseek";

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
        mockClassifyWithDeepSeek.mockResolvedValue({
            intent: "inquiry",
            confidence: 0.92,
            language: "en",
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result).toEqual({
            intent: "inquiry",
            intentConfidence: 0.92,
            detectedLanguage: "en",
        });
    });

    it("extracts supported language from LLM response", async () => {
        mockClassifyWithDeepSeek.mockResolvedValue({
            intent: "booking_request",
            confidence: 0.85,
            language: "es",
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result.detectedLanguage).toBe("es");
        expect(result.intent).toBe("booking_request");
    });

    it("falls back to 'en' when LLM returns an unsupported language code", async () => {
        mockClassifyWithDeepSeek.mockResolvedValue({
            intent: "inquiry",
            confidence: 0.8,
            language: "xx",
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result.detectedLanguage).toBe("en");
    });

    it("falls back to 'en' when language is an empty string", async () => {
        mockClassifyWithDeepSeek.mockResolvedValue({
            intent: "inquiry",
            confidence: 0.8,
            language: "",
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result.detectedLanguage).toBe("en");
    });

    it("falls back to intent 'unknown' with confidence 0 when LLM returns invalid intent", async () => {
        mockClassifyWithDeepSeek.mockResolvedValue({
            intent: "not_a_real_intent",
            confidence: 0.99,
            language: "en",
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result.intent).toBe("unknown");
        expect(result.intentConfidence).toBe(0);
    });

    it("preserves confidence when LLM returns 'unknown' intent (valid enum value)", async () => {
        mockClassifyWithDeepSeek.mockResolvedValue({
            intent: "unknown",
            confidence: 0.3,
            language: "en",
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result.intent).toBe("unknown");
        expect(result.intentConfidence).toBe(0.3);
    });

    it("handles deepseek fallback response (garbage input path)", async () => {
        // deepseek.ts already falls back to { intent: "unknown", confidence: 0, language: "en" }
        mockClassifyWithDeepSeek.mockResolvedValue({
            intent: "unknown",
            confidence: 0,
            language: "en",
        });

        const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(result).toEqual({
            intent: "unknown",
            intentConfidence: 0,
            detectedLanguage: "en",
        });
    });

    it("passes email, client, and model through to classifyWithDeepSeek", async () => {
        mockClassifyWithDeepSeek.mockResolvedValue({
            intent: "feedback",
            confidence: 0.75,
            language: "fr",
        });

        await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);

        expect(mockClassifyWithDeepSeek).toHaveBeenCalledWith(
            TEST_EMAIL,
            expect.arrayContaining(["inquiry", "booking_request", "unknown"]),
            STUB_CLIENT,
            STUB_MODEL,
        );
    });

    it("accepts all supported language codes without fallback", async () => {
        const supported = ["en", "es", "fr", "de", "it", "pt", "nl", "ru", "zh", "ja", "ko", "ar", "hi", "pl", "sv", "da", "no", "fi", "tr"];

        for (const lang of supported) {
            mockClassifyWithDeepSeek.mockResolvedValue({
                intent: "inquiry",
                confidence: 0.9,
                language: lang,
            });
            const result = await classifyIntent(TEST_EMAIL, STUB_CLIENT, STUB_MODEL);
            expect(result.detectedLanguage).toBe(lang);
        }
    });
});
