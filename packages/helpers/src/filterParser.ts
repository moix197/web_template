/**
 * Parses filter parameters from URL and extracts sorting configuration
 * Used by API routes to build MongoDB query and sort objects
 */
import { buildDateWindowFilter } from "./buildDateWindowFilter";
import { readProperty } from "./propertyAccess";
import type { MongoFilter } from "./types/dataTypes";

export interface ParsedFiltersAndSort {
    filterQuery: MongoFilter;
    sortObject: Record<string, 1 | -1>;
    /**
     * Page size extracted from the reserved `_limit` token.
     * `undefined` when the token is absent, `NaN`, `<= 0`, or otherwise invalid.
     * Stripped from `filterQuery` so it never reaches Mongo as a raw field.
     */
    limit?: number;
    /**
     * Page offset extracted from the reserved `_offset` token.
     * `undefined` when the token is absent, `NaN`, negative, or otherwise invalid.
     * `0` is valid and means "first page" — preserved verbatim so callers know
     * the page position even though the DB layer treats it as a no-op.
     * Stripped from `filterQuery` so it never reaches Mongo as a raw field.
     */
    skip?: number;
}

/**
 * Optional category opt-in for the `_dateFilter` reserved token.
 *
 * When provided AND the incoming filters carry `_dateFilter=upcoming|past`,
 * `parseFiltersAndSort` injects a `$gte`/`$lt` window clause on `dateField`
 * (merged via `$and` to avoid clobbering any existing user date-range filter
 * on the same field) and — if and only if the user did not supply their own
 * `_sort`/`_order` — injects a default sort on `dateField`
 * (`asc` for "upcoming", `desc` for "past").
 *
 * If `upcomingConfig` is omitted, the `_dateFilter` token is still stripped
 * from the resulting Mongo query, but no clause is injected. This keeps the
 * helper safe for non-opted-in categories.
 */
export interface UpcomingConfig {
    dateField: string;
    excludeStatuses?: string[];
}

/**
 * Reads `cfgForCat.filters?.upcoming` and validates it before forwarding to
 * `parseFiltersAndSort`.
 *
 * Returns `undefined` in two cases:
 * - **Not opted in** — `cfgForCat.filters.upcoming` is absent. Silent return.
 * - **Malformed opt-in** — `dateField` is missing, empty, or not a string.
 *   Emits `console.warn` (the misconfiguration is surfaced loudly on every
 *   request to the affected category) and returns `undefined` so callers
 *   never inject a Mongo query keyed on `undefined`. `applyDateFilter` would
 *   also no-op on the same condition, but guarding upstream surfaces the
 *   problem earlier and keeps the warn close to the route, not the parser.
 *
 * Canonical usage:
 * ```ts
 * parseFiltersAndSort(filtersParam, resolveUpcomingConfig(cfgForCat, category))
 * ```
 *
 * @param cfgForCat - The category config blob (from `getConfigByCategory`).
 *                    Typed as `unknown` because configs flow through loosely
 *                    typed channels and this helper validates the read-site
 *                    shape itself; narrowing happens internally.
 * @param category - Category name; used only for the warn message.
 */
export function resolveUpcomingConfig(
    cfgForCat: unknown,
    category: string,
): UpcomingConfig | undefined {
    const raw = readProperty(readProperty(cfgForCat, "filters"), "upcoming");
    if (!raw) return undefined;
    const dateField = readProperty(raw, "dateField");
    if (typeof dateField !== "string" || dateField.length === 0) {
        console.warn(
            `[resolveUpcomingConfig] Category "${category}" has filters.upcoming but no valid dateField — ignoring.`,
        );
        return undefined;
    }
    // dateField is checked above; excludeStatuses is developer-authored config, passed through as-is.
    return raw as UpcomingConfig;
}

/** Max length of a text filter turned into a regex (ReDoS / cost guard). */
export const MAX_REGEX_FILTER_LENGTH = 100;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * A client-supplied filter key is safe when it can't act as a Mongo operator
 * (`$where`, `$or`, ...) or touch the prototype chain.
 */
export function isSafeFilterKey(key: string): boolean {
    return (
        typeof key === "string" &&
        key.length > 0 &&
        !key.startsWith("$") &&
        !key.includes("\0") &&
        !FORBIDDEN_KEYS.has(key)
    );
}

