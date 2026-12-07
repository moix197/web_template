import { describe, it, expect } from "vitest";
import { readField, readOptionalField } from "../readField";

describe("readField (direct-access semantics on untyped JSON)", () => {
    it("reads object fields and boxes primitives", () => {
        expect(readField({ err: true }, "err")).toBe(true);
        expect(readField("abc", "length")).toBe(3);
        expect(readField({}, "result")).toBeUndefined();
    });

    it("throws a TypeError on null/undefined, like `data.err`", () => {
        expect(() => readField(null, "err")).toThrow(TypeError);
        expect(() => readField(undefined, "userId")).toThrow(TypeError);
    });
});

describe("readOptionalField (optional-chaining semantics)", () => {
    it("returns undefined for null/undefined instead of throwing", () => {
        expect(readOptionalField(null, "status")).toBeUndefined();
        expect(readOptionalField(undefined, "status")).toBeUndefined();
        expect(readOptionalField({ status: 413 }, "status")).toBe(413);
    });
});
