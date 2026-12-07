import { readProperty } from "./propertyAccess";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

/** True only for 24-char hex strings (rejects objects, numbers and 12-byte strings). */
export function isObjectIdString(value: unknown): value is string {
    return typeof value === "string" && OBJECT_ID_PATTERN.test(value);
}

/** String form of an id that may be a string, an ObjectId or a populated doc. */
export function idToString(value: unknown): string | undefined {
    if (value == null) return undefined;
    if (typeof value === "string") return value;
    const nested = readProperty(value, "_id");
    if (nested != null && nested !== value) return idToString(nested);
    const toStringFn = readProperty(value, "toString");
    if (toStringFn == null) return undefined;
    // Same failure as the optional call `value.toString?.()` on a non-function.
    if (typeof toStringFn !== "function") {
        throw new TypeError("value.toString is not a function");
    }
    const str: unknown = toStringFn.call(value);
    return typeof str === "string" ? str : undefined;
}