function isPrimitive(value: unknown): value is string | number | boolean {
    return (
        typeof value === "string" ||
        (typeof value === "number" && Number.isFinite(value)) ||
        typeof value === "boolean"
    );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

export function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Turns untrusted input (object or JSON string) into an equality-only filter:
 * operator keys, prototype keys and non-primitive values are dropped.
 * Pass `allowedKeys` to restrict which fields a caller may filter on.
 * Callers must still set server-owned fields (tenantId, ...) AFTER spreading this.
 */
export function sanitizeEqualityFilter(
    input: unknown,
    allowedKeys?: readonly string[],
): Record<string, string | number | boolean> {
    let parsed: unknown = input;
    if (typeof input === "string") {
        try {
            parsed = JSON.parse(input);
        } catch {
            return {};
        }
    }
    if (!isPlainObject(parsed)) return {};

    const out: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(parsed)) {
        if (!isSafeFilterKey(key)) continue;
        if (allowedKeys && !allowedKeys.includes(key)) continue;
        if (isPrimitive(value)) out[key] = value;
    }
    return out;
}

/**
 * Field-level read access of the caller, used to stop filters and sorts from
 * probing values the caller can't read.
 * - `readable`: fields the caller may read (`allowedFieldsForAction(..., "read")`).
 * - `declared`: every field the category declares in its forms or its
 *   `data.privateFields` (`getDeclaredCategoryFields`). A declared field missing from `readable` is
 *   role-restricted: filtering or sorting on it is dropped.
 * Keys that are neither (structural references such as `scopeId`, `userId`,
 * `assignees.subjectId`, `memberId`) only get exact equality / `$in`, never a
 * regex or range, so they can't be used to extract a value character by character.
 */
export interface FilterFieldAccess {
    readable: Iterable<string>;
    declared: Iterable<string>;
}

/** Always filterable and sortable: identity and timestamps. */
const SYSTEM_FILTER_KEYS = new Set(["_id", "tenantId", "createdAt", "updatedAt"]);

type KeyAccess = "full" | "exactOnly" | "denied";

function rootOf(key: string): string {
    return key.split(".")[0] ?? key; // split always yields at least one element
}

function classifyKey(
    key: string,
    readable: Set<string>,
    declared: Set<string>,
): KeyAccess {
    const root = rootOf(key);
    if (SYSTEM_FILTER_KEYS.has(root) || readable.has(key) || readable.has(root)) {
        return "full";
    }
    return declared.has(root) ? "denied" : "exactOnly";
}

function buildKeyAccessResolver(
    access: FilterFieldAccess | undefined,
): (key: string) => KeyAccess {
    if (!access) return () => "full";
    const readable = new Set(access.readable);
    const declared = new Set(Array.from(access.declared, rootOf));
    return (key) => classifyKey(key, readable, declared);
}

/**
 * Root names of every field a category declares in any form
 * (`values`, `fieldList`, `arrayList`) and of its `data.privateFields`. Feed to `FilterFieldAccess.declared`.
 */
export function getDeclaredCategoryFields(cfgForCat: unknown): Set<string> {
    const forms = readProperty(cfgForCat, "forms");
    const privateFields = readProperty(readProperty(cfgForCat, "data"), "privateFields");
    const out = new Set<string>(Array.isArray(privateFields) ? privateFields.map((name) => rootOf(String(name))) : []);
    const formList: unknown[] = Object.values(forms ?? {});
    for (const form of formList) {
        const lists = [
            readProperty(form, "values"),
            readProperty(form, "fieldList"),
            readProperty(form, "arrayList"),
        ];
        for (const list of lists) {
            if (!Array.isArray(list)) continue;
            for (const field of list as unknown[]) { // Array.isArray yields any[]
                const name = readProperty(field, "name");
                if (typeof name === "string") out.add(rootOf(name));
            }
        }
    }
    return out;
}

/**
 * Centralized filter and sort parsing for API routes
 *
 * Supports type-aware filtering via optional `_fieldTypes` metadata:
 * - "date" fields → day-range query { $gte: startOfDay, $lt: nextDay }
 * - "number" fields → numeric exact match
 * - text fields → escaped, length-capped regex partial match (default)
 *
 * Keys starting with `$` (operators) and prototype keys are ignored. Routes must
 * still apply `tenantId` and other server-owned constraints after these filters.
 *
 * Reserved tokens (always stripped from the resulting Mongo query):
 * - `_sort`, `_order` — sort configuration
 * - `_fieldTypes` — type metadata
 * - `_dateFilter` — `"upcoming"` / `"past"` window selector (see `upcomingConfig`)
 * - `_limit`, `_offset` — URL-driven pagination; surfaced as `limit` / `skip`
 *   on the return value. Coercion: `_limit` must parse to an integer `> 0`
 *   (otherwise `undefined`); `_offset` must parse to an integer `>= 0`
 *   (otherwise `undefined` — `0` is a valid first-page marker).
 *
 * @param filtersParam - JSON string from URL query parameters
 * @param upcomingConfig - Optional category opt-in for the `_dateFilter` token.
 *                         When present and the incoming filters carry a valid
 *                         `_dateFilter`, a date-window clause is `$and`-merged
 *                         into `filterQuery` and (unless the user supplied
 *                         their own sort) a default sort is injected.
 * @param fieldAccess - Optional caller read access (see `FilterFieldAccess`).
 *                      Read routes must pass it so restricted roles can't filter
 *                      or sort on fields they can't read.
 * @returns Object with MongoDB filterQuery and sortObject
 *
 * @example
 * const filters = '{"name":"John","_sort":"createdAt","_order":"desc"}';
 * const { filterQuery, sortObject } = parseFiltersAndSort(filters);
 * // filterQuery: { name: { $regex: "John", $options: "i" } }
 * // sortObject: { createdAt: -1 }
 *
 * @example
 * // With field type metadata for date fields
 * const filters = '{"dueAt":"2025-01-21","_fieldTypes":{"dueAt":"date"}}';
 * const { filterQuery } = parseFiltersAndSort(filters);
 * // filterQuery: { dueAt: { $gte: Date("2025-01-21"), $lt: Date("2025-01-22") } }
 *
 * @example
 * // Upcoming-window opt-in
 * const filters = '{"_dateFilter":"upcoming"}';
 * const { filterQuery, sortObject } = parseFiltersAndSort(filters, {
 *     dateField: "eventDate",
 *     excludeStatuses: ["cancelled", "completed"],
 * });
 * // filterQuery: { $and: [{ eventDate: { $gte: <now> }, status: { $nin: [...] } }] }
 * // sortObject:  { eventDate: 1 }
 */
