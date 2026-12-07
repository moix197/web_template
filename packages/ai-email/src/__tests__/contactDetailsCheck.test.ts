import { describe, it, expect } from "vitest";
import { findUnverifiedContactDetails } from "../pipeline/contactDetailsCheck";

function flagged(draft: string, sources: string[]): string {
    return findUnverifiedContactDetails(draft, sources)?.message ?? "";
}

describe("findUnverifiedContactDetails phone matching", () => {
    it("does not let an order number whitelist a different phone by suffix", () => {
        // Old behaviour: any 7+ digit run in the sources whitelisted numbers it ends with.
        expect(flagged("Call us at 987-6543.", ["Your order #100009876543 has shipped."])).toContain("9876543");
    });

    it("does not let a date whitelist a phone", () => {
        expect(flagged("Call 212-2024.", ["Delivery on 12-12-2024"])).toContain("2122024");
    });

    it("still accepts the exact digits of a bare number from the sources", () => {
        expect(findUnverifiedContactDetails("Your order 100009876543 is on its way.", ["order #100009876543"])).toBeNull();
    });

    it("accepts a known phone written with or without a country code", () => {
        expect(findUnverifiedContactDetails("We will call +34 612 345 678.", ["Call me on 612 345 678"])).toBeNull();
        expect(findUnverifiedContactDetails("We will call 612-345-678.", ["Mobile: +34 612 345 678"])).toBeNull();
        expect(findUnverifiedContactDetails("Call 020 7946 0958.", ["Tel +44 20 7946 0958"])).toBeNull();
    });

    it("does not accept a phone that only shares a short suffix with a known one", () => {
        expect(flagged("Call +1 555 345 678.", ["Call me on 612 345 678"])).toContain("1555345678");
    });
});

describe("findUnverifiedContactDetails email matching", () => {
    it("matches emails exactly, case-insensitively", () => {
        expect(findUnverifiedContactDetails("Write to Client@Example.com", ["client@example.com"])).toBeNull();
        expect(flagged("Write to client@example.co", ["client@example.com"])).toContain("client@example.co");
    });

    it("finds an address preceded by other text", () => {
        expect(flagged("mail:bob@other.com", [])).toContain("bob@other.com");
    });
});

describe("findUnverifiedContactDetails adversarial input", () => {
    // Before: a 100k run with no "@" took ~3.6s (quadratic email regex).
    it.each([
        ["local-part run without @", "a".repeat(200_000)],
        ["@ then a long domain without a dot", `a@${"b".repeat(200_000)}`],
        ["many @", "a@".repeat(100_000)],
        ["digit then separators", `1${"(".repeat(200_000)}`],
        ["digits and spaces", "1 ".repeat(100_000)],
    ])("is linear on %s", (_name, text) => {
        const started = performance.now();
        findUnverifiedContactDetails(text, [text]);
        expect(performance.now() - started).toBeLessThan(500);
    });
});
