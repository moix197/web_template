/**
 * Reads on untyped JSON / thrown values with the exact semantics of a direct
 * property access (mirrors @moix197/helpers propertyAccess; this package
 * builds from src/ only, so it can't import it).
 */

/** `value?.[key]`: undefined for null/undefined, primitives box. */
export function readOptionalField(value: unknown, key: string): unknown {
    if (value == null) return undefined;
    const boxed: object = Object(value);
    return Reflect.get(boxed, key);
}

/** `value[key]`, throwing the direct read's TypeError on null/undefined. */
export function readField(value: unknown, key: string): unknown {
    if (value == null) {
        throw new TypeError(`Cannot read properties of ${value} (reading '${key}')`);
    }
    return readOptionalField(value, key);
}
