import { describe, it, expect, vi, afterEach } from "vitest";
import {
    DEFAULT_CLASSIFY_MAX_BODY_CHARS,
    DEFAULT_MAX_BODY_CHARS,
    MAX_MAX_BODY_CHARS,
    MIN_MAX_BODY_CHARS,
    prepareEmailBodyForPrompt,
    resolveEmailBodyText,
    resolveMaxBodyChars,
    readMaxBodyCharsEnv,
    resolveClassifyMaxBodyChars,
    truncateBodyText,
} from "../pipeline/emailBody";

afterEach(() => vi.restoreAllMocks());

describe("resolveMaxBodyChars (AI_EMAIL_MAX_BODY_CHARS)", () => {
    it("defaults to 8000 when unset or blank", () => {
        expect(resolveMaxBodyChars(undefined)).toBe(DEFAULT_MAX_BODY_CHARS);
        expect(resolveMaxBodyChars("  ")).toBe(8000);
    });

    it("accepts an integer inside the range", () => {
        expect(resolveMaxBodyChars("12000")).toBe(12000);
        expect(resolveMaxBodyChars(String(MIN_MAX_BODY_CHARS))).toBe(MIN_MAX_BODY_CHARS);
        expect(resolveMaxBodyChars(String(MAX_MAX_BODY_CHARS))).toBe(MAX_MAX_BODY_CHARS);
    });

    it.each(["abc", "12.5", "-1", "0", "499", "50001", "1e4x"])("falls back to the default (warned) for %s", (raw) => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(resolveMaxBodyChars(raw)).toBe(DEFAULT_MAX_BODY_CHARS);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("AI_EMAIL_MAX_BODY_CHARS"));
    });
});

describe("resolveEmailBodyText", () => {
    it("prefers bodyText, then text from bodyHtml, then the snippet", () => {
        expect(resolveEmailBodyText({ bodyText: "plain", bodyHtml: "<p>html</p>", snippet: "snip" })).toBe("plain");
        expect(resolveEmailBodyText({ bodyText: "  ", bodyHtml: "<p>html</p>", snippet: "snip" })).toBe("html");
        expect(resolveEmailBodyText({ bodyText: null, bodyHtml: null, snippet: "snip" })).toBe("snip");
        expect(resolveEmailBodyText(null)).toBe("");
    });
});

describe("prepareEmailBodyForPrompt", () => {
    it("returns short bodies unchanged", () => {
        expect(prepareEmailBodyForPrompt({ bodyText: "Hi", bodyHtml: null, snippet: null }, 1000)).toBe("Hi");
    });

    it("cuts on a paragraph break inside the last 20% and appends a marker", () => {
        const body = `${"a".repeat(900)}\n\n${"b".repeat(300)}`;
        const out = prepareEmailBodyForPrompt({ bodyText: body, bodyHtml: null, snippet: null }, 1000);
        expect(out).toBe(`${"a".repeat(900)}\n\n[Message truncated: only the first 900 of 1202 characters are shown.]`);
    });

    it("hard-cuts at the cap when there is no boundary", () => {
        const out = prepareEmailBodyForPrompt({ bodyText: "x".repeat(3000), bodyHtml: null, snippet: null }, 1000);
        expect(out.startsWith(`${"x".repeat(1000)}\n\n[Message truncated`)).toBe(true);
    });

    it("never splits a surrogate pair", () => {
        const body = `${"x".repeat(999)}${"😀".repeat(10)}`;
        const [kept] = prepareEmailBodyForPrompt({ bodyText: body, bodyHtml: null, snippet: null }, 1000).split("\n\n[");
        expect(kept).toBe("x".repeat(999));
    });

    it("clamps an out-of-range cap", () => {
        const out = prepareEmailBodyForPrompt({ bodyText: "y".repeat(MAX_MAX_BODY_CHARS + 10), bodyHtml: null, snippet: null }, 10 ** 9);
        expect(out.split("\n\n[")[0]).toHaveLength(MAX_MAX_BODY_CHARS);
    });
});

describe("resolveClassifyMaxBodyChars (AI_EMAIL_CLASSIFY_MAX_BODY_CHARS)", () => {
    it("defaults to 2000, smaller than the generation default", () => {
        expect(resolveClassifyMaxBodyChars(undefined)).toBe(DEFAULT_CLASSIFY_MAX_BODY_CHARS);
        expect(DEFAULT_CLASSIFY_MAX_BODY_CHARS).toBe(2000);
        expect(DEFAULT_CLASSIFY_MAX_BODY_CHARS).toBeLessThan(DEFAULT_MAX_BODY_CHARS);
    });

    it("accepts the same range and warns on anything else", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(resolveClassifyMaxBodyChars("1500")).toBe(1500);
        expect(resolveClassifyMaxBodyChars("100")).toBe(DEFAULT_CLASSIFY_MAX_BODY_CHARS);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("AI_EMAIL_CLASSIFY_MAX_BODY_CHARS"));
    });
});

describe("readMaxBodyCharsEnv (deprecated AI_MAX_BODY_CHARS fallback)", () => {
    it("prefers AI_EMAIL_MAX_BODY_CHARS and does not warn", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(readMaxBodyCharsEnv({ AI_EMAIL_MAX_BODY_CHARS: "9000", AI_MAX_BODY_CHARS: "3000" })).toBe("9000");
        expect(readMaxBodyCharsEnv({})).toBeUndefined();
        expect(warn).not.toHaveBeenCalled();
    });

    it("falls back to AI_MAX_BODY_CHARS when the new name is unset or blank, warning once", async () => {
        vi.resetModules();
        const fresh = await import("../pipeline/emailBody");
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        expect(fresh.readMaxBodyCharsEnv({ AI_MAX_BODY_CHARS: "3000" })).toBe("3000");
        expect(fresh.readMaxBodyCharsEnv({ AI_EMAIL_MAX_BODY_CHARS: " ", AI_MAX_BODY_CHARS: "4000" })).toBe("4000");
        expect(fresh.resolveMaxBodyChars(fresh.readMaxBodyCharsEnv({ AI_MAX_BODY_CHARS: "3000" }))).toBe(3000);

        const deprecations = warn.mock.calls.filter(([msg]) => String(msg).includes("AI_MAX_BODY_CHARS is deprecated"));
        expect(deprecations).toHaveLength(1);
    });
});

describe("truncateBodyText", () => {
    it("can cut below the configurable minimum (prompt budget) and to nothing", () => {
        const out = truncateBodyText("word ".repeat(100), 50);
        expect(out.split("\n\n[")[0]!.length).toBeLessThanOrEqual(50);
        expect(truncateBodyText("abc", 0)).toBe("\n\n[Message truncated: only the first 0 of 3 characters are shown.]");
        expect(truncateBodyText("abc", 3)).toBe("abc");
    });
});
