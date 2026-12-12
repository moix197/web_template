import type { ValidationRuleName } from "@moix197/helpers";
import { validateEmptyString, validateNumbers } from "../utils/formTyping";
import { chainRule, type RuleSchemaFactory } from "./ruleSchema";

// Number family. Values are never converted (no `z.coerce`): numeric strings stay strings,
// `integer` accepts decimals, and loose typing matches the legacy regex tests on `String(value)`.
const numbersAllowEmpty = chainRule([validateNumbers]);
const nonEmptyNumbers = chainRule([validateEmptyString, validateNumbers]);

export const numberRules = {
    number: () => numbersAllowEmpty,
    price: () => nonEmptyNumbers,
    discount: () => nonEmptyNumbers,
    totalAmount: () => nonEmptyNumbers,
    amount: () => nonEmptyNumbers,
    integer: () => nonEmptyNumbers,
    parts: () => nonEmptyNumbers,
    initialAmount: () => nonEmptyNumbers,
    availableAmount: () => nonEmptyNumbers,
    toBuyAmount: () => nonEmptyNumbers,
    lockedAmount: () => nonEmptyNumbers,
} satisfies Partial<Record<ValidationRuleName, RuleSchemaFactory>>;
