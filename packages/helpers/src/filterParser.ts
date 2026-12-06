/**
 * Parses filter parameters from URL and extracts sorting configuration
 * Used by API routes to build MongoDB query and sort objects
 */
export interface ParsedFiltersAndSort {
    filterQuery: Record<string, any>;
    sortObject: Record<string, 1 | -1>;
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
 * @param filtersParam - JSON string from URL query parameters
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
 */
export function parseFiltersAndSort(
    filtersParam: string | undefined | null
): ParsedFiltersAndSort {
    let filterQuery: Record<string, any> = {};
    let sortObject: Record<string, 1 | -1> = {};

    if (!filtersParam) {
        return { filterQuery, sortObject };
    }

    try {
        const parsedFilters = JSON.parse(filtersParam);
        if (!isPlainObject(parsedFilters)) {
            return { filterQuery, sortObject };
        }

        // Extract field type metadata (sent by frontend for type-aware filtering)
        const fieldTypes: Record<string, string> = isPlainObject(
            parsedFilters._fieldTypes,
        )
            ? (parsedFilters._fieldTypes as Record<string, string>)
            : {};

        // Extract sorting parameters (_sort and _order)
        const sortField = parsedFilters._sort;
        const sortOrder = parsedFilters._order;

        if (
            sortField &&
            typeof sortField === "string" &&
            isSafeFilterKey(sortField)
        ) {
            // Build MongoDB sort object: { field: 1 } for asc, { field: -1 } for desc
            sortObject[sortField] = sortOrder === "desc" ? -1 : 1;
        }

        // Build MongoDB query from filters (excluding metadata and sort parameters)
        Object.keys(parsedFilters).forEach((key) => {
            // Skip metadata and sort parameters
            if (
                key === "_sort" ||
                key === "_order" ||
                key === "_fieldTypes" ||
                !isSafeFilterKey(key)
            )
                return;

            const filterValue = parsedFilters[key];
            const fieldType = fieldTypes[key];

            // Handle arrays - convert to MongoDB $in query (for multiple values)
            if (Array.isArray(filterValue) && filterValue.length > 0) {
                // Security: validate array only contains primitives (no objects/nested queries)
                const isValid = filterValue.every(
                    (v) =>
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
    } catch (e) {
        console.warn("Invalid filters format:", e);
    }

    return { filterQuery, sortObject };
}

/**
 * Applies the server-owned tenant constraint last so nothing in `filter`
 * (client filters, raw params) can override or drop it.
 */
export function scopeFilterToTenant<T extends Record<string, any>>(
    filter: T,
    tenantId: unknown,
): T & { tenantId: string } {
    if (typeof tenantId !== "string" || !tenantId) {
        throw new Error("A tenant is required for this query");
    }
    return { ...filter, tenantId };
}
