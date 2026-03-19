import { describe, it, expect } from "vitest";
import { buildClassificationPrompt } from "../prompts/classificationPrompt";
import type { EmailInput } from "../prompts/classificationPrompt";

const TEST_INTENTS = ["inquiry", "booking_request", "cancellation", "spam", "unknown"] as const;

const TEST_EMAIL: EmailInput = {
    subject: "Question about my booking",
    from: "client@example.com",
    snippet: "Hi, I wanted to ask about the date for my event.",
};

describe("buildClassificationPrompt", () => {
    it("returns system and user keys", () => {
        const result = buildClassificationPrompt(TEST_EMAIL, TEST_INTENTS);
        expect(result).toHaveProperty("system");
        expect(result).toHaveProperty("user");
    });

    it("includes all available intents in the system prompt", () => {
        const { system } = buildClassificationPrompt(TEST_EMAIL, TEST_INTENTS);
        for (const intent of TEST_INTENTS) {
            expect(system).toContain(intent);
        }
    });

    it("includes JSON response format instruction in system prompt", () => {
        const { system } = buildClassificationPrompt(TEST_EMAIL, TEST_INTENTS);
        expect(system).toContain('"intent"');
        expect(system).toContain('"confidence"');
        expect(system).toContain('"language"');
    });

    it("includes email from field in user prompt", () => {
        const { user } = buildClassificationPrompt(TEST_EMAIL, TEST_INTENTS);
        expect(user).toContain(TEST_EMAIL.from);
    });

    it("includes email subject in user prompt", () => {
        const { user } = buildClassificationPrompt(TEST_EMAIL, TEST_INTENTS);
        expect(user).toContain(TEST_EMAIL.subject);
    });

    it("includes email snippet in user prompt", () => {
        const { user } = buildClassificationPrompt(TEST_EMAIL, TEST_INTENTS);
        expect(user).toContain(TEST_EMAIL.snippet);
    });

    it("works with a different set of intents", () => {
        const customIntents = ["refund", "support", "unknown"] as const;
        const { system } = buildClassificationPrompt(TEST_EMAIL, customIntents);
        expect(system).toContain("refund");
        expect(system).toContain("support");
        expect(system).toContain("unknown");
        expect(system).not.toContain("inquiry");
    });

    it("instructs the model to use ISO 639-1 language codes", () => {
        const { system } = buildClassificationPrompt(TEST_EMAIL, TEST_INTENTS);
        expect(system).toContain("ISO 639-1");
    });
});
