import { it, expect } from "vitest";
import type { ValidationRuleName } from "@moix197/helpers";
import { validate, validationsPerField } from "../../utils/formSubmission";
import { getRuleSchema } from "../../rules/registry";
import { runRuleSchema } from "../../rules/issuesToResult";
import type { ValidationResponse } from "../../rules/ruleSchema";

/** One literal expectation: either the exact `result[]`, or a `TypeError` thrown by the check. */
export type ParityRow = { readonly label: string; readonly input: unknown } & (
    | { readonly expected: readonly ValidationResponse[] }
    | { readonly throws: TypeErrorConstructor }
);

export type ParityTable = readonly ParityRow[];

export type ParityTables = Readonly<Partial<Record<ValidationRuleName, ParityTable>>>;

const FIELD = "field";

/** The engine's legacy loop for a required field: every step runs, failing responses are kept. */
function runLegacyChain(rule: ValidationRuleName, value: unknown): ValidationResponse[] {
    const results: ValidationResponse[] = [];
    for (const step of validationsPerField[rule]!) {
        const response = step(value, {});
        if (response?.err) results.push(response);
    }
    return results;
}

function runThroughEngine(rule: ValidationRuleName, value: unknown) {
    return validate(FIELD, value, {}, { [FIELD]: { validation: rule } });
}

function requireRuleSchema(rule: ValidationRuleName) {
    const schema = getRuleSchema(rule);
    if (!schema) throw new Error(`rule "${rule}" is not registered`);
    return schema;
}

/** Asserts the legacy chain against the literal table (the oracle column). */
export function expectLegacy(rule: ValidationRuleName, rows: ParityTable): void {
    for (const row of rows) {
        it(`legacy ${rule}: ${row.label}`, () => {
            if ("throws" in row) {
                expect(() => runLegacyChain(rule, row.input)).toThrow(row.throws);
                return;
            }
            expect(runLegacyChain(rule, row.input)).toEqual(row.expected);
        });
    }
}

/** Asserts the Zod schema, and `validate()` dispatching to it, against the same literal table. */
export function expectZod(rule: ValidationRuleName, rows: ParityTable): void {
    for (const row of rows) {
        it(`zod ${rule}: ${row.label}`, () => {
            const schema = requireRuleSchema(rule);
            if ("throws" in row) {
                expect(() => runRuleSchema(schema, row.input)).toThrow(row.throws);
                expect(() => runThroughEngine(rule, row.input)).toThrow(row.throws);
                return;
            }
            expect(runRuleSchema(schema, row.input)).toEqual(row.expected);
            expect(runThroughEngine(rule, row.input)).toEqual({
                err: row.expected.length > 0,
                name: FIELD,
                result: row.expected,
            });
        });
    }

    it(`zod ${rule}: validate() dispatches to the registry, not the legacy chain`, () => {
        const legacyChain = validationsPerField[rule]!;
        validationsPerField[rule] = [];
        try {
            for (const row of rows) {
                if ("throws" in row) continue;
                expect(runThroughEngine(rule, row.input).result).toEqual(row.expected);
            }
        } finally {
            validationsPerField[rule] = legacyChain;
        }
    });
}
