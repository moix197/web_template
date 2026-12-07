import { describe, it, expect } from "vitest";
import { readPathDisplayText, readPathFile } from "../formValues";
import { sectionFormFields } from "../utils";

describe("readPathDisplayText", () => {
    it("stringifies numbers and booleans", () => {
        const state = { qty: 3, customPricing: false, on: true, nested: { n: 0 } };
        expect(readPathDisplayText(state, "qty")).toBe("3");
        expect(readPathDisplayText(state, "customPricing")).toBe("false");
        expect(readPathDisplayText(state, "on")).toBe("true");
        expect(readPathDisplayText(state, "nested.n")).toBe("0");
    });

    it("keeps strings and leaves objects, null and missing unset", () => {
        const state = { s: "x", o: {}, n: null };
        expect(readPathDisplayText(state, "s")).toBe("x");
        expect(readPathDisplayText(state, "o")).toBeUndefined();
        expect(readPathDisplayText(state, "n")).toBeUndefined();
        expect(readPathDisplayText(state, "missing")).toBeUndefined();
    });
});

describe("readPathFile", () => {
    it("reads a file whose optional subfields are null", () => {
        const state = {
            doc: { fileId: "f1", url: "/u", name: "a.pdf", mimeType: null, size: null },
        };
        expect(readPathFile(state, "doc")).toEqual(
            expect.objectContaining({ fileId: "f1", url: "/u", name: "a.pdf" }),
        );
    });

    it("needs an identifying fileId or url", () => {
        expect(readPathFile({ doc: { name: "a.pdf" } }, "doc")).toBeNull();
        expect(readPathFile({ doc: { url: "/u" } }, "doc")).not.toBeNull();
        expect(readPathFile({}, "doc")).toBeNull();
        expect(readPathFile({ doc: "x" }, "doc")).toBeNull();
    });
});

describe("sectionFormFields", () => {
    it("drops bad entries instead of the whole list", () => {
        const good = { name: "title" };
        const fields = sectionFormFields([
            good,
            { label: "no name" },
            { _id: "1", name: "row" },
        ]);
        expect(fields).toEqual([good]);
    });

    it("reads a list of only stored rows as no fields", () => {
        expect(sectionFormFields([{ _id: "1", name: "row" }])).toBeUndefined();
    });

    it("passes an empty list and undefined through", () => {
        expect(sectionFormFields([])).toEqual([]);
        expect(sectionFormFields(undefined)).toBeUndefined();
    });
});
