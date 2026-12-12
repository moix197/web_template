import { describe, it, expect } from "vitest";
import { VALIDATION_RULE_NAMES, type ValidationRuleName } from "@moix197/helpers";
import { ruleRegistry } from "../rules/registry";
import type { ParityTables } from "./parity/parityHarness";
import { identifierRuleTables } from "./parity/identifierRules.table";
import { numberDateRuleTables } from "./parity/numberDateRules.table";
import { legacyRuleTables } from "./parity/selectLegacyRules.table";
import { structuredRuleTables } from "./parity/structuredRules.table";
import { textRuleTables } from "./parity/textRules.table";

/** Rule names still on the legacy chain. `[]` since Phase 5: the legacy fallback is gone. */
const NOT_YET_PORTED: readonly ValidationRuleName[] = [];

/** Registered as `null` (always fail closed as "missing rules"): no schema, so no parity table. */
const FAIL_CLOSED_SENTINELS: readonly ValidationRuleName[] = ["paymentMethods"];

/** Every parity table file registers its tables here. */
const parityTables: ParityTables = {
    ...textRuleTables,
    ...identifierRuleTables,
    ...numberDateRuleTables,
    ...structuredRuleTables,
    ...legacyRuleTables,
};

const registered = Object.keys(ruleRegistry).sort();

describe("rule registry completeness", () => {
    it("registry ∪ NOT_YET_PORTED equals VALIDATION_RULE_NAMES", () => {
        expect([...registered, ...NOT_YET_PORTED].sort()).toEqual(
            [...VALIDATION_RULE_NAMES].sort(),
        );
    });

    it("registry and NOT_YET_PORTED are disjoint", () => {
        expect(registered.filter((name) => NOT_YET_PORTED.some((n) => n === name))).toEqual([]);
    });

    it("only paymentMethods is a null sentinel", () => {
        const nulls = registered.filter((name) => ruleRegistry[name as ValidationRuleName] === null);
        expect(nulls).toEqual([...FAIL_CLOSED_SENTINELS]);
    });

    it("every registered rule has a non-empty parity table", () => {
        const missing = registered.filter(
            (name) =>
            !FAIL_CLOSED_SENTINELS.some((n) => n === name) &&
            !Object.entries(parityTables).some(([rule, rows]) => rule === name && rows.length > 0),
        );
        expect(missing).toEqual([]);
    });
});
