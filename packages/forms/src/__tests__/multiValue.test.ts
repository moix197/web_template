import { describe, it, expect } from "vitest";
import { appendUniqueItem, readDisplayText } from "../multiValue";

describe("appendUniqueItem", () => {
    it("treats the create-mode initial empty string as an empty list", () => {
        expect(appendUniqueItem("", "a")).toEqual(["a"]);
        expect(appendUniqueItem(undefined, "a")).toEqual(["a"]);
        expect(appendUniqueItem(null, "a")).toEqual(["a"]);
    });

    it("appends without mutating the list", () => {
        const list = ["a"];
        expect(appendUniqueItem(list, "b")).toEqual(["a", "b"]);
        expect(list).toEqual(["a"]);
    });

    it("returns null for a duplicate", () => {
        expect(appendUniqueItem(["a"], "a")).toBeNull();
    });
});

describe("readDisplayText", () => {
    it("keeps strings and numbers", () => {
        expect(readDisplayText("x")).toBe("x");
        expect(readDisplayText(3)).toBe("3");
    });

    it("is undefined for a missing value, never the text 'undefined'", () => {
        expect(readDisplayText(undefined)).toBeUndefined();
        expect(readDisplayText(null)).toBeUndefined();
    });
});
