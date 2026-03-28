import { describe, it, expect } from "vitest";
import { createSelectValidator, createMultiSelectValidator } from "../utils/formTyping";

// ─── createSelectValidator ───────────────────────────────────────────

describe("createSelectValidator", () => {
    const options = [
        { value: "USD", name: "US Dollar" },
        { value: "ARS", name: "Argentine Peso" },
    ];
    const validate = createSelectValidator(options);

    it("accepts a valid option", () => {
        expect(validate("USD")).toEqual({ err: false });
    });

    it("accepts another valid option", () => {
        expect(validate("ARS")).toEqual({ err: false });
    });

    it("rejects an invalid option string", () => {
        expect(validate("FAKE")).toEqual({ err: true, message: "Invalid option selected" });
    });

    it("is case-sensitive", () => {
        expect(validate("usd").err).toBe(true);
    });

    // Type coercion attacks
    it("rejects array (String([\"USD\"]) coercion)", () => {
        expect(validate(["USD"]).err).toBe(true);
    });

    it("rejects object with toString()", () => {
        expect(validate({ toString: () => "USD" }).err).toBe(true);
    });

    it("rejects null", () => {
        expect(validate(null).err).toBe(true);
    });

    it("rejects undefined", () => {
        expect(validate(undefined).err).toBe(true);
    });

    it("rejects number", () => {
        expect(validate(0).err).toBe(true);
    });

    it("rejects all values when options array is empty", () => {
        const emptyValidate = createSelectValidator([]);
        expect(emptyValidate("USD").err).toBe(true);
        expect(emptyValidate("").err).toBe(true);
    });
});

// ─── createMultiSelectValidator ──────────────────────────────────────

describe("createMultiSelectValidator", () => {
    const options = [
        { value: "lead", name: "Lead" },
        { value: "customer", name: "Customer" },
        { value: "vendor", name: "Vendor" },
    ];
    const validate = createMultiSelectValidator(options);

    it("accepts a valid array of options", () => {
        expect(validate(["lead", "customer"])).toEqual({ err: false });
    });

    it("accepts a single valid option in array", () => {
        expect(validate(["vendor"])).toEqual({ err: false });
    });

    it("accepts an empty array", () => {
        expect(validate([])).toEqual({ err: false });
    });

    it("rejects array with one invalid string", () => {
        expect(validate(["lead", "invalid"]).err).toBe(true);
    });

    it("rejects non-array input (string)", () => {
        expect(validate("lead").err).toBe(true);
    });

    it("rejects non-array input (object)", () => {
        expect(validate({}).err).toBe(true);
    });

    it("rejects non-array input (null)", () => {
        expect(validate(null).err).toBe(true);
    });

    it("rejects array with non-string element (number)", () => {
        expect(validate([123]).err).toBe(true);
    });

    it("rejects array with non-string element (null)", () => {
        expect(validate([null]).err).toBe(true);
    });

    // Type coercion attacks
    it("rejects nested array coercion", () => {
        expect(validate([["lead"]]).err).toBe(true);
    });

    it("rejects object with toString() in array", () => {
        expect(validate([{ toString: () => "lead" }]).err).toBe(true);
    });
});
