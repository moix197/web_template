import { describe, it, expect } from "vitest";
import { sanitize } from "../utils/sanitize.js";

describe("sanitize", () => {
    it("replaces top-level function with [Function]", () => {
        const input = { fn: () => "hello", name: "test" };
        const result = sanitize(input) as Record<string, unknown>;
        expect(result.fn).toBe("[Function]");
        expect(result.name).toBe("test");
    });

    it("replaces symbol value with [Symbol]", () => {
        const sym = Symbol("mySymbol");
        const input = { sym, label: "thing" };
        const result = sanitize(input) as Record<string, unknown>;
        expect(result.sym).toBe("[Symbol]");
        expect(result.label).toBe("thing");
    });

    it("handles nested objects correctly", () => {
        const input = {
            outer: {
                inner: {
                    fn: () => null,
                    value: 42,
                },
                name: "nested",
            },
        };
        const result = sanitize(input) as {
            outer: { inner: { fn: unknown; value: unknown }; name: unknown };
        };
        expect(result.outer.inner.fn).toBe("[Function]");
        expect(result.outer.inner.value).toBe(42);
        expect(result.outer.name).toBe("nested");
    });

    it("handles circular references without throwing", () => {
        const obj: Record<string, unknown> = { name: "circular" };
        obj.self = obj;
        expect(() => sanitize(obj)).not.toThrow();
        const result = sanitize(obj) as Record<string, unknown>;
        expect(result.name).toBe("circular");
        expect(result.self).toBe("[Circular]");
    });
});
