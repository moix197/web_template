import { describe, it, expect } from "vitest";
import { createKnownPhoneMatcher, findUnverifiedContactDetails } from "../pipeline/contactDetailsCheck";
import type { PhoneToken } from "../pipeline/contactDetailsCheck";

/** Reference: the previous quadratic matcher (pairwise, regex strip per pair). Test-only. */
function referenceIsSameNumberModuloCountryCode(a: string, b: string): boolean {
    const x = a.replace(/^0+/, "");
    const y = b.replace(/^0+/, "");
    const [short, long] = x.length <= y.length ? [x, y] : [y, x];
    return short.length >= 7 && long.length - short.length <= 3 && long.endsWith(short);
}

function referenceIsKnownPhone(digits: string, known: PhoneToken[]): boolean {
    return known.some((k) => k.digits === digits || (k.phoneShaped && referenceIsSameNumberModuloCountryCode(k.digits, digits)));
}

/** Deterministic PRNG (mulberry32) so the generated set is reproducible. */
function makeRandom(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function randomDigits(random: () => number, length: number, alphabet: string): string {
    let out = "";
    for (let i = 0; i < length; i++) out += alphabet[Math.floor(random() * alphabet.length)];
    return out;
}

/** Variants of a number that sit right at the edges of the matching rule. */
function phoneVariants(random: () => number, digits: string): string[] {
    const prefix = (n: number) => randomDigits(random, n, "0123");
    return [
        digits,
        prefix(1) + digits, prefix(3) + digits, prefix(4) + digits,
        "0" + digits, "000" + digits, "0000" + prefix(3) + digits,
        digits.slice(1), digits.slice(3), digits.slice(4), digits.slice(0, -1),
        digits.replace(/^0+/, ""), "00" + digits.slice(2),
    ].filter((d) => d.length >= 7 && d.length <= 15);
}

describe("createKnownPhoneMatcher", () => {
    it("makes exactly the same decisions as the previous pairwise matcher", () => {
        const random = makeRandom(42);
        const known: PhoneToken[] = [];
        for (let i = 0; i < 300; i++) {
            const length = 7 + Math.floor(random() * 9);
            const alphabet = i % 3 === 0 ? "0123" : "0123456789";
            known.push({ digits: randomDigits(random, length, alphabet), phoneShaped: random() < 0.6 });
        }
        const queries = new Set<string>();
        for (const k of known) for (const v of phoneVariants(random, k.digits)) queries.add(v);
        for (let i = 0; i < 2000; i++) queries.add(randomDigits(random, 7 + Math.floor(random() * 9), "0123"));

        const isKnown = createKnownPhoneMatcher(known);
        const mismatches = [...queries].filter((q) => isKnown(q) !== referenceIsKnownPhone(q, known));
        expect(mismatches).toEqual([]);
        // The set exercises both outcomes, including suffix (non-exact) matches.
        const accepted = [...queries].filter((q) => isKnown(q));
        expect(accepted.some((q) => !known.some((k) => k.digits === q))).toBe(true);
        expect(accepted.length).toBeLessThan(queries.size);
    });
});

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

    it("is linear on many draft phones against many known phones", () => {
        // Before: pairwise matching took ~2.6s at 44K draft vs 176K sources.
        const phones = (count: number, area: number) =>
            Array.from({ length: count }, (_, i) => `+${area} 555 ${String(i).padStart(7, "0")}`).join(", ");
        const draft = phones(2700, 1).slice(0, 44_000);
        const sources = phones(9500, 2).slice(0, 176_000);
        const started = performance.now();
        const result = findUnverifiedContactDetails(draft, [sources]);
        expect(performance.now() - started).toBeLessThan(500);
        expect(result).not.toBeNull();
    });
});
