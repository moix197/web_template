import { describe, it, expect } from "vitest";
import { normalizeEmail } from "../normalizeEmail";

describe("normalizeEmail", () => {
    it("trims and lowercases", () => {
        expect(normalizeEmail("  Victim@Example.COM ")).toBe("victim@example.com");
    });

    it("keeps aliases distinct (plus-addressing, dots)", () => {
        expect(normalizeEmail("a.b+x@gmail.com")).toBe("a.b+x@gmail.com");
    });
});
