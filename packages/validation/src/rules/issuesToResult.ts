import type { RuleSchema, ValidationResponse } from "./ruleSchema";

/** Maps Zod issues to the engine's `result[]` shape, one entry per issue, order kept. */
export function issuesToResult(
    issues: readonly { readonly message: string }[],
): ValidationResponse[] {
    return issues.map((issue) => ({ err: true, message: issue.message }));
}

/** Runs a rule schema on one value; `[]` means the value passed. Exceptions propagate. */
export function runRuleSchema(schema: RuleSchema, value: unknown): ValidationResponse[] {
    const parsed = schema.safeParse(value);
    return parsed.success ? [] : issuesToResult(parsed.error.issues);
}
