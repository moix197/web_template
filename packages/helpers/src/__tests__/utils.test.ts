import { describe, it, expect } from "vitest";
import {
    getByPath,
    setNestedValue,
    flattenUpdateObject,
    interpolateString,
    slugify,
} from "../utils";

describe("getByPath", () => {
    it("returns value at simple dot path", () => {
        expect(getByPath({ a: { b: 1 } }, "a.b")).toBe(1);
    });

    it("returns top-level value", () => {
        expect(getByPath({ name: "Alice" }, "name")).toBe("Alice");
    });

    it("returns deeply nested value", () => {
        const obj = { a: { b: { c: { d: 42 } } } };
        expect(getByPath(obj, "a.b.c.d")).toBe(42);
    });

    it("returns undefined for missing path", () => {
        expect(getByPath({ a: 1 }, "b")).toBeUndefined();
        expect(getByPath({ a: 1 }, "a.b.c")).toBeUndefined();
    });

    it("returns undefined for null/undefined source", () => {
        expect(getByPath(null, "a")).toBeUndefined();
        expect(getByPath(undefined, "a")).toBeUndefined();
    });

    it("returns undefined for non-string path", () => {
        // Untyped JS callers (plain-object configs) can hand over any value.
        const numericPath: string = JSON.parse("123");
        const nullPath: string = JSON.parse("null");
        expect(getByPath({ a: 1 }, numericPath)).toBeUndefined();
        expect(getByPath({ a: 1 }, nullPath)).toBeUndefined();
    });

    it("handles wildcard on arrays", () => {
        const obj = { items: [{ n: "a" }, { n: "b" }, { n: "c" }] };
        expect(getByPath(obj, "items.*.n")).toEqual(["a", "b", "c"]);
    });

    it("returns undefined for wildcard on non-array", () => {
        expect(getByPath({ items: "not-array" }, "items.*.n")).toBeUndefined();
    });

    it("flattens nested wildcard results", () => {
        const obj = {
            groups: [
                { tags: [{ v: 1 }, { v: 2 }] },
                { tags: [{ v: 3 }] },
            ],
        };
        expect(getByPath(obj, "groups.*.tags.*.v")).toEqual([1, 2, 3]);
    });

    it("returns the array itself when wildcard is last key", () => {
        const arr = [1, 2, 3];
        expect(getByPath({ items: arr }, "items.*")).toEqual(arr);
    });

    it("returns undefined when wildcard items don't have the path", () => {
        const obj = { items: [{ a: 1 }, { b: 2 }] };
        expect(getByPath(obj, "items.*.missing")).toBeUndefined();
    });
});

describe("setNestedValue", () => {
    it("creates intermediate objects", () => {
        const obj = {};
        setNestedValue(obj, "a.b.c", 1);
        expect(obj).toEqual({ a: { b: { c: 1 } } });
    });

    it("sets top-level value", () => {
        const obj: { name?: string } = {};
        setNestedValue(obj, "name", "Alice");
        expect(obj.name).toBe("Alice");
    });

    it("overwrites existing values", () => {
        const obj = { a: { b: 10 } };
        setNestedValue(obj, "a.b", 20);
        expect(obj.a.b).toBe(20);
    });

    it("creates path through null intermediate", () => {
        const obj = { a: null };
        setNestedValue(obj, "a.b", 5);
        expect(obj).toEqual({ a: { b: 5 } });
    });

    it("descends through an empty-string intermediate", () => {
        const obj = { preferences: "" };
        setNestedValue(obj, "preferences.theme", "dark");
        expect(obj).toEqual({ preferences: { theme: "dark" } });
    });

    it("descends through a number intermediate", () => {
        const obj = { a: 5 };
        setNestedValue(obj, "a.b", "x");
        expect(obj).toEqual({ a: { b: "x" } });
    });

    it("descends deeply through an empty-string intermediate", () => {
        const obj = { a: "" };
        setNestedValue(obj, "a.b.c", 1);
        expect(obj).toEqual({ a: { b: { c: 1 } } });
    });

    it("preserves existing object intermediates without clobbering siblings", () => {
        const obj = { a: { x: 1 } };
        setNestedValue(obj, "a.y", 2);
        expect(obj).toEqual({ a: { x: 1, y: 2 } });
    });

    it("does nothing for null/undefined obj", () => {
        expect(() => setNestedValue(null, "a.b", 1)).not.toThrow();
        expect(() => setNestedValue(undefined, "a.b", 1)).not.toThrow();
    });

    it("does nothing for non-string path", () => {
        const obj = {};
        setNestedValue(obj, "", 1);
        expect(obj).toEqual({});
    });
});

