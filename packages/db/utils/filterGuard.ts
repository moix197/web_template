import type { Filter } from "./types";

function isPlainObject(value: unknown): value is Filter {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

/**
 * Throws unless `filter` is a plain object with at least one key. An empty or
 * missing filter on an update/delete would match the whole collection (or an
 * arbitrary first document), so write helpers refuse it outright.
 */
export function assertNonEmptyFilter(filter: unknown, label: string): asserts filter is Filter {
    if (!isPlainObject(filter) || Object.keys(filter).length === 0) {
        throw new Error(`${label} requires a non-empty filter`);
    }
}
