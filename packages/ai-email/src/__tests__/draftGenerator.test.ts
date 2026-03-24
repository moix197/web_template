import { describe, it, expect, vi, beforeEach } from "vitest";
import type OpenAI from "openai";

// Mock deepseek module — DI pattern consistent with intentClassifier tests
const mockGenerateDraftWithDeepSeek = vi.hoisted(() => vi.fn());

vi.mock("../llm/deepseek", () => ({
    generateDraftWithDeepSeek: mockGenerateDraftWithDeepSeek,
}));

vi.mock("openai", () => ({ default: vi.fn() }));

import { generateDraft } from "../pipeline/draftGenerator";
import type { DraftGeneratorParams } from "../pipeline/draftGenerator";
import type { ContextData } from "../types";

const STUB_CLIENT = {} as OpenAI;
const STUB_MODEL = "deepseek-chat";
const TENANT_ID = "tenant_abc";

function makeContextData(overrides: Partial<ContextData> = {}): ContextData {
    return {
        tenantId: TENANT_ID,
        incomingEmailId: "email_123",
        contactInfo: { name: "Alice", email: "alice@example.com" },
        categories: [{ category: "weddings", items: [{ title: "Smith Wedding" }] }],
        threadHistory: [],
        snapshotGeneratedAt: new Date("2026-03-01"),
        ...overrides,
    };
}

function makeParams(overrides: Partial<DraftGeneratorParams> = {}): DraftGeneratorParams {
    return {
        email: {
            subject: "Question about my booking",
            from: "alice@example.com",
            body: "Hi, I have a question about my upcoming event.",
        },
        contextData: makeContextData(),
        tone: "professional",
        businessName: "My Venue",
        language: "en",
        ...overrides,
    };
}

function makeRawResponse(overrides?: Partial<{
    draftReply: string;
    summary: string;
    suggestedActions: string[];
    confidenceScore: number;
    tokensUsed: number;
}>) {
    return {
        draftReply: "Thank you for your inquiry. We'd be happy to help.",
        summary: "Client asked about their booking. Replied with confirmation.",
        suggestedActions: ["Follow up in 3 days", "Send contract"],
        confidenceScore: 0.87,
        tokensUsed: 350,
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("generateDraft", () => {
    // ── Happy path ────────────────────────────────────────────────────────────

    it("returns a valid DraftResult on happy path", async () => {
        mockGenerateDraftWithDeepSeek.mockResolvedValue(makeRawResponse());

        const result = await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        expect(result).toMatchObject({
            draftReply: "Thank you for your inquiry. We'd be happy to help.",
            summary: "Client asked about their booking. Replied with confirmation.",
            suggestedActions: ["Follow up in 3 days", "Send contract"],
            confidenceScore: 0.87,
        });
    });

    it("maps all DraftResult fields from raw response", async () => {
        const raw = makeRawResponse({
            draftReply: "Custom reply here",
            summary: "Custom summary",
            suggestedActions: ["Action A", "Action B"],
            confidenceScore: 0.55,
        });
        mockGenerateDraftWithDeepSeek.mockResolvedValue(raw);

        const result = await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        expect(result.draftReply).toBe("Custom reply here");
        expect(result.summary).toBe("Custom summary");
        expect(result.suggestedActions).toEqual(["Action A", "Action B"]);
        expect(result.confidenceScore).toBe(0.55);
    });

    // ── Language pass-through ─────────────────────────────────────────────────

    it("passes language through to the prompt (system prompt includes language code)", async () => {
        mockGenerateDraftWithDeepSeek.mockResolvedValue(makeRawResponse());

        await generateDraft(makeParams({ language: "es" }), STUB_CLIENT, STUB_MODEL);

        const call = mockGenerateDraftWithDeepSeek.mock.calls[0];
        const prompt = call[0];
        expect(prompt.system).toContain("es");
    });

    it("passes different language codes to the prompt builder", async () => {
        mockGenerateDraftWithDeepSeek.mockResolvedValue(makeRawResponse());

        await generateDraft(makeParams({ language: "fr" }), STUB_CLIENT, STUB_MODEL);

        const prompt = mockGenerateDraftWithDeepSeek.mock.calls[0][0];
        expect(prompt.system).toContain("fr");
    });

    // ── Prompt content verification ───────────────────────────────────────────

    it("includes email body in user prompt passed to LLM", async () => {
        mockGenerateDraftWithDeepSeek.mockResolvedValue(makeRawResponse());
        const body = "Specific body content about my wedding query";

        await generateDraft(
            makeParams({ email: { subject: "Test", from: "a@b.com", body } }),
            STUB_CLIENT,
            STUB_MODEL,
        );

        const prompt = mockGenerateDraftWithDeepSeek.mock.calls[0][0];
        expect(prompt.user).toContain(body);
    });

    it("includes contactInfo from contextData in user prompt", async () => {
        mockGenerateDraftWithDeepSeek.mockResolvedValue(makeRawResponse());
        const contextData = makeContextData({ contactInfo: { name: "Bob", email: "bob@test.com" } });

        await generateDraft(makeParams({ contextData }), STUB_CLIENT, STUB_MODEL);

        const prompt = mockGenerateDraftWithDeepSeek.mock.calls[0][0];
        expect(prompt.user).toContain("Bob");
    });

    it("includes threadHistory from contextData in user prompt", async () => {
        mockGenerateDraftWithDeepSeek.mockResolvedValue(makeRawResponse());
        const threadHistory = [
            { subject: "Earlier message", from: "a@b.com", snippet: "Prior thread content", receivedAt: new Date() },
        ];
        const contextData = makeContextData({ threadHistory });

        await generateDraft(makeParams({ contextData }), STUB_CLIENT, STUB_MODEL);

        const prompt = mockGenerateDraftWithDeepSeek.mock.calls[0][0];
        expect(prompt.user).toContain("Earlier message");
        expect(prompt.user).toContain("Prior thread content");
    });

    // ── Client and model pass-through ─────────────────────────────────────────

    it("passes client and model to generateDraftWithDeepSeek", async () => {
        mockGenerateDraftWithDeepSeek.mockResolvedValue(makeRawResponse());

        await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        expect(mockGenerateDraftWithDeepSeek).toHaveBeenCalledWith(
            expect.objectContaining({ system: expect.any(String), user: expect.any(String) }),
            STUB_CLIENT,
            STUB_MODEL,
        );
    });

    // ── Error / fallback ──────────────────────────────────────────────────────

    it("returns empty fallback draft when generateDraftWithDeepSeek throws", async () => {
        mockGenerateDraftWithDeepSeek.mockRejectedValue(new Error("LLM network error"));

        const result = await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        expect(result).toEqual({
            draftReply: "",
            summary: "",
            suggestedActions: [],
            confidenceScore: 0,
            tokensUsed: 0,
        });
    });

    it("does not propagate the error when LLM throws", async () => {
        mockGenerateDraftWithDeepSeek.mockRejectedValue(new Error("Timeout"));

        await expect(generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL)).resolves.not.toThrow();
    });

    // ── Token tracking ────────────────────────────────────────────────────────

    it("returns tokensUsed from raw response", async () => {
        mockGenerateDraftWithDeepSeek.mockResolvedValue(makeRawResponse({ tokensUsed: 512 }));

        const result = await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        expect(result.tokensUsed).toBe(512);
    });

    it("returns tokensUsed of 0 on error", async () => {
        mockGenerateDraftWithDeepSeek.mockRejectedValue(new Error("LLM failed"));

        const result = await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        expect(result.tokensUsed).toBe(0);
    });
});
