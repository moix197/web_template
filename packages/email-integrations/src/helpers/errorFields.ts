/**
 * Reads `value[key]` from an untrusted value (a caught error or one of its
 * nested fields). Same result as `value?.[key]` for objects; undefined otherwise.
 */
export function getErrorField(value: unknown, key: string): unknown {
    if (typeof value !== "object" || value === null) return undefined;
    return Reflect.get(value, key);
}

/** MongoDB duplicate-key error (E11000). */
export function isDuplicateKeyError(err: unknown): boolean {
    return getErrorField(err, "code") === 11000;
}
