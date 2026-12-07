import type { ReactNode } from "react";
import type { DataRecord } from "@moix197/helpers";
import type {
    CreateFormValues,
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
    setters[key](value);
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
 * A section's own `values` as form fields. A related section listed by
 * `ArrayList` carries its rows in `values`; the drawers read a section's own
 * `values` only when its name has no category config, which a related
 * (readable) category always has, so rows do not get here in practice. A
 * list with a stored row (or an unnamed entry) reads as no fields.
 */
export function sectionFormFields(
    values: SectionValues | undefined,
): CreateFormValues | undefined {
    if (values === undefined || typeof values === "function") return values;
    const entries: readonly (ResolvedFieldDef | DataRecord)[] = values;
    return isFieldDefList(entries) ? entries : undefined;
}

function isFieldDefList(
    entries: readonly (ResolvedFieldDef | DataRecord)[],
): entries is readonly ResolvedFieldDef[] {
    return entries.every(isFieldDef);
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
