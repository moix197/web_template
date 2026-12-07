/**
 * Evaluation of a hook action's `condition` (`HookCondition`), shared by the
 * hook engine (`runConfigActions`) and the post-commit email hook
 * (`handleEmailHook`) so both gate an action the same way. Pure.
 */
import type { HookCondition } from "./types/config/configHookTypes";
import { getByPathStrict } from "./utils";

/**
 * Empty for a condition: undefined (absent), null (cleared), "" or [].
 * Same rule as the validation package's isValueEmpty.
 */
export function isHookValueEmpty(value: unknown): boolean {
    return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

/**
 * Whether `condition` holds. `condition.path` is read from `values`, then,
 * when absent there, from `fallback` (the user context: `userTenant.role`,
 * ...). `equals` compares with `===` (a stored null matches `equals: null`);
 * `exists: true` requires a non-empty value, `exists: false` an empty one.
 */
export function isHookConditionMet(condition: HookCondition, values: unknown, fallback?: unknown): boolean {
    const fromValues = getByPathStrict(values, condition.path);
    const actualValue = fromValues === undefined ? getByPathStrict(fallback, condition.path) : fromValues;
    if (condition.equals !== undefined) return actualValue === condition.equals;
    if (condition.exists !== undefined) return condition.exists ? !isHookValueEmpty(actualValue) : isHookValueEmpty(actualValue);
    return false;
}
