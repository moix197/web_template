import { afterAll, beforeAll, afterEach, describe, it, expect, vi } from "vitest";
import { validate, validationsPerField } from "../../utils/formSubmission";
import { getRuleSchema, ruleRegistry } from "../../rules/registry";
import { runRuleSchema } from "../../rules/issuesToResult";
import { multiSelectRule, selectRule } from "../../rules/selectRules";
import type { FieldValidator } from "../../rules/ruleSchema";
import { defaultRuleContext, type RuleContext } from "../../rules/ruleContext";
import { createMultiSelectValidator, createSelectValidator, validateEmptyString } from "../../utils/formTyping";
import { expectLegacy, expectZod } from "./parityHarness";
import { LEGACY_RULES, NOW, legacyRuleTables } from "./selectLegacyRules.table";

// Both columns run under the same fake clock: legacy reads `new Date()`, the Zod path reads
// `defaultRuleContext.now()`.
beforeAll(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
});
afterAll(() => {
    vi.useRealTimers();
});

describe.each(LEGACY_RULES)("legacy-rule parity: %s", (rule) => {
    expectLegacy(rule, legacyRuleTables[rule]);
    expectZod(rule, legacyRuleTables[rule]);
});

const INVALID = { err: true, message: "Invalid option selected" };
const INVALID_MANY = { err: true, message: "Invalid options selected" };
const EMPTY = { err: true, message: "value is empty" };

const STRING_OPTIONS = ["a", "b"];
const OBJECT_OPTIONS = [
    { value: "a", name: "A" },
    { value: "b", name: "B" },
];
const BOOLEAN_OPTIONS = [{ value: true, name: "Yes" }];

// Literal rows: input → result[] for the single and multi overlays (options "a", "b").
const singleRows = [
    ["", [EMPTY, INVALID]],
    ["   ", [INVALID]],
    [undefined, [INVALID]],
    [null, [INVALID]],
    [[], [EMPTY, INVALID]],
    [0, [INVALID]],
    [5, [INVALID]],
    [true, [INVALID]],
    [false, [INVALID]],
    [{}, [INVALID]],
    [["a"], [INVALID]],
    ["a", []],
    ["b", []],
    ["c", [INVALID]],
    ["A", [INVALID]],
] as const;

const multiRows = [
    ["", [INVALID_MANY]],
    [undefined, [INVALID_MANY]],
    [null, [INVALID_MANY]],
    [[], []],
    [0, [INVALID_MANY]],
    [true, [INVALID_MANY]],
    [{}, [INVALID_MANY]],
    ["a", [INVALID_MANY]],
    [["a"], []],
    [["a", "b"], []],
    [["a", "c"], [INVALID_MANY]],
    [[1], [INVALID_MANY]],
    [[null], [INVALID_MANY]],
    [[["a"]], [INVALID_MANY]],
] as const;

