/**
 * Dependency-free property access for config-driven field names (safe to
 * import from client and server code).
 */

/**
 * Property bag view of an object, so config-driven field names can be read
 * and written with bracket access (same runtime semantics).
 */
export function asIndexable(value: object): Record<string, unknown> {
    return value as Record<string, unknown>;
}

/** `value[key]` for any non-null value (primitives box, as bracket access does). */
export function readProperty(value: unknown, key: string): unknown {
    if (value == null) return undefined;
    const boxed: object = Object(value);
    return asIndexable(boxed)[key];
}

/**
 * `value[key]` with the direct read's TypeError on null/undefined (for call
 * sites that must keep throwing on a missing object).
 */
export function readPropertyStrict(value: unknown, key: string): unknown {
    if (value == null) {
        throw new TypeError(`Cannot read properties of ${value} (reading '${key}')`);
    }
    return readProperty(value, key);
}

/**
 * `value.toString()` for an untyped value, with the same TypeError the
 * direct call throws on null/undefined or a non-function `toString`.
 */
export function callToString(value: unknown): string {
    if (value == null) {
        throw new TypeError(`Cannot read properties of ${value} (reading 'toString')`);
    }
    const toStringFn = readProperty(value, "toString");
    if (typeof toStringFn !== "function") {
        throw new TypeError("value.toString is not a function");
    }
    return String(toStringFn.call(value));
}
