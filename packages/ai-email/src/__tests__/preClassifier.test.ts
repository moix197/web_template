import { describe, it, expect } from "vitest";
import { preClassify, type PreClassifyInput } from "../pipeline/preClassifier";

function makeInput(overrides: Partial<PreClassifyInput> = {}): PreClassifyInput {
    return {
        from: "client@example.com",
        subject: "Hello",
        contentTypes: [],
        ...overrides,
    };
}

describe("preClassify", () => {
    it("returns calendar_invite (0.95) when contentTypes includes text/calendar", () => {
        const result = preClassify(makeInput({ contentTypes: ["text/plain", "text/calendar"] }));

        expect(result).toEqual({
            intent: "calendar_invite",
            confidence: 0.95,
            preClassified: true,
            rule: "content_type_calendar",
        });
    });

    it("returns newsletter (0.90) when List-Unsubscribe header is present", () => {
        const result = preClassify(makeInput({ listUnsubscribe: "<mailto:unsubscribe@newsletter.com>" }));

        expect(result).toEqual({
            intent: "newsletter",
            confidence: 0.90,
            preClassified: true,
            rule: "list_header",
        });
    });

    it("returns newsletter (0.90) when List-Id header is present", () => {
        const result = preClassify(makeInput({ listId: "<updates.newsletter.com>" }));

        expect(result).toEqual({
            intent: "newsletter",
            confidence: 0.90,
            preClassified: true,
            rule: "list_header",
        });
    });

    it("returns newsletter (0.80) for no-reply sender address", () => {
        const result = preClassify(makeInput({ from: "no-reply@service.com" }));

        expect(result).toEqual({
            intent: "newsletter",
            confidence: 0.80,
            preClassified: true,
            rule: "noreply_sender",
        });
    });

    it("returns newsletter (0.80) for noreply sender address (no hyphen)", () => {
        const result = preClassify(makeInput({ from: "noreply@company.com" }));

        expect(result).toEqual({
            intent: "newsletter",
            confidence: 0.80,
            preClassified: true,
            rule: "noreply_sender",
        });
    });

    it("returns newsletter (0.80) for notifications@ sender address", () => {
        const result = preClassify(makeInput({ from: "notifications@github.com" }));

        expect(result).toEqual({
            intent: "newsletter",
            confidence: 0.80,
            preClassified: true,
            rule: "noreply_sender",
        });
    });

    it("returns null for a normal client email", () => {
        const result = preClassify(makeInput({
            from: "client@example.com",
            subject: "Question about your services",
            contentTypes: ["text/plain", "text/html"],
        }));

        expect(result).toBeNull();
    });

    it("text/calendar wins when multiple signals are present", () => {
        const result = preClassify(makeInput({
            from: "no-reply@calendar.google.com",
            contentTypes: ["text/calendar"],
            listUnsubscribe: "<mailto:unsub@googlecalendar.com>",
        }));

        expect(result).toEqual(
            expect.objectContaining({ intent: "calendar_invite", rule: "content_type_calendar" }),
        );
    });

    it("returns null for empty inputs", () => {
        const result = preClassify({ from: "", subject: "", contentTypes: [] });

        expect(result).toBeNull();
    });

    it("does not match mailer-daemon sender (intentionally excluded)", () => {
        const result = preClassify(makeInput({ from: "mailer-daemon@mail.example.com" }));

        expect(result).toBeNull();
    });
});
