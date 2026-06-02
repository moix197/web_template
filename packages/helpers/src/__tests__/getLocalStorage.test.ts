import { describe, it, expect, vi, afterEach } from "vitest";
import { getLocalStorage } from "../utils";

// ---------------------------------------------------------------------------
// Helper: stub `window` with a localStorage whose getItem returns `stored`.
// `stored === null` mimics an absent key.
// ---------------------------------------------------------------------------

function stubWindowWithStoredValue(stored: string | null): void {
    vi.stubGlobal("window", {
        localStorage: {
            getItem: vi.fn(() => stored),
        },
    });
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

// ===========================================================================
// Valid JSON — parsed and returned
// ===========================================================================

describe("getLocalStorage — valid JSON", () => {
    it("parses a JSON-encoded string ('\"all\"') and returns \"all\"", () => {
        stubWindowWithStoredValue('"all"');
        expect(getLocalStorage<string>("k", "default")).toBe("all");
    });

    it("parses a JSON number ('42') and returns 42", () => {
        stubWindowWithStoredValue("42");
        expect(getLocalStorage<number>("k", 0)).toBe(42);
    });

    it("parses a JSON object ('{\"a\":1}') and returns { a: 1 }", () => {
        stubWindowWithStoredValue('{"a":1}');
        expect(getLocalStorage<{ a: number }>("k")).toEqual({ a: 1 });
    });
});

// ===========================================================================
// Parse failure — return defaultValue silently (no console.error)
// ===========================================================================

describe("getLocalStorage — parse failure returns default silently", () => {
    it("returns defaultValue for a raw non-JSON primitive ('all') without throwing or logging", () => {
        const errorSpy = vi.spyOn(console, "error");
        stubWindowWithStoredValue("all"); // legacy raw value — JSON.parse throws

        let result: string | null;
        expect(() => {
            result = getLocalStorage<string>("k", "all");
        }).not.toThrow();

        expect(result!).toBe("all");
        expect(errorSpy).not.toHaveBeenCalled();
    });

    it("returns defaultValue for an empty string ('') — JSON.parse('') throws — without logging", () => {
        const errorSpy = vi.spyOn(console, "error");
        stubWindowWithStoredValue(""); // clear-sentinel; JSON.parse("") throws

        const result = getLocalStorage<string>("k", "all");

        expect(result).toBe("all");
        expect(errorSpy).not.toHaveBeenCalled();
    });
});

// ===========================================================================
// Absent key / no default
// ===========================================================================

describe("getLocalStorage — absent key and missing default", () => {
    it("returns defaultValue when getItem returns null (key absent)", () => {
        stubWindowWithStoredValue(null);
        expect(getLocalStorage<string>("k", "fallback")).toBe("fallback");
    });

    it("returns null when key is absent and no defaultValue is provided", () => {
        stubWindowWithStoredValue(null);
        expect(getLocalStorage<string>("k")).toBeNull();
    });
});

// ===========================================================================
// SSR guard
// ===========================================================================

describe("getLocalStorage — SSR guard", () => {
    it("returns defaultValue when window is undefined", () => {
        vi.stubGlobal("window", undefined);
        expect(getLocalStorage<string>("k", "ssr-default")).toBe("ssr-default");
    });
});
