import { describe, it, expect } from "vitest";
import { buildClassificationPrompt, buildGenerationPrompt, promptChars } from "@moix197/ai/server";
import { buildDraftGenerateInput } from "../pipeline/draftGenerator";
import type { DraftGeneratorParams } from "../pipeline/draftGenerator";
import { buildEmailClassifyInput } from "../pipeline/intentClassifier";
import {
    fitBodyToBudget,
    fitClassifyBodyToInputBudget,
    fitDraftParamsToInputBudget,
    PROMPT_BUDGET_EXCEEDED_MESSAGE,
} from "../pipeline/promptBudget";
import type { ContextData } from "../types";

const TENANT_ID = "64b0000000000000000000ab";

function makeContext(overrides: Partial<ContextData> = {}): ContextData {
    return {
        tenantId: TENANT_ID,
        incomingEmailId: "64b0000000000000000000cd",
        threadHistory: [],
        contactInfo: null,
        categories: [],
        snapshotGeneratedAt: new Date("2026-01-01"),
        ...overrides,
    };
}

function makeParams(contextData: ContextData, overrides: Partial<DraftGeneratorParams> = {}): DraftGeneratorParams {
    return {
        email: { subject: "Booking", from: "client@example.com", body: "", attachments: [] },
        contextData,
        tone: "Warm.",
        businessName: "Smith Weddings",
        language: "en",
        userContext: null,
        ...overrides,
    };
}

function thread(count: number, snippetChars: number): ContextData["threadHistory"] {
    return Array.from({ length: count }, (_, i) => ({
        subject: `Earlier ${i}`,
        from: "client@example.com",
        snippet: `${i}`.repeat(snippetChars),
        receivedAt: new Date("2026-01-01"),
    }));
}

const draftChars = (p: DraftGeneratorParams) => promptChars(buildGenerationPrompt(buildDraftGenerateInput(p)));
const BUDGET = 8000;

describe("fitDraftParamsToInputBudget", () => {
    it("leaves a prompt that already fits untouched", () => {
        const context = makeContext({ threadHistory: thread(2, 50), contactInfo: { email: "client@example.com" } });
        const fitted = fitDraftParamsToInputBudget(makeParams(context), "Hello", 8000, BUDGET);

        expect(fitted.contextData).toEqual(context);
        expect(fitted.email.body).toBe("Hello");
    });

    it("drops thread history oldest first before touching context records or the body", () => {
        const context = makeContext({
            threadHistory: thread(5, 1500),
            categories: [{ category: "weddings", items: [{ notes: "w".repeat(300) }] }],
        });
        const fitted = fitDraftParamsToInputBudget(makeParams(context), "Body text", 8000, BUDGET);

        expect(draftChars(fitted)).toBeLessThanOrEqual(BUDGET);
        const kept = fitted.contextData.threadHistory;
        expect(kept.length).toBeGreaterThan(0);
        expect(kept.length).toBeLessThan(5);
        expect(kept[kept.length - 1].subject).toBe("Earlier 4");
        expect(fitted.contextData.categories).toEqual(context.categories);
        expect(fitted.email.body).toBe("Body text");
    });

    it("then drops context records last-first, keeping the sender's contact record longest", () => {
        const context = makeContext({
            threadHistory: thread(2, 100),
            contactInfo: { email: "client@example.com" },
            categories: [
                { category: "weddings", items: [{ notes: "a".repeat(1500) }, { notes: "b".repeat(1500) }] },
                { category: "tasks", items: [{ notes: "c".repeat(1500) }, { notes: "d".repeat(1500) }] },
            ],
        });
        const fitted = fitDraftParamsToInputBudget(makeParams(context), "Body text", 8000, BUDGET);

        expect(draftChars(fitted)).toBeLessThanOrEqual(BUDGET);
        expect(fitted.contextData.threadHistory).toEqual([]);
        expect(fitted.contextData.categories[0].items[0]).toEqual({ notes: "a".repeat(1500) });
        expect(JSON.stringify(fitted.contextData.categories)).not.toContain("dddd");
        expect(fitted.contextData.contactInfo).toEqual({ email: "client@example.com" });
        expect(fitted.email.body).toBe("Body text");
    });

    it("cuts the body tail last, with a truncation marker", () => {
        const context = makeContext({ threadHistory: thread(1, 100), contactInfo: { email: "client@example.com" } });
        const body = "word ".repeat(4000);
        const fitted = fitDraftParamsToInputBudget(makeParams(context), body, 50_000, BUDGET);

        expect(draftChars(fitted)).toBeLessThanOrEqual(BUDGET);
        expect(fitted.contextData.threadHistory).toEqual([]);
        expect(fitted.contextData.contactInfo).toBeNull();
        expect(fitted.email.body).toContain("[Message truncated: only the first");
        expect(fitted.email.body.startsWith("word word")).toBe(true);
    });

    it("is deterministic (validation recomputes what the model saw)", () => {
        const context = makeContext({ threadHistory: thread(5, 1500) });
        const a = fitDraftParamsToInputBudget(makeParams(context), "x ".repeat(5000), 8000, BUDGET);
        const b = fitDraftParamsToInputBudget(makeParams(context), "x ".repeat(5000), 8000, BUDGET);
        expect(a).toEqual(b);
    });

    it("throws when the fixed part of the prompt alone is over budget", () => {
        expect(() => fitDraftParamsToInputBudget(makeParams(makeContext(), { tone: "t".repeat(BUDGET) }), "Hi", 8000, BUDGET)).toThrow(
            PROMPT_BUDGET_EXCEEDED_MESSAGE,
        );
    });
});

describe("fitClassifyBodyToInputBudget", () => {
    it("caps the body at maxBodyChars and the whole prompt at the budget", () => {
        const headers = { from: "client@example.com", subject: "Hi" };
        const body = fitClassifyBodyToInputBudget(headers, [], "word ".repeat(20_000), 50_000, BUDGET);
        const input = buildEmailClassifyInput({ ...headers, body }, []);

        expect(promptChars(buildClassificationPrompt(input, input.intents))).toBeLessThanOrEqual(BUDGET);
        expect(body).toContain("[Message truncated");
    });
});

describe("fitBodyToBudget", () => {
    it("returns the body capped at maxBodyChars when that fits", () => {
        expect(fitBodyToBudget("abcdef", 3, 100, (b) => b.length)).toContain("[Message truncated: only the first 3 of 6");
        expect(fitBodyToBudget("abc", 10, 100, (b) => b.length)).toBe("abc");
    });
});
