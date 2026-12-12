import type { ValidatedFieldOption } from "@moix197/helpers";
import {
    createMultiSelectValidator,
    createSelectValidator,
    validateEmptyString,
} from "../utils/formTyping";
import { chainRule, type RuleSchema } from "./ruleSchema";

/** Single select overlay: non-empty, then a whitelist check (`string` values only: boolean options never match). */
export function selectRule(options: readonly ValidatedFieldOption[]): RuleSchema {
    return chainRule([validateEmptyString, createSelectValidator(options)]);
}

/** Multi select overlay: an array whose every element is a whitelisted string. */
export function multiSelectRule(options: readonly ValidatedFieldOption[]): RuleSchema {
    return chainRule([createMultiSelectValidator(options)]);
}