export function parseFiltersAndSort(
    filtersParam: string | undefined | null,
    upcomingConfig?: UpcomingConfig,
    fieldAccess?: FilterFieldAccess
): ParsedFiltersAndSort {
    const filterQuery: MongoFilter = {};
    const sortObject: Record<string, 1 | -1> = {};
    let limit: number | undefined;
    let skip: number | undefined;
    const accessOf = buildKeyAccessResolver(fieldAccess);

    if (!filtersParam) {
        return { filterQuery, sortObject };
    }

    try {
        const parsedFilters: unknown = JSON.parse(filtersParam);
        if (!isPlainObject(parsedFilters)) {
            return { filterQuery, sortObject };
        }

        // Extract field type metadata (sent by frontend for type-aware filtering)
        const rawFieldTypes = parsedFilters._fieldTypes;
        const fieldTypes: Record<string, unknown> = isPlainObject(rawFieldTypes)
            ? rawFieldTypes
            : {};

        // Extract sorting parameters (_sort and _order)
        const sortField = parsedFilters._sort;
        const sortOrder = parsedFilters._order;
        const hasUserSort =
            typeof sortField === "string" &&
            sortField.length > 0 &&
            isSafeFilterKey(sortField) &&
            accessOf(sortField) === "full";

        if (hasUserSort) {
            // Build MongoDB sort object: { field: 1 } for asc, { field: -1 } for desc
            sortObject[sortField] = sortOrder === "desc" ? -1 : 1;
        }

        // Extract pagination tokens (_limit and _offset). Coerce via parseInt
        // (string or number input both work — parseInt stringifies its arg).
        // Invalid / out-of-range values fall through as undefined so the DB
        // layer's no-op guard treats the call as un-paginated.
        const limitRaw = parsedFilters._limit;
        if (limitRaw !== undefined) {
            const parsedLimit = parseInt(String(limitRaw), 10);
            if (!Number.isNaN(parsedLimit) && parsedLimit > 0) {
                limit = parsedLimit;
            }
        }
        const offsetRaw = parsedFilters._offset;
        if (offsetRaw !== undefined) {
            const parsedOffset = parseInt(String(offsetRaw), 10);
            if (!Number.isNaN(parsedOffset) && parsedOffset >= 0) {
                skip = parsedOffset;
            }
        }

        // Extract _dateFilter token. Always strip it from the resulting query;
        // only act when the value strictly equals "upcoming" or "past".
        const dateFilterRaw = parsedFilters._dateFilter;
        const dateFilterMode: "upcoming" | "past" | undefined =
            dateFilterRaw === "upcoming" || dateFilterRaw === "past"
                ? dateFilterRaw
                : undefined;

        // Build MongoDB query from filters (excluding metadata, sort, and reserved tokens)
        Object.keys(parsedFilters).forEach((key) => {
            // Skip metadata, sort, and reserved tokens — these must never reach the DB
            if (
                key === "_sort" ||
                key === "_order" ||
                key === "_fieldTypes" ||
                key === "_dateFilter" ||
                key === "_limit" ||
                key === "_offset" ||
                !isSafeFilterKey(key)
            )
                return;

            const keyAccess = accessOf(key);
            if (keyAccess === "denied") return;

            const filterValue = parsedFilters[key];
            if (keyAccess === "exactOnly") {
                applyExactFilter(filterQuery, key, filterValue);
                return;
            }
            const fieldType = fieldTypes[key];

            // Handle arrays - convert to MongoDB $in query (for multiple values)
            if (Array.isArray(filterValue) && filterValue.length > 0) {
                // Security: validate array only contains primitives (no objects/nested queries)
                const isValid = filterValue.every(
                    (v: unknown) =>
                        typeof v === "string" ||
                        typeof v === "number" ||
                        typeof v === "boolean"
                );

                if (isValid) {
                    filterQuery[key] = { $in: filterValue };
                } else {
                    console.warn(
                        `Invalid array filter for ${key}: array must contain only primitives`
                    );
                }
            }
            // Handle strings
            else if (
                filterValue &&
                typeof filterValue === "string" &&
                filterValue.trim() !== ""
            ) {
                // Date fields: convert to day-range query
                if (fieldType === "date") {
                    const dateValue = new Date(filterValue);
                    if (!isNaN(dateValue.getTime())) {
                        const nextDay = new Date(dateValue);
                        nextDay.setDate(nextDay.getDate() + 1);
                        filterQuery[key] = {
                            $gte: dateValue,
                            $lt: nextDay,
                        };
                    }
                }
                // Number fields: convert to numeric value
                else if (fieldType === "number") {
                    const numValue = parseFloat(filterValue);
                    if (!isNaN(numValue)) {
                        filterQuery[key] = numValue;
                    }
                }
                // ObjectId fields: exact match
                else if (
                    key.toLowerCase().includes("id") &&
                    /^[0-9a-fA-F]{24}$/.test(filterValue)
                ) {
                    filterQuery[key] = filterValue;
                }
                // Text fields: regex partial match (default)
                else {
                    filterQuery[key] = {
                        $regex: escapeRegex(
                            filterValue.slice(0, MAX_REGEX_FILTER_LENGTH),
                        ),
                        $options: "i",
                    };
                }
            }
        });

        // Apply _dateFilter after the main loop so the user's other clauses
        // are already in place and we can $and-merge without clobbering them.
        if (dateFilterMode) {
            applyDateFilter(
                filterQuery,
                sortObject,
                dateFilterMode,
                upcomingConfig,
                hasUserSort
            );
        }
    } catch (e) {
        console.warn("Invalid filters format:", e);
    }

    return { filterQuery, sortObject, limit, skip };
}