describe("flattenUpdateObject", () => {
    it("flattens nested objects to dot notation", () => {
        expect(flattenUpdateObject({ user: { email: "x" } })).toEqual({
            "user.email": "x",
        });
    });

    it("handles deeply nested objects", () => {
        expect(flattenUpdateObject({ a: { b: { c: 1 } } })).toEqual({
            "a.b.c": 1,
        });
    });

    it("preserves arrays as leaf values", () => {
        const result = flattenUpdateObject({ tags: ["a", "b"] });
        expect(result).toEqual({ tags: ["a", "b"] });
    });

    it("preserves Date objects as leaf values", () => {
        const date = new Date("2025-01-01");
        const result = flattenUpdateObject({ createdAt: date });
        expect(result).toEqual({ createdAt: date });
    });

    it("returns empty object for empty input", () => {
        expect(flattenUpdateObject({})).toEqual({});
    });

    it("handles mixed nested and flat keys", () => {
        const result = flattenUpdateObject({
            name: "test",
            address: { city: "NYC", zip: "10001" },
        });
        expect(result).toEqual({
            name: "test",
            "address.city": "NYC",
            "address.zip": "10001",
        });
    });

    it("preserves null values", () => {
        expect(flattenUpdateObject({ a: null })).toEqual({ a: null });
    });
});

describe("interpolateString", () => {
    it("replaces simple placeholders", () => {
        expect(interpolateString("Hello {name}", { name: "Alice" })).toBe(
            "Hello Alice"
        );
    });

    it("replaces multiple placeholders", () => {
        const result = interpolateString("{greeting} {name}!", {
            greeting: "Hi",
            name: "Bob",
        });
        expect(result).toBe("Hi Bob!");
    });

    it("resolves nested paths", () => {
        const data = { user: { name: "Carol" } };
        expect(interpolateString("Hi {user.name}", data)).toBe("Hi Carol");
    });

    it("leaves missing fields as-is", () => {
        expect(interpolateString("Hello {missing}", {})).toBe(
            "Hello {missing}"
        );
    });

    it("returns empty string for empty template", () => {
        expect(interpolateString("", { name: "test" })).toBe("");
    });

    it("returns empty string for null/undefined template", () => {
        expect(interpolateString(null, {})).toBe("");
        expect(interpolateString(undefined, {})).toBe("");
    });

    it("converts non-string values to string", () => {
        expect(interpolateString("Count: {n}", { n: 42 })).toBe("Count: 42");
    });
});

describe("slugify", () => {
    it("converts to lowercase with dashes", () => {
        expect(slugify("Hello World")).toBe("hello-world");
    });

    it("strips special characters", () => {
        expect(slugify("Hello! @World#")).toBe("hello-world");
    });

    it("collapses multiple spaces/dashes", () => {
        expect(slugify("hello   world")).toBe("hello-world");
        expect(slugify("hello---world")).toBe("hello-world");
    });

    it("trims leading/trailing whitespace", () => {
        expect(slugify("  hello world  ")).toBe("hello-world");
    });

    it("handles empty string", () => {
        expect(slugify("")).toBe("");
    });

    it("handles already slugified input", () => {
        expect(slugify("hello-world")).toBe("hello-world");
    });
});
