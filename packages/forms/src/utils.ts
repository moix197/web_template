import type { ReactNode } from "react";
import type { DataRecord } from "@moix197/helpers";
import type {
    CreateFormValues,
    FormSetter,
    FormSetters,
    ResolvedFieldDef,
    SectionValues,
} from "./types";

/**
 * Calls the setter registered for `key`. Like the direct `setters[key](value)`
 * it replaces, a missing setter map or entry throws a TypeError.
 */
export function callFormSetter(
    setters: FormSetters | undefined,
    key: string,
    value: unknown,
): void {
    if (!setters) {
        throw new TypeError(`Cannot read properties of ${setters} (reading '${key}')`);
    }
    const setter = setters[key];
    if (!setter) {
        throw new TypeError(`setters[${key}] is not a function`);
    }
    setter(value);
}

/**
 * The setter registered for `key`, to hand to an input as its `setValue`. A
 * missing entry yields a function that throws when called, as calling the
 * `undefined` entry did.
 */
export function getFormSetter(setters: FormSetters, key: string): FormSetter {
    return (
        setters[key] ??
        (() => {
            throw new TypeError("setValue is not a function");
        })
    );
}

/** A Date, or the Date a string / number timestamp denotes; anything else is not a date. */
export function toDate(value: unknown): Date | null {
    if (value instanceof Date) return value;
    if (typeof value === "string" || typeof value === "number") return new Date(value);
    return null;
}

/** `value.toISOString()` for a Date; like the direct call, anything else throws a TypeError. */
export function toIsoString(value: unknown): string {
    if (value instanceof Date) return value.toISOString();
    throw new TypeError("value.toISOString is not a function");
}

/** Text and numbers render as themselves; anything else renders nothing. */
export function toDisplayText(value: unknown): ReactNode {
    return typeof value === "string" || typeof value === "number" ? value : null;
}

/** `container.includes(needle)` for the string / array values option rows hold; other values contain nothing. */
export function valueIncludes(
    container: unknown,
    needle: string,
): boolean | undefined {
    if (typeof container === "string") return container.includes(needle);
    if (Array.isArray(container)) return container.includes(needle);
    return undefined;
}

/** A field definition: a string `name` and no `_id` (stored rows always have one). */
function isFieldDef(entry: ResolvedFieldDef | DataRecord): entry is ResolvedFieldDef {
    return typeof entry.name === "string" && !("_id" in entry);
}

/**
 * A section's own `values` as form fields. Entries that are not field
 * definitions (a stored row, or an unnamed entry) are dropped; when none
 * is left from a non-empty list, there are no fields.
 */
export function sectionFormFields(
    values: SectionValues | undefined,
): CreateFormValues | undefined {
    if (values === undefined || typeof values === "function") return values;
    const entries: readonly (ResolvedFieldDef | DataRecord)[] = values;
    const fields = entries.filter(isFieldDef);
    return fields.length === 0 && entries.length > 0 ? undefined : fields;
}

/**
 * `forms.create.values` as a field list for a form that lists its fields. A
 * `create: []` config (legacy quirk) yields the array's `values` method, and
 * listing it threw a TypeError; this throws the same one up front.
 */
export function requireCreateFields(
    values: CreateFormValues | undefined,
): readonly ResolvedFieldDef[] | undefined {
    if (typeof values === "function") {
        throw new TypeError("formFields.map is not a function");
    }
    return values;
}
