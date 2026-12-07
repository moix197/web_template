import type { ReactNode } from "react";
import type { FormSetters } from "./types";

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
