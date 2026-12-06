const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

/** True only for 24-char hex strings (rejects objects, numbers and 12-byte strings). */
export function isObjectIdString(value: unknown): value is string {
    return typeof value === "string" && OBJECT_ID_PATTERN.test(value);
}

/** String form of an id that may be a string, an ObjectId or a populated doc. */
export function idToString(value: unknown): string | undefined {
    if (value == null) return undefined;
    if (typeof value === "string") return value;
    const nested = (value as any)._id;
    if (nested != null && nested !== value) return idToString(nested);
    const str = (value as any).toString?.();
    return typeof str === "string" ? str : undefined;
}