describe("select overlay parity", () => {
    describe.each([
        ["string options", STRING_OPTIONS],
        ["{ value, name } options", OBJECT_OPTIONS],
    ] as const)("%s", (_label, options) => {
        const legacySingle: FieldValidator[] = [validateEmptyString, createSelectValidator(options)];
        const legacyMulti: FieldValidator[] = [createMultiSelectValidator(options)];

        it.each(singleRows)("legacy single %j", (input, expected) => {
            expect(legacySingle.map((f) => f(input)).filter((r) => r.err)).toEqual(expected);
        });
        it.each(singleRows)("zod single %j", (input, expected) => {
            expect(runRuleSchema(selectRule(options), input)).toEqual(expected);
        });
        it.each(["select", "searchableSelect"] as const)("validate() %s overlay", (type) => {
            for (const [input, expected] of singleRows) {
                expect(validate("f", input, {}, { f: { validation: "text", type, options } })).toEqual({
                    err: expected.length > 0,
                    name: "f",
                    result: expected,
                });
            }
        });

        it.each(multiRows)("legacy multi %j", (input, expected) => {
            expect(legacyMulti.map((f) => f(input)).filter((r) => r.err)).toEqual(expected);
        });
        it.each(multiRows)("zod multi %j", (input, expected) => {
            expect(runRuleSchema(multiSelectRule(options), input)).toEqual(expected);
        });
        it("validate() multiSearchableSelect overlay", () => {
            for (const [input, expected] of multiRows) {
                const rule = { validation: "text", type: "multiSearchableSelect", options };
                expect(validate("f", input, {}, { f: rule }).result).toEqual(expected);
            }
        });
    });

    it("the overlay ignores the rule name, even an unknown one", () => {
        const rule = { validation: "nope", type: "select", options: STRING_OPTIONS };
        expect(validate("f", "a", {}, { f: rule }).result).toEqual([]);
        expect(validate("f", "c", {}, { f: rule }).result).toEqual([INVALID]);
    });

    it("boolean options never match (bug reproduced)", () => {
        const rule = { validation: "text", type: "select", options: BOOLEAN_OPTIONS };
        expect(validate("f", true, {}, { f: rule }).result).toEqual([INVALID]);
        expect(validate("f", "true", {}, { f: rule }).result).toEqual([INVALID]);
        expect(runRuleSchema(selectRule(BOOLEAN_OPTIONS), true)).toEqual([INVALID]);
        expect(
            validate("f", [true], {}, { f: { validation: "text", type: "multiSearchableSelect", options: BOOLEAN_OPTIONS } })
                .result,
        ).toEqual([INVALID_MANY]);
    });

    it("string options (DB reference) fall through to the plain rule", () => {
        const rule = { validation: "text", type: "select", options: "contacts" };
        expect(validate("f", "anything", {}, { f: rule }).result).toEqual([]);
        expect(validate("f", "", {}, { f: rule }).result).toEqual([EMPTY]);
    });

    it("empty static options reject every value", () => {
        const rule = { validation: "text", type: "select", options: [] };
        expect(validate("f", "a", {}, { f: rule }).result).toEqual([INVALID]);
    });

    it("does not read validationsPerField", () => {
        const chain = validationsPerField.text;
        validationsPerField.text = [];
        try {
            const rule = { validation: "text", type: "select", options: STRING_OPTIONS };
            expect(validate("f", "c", {}, { f: rule }).result).toEqual([INVALID]);
        } finally {
            validationsPerField.text = chain;
        }
    });
});

describe("injected RuleContext clock (D5)", () => {
    it("vesting reads ctx.now(), not the system clock", () => {
        const ctx: RuleContext = { ...defaultRuleContext, now: () => new Date("2020-01-01T00:00:00Z") };
        const schema = getRuleSchema("vesting", ctx);
        if (!schema) throw new Error('rule "vesting" is not registered');
        expect(runRuleSchema(schema, { value: false })).toEqual([]);
        expect(
            runRuleSchema(schema, { value: true, parts: "1", interval: "1", nextDate: "2025-01-01" }),
        ).toEqual([{ err: true, message: "Please check the vesting date" }]);
    });
});

describe("paymentMethods and unknown names fail closed", () => {
    const MISSING = (name: string) => ({
        err: true,
        name: "f",
        result: [{ err: true, message: `Missing validation rules for type "${name}"` }],
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    afterEach(() => {
        errorSpy.mockClear();
    });

    it("paymentMethods is the null sentinel", () => {
        expect(ruleRegistry.paymentMethods).toBeNull();
        expect(getRuleSchema("paymentMethods")).toBeNull();
    });

    it.each(["", "   ", undefined, null, [], 0, 5, true, false, {}, ["card"], "card"])(
        "paymentMethods rejects %j",
        (input) => {
            expect(validate("f", input, {}, { f: "paymentMethods" })).toEqual(MISSING("paymentMethods"));
            expect(errorSpy).toHaveBeenCalledTimes(1);
        },
    );

    it("paymentMethods also fails in the object rule format", () => {
        expect(validate("f", "x", {}, { f: { validation: "paymentMethods" } })).toEqual(
            MISSING("paymentMethods"),
        );
    });

    it.each(["nope", "constructor", "__proto__", "toString"])("unknown rule %j", (name) => {
        expect(validate("f", "x", {}, { f: name })).toEqual(MISSING(name));
        expect(validate("f", "x", {}, { f: { validation: name } })).toEqual(MISSING(name));
        expect(errorSpy).toHaveBeenCalledTimes(2);
    });

    it("a radio without a validation rule fails closed", () => {
        expect(validate("f", "x", {}, { f: {} })).toEqual(MISSING("undefined"));
    });

    it("an optional empty value still skips the field", () => {
        expect(validate("f", "", {}, { f: { validation: "paymentMethods", required: false } })).toEqual({
            err: false,
            name: "f",
            result: [],
        });
    });
});
