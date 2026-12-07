import { describe, it, expect } from "vitest";
import { isReactNodeValue, toRenderableNode, toDateValue } from "../utils/pathValue";

describe("isReactNodeValue", () => {
    it("accepts primitives, null/undefined, elements and arrays of them", () => {
        const element = <span>x</span>;
        for (const value of ["a", "", 0, 5, BigInt(1), true, false, null, undefined, element, ["a", 1, [element]]]) {
            expect(isReactNodeValue(value)).toBe(true);
        }
    });

    it("rejects plain objects, Dates, functions and arrays containing them", () => {
        for (const value of [{ a: 1 }, new Date(0), () => "x", ["a", { b: 1 }]]) {
            expect(isReactNodeValue(value)).toBe(false);
        }
    });
});

describe("toRenderableNode", () => {
    it("passes renderable values through unchanged", () => {
        const list = ["a", "b"];
        expect(toRenderableNode("text")).toBe("text");
        expect(toRenderableNode(0)).toBe(0);
        expect(toRenderableNode(undefined)).toBeUndefined();
        expect(toRenderableNode(list)).toBe(list);
    });

    it("renders non-renderable values as nothing", () => {
        expect(toRenderableNode({ name: "x" })).toBeNull();
        expect(toRenderableNode(new Date(0))).toBeNull();
    });
});

describe("toDateValue", () => {
    it("matches new Date() for strings, numbers and Dates", () => {
        expect(toDateValue("2026-01-02T03:04:05Z").getTime()).toBe(Date.parse("2026-01-02T03:04:05Z"));
        expect(toDateValue(1700000000000).getTime()).toBe(1700000000000);
        expect(toDateValue(new Date(42)).getTime()).toBe(42);
        expect(Number.isNaN(toDateValue("not a date").getTime())).toBe(true);
    });

    it("coerces booleans and null/undefined numerically, as the constructor does", () => {
        expect(toDateValue(true).getTime()).toBe(1);
        expect(toDateValue(null).getTime()).toBe(0);
        expect(Number.isNaN(toDateValue(undefined).getTime())).toBe(true);
    });

    it("stringifies other values like the constructor does", () => {
        expect(toDateValue(["2026-01-02T00:00:00Z"]).getTime()).toBe(Date.parse("2026-01-02T00:00:00Z"));
        expect(Number.isNaN(toDateValue({ a: 1 }).getTime())).toBe(true);
    });
});
