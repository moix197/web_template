import { afterAll, beforeAll, describe, it, expect, vi } from "vitest";
import { validate } from "../../utils/formSubmission";
import { getRuleSchema } from "../../rules/registry";
import { runRuleSchema } from "../../rules/issuesToResult";
import { defaultRuleContext, type RuleContext } from "../../rules/ruleContext";
import { expectLegacy, expectZod } from "./parityHarness";
import { NOW, NUMBER_DATE_RULES, numberDateRuleTables } from "./numberDateRules.table";

// Both columns run under the same fake clock: legacy reads `new Date()`, the Zod path reads
// `defaultRuleContext.now()`.
beforeAll(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
});
afterAll(() => {
    vi.useRealTimers();
});

describe.each(NUMBER_DATE_RULES)("number/boolean/date parity: %s", (rule) => {
    expectLegacy(rule, numberDateRuleTables[rule]);
    expectZod(rule, numberDateRuleTables[rule]);
});

describe("injected RuleContext clock (D5)", () => {
    const fixedClock = (iso: string): RuleContext => ({
        ...defaultRuleContext,
        now: () => new Date(iso),
    });

    it.each(["end", "launch"] as const)("%s ignores the system clock when `now` is injected", (rule) => {
        // System clock is 2026-01-01; the injected clock is 2024, so 2025-12-31 is in the future.
        const schema = getRuleSchema(rule, fixedClock("2024-01-01T00:00:00Z"));
        if (!schema) throw new Error(`rule "${rule}" is not registered`);
        const messages = runRuleSchema(schema, "2025-12-31").map((r) => r.message);
        expect(messages).not.toContain(
            "the date cannot be set prior to today, please update and try again",
        );
    });

    it("end with now = 2026-01-01 rejects 2025-12-31", () => {
        const schema = getRuleSchema("end", fixedClock("2026-01-01T00:00:00Z"));
        if (!schema) throw new Error('rule "end" is not registered');
        expect(runRuleSchema(schema, "2025-12-31")).toEqual([
            {
                err: true,
                message: "the date cannot be set prior to today, please update and try again",
            },
        ]);
    });

    it("reads the clock at call time, not at module load", () => {
        vi.setSystemTime(new Date("2024-01-01T00:00:00Z"));
        try {
            expect(validate("f", "2025-12-31", {}, { f: { validation: "end", required: true } }).result).toEqual([]);
        } finally {
            vi.setSystemTime(NOW);
        }
    });
});

describe("number/boolean/date invariant (live validate() path)", () => {
    it.each([
        ["number", "", []],
        ["price", "", [{ err: true, message: "value is empty" }]],
        ["number", "-1", [{ err: true, message: "only numbers and decimal point are allowed" }]],
        [
            "end",
            "2025-12-31",
            [
                {
                    err: true,
                    message: "the date cannot be set prior to today, please update and try again",
                },
            ],
        ],
    ] as const)("%s %j", (rule, input, expected) => {
        expect(validate("f", input, {}, { f: { validation: rule, required: true } }).result).toEqual(expected);
    });

    it("launch throws TypeError on undefined", () => {
        expect(() => validate("f", undefined, {}, { f: { validation: "launch", required: true } })).toThrow(TypeError);
    });
});
