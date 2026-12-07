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
