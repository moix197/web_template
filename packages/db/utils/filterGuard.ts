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

/** Top-level keys that never restrict which documents match (`$comment` only annotates). */
const NON_CONSTRAINING_KEYS: ReadonlySet<string> = new Set(["$comment"]);

/**
 * `$expr` with a literal that is always truthy, so it matches every document.
 * Aggregation truthiness: only `false`, `0`, `null` and missing are falsy, so
 * `true`, a non-zero number, an array and any string that is not a `$field`
 * path (including `""` and `$$` variables such as `$$ROOT`) all match-all.
 */
function isAlwaysTrueExpr(key: string, value: unknown): boolean {
    if (key !== "$expr") return false;
    if (value === true || Array.isArray(value)) return true;
    if (typeof value === "number") return value !== 0;
    return typeof value === "string" && !/^\$[^$]/.test(value);
}

/**
 * True when `filter` would (or may) match the whole collection: not a plain
 * object, no keys, every key `undefined` (dropped on serialization),
 * `$comment` or an always-truthy `$expr` literal, only logical operators that
 * are themselves unconstrained (recursive), or any `$where` (server-side JS,
 * can return true for every document). `{ tenantId }` alone is a constraint
 * and passes. Every write helper refuses a filter this returns true for.
 */
export function isUnconstrainedFilter(filter: unknown): boolean {
    if (!isPlainObject(filter)) return true;
    if (containsWhere(filter)) return true;
    const defined = Object.entries(filter).filter(
        ([key, value]) => value !== undefined && !NON_CONSTRAINING_KEYS.has(key) && !isAlwaysTrueExpr(key, value),
    );
    return defined.every(
        ([key, value]) => LOGICAL_OPERATORS.has(key) && isUnconstrainedLogical(key, value),
    );
}

/** Whether `filter` uses `$where` (server-side JS), at the top level or inside $or / $and / $nor. */
function containsWhere(filter: unknown): boolean {
    if (!isPlainObject(filter)) return false;
    return Object.entries(filter).some(
        ([key, value]) =>
            key === "$where" ||
            (LOGICAL_OPERATORS.has(key) && Array.isArray(value) && value.some(containsWhere)),
    );
}

/**
 * Throws unless `filter` constrains the query (see isUnconstrainedFilter). An
 * empty, missing or effectively match-all filter on an update/delete would hit
 * the whole collection (or an arbitrary first document), so write helpers
 * refuse it outright. `$where` is refused too: no caller uses it, and a
 * `$where` that always returns true is a match-all.
 */
export function assertNonEmptyFilter(filter: unknown, label: string): asserts filter is Filter {
    if (containsWhere(filter)) {
        throw new Error(`${label} does not accept $where filters`);
    }
    if (isUnconstrainedFilter(filter)) {
        throw new Error(`${label} requires a non-empty filter`);
    }
}
