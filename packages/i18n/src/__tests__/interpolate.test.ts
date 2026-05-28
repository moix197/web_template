import { describe, it, expect } from "vitest";
import { interpolate } from "../interpolate";

describe("interpolate()", () => {
    describe("passthrough — no vars", () => {
        it("returns the template unchanged when vars is empty", () => {
            expect(interpolate("Hello, {{name}}!", {})).toBe("Hello, {{name}}!");
        });

        it("returns a plain string unchanged when vars is empty", () => {
            expect(interpolate("No tokens here", {})).toBe("No tokens here");
        });

        it("returns an empty template unchanged", () => {
            expect(interpolate("", {})).toBe("");
        });
    });

    describe("token replacement", () => {
        it("replaces a single string token", () => {
            expect(interpolate("Hello, {{name}}!", { name: "Ana" })).toBe(
                "Hello, Ana!",
            );
        });

        it("replaces a numeric token (stringifies)", () => {
            expect(
                interpolate("{{count}} records validated", { count: 42 }),
            ).toBe("42 records validated");
        });

        it("replaces multiple tokens in one template", () => {
            expect(
                interpolate(
                    "{{succeeded}} succeeded, {{failed}} failed",
                    { succeeded: 10, failed: 2 },
                ),
            ).toBe("10 succeeded, 2 failed");
        });

        it("replaces a token that appears more than once", () => {
            expect(
                interpolate("{{x}} and {{x}} again", { x: "test" }),
            ).toBe("test and test again");
        });
    });

    describe("missing-var fallback — leaves literal intact", () => {
        it("leaves an unknown token as the literal {{token}}", () => {
            expect(
                interpolate("Missing {{token}} here", {}),
            ).toBe("Missing {{token}} here");
        });

        it("leaves unknown token intact while replacing known tokens", () => {
            expect(
                interpolate("{{known}} and {{unknown}}", { known: "yes" }),
            ).toBe("yes and {{unknown}}");
        });
    });

    describe("edge cases", () => {
        it("handles a numeric 0 value (falsy but valid)", () => {
            expect(interpolate("Value: {{n}}", { n: 0 })).toBe("Value: 0");
        });

        it("handles a string containing braces that are not tokens", () => {
            expect(interpolate("{not a token}", { anything: "x" })).toBe(
                "{not a token}",
            );
        });

        it("handles vars with extra keys not present in template", () => {
            expect(
                interpolate("Hello {{name}}", { name: "Bob", extra: "unused" }),
            ).toBe("Hello Bob");
        });
    });
});
