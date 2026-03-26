import { describe, it, expect } from "vitest";
import { buildClassificationPrompt } from "../prompts/classificationPrompt";
import type { ClassifyInput, IntentDefinition } from "../types";

const TEST_INTENTS: IntentDefinition[] = [
    { name: "inquiry", description: "Asking about services" },
    { name: "booking_request", description: "Wanting to book" },
    { name: "spam", description: "Unsolicited commercial content" },
    { name: "unknown", description: "Genuinely unclassifiable" },
];

const TEST_INPUT: ClassifyInput = {
    text: "Hi, I wanted to ask about your wedding packages.",
    from: "client@example.com",
    subject: "Question about services",
    intents: TEST_INTENTS,
};

describe("buildClassificationPrompt", () => {
    it("includes all intent names in the system prompt", () => {
        const { system } = buildClassificationPrompt(TEST_INPUT, TEST_INTENTS);

        expect(system).toContain("inquiry");
        expect(system).toContain("booking_request");
        expect(system).toContain("spam");
        expect(system).toContain("unknown");
    });

    it("includes intent descriptions in the system prompt", () => {
        const { system } = buildClassificationPrompt(TEST_INPUT, TEST_INTENTS);

        expect(system).toContain("Asking about services");
        expect(system).toContain("Wanting to book");
        expect(system).toContain("Unsolicited commercial content");
    });

    it("includes the content text in the user prompt", () => {
        const { user } = buildClassificationPrompt(TEST_INPUT, TEST_INTENTS);

        expect(user).toContain("Hi, I wanted to ask about your wedding packages.");
    });

    it("includes from field when provided", () => {
        const { user } = buildClassificationPrompt(TEST_INPUT, TEST_INTENTS);

        expect(user).toContain("From: client@example.com");
    });

    it("includes subject field when provided", () => {
        const { user } = buildClassificationPrompt(TEST_INPUT, TEST_INTENTS);

        expect(user).toContain("Subject: Question about services");
    });

    it("omits from line when from is not provided", () => {
        const inputWithoutFrom: ClassifyInput = { ...TEST_INPUT, from: undefined };
        const { user } = buildClassificationPrompt(inputWithoutFrom, TEST_INTENTS);

        expect(user).not.toContain("From:");
    });

    it("omits subject line when subject is not provided", () => {
        const inputWithoutSubject: ClassifyInput = { ...TEST_INPUT, subject: undefined };
        const { user } = buildClassificationPrompt(inputWithoutSubject, TEST_INTENTS);

        expect(user).not.toContain("Subject:");
    });

    it("includes hints when provided", () => {
        const inputWithHints: ClassifyInput = {
            ...TEST_INPUT,
            hints: ["has-unsubscribe", "bulk-sent"],
        };
        const { user } = buildClassificationPrompt(inputWithHints, TEST_INTENTS);

        expect(user).toContain("has-unsubscribe");
        expect(user).toContain("bulk-sent");
    });

    it("says 'content' not 'email' in system prompt", () => {
        const { system } = buildClassificationPrompt(TEST_INPUT, TEST_INTENTS);

        expect(system).toContain("content classification assistant");
        expect(system).toContain("Classify the incoming content");
    });

    it("requires JSON output format in system prompt", () => {
        const { system } = buildClassificationPrompt(TEST_INPUT, TEST_INTENTS);

        expect(system).toContain('"intent"');
        expect(system).toContain('"confidence"');
        expect(system).toContain('"language"');
        expect(system).toContain("JSON object");
    });
});
