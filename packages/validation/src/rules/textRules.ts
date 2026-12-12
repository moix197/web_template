import type { ValidationRuleName } from "@moix197/helpers";
import { validateAmpleText, validateEmptyString } from "../utils/formTyping";
import { chainRule, type RuleSchemaFactory } from "./ruleSchema";

// Text-family rules. Built once; the same chains as `validationsPerField`.
const nonEmptySafeText = chainRule([validateEmptyString, validateAmpleText]);
const safeTextAllowEmpty = chainRule([validateAmpleText]);
const nonEmpty = chainRule([validateEmptyString]);

export const textRules = {
    text: () => nonEmptySafeText,
    logo: () => nonEmptySafeText,
    accountName: () => nonEmptySafeText,
    title: () => nonEmptySafeText,
    textAllowEmptyString: () => safeTextAllowEmpty,
    content: () => nonEmpty,
    tiers: () => nonEmpty,
    vault: () => nonEmpty,
    type: () => nonEmpty,
    teamId: () => nonEmpty,
    vaultId: () => nonEmpty,
} satisfies Partial<Record<ValidationRuleName, RuleSchemaFactory>>;
