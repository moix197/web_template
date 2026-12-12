import { describe, it, expect } from "vitest";
import { VALIDATION_RULE_NAMES, type ValidationRuleName } from "@moix197/helpers";
import { ruleRegistry } from "../rules/registry";
import type { ParityTables } from "./parity/parityHarness";
import { textRuleTables } from "./parity/textRules.table";

/** Rule names still on the legacy chain. Shrinks every rule phase; `[]` after Phase 5. */
const NOT_YET_PORTED: readonly ValidationRuleName[] = [
    "name",
    "totalAmount",
    "amount",
    "integer",
    "richText",
    "parts",
    "number",
    "letters",
    "lettersAllowEmptyString",
    "relativeURL",
    "email",
    "date",
    "launch",
    "end",
    "paymentMethods",
    "boolean",
    "redeem",
    "price",
    "discount",
    "target",
    "vesting",
    "initialAmount",
    "objectId",
    "availableAmount",
    "toBuyAmount",
    "lockedAmount",
    "status",
    "object",
    "apiCredential",
    "fileObject",
    "mentionsArray",
];

/** Every parity table file registers its tables here. */
const parityTables: ParityTables = { ...textRuleTables };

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

    it("every registered rule has a non-empty parity table", () => {
        const missing = registered.filter(
            (name) => !Object.entries(parityTables).some(([rule, rows]) => rule === name && rows.length > 0),
        );
        expect(missing).toEqual([]);
    });
});
