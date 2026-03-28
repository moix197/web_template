import { describe, it, expect } from "vitest";
import { isAutomatedEmail } from "../helpers/isAutomatedEmail";

describe("isAutomatedEmail", () => {
    it("detects listUnsubscribe header", () => {
        const result = isAutomatedEmail({
            rawMetadata: { listUnsubscribe: "<mailto:unsub@x>" },
            from: { email: "info@co.com" },
        });
        expect(result).toEqual({ automated: true, reason: "listUnsubscribe" });
    });

    it("detects listId header", () => {
        const result = isAutomatedEmail({
            rawMetadata: { listId: "<list.co.com>" },
            from: { email: "info@co.com" },
        });
        expect(result).toEqual({ automated: true, reason: "listId" });
    });

    it("detects noreply@ sender", () => {
        const result = isAutomatedEmail({
            rawMetadata: {},
            from: { email: "noreply@company.com" },
        });
        expect(result).toEqual({ automated: true, reason: "automatedSender" });
    });

    it("detects no-reply@ sender (hyphenated)", () => {
        const result = isAutomatedEmail({
            rawMetadata: {},
            from: { email: "no-reply@company.com" },
        });
        expect(result).toEqual({ automated: true, reason: "automatedSender" });
    });

    it("detects do-not-reply@ sender", () => {
        const result = isAutomatedEmail({
            rawMetadata: {},
            from: { email: "do-not-reply@company.com" },
        });
        expect(result).toEqual({ automated: true, reason: "automatedSender" });
    });

    it("detects notifications@ sender", () => {
        const result = isAutomatedEmail({
            rawMetadata: {},
            from: { email: "notifications@company.com" },
        });
        expect(result).toEqual({ automated: true, reason: "automatedSender" });
    });

    it("detects mailer@ sender", () => {
        const result = isAutomatedEmail({
            rawMetadata: {},
            from: { email: "mailer@company.com" },
        });
        expect(result).toEqual({ automated: true, reason: "automatedSender" });
    });

    it("detects bounce@ sender", () => {
        const result = isAutomatedEmail({
            rawMetadata: {},
            from: { email: "bounce@company.com" },
        });
        expect(result).toEqual({ automated: true, reason: "automatedSender" });
    });

    it("returns false for normal sender with no list headers", () => {
        const result = isAutomatedEmail({
            rawMetadata: {},
            from: { email: "john@client.com" },
        });
        expect(result).toEqual({ automated: false });
    });

    it("returns false when from field is missing", () => {
        const result = isAutomatedEmail({ rawMetadata: {} });
        expect(result).toEqual({ automated: false });
    });

    it("priority: listUnsubscribe wins over sender match", () => {
        const result = isAutomatedEmail({
            rawMetadata: { listUnsubscribe: "..." },
            from: { email: "noreply@x.com" },
        });
        expect(result.reason).toBe("listUnsubscribe");
    });
});
