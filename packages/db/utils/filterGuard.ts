import type { Filter } from "./types";

function isPlainObject(value: unknown): value is Filter {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

/**
 * Whether one logical-operator array leaves the query unconstrained. Mongoose 8
 * casts `{ $or: [] }` / `{ $and: [] }` to `{}`, a single match-all branch makes
 * a whole `$or` match-all, and `$and` / `$nor` of only empty branches add no
 * constraint. Malformed (non-array) values count as unconstrained.
 */
function isUnconstrainedLogical(operator: string, branches: unknown): boolean {
    if (!Array.isArray(branches) || branches.length === 0) return true;
    if (operator === "$or") return branches.some(isUnconstrainedFilter);
    return branches.every(isUnconstrainedFilter);
}

const LOGICAL_OPERATORS: ReadonlySet<string> = new Set(["$or", "$and", "$nor"]);

/**
 * True when `filter` would match the whole collection: not a plain object, no
 * keys, every key `undefined` (dropped on serialization), or only logical
 * operators that are themselves unconstrained (recursive). `{ tenantId }` alone
 * is a constraint and passes.
 */
export function isUnconstrainedFilter(filter: unknown): boolean {
    if (!isPlainObject(filter)) return true;
    const defined = Object.entries(filter).filter(([, value]) => value !== undefined);
    return defined.every(
        ([key, value]) => LOGICAL_OPERATORS.has(key) && isUnconstrainedLogical(key, value),
    );
}

/**
 * Throws unless `filter` constrains the query (see isUnconstrainedFilter). An
 * empty, missing or effectively match-all filter on an update/delete would hit
 * the whole collection (or an arbitrary first document), so write helpers
 * refuse it outright.
 */
export function assertNonEmptyFilter(filter: unknown, label: string): asserts filter is Filter {
    if (isUnconstrainedFilter(filter)) {
        throw new Error(`${label} requires a non-empty filter`);
    }
}
