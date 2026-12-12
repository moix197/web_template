import type { ValidationRuleName } from "@moix197/helpers";
import {
    validateBoolean,
    validateDate,
    validateDateIsCompleted,
    validateEmptyString,
} from "../utils/formTyping";
import type { RuleContext } from "./ruleContext";
import { chainRule, type FieldValidator, type RuleSchemaFactory } from "./ruleSchema";

// Same message as the legacy `validateDateIsAfterToday` in formSubmission.ts.
const DATE_IN_PAST_MESSAGE = "the date cannot be set prior to today, please update and try again";

/**
 * `checkDateIsAfterToday` with an injectable clock: `new Date(value) > now`.
 * The legacy leaf is typed `string` but receives any payload value (`new Date(null)`,
 * `new Date(5)`, ... are all reproduced), hence the one assertion.
 */
export function isAfterNow(ctx: RuleContext): FieldValidator {
    return (value) => {
        const isFuture = new Date(value as string | number | Date) > ctx.now();
        return isFuture ? { err: false } : { err: true, message: DATE_IN_PAST_MESSAGE };
    };
}

const booleanRule = chainRule([validateBoolean]);
const dateRule = chainRule([validateDate]);

export const dateRules = {
    boolean: () => booleanRule,
    date: () => dateRule,
    end: (ctx) => chainRule([validateEmptyString, validateDate, isAfterNow(ctx)]),
    // Literal port: `validateDateIsCompleted` wants length 8 while `validateDate` wants a
    // length-10 ISO string, so a value never passes; it throws on null/undefined.
    launch: (ctx) =>
        chainRule([validateEmptyString, validateDateIsCompleted, validateDate, isAfterNow(ctx)]),
} satisfies Partial<Record<ValidationRuleName, RuleSchemaFactory>>;