/** Equality (or `$in` of primitives) only; empty strings and objects are dropped. */
function applyExactFilter(
    filterQuery: MongoFilter,
    key: string,
    value: unknown,
): void {
    if (Array.isArray(value)) {
        if (value.length > 0 && value.every(isPrimitive)) {
            filterQuery[key] = { $in: value };
        }
        return;
    }
    if (typeof value === "string" ? value.trim() !== "" : isPrimitive(value)) {
        filterQuery[key] = value;
    }
}

/**
 * Mutates `filterQuery` and `sortObject` in place to apply the `_dateFilter`
 * window. Private to this module; callers go through `parseFiltersAndSort`.
 *
 * Behavior:
 * - `upcomingConfig === undefined` → category not opted in; silent no-op.
 * - `upcomingConfig.dateField` missing or empty → misconfigured opt-in; warn and no-op.
 * - Otherwise: build the date-window clause and `$and`-concatenate it onto
 *   `filterQuery.$and` (never key-spread — a user may already have a clause
 *   on the same `dateField` via `_fieldTypes: "date"`, and a key-level merge
 *   would silently clobber one of them). Inject the default sort only when
 *   the caller has no user-supplied `_sort`/`_order`.
 */
function applyDateFilter(
    filterQuery: MongoFilter,
    sortObject: Record<string, 1 | -1>,
    mode: "upcoming" | "past",
    upcomingConfig: UpcomingConfig | undefined,
    hasUserSort: boolean
): void {
    if (upcomingConfig === undefined) return;

    const { dateField, excludeStatuses } = upcomingConfig;

    if (typeof dateField !== "string" || dateField.length === 0) {
        console.warn(
            "_dateFilter received but upcomingConfig.dateField is missing or empty — ignoring"
        );
        return;
    }

    const clause = buildDateWindowFilter(
        dateField,
        mode,
        new Date(),
        excludeStatuses
    );

    const existingAnd = Array.isArray(filterQuery.$and)
        ? filterQuery.$and
        : [];
    filterQuery.$and = [...existingAnd, clause];

    if (!hasUserSort) {
        sortObject[dateField] = mode === "upcoming" ? 1 : -1;
    }
}

/**
 * Applies the server-owned tenant constraint last so nothing in `filter`
 * (client filters, raw params) can override or drop it.
 */
export function scopeFilterToTenant<T extends object>(
    filter: T,
    tenantId: unknown,
): T & { tenantId: string } {
    if (typeof tenantId !== "string" || !tenantId) {
        throw new Error("A tenant is required for this query");
    }
    return { ...filter, tenantId };
}
