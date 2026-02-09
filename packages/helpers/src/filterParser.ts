/**
 * Parses filter parameters from URL and extracts sorting configuration
 * Used by API routes to build MongoDB query and sort objects
 */
export interface ParsedFiltersAndSort {
    filterQuery: Record<string, any>;
    sortObject: Record<string, 1 | -1>;
}

/**
 * Centralized filter and sort parsing for API routes
 *
 * Supports type-aware filtering via optional `_fieldTypes` metadata:
 * - "date" fields → day-range query { $gte: startOfDay, $lt: nextDay }
 * - "number" fields → numeric exact match
 * - text fields → regex partial match (default)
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

        // Extract field type metadata (sent by frontend for type-aware filtering)
        const fieldTypes: Record<string, string> =
            parsedFilters._fieldTypes || {};

        // Extract sorting parameters (_sort and _order)
        const sortField = parsedFilters._sort;
        const sortOrder = parsedFilters._order;

        if (sortField && typeof sortField === "string") {
            // Build MongoDB sort object: { field: 1 } for asc, { field: -1 } for desc
            sortObject[sortField] = sortOrder === "desc" ? -1 : 1;
        }

        // Build MongoDB query from filters (excluding metadata and sort parameters)
        Object.keys(parsedFilters).forEach((key) => {
            // Skip metadata and sort parameters
            if (
                key === "_sort" ||
                key === "_order" ||
                key === "_fieldTypes"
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
                        $regex: filterValue,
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
