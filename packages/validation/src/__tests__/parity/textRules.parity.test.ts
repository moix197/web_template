import { describe, it, expect } from "vitest";
import * as z from "zod/mini";
import { validate } from "../../utils/formSubmission";
import { expectLegacy, expectZod } from "./parityHarness";
import { TEXT_RULES, textRuleTables } from "./textRules.table";

// D1 gate: legacy validators that throw must keep throwing through the Zod path.
describe("zod/mini check throw propagation (D1 gate)", () => {
    it("rethrows a TypeError raised inside a check from safeParse", () => {
        const schema = z.unknown().check(() => {
            throw new TypeError("boom");
        });
        expect(() => schema.safeParse("x")).toThrow(TypeError);
        expect(() => schema.safeParse("x")).toThrow("boom");
    });
});

describe.each(TEXT_RULES)("text-family parity: %s", (rule) => {
    expectLegacy(rule, textRuleTables[rule]);
    expectZod(rule, textRuleTables[rule]);
});

describe("text-family invariant (live validate() path)", () => {
    it.each([
        ["text", "", [{ err: true, message: "value is empty" }]],
        ["text", "<b>", [{ err: true, message: "HTML tags and backticks are not allowed" }]],
        ["text", 5, []],
        ["textAllowEmptyString", "", []],
    ] as const)("%s %j", (rule, input, expected) => {
        expect(validate("f", input, {}, { f: { validation: rule, required: true } }).result).toEqual(expected);
    });
});
