import { describe, it, expect, vi, beforeEach } from "vitest";
import type OpenAI from "openai";

// Mock @moix197/ai/server — DI pattern consistent with intentClassifier tests
const mockGenerateResponse = vi.hoisted(() => vi.fn());

vi.mock("@moix197/ai/server", () => ({
    generateResponse: mockGenerateResponse,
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

/** Generic GenerationResult shape returned by @moix197/ai */
function makeGenericResponse(overrides?: Partial<{
    response: string;
    summary: string;
    suggestedActions: string[];
    confidence: number;
    tokensUsed: number;
}>) {
    return {
        response: "Thank you for your inquiry. We'd be happy to help.",
        summary: "Client asked about their booking. Replied with confirmation.",
        suggestedActions: ["Follow up in 3 days", "Send contract"],
        confidence: 0.87,
        tokensUsed: 350,
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("generateDraft", () => {
    // ── Happy path ────────────────────────────────────────────────────────────

    it("returns a valid DraftResult mapped from generic GenerationResult", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());

        const result = await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        expect(result).toMatchObject({
            draftReply: "Thank you for your inquiry. We'd be happy to help.",
            summary: "Client asked about their booking. Replied with confirmation.",
            suggestedActions: ["Follow up in 3 days", "Send contract"],
            confidenceScore: 0.87,
        });
    });

    it("maps all DraftResult fields from generic response", async () => {
        const generic = makeGenericResponse({
            response: "Custom reply here",
            summary: "Custom summary",
            suggestedActions: ["Action A", "Action B"],
            confidence: 0.55,
        });
        mockGenerateResponse.mockResolvedValue(generic);

        const result = await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        expect(result.draftReply).toBe("Custom reply here");
        expect(result.summary).toBe("Custom summary");
        expect(result.suggestedActions).toEqual(["Action A", "Action B"]);
        expect(result.confidenceScore).toBe(0.55);
    });

    // ── Context conversion to ContextBlock[] ─────────────────────────────────

    it("passes context as ContextBlock[] to generateResponse", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());

        await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        const callArgs = mockGenerateResponse.mock.calls[0]![0];
        expect(callArgs.context).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ label: "Contact Info", trusted: false }),
                expect.objectContaining({ label: "Context Data", trusted: false }),
                expect.objectContaining({ label: "Thread History", trusted: false }),
            ]),
        );
    });

    it("includes contactInfo content in the Contact Info context block", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());
        const contextData = makeContextData({ contactInfo: { name: "Bob", email: "bob@test.com" } });

        await generateDraft(makeParams({ contextData }), STUB_CLIENT, STUB_MODEL);

        const callArgs = mockGenerateResponse.mock.calls[0]![0];
        const contactBlock = callArgs.context.find((b: { label: string }) => b.label === "Contact Info");
        expect(contactBlock.content).toContain("Bob");
    });

    it("includes threadHistory in the Thread History context block", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());
        const threadHistory = [
            { subject: "Earlier message", from: "a@b.com", snippet: "Prior thread content", receivedAt: new Date() },
        ];
        const contextData = makeContextData({ threadHistory });

        await generateDraft(makeParams({ contextData }), STUB_CLIENT, STUB_MODEL);

        const callArgs = mockGenerateResponse.mock.calls[0]![0];
        const threadBlock = callArgs.context.find((b: { label: string }) => b.label === "Thread History");
        expect(threadBlock.content).toContain("Earlier message");
        expect(threadBlock.content).toContain("Prior thread content");
    });

    // ── formatContactInfo field stripping (security) ─────────────────────────

    it("strips _id, __v, createdAt, updatedAt, tenantId from contactInfo before passing to LLM", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());
        const contactInfo = {
            _id: "mongo_id_123",
            __v: 3,
            createdAt: new Date("2026-01-01"),
            updatedAt: new Date("2026-02-01"),
            tenantId: "tenant_secret",
            name: "Alice",
            email: "alice@example.com",
            phone: "+1234567890",
        };
        const contextData = makeContextData({ contactInfo });

        await generateDraft(makeParams({ contextData }), STUB_CLIENT, STUB_MODEL);

        const callArgs = mockGenerateResponse.mock.calls[0]![0];
        const contactBlock = callArgs.context.find((b: { label: string }) => b.label === "Contact Info");
        expect(contactBlock.content).toContain("Alice");
        expect(contactBlock.content).toContain("alice@example.com");
        expect(contactBlock.content).not.toContain("mongo_id_123");
        expect(contactBlock.content).not.toContain("tenant_secret");
        expect(contactBlock.content).not.toContain("__v");
    });

    it("returns '(unknown contact)' when contactInfo is null", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());
        const contextData = makeContextData({ contactInfo: null });

        await generateDraft(makeParams({ contextData }), STUB_CLIENT, STUB_MODEL);

        const callArgs = mockGenerateResponse.mock.calls[0]![0];
        const contactBlock = callArgs.context.find((b: { label: string }) => b.label === "Contact Info");
        expect(contactBlock.content).toBe("(unknown contact)");
    });

    // ── Language pass-through ─────────────────────────────────────────────────

    it("passes language through to generateResponse", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());

        await generateDraft(makeParams({ language: "es" }), STUB_CLIENT, STUB_MODEL);

        const callArgs = mockGenerateResponse.mock.calls[0]![0];
        expect(callArgs.language).toBe("es");
    });

    it("passes different language codes to generateResponse", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());

        await generateDraft(makeParams({ language: "fr" }), STUB_CLIENT, STUB_MODEL);

        const callArgs = mockGenerateResponse.mock.calls[0]![0];
        expect(callArgs.language).toBe("fr");
    });

    // ── Client and model pass-through ─────────────────────────────────────────

    it("passes client and model to generateResponse", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());

        await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        expect(mockGenerateResponse).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.any(String),
                instructions: "professional",
                businessName: "My Venue",
            }),
            STUB_CLIENT,
            STUB_MODEL,
        );
    });

    // ── userContext pass-through ────────────────────────────────────────────────

    it("passes userContext to generateResponse when provided", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());

        await generateDraft(
            makeParams({ userContext: "Always mention our wedding packages" }),
            STUB_CLIENT,
            STUB_MODEL,
        );

        const callArgs = mockGenerateResponse.mock.calls[0]![0];
        expect(callArgs.userContext).toBe("Always mention our wedding packages");
    });

    it("passes undefined userContext to generateResponse when userContext is null", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());

        await generateDraft(makeParams({ userContext: null }), STUB_CLIENT, STUB_MODEL);

        const callArgs = mockGenerateResponse.mock.calls[0]![0];
        expect(callArgs.userContext).toBeUndefined();
    });

    it("does not include userContext when not provided in params", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse());

        await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        const callArgs = mockGenerateResponse.mock.calls[0]![0];
        expect(callArgs.userContext).toBeUndefined();
    });

    // ── Error / fallback ──────────────────────────────────────────────────────

    it("returns empty fallback draft when generateResponse throws", async () => {
        mockGenerateResponse.mockRejectedValue(new Error("LLM network error"));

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
        mockGenerateResponse.mockRejectedValue(new Error("Timeout"));

        await expect(generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL)).resolves.not.toThrow();
    });

    // ── Token tracking ────────────────────────────────────────────────────────

    it("returns tokensUsed from generic response", async () => {
        mockGenerateResponse.mockResolvedValue(makeGenericResponse({ tokensUsed: 512 }));

        const result = await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        expect(result.tokensUsed).toBe(512);
    });

    it("returns tokensUsed of 0 on error", async () => {
        mockGenerateResponse.mockRejectedValue(new Error("LLM failed"));

        const result = await generateDraft(makeParams(), STUB_CLIENT, STUB_MODEL);

        expect(result.tokensUsed).toBe(0);
    });
});
