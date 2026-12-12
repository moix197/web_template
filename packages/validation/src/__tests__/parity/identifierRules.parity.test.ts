import { describe, it, expect } from "vitest";
import { validate } from "../../utils/formSubmission";
import { expectLegacy, expectZod } from "./parityHarness";
import { IDENTIFIER_RULES, identifierRuleTables } from "./identifierRules.table";

describe.each(IDENTIFIER_RULES)("identifier-family parity: %s", (rule) => {
    expectLegacy(rule, identifierRuleTables[rule]);
    expectZod(rule, identifierRuleTables[rule]);
});

describe("identifier-family invariant (live validate() path)", () => {
    it.each([
        [
            "letters",
            "",
            [
                { err: true, message: "value is empty" },
                { err: true, message: "Only letters, spaces, hyphens, and apostrophes are allowed" },
            ],
        ],
        ["objectId", undefined, []],
        ["email", "a@b", [{ err: true, message: "please enter a valid email" }]],
        ["status", "active", []],
    ] as const)("%s %j", (rule, input, expected) => {
        expect(validate("f", input, {}, { f: { validation: rule, required: true } }).result).toEqual(expected);
    });

    it.each([
        ["letters", true],
        ["lettersAllowEmptyString", false],
        ["apiCredential", 5],
    ] as const)("%s %j throws TypeError", (rule, input) => {
        expect(() => validate("f", input, {}, { f: { validation: rule, required: true } })).toThrow(TypeError);
    });
});
