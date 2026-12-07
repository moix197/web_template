import { isValidElement, type ReactNode } from "react";

/**
 * True for values React can render as a child: primitives, null/undefined,
 * elements and (nested) arrays of those. Plain objects, Dates and other
 * non-renderable values fail (React would throw on them).
 */
export function isReactNodeValue(value: unknown): value is ReactNode {
    if (value == null) return true;
    switch (typeof value) {
        case "string":
        case "number":
        case "bigint":
        case "boolean":
            return true;
        case "object":
            if (Array.isArray(value)) return value.every(isReactNodeValue);
            return isValidElement(value);
        default:
            return false;
    }
}

/**
 * An untyped path value (`getNestedValue`, `getByPath`) as a React child:
 * renderable values pass through unchanged, anything else renders nothing
 * (instead of React's "Objects are not valid as a React child" crash).
 */
export function toRenderableNode(value: unknown): ReactNode {
    return isReactNodeValue(value) ? value : null;
}

/**
 * `new Date(value)` for an untyped path value, with the constructor's own
 * coercion: strings, numbers and Dates pass through, booleans and
 * null/undefined become numbers, other values are stringified (as
 * `ToPrimitive` does for plain objects and arrays).
 */
export function toDateValue(value: unknown): Date {
    if (typeof value === "string" || typeof value === "number" || value instanceof Date) {
        return new Date(value);
    }
    if (value == null || typeof value === "boolean") return new Date(Number(value));
    return new Date(String(value));
}
