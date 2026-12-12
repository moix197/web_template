import * as z from "zod/mini";
import type { FieldValidationRule } from "../utils/formSubmission";
import { runRuleSchema } from "./issuesToResult";
import { getRuleSchema } from "./registry";
import type { RuleContext } from "./ruleContext";
import type { RuleSchema, ValidationResponse } from "./ruleSchema";
import { multiSelectRule, selectRule } from "./selectRules";
import { objectRule } from "./structuredRules";

/*
 * The one place that turns a field's rule into a schema. Both `validate()`
 * (client and engine) and the generated category schemas use it. Internal:
 * not re-exported from the barrel.
 */

const SINGLE_SELECT_TYPES = new Set(["select", "searchableSelect"]);
const MULTI_SELECT_TYPES = new Set(["multiSearchableSelect"]);

/**
 * "Empty" for optional fields: `undefined` (absent), `null` (cleared),
 * `""` (empty input) and `[]` (empty multi-select).
 */
export function isValueEmpty(value: unknown): boolean {
    return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

/** Unknown rule name, or one registered as `null` (`paymentMethods`): fail closed and log. */
function missingRule(validationType: string | undefined): RuleSchema {
    return z.unknown().check((payload) => {
        console.error(`SECURITY WARNING: No validation functions found for validation type: ${validationType}`);
        // Never pass an unvalidated field: that would mean "passed" without a check.
        payload.issues.push({
            code: "custom",
            message: `Missing validation rules for type "${validationType}"`,
            input: payload.value,
        });
    });
}

/** Select overlay: replaces the rule chain; string option sources (DB references) skip it. */
function selectOverlay(field: FieldValidationRule): RuleSchema | undefined {
    const { options } = field;
    if (!Array.isArray(options)) return undefined;
    const type = field.type ?? "";
    if (SINGLE_SELECT_TYPES.has(type)) return selectRule(options);
    if (MULTI_SELECT_TYPES.has(type)) return multiSelectRule(options);
    return undefined;
}

/** The field's rule: `object` with per-field limits, then the select overlay, then the registry. */
function ruleFor(field: FieldValidationRule, ctx: RuleContext): RuleSchema {
    if (field.validation === "object") {
        return objectRule({ maxDepth: field.maxDepth, allowArrays: field.allowArrays });
    }
    return selectOverlay(field) ?? getRuleSchema(String(field.validation), ctx) ?? missingRule(field.validation);
}

type IssuePayload = z.core.ParsePayload<unknown>;

/** Pushes engine results onto a parse as custom issues (at `path`, relative to the value). */
export function pushResults(
    payload: IssuePayload,
    results: readonly ValidationResponse[],
    path: readonly string[] = [],
): void {
    for (const result of results) {
        payload.issues.push({ code: "custom", message: result.message ?? "", input: payload.value, path: [...path] });
    }
}

/** One field's schema: its rule, skipped for empty values when `required: false` (engine semantics). */
export function fieldRuleSchema(field: FieldValidationRule, ctx: RuleContext): RuleSchema {
    const rule = ruleFor(field, ctx);
    if (field.required !== false) return rule;
    return z.unknown().check((payload) => {
        if (!isValueEmpty(payload.value)) pushResults(payload, runRuleSchema(rule, payload.value));
    });
}
