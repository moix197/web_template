/**
 * Reads on values whose shape the engine does not own (ids from DB rows,
 * models from the injected registry), with the same results and failures as
 * the direct property access / call they replace.
 */
// Deep import: route tests mock the "@moix197/helpers" barrel.
import { callToString, readProperty } from "@moix197/helpers/src/propertyAccess";

/**
 * `value?.toString?.()`: undefined for a nullish value or a missing
 * `toString`; the optional call's TypeError for a non-function `toString`.
 */
export function callOptionalToString(value: unknown): string | undefined {
    if (value == null) return undefined;
    const toStringFn = readProperty(value, "toString");
    if (toStringFn == null) return undefined;
    if (typeof toStringFn !== "function") {
        throw new TypeError("value.toString is not a function");
    }
    return String(toStringFn.call(value));
}

/** `value?.toString()`: undefined for a nullish value, else the direct call. */
export function callToStringIfPresent(value: unknown): string | undefined {
    return value == null ? undefined : callToString(value);
}

/**
 * Asserts that `model[method]` is callable, throwing the TypeError the direct
 * call `label.method(...)` raises otherwise. The model's return types are
 * the caller's declared slice (a trust boundary, like mongoose's `lean<T>()`).
 */
export function assertModelMethod<TModel extends object>(
    model: unknown,
    method: keyof TModel & string,
    label: string,
): asserts model is TModel {
    if (model == null) {
        throw new TypeError(`Cannot read properties of ${model} (reading '${method}')`);
    }
    if (typeof readProperty(model, method) !== "function") {
        throw new TypeError(`${label}.${method} is not a function`);
    }
}

/**
 * `userTenant.tenantId.industry` of a membership whose `tenantId` is the
 * populated tenant (else undefined: a raw id has no `industry`).
 */
export function readMembershipIndustry(userTenant: { tenantId?: unknown } | null | undefined): string | undefined {
    const industry = readProperty(userTenant?.tenantId, "industry");
    return typeof industry === "string" ? industry : undefined;
}
