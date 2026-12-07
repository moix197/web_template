/**
 * List operations on values read from untyped records (server rows, config
 * driven fields). Each behaves like the native operation it replaces on a
 * non-list input: it throws the same kind of `TypeError` instead of
 * silently normalizing the value.
 */

function isIterable(value: unknown): value is Iterable<unknown> {
    if (typeof value === "string") return true;
    return (
        typeof value === "object" &&
        value !== null &&
        Symbol.iterator in value &&
        typeof value[Symbol.iterator] === "function"
    );
}

/** `[...value]`: throws `TypeError` when `value` is not iterable. */
export function spreadIterable(value: unknown): unknown[] {
    if (!isIterable(value)) {
        throw new TypeError(`${String(value)} is not iterable`);
    }
    return Array.from(value);
}

/** `value.filter(predicate)`: throws `TypeError` when `value` is not an array. */
export function filterList(
    value: unknown,
    predicate: (entry: unknown, index: number) => boolean,
): unknown[] {
    if (!Array.isArray(value)) {
        throw new TypeError(`${String(value)}.filter is not a function`);
    }
    const list: readonly unknown[] = value;
    return list.filter(predicate);
}
