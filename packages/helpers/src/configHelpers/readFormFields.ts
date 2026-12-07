/**
 * Trust-boundary readers for config registries passed around as `unknown`
 * (packages that receive the host app's configs opaquely: queue,
 * observability). Pure, runtime-safe in client and server code.
 */
import type { ValidatedFieldDef } from "../types/config/configFieldTypes";

/** Narrows to a non-null object (arrays included) so properties can be read as `unknown`. */
export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/**
 * `configs[category].forms.create.values` when it is an array, else
 * `undefined`. Elements are not inspected: configs are code-defined, and
 * `@moix197/validation` reads each field defensively.
 */
export function readCreateFormFields(
    configs: Readonly<Record<string, unknown>>,
    category: string,
): readonly ValidatedFieldDef[] | undefined {
    const config = configs[category];
    if (!isRecord(config) || !isRecord(config.forms)) return undefined;
    const create = config.forms.create;
    if (!isRecord(create)) return undefined;
    return Array.isArray(create.values) ? create.values : undefined;
}
