import * as z from "zod/mini";
import type { RuleContext } from "./ruleContext";

/** One step's outcome, and one entry of `FieldValidationError.result`. */
export interface ValidationResponse {
    err: boolean;
    message?: string;
}

/**
 * A field validator. Declared with method syntax so each concrete validator
 * (which narrows its own input, e.g. `(value: string)`) stays assignable:
 * the payload value is only known at runtime, so the table cannot require
 * every validator to accept `unknown`.
 */
export type FieldValidator = {
    bivarianceHack(value: unknown, ...context: unknown[]): ValidationResponse;
}["bivarianceHack"];

/** A rule's Zod schema: accepts anything, reports failures as custom issues. */
export type RuleSchema = z.ZodMiniType<unknown, unknown>;

/** Registry entry. `null` (used from Phase 5) marks a rule that always fails as "missing rules". */
export type RuleSchemaFactory = (ctx: RuleContext) => RuleSchema;

/**
 * Builds a rule from the legacy leaf validators it replaces. Every step runs,
 * and each failing step pushes one issue with its exact message, in chain
 * order (parity with `validationsPerField`, D1). A step that throws rethrows.
 */
export function chainRule(steps: readonly FieldValidator[]): RuleSchema {
    return z.unknown().check((payload) => {
        for (const step of steps) {
            const response = step(payload.value);
            if (response.err) {
                payload.issues.push({
                    code: "custom",
                    message: response.message ?? "",
                    input: payload.value,
                });
            }
        }
    });
}
