import type { ValidationRuleName } from "@moix197/helpers";
import type { RuleSchema, RuleSchemaFactory } from "./ruleSchema";
import { dateRules } from "./dateRules";
import { identifierRules } from "./identifierRules";
import { legacyRules } from "./legacyRules";
import { numberRules } from "./numberRules";
import { defaultRuleContext, type RuleContext } from "./ruleContext";
import { structuredRules } from "./structuredRules";
import { textRules } from "./textRules";

/**
 * Rule name → Zod schema factory. A name absent here still runs its legacy
 * chain in `validate()` (D3); `null` fails closed as "missing rules".
 */
export const ruleRegistry: Partial<Record<ValidationRuleName, RuleSchemaFactory | null>> = {
    ...textRules,
    ...identifierRules,
    ...numberRules,
    ...dateRules,
    ...structuredRules,
    ...legacyRules,
} satisfies Record<ValidationRuleName, RuleSchemaFactory | null>;

function isRegisteredRuleName(name: string): name is ValidationRuleName {
    return Object.prototype.hasOwnProperty.call(ruleRegistry, name);
}

/** `undefined`: unknown name (fail closed). `null`: registered as always failing (fail closed). */
export function getRuleSchema(
    name: string,
    ctx: RuleContext = defaultRuleContext,
): RuleSchema | null | undefined {
    if (!isRegisteredRuleName(name)) return undefined;
    const factory = ruleRegistry[name];
    return factory ? factory(ctx) : factory;
}
