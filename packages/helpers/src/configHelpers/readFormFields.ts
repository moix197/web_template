/**
 * Trust-boundary readers for config registries passed around as `unknown`
 * (packages that receive the host app's configs opaquely: queue,
 * observability). Pure, runtime-safe in client and server code.
 */
import type { CategoryFormsDef } from "../types/config/categoryConfigTypes";
import type { FieldDef, ValidatedFieldDef } from "../types/config/configFieldTypes";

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

type CreateFormEntry = NonNullable<CategoryFormsDef["create"]>;

function isEmptyCreateFormQuirk(create: CreateFormEntry): create is readonly [] {
    return Array.isArray(create);
}

/**
 * A typed config's create-form fields (`forms.create.values`); `undefined`
 * without a create form or on the `forms.create: []` quirk (invoices), whose
 * `.values` would be `Array.prototype.values`.
 */
export function createFormValues(create: CategoryFormsDef["create"]): readonly FieldDef[] | undefined {
    if (create === undefined || isEmptyCreateFormQuirk(create)) return undefined;
    return create.values;
}
