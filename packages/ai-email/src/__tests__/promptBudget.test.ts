import { describe, it, expect } from "vitest";
import { buildClassificationPrompt, buildGenerationPrompt, promptChars } from "@moix197/ai/server";
import { buildDraftGenerateInput } from "../pipeline/draftGenerator";
import type { DraftGeneratorParams } from "../pipeline/draftGenerator";
import { buildEmailClassifyInput } from "../pipeline/intentClassifier";
import {
    BODY_SHARE_BEFORE_CONTEXT_DROP,
    contextAfterDrops,
    fitBodyToBudget,
    fitClassifyBodyToInputBudget,
    fitDraftParamsToInputBudget,
    PROMPT_BUDGET_EXCEEDED_MESSAGE,
} from "../pipeline/promptBudget";
import { truncateBodyText } from "../pipeline/emailBody";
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
        expect(kept[kept.length - 1]!.subject).toBe("Earlier 4");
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
        expect(fitted.contextData.categories[0]!.items[0]).toEqual({ notes: "a".repeat(1500) });
        expect(JSON.stringify(fitted.contextData.categories)).not.toContain("dddd");
        expect(fitted.contextData.contactInfo).toEqual({ email: "client@example.com" });
        expect(fitted.email.body).toBe("Body text");
    });

    it("drops thread history, then cuts a long body down to its share before dropping context records", () => {
        const context = makeContext({
            threadHistory: thread(1, 100),
            contactInfo: { email: "client@example.com" },
            categories: [{ category: "weddings", items: [{ notes: "a".repeat(300) }, { notes: "b".repeat(300) }] }],
        });
        const body = "word ".repeat(4000);
        const fitted = fitDraftParamsToInputBudget(makeParams(context), body, 50_000, BUDGET);

        expect(draftChars(fitted)).toBeLessThanOrEqual(BUDGET);
        expect(fitted.contextData.threadHistory).toEqual([]);
        expect(fitted.contextData.contactInfo).toEqual({ email: "client@example.com" });
        expect(fitted.contextData.categories).toEqual(context.categories);
        expect(fitted.email.body).toContain("[Message truncated: only the first");
        expect(fitted.email.body.startsWith("word word")).toBe(true);
        // The body takes the room the kept context leaves, not just its floor.
        expect(draftChars(fitted)).toBeGreaterThan(BUDGET - 300);
    });

    it("drops context records (contact last) only for what the body's share does not leave room for", () => {
        const bare = draftChars(makeParams(makeContext()));
        const floor = Math.floor((BUDGET - bare) * BODY_SHARE_BEFORE_CONTEXT_DROP);
        const context = makeContext({
            contactInfo: { email: "client@example.com" },
            categories: [{ category: "weddings", items: [{ notes: "a".repeat(1000) }, { notes: "b".repeat(1000) }, { notes: "c".repeat(1000) }] }],
        });
        const fitted = fitDraftParamsToInputBudget(makeParams(context), "word ".repeat(4000), 50_000, BUDGET);

        expect(draftChars(fitted)).toBeLessThanOrEqual(BUDGET);
        expect(fitted.contextData.contactInfo).toEqual({ email: "client@example.com" });
        const items = fitted.contextData.categories[0]!.items;
        expect(items.length).toBeGreaterThan(0);
        expect(items.length).toBeLessThan(3);
        expect(fitted.email.body.length).toBeGreaterThanOrEqual(floor - 200);
    });

    it("cuts the body tail last, with no context left, when even the floor does not fit", () => {
        const context = makeContext({ contactInfo: { notes: "n".repeat(6000) } });
        const fitted = fitDraftParamsToInputBudget(makeParams(context), "word ".repeat(4000), 50_000, BUDGET);

        expect(draftChars(fitted)).toBeLessThanOrEqual(BUDGET);
        expect(fitted.contextData.contactInfo).toBeNull();
        expect(fitted.email.body).toContain("[Message truncated: only the first");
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

/** Reference: the previous loop (one full prompt rebuild per dropped item). Test-only. */
function referenceDropLowestPriorityContext(context: ContextData): ContextData | null {
    if (context.threadHistory.length > 0) return { ...context, threadHistory: context.threadHistory.slice(1) };
    const last = context.categories.length - 1;
    if (last >= 0) {
        const items = context.categories[last]!.items.slice(0, -1);
        const categories = items.length > 0
            ? [...context.categories.slice(0, last), { ...context.categories[last]!, items }]
            : context.categories.slice(0, last);
        return { ...context, categories };
    }
    return context.contactInfo ? { ...context, contactInfo: null } : null;
}

function referenceFit(base: DraftGeneratorParams, fullBody: string, maxBodyChars: number, maxInputChars: number): DraftGeneratorParams {
    const withBody = (p: DraftGeneratorParams, body: string): DraftGeneratorParams => ({ ...p, email: { ...p.email, body } });
    let params = withBody(base, truncateBodyText(fullBody, maxBodyChars));
    while (draftChars(params) > maxInputChars) {
        const contextData = referenceDropLowestPriorityContext(params.contextData);
        if (!contextData) break;
        params = { ...params, contextData };
    }
    return withBody(params, fitBodyToBudget(fullBody, maxBodyChars, maxInputChars, (b) => draftChars(withBody(params, b))));
}

function outcome(fit: () => DraftGeneratorParams): DraftGeneratorParams | string {
    try {
        return fit();
    } catch (error) {
        return error instanceof Error ? error.message : "error";
    }
}

/** Deterministic PRNG (mulberry32). */
function makeRandom(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function randomContext(random: () => number): ContextData {
    const pick = (n: number) => Math.floor(random() * n);
    // Tiny records too, so emptying a group can grow the prompt (placeholder text).
    const size = () => (random() < 0.3 ? 0 : pick(400));
    return makeContext({
        threadHistory: thread(pick(5), 1 + pick(200)).map((m) => ({ ...m, subject: random() < 0.3 ? "" : m.subject, from: "" })),
        contactInfo: random() < 0.3 ? null : random() < 0.5 ? {} : { notes: "c".repeat(size()) },
        categories: Array.from({ length: pick(4) }, (_, i) => ({
            category: random() < 0.5 ? `${i}` : `category${i}`,
            items: Array.from({ length: pick(5) }, () => (random() < 0.3 ? {} : { n: "x".repeat(size()) })),
        })),
    });
}

describe("fitDraftParamsToInputBudget matches the previous algorithm when the body is within its share", () => {
    it("on a generated set (same kept context and body, same throws)", () => {
        const random = makeRandom(7);
        const bare = draftChars(makeParams(makeContext()));
        let trimmed = 0;
        for (let i = 0; i < 400; i++) {
            const context = randomContext(random);
            const budget = bare + Math.floor(random() * 2500) - 50;
            const body = "word ".repeat(Math.floor(random() * 60));
            const floor = Math.floor(Math.max(0, budget - bare) * BODY_SHARE_BEFORE_CONTEXT_DROP);
            if (body.length > floor) continue;
            const expected = outcome(() => referenceFit(makeParams(context), body, 8000, budget));
            const actual = outcome(() => fitDraftParamsToInputBudget(makeParams(context), body, 8000, budget));
            expect(actual).toEqual(expected);
            if (typeof actual !== "string" && actual.contextData !== context) trimmed++;
        }
        expect(trimmed).toBeGreaterThan(50);
    });

    it("contextAfterDrops(k) equals k single drops", () => {
        const random = makeRandom(11);
        for (let i = 0; i < 100; i++) {
            let stepwise: ContextData | null = randomContext(random);
            const context = stepwise;
            for (let k = 0; stepwise; k++) {
                expect(contextAfterDrops(context, k)).toEqual(stepwise);
                stepwise = referenceDropLowestPriorityContext(stepwise);
            }
        }
    });

    it("fits 2000 context items fast", () => {
        // Before: one prompt rebuild per dropped item, ~3.8s at 2000 items.
        const items = Array.from({ length: 2000 }, (_, i) => ({ id: i, notes: "n".repeat(200) }));
        const context = makeContext({ categories: [{ category: "tasks", items }] });
        const started = performance.now();
        const fitted = fitDraftParamsToInputBudget(makeParams(context), "Hello", 8000, 50_000);
        expect(performance.now() - started).toBeLessThan(500);
        expect(draftChars(fitted)).toBeLessThanOrEqual(50_000);
        expect(fitted.contextData.categories[0]!.items.length).toBeGreaterThan(100);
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
