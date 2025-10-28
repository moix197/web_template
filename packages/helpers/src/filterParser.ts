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
 * @param filtersParam - JSON string from URL query parameters
 * @returns Object with MongoDB filterQuery and sortObject
 *
 * @example
 * const filters = '{"name":"John","_sort":"createdAt","_order":"desc"}';
 * const { filterQuery, sortObject } = parseFiltersAndSort(filters);
 * // filterQuery: { name: { $regex: "John", $options: "i" } }
 * // sortObject: { createdAt: -1 }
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

        // Extract sorting parameters (_sort and _order)
        const sortField = parsedFilters._sort;
        const sortOrder = parsedFilters._order;

        if (sortField && typeof sortField === "string") {
            // Build MongoDB sort object: { field: 1 } for asc, { field: -1 } for desc
            sortObject[sortField] = sortOrder === "desc" ? -1 : 1;
        }

        // Build MongoDB query from filters (excluding sort parameters)
        Object.keys(parsedFilters).forEach((key) => {
            // Skip sort parameters
            if (key === "_sort" || key === "_order") return;

            const filterValue = parsedFilters[key];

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
            // Handle strings (existing behavior)
            else if (
                filterValue &&
                typeof filterValue === "string" &&
                filterValue.trim() !== ""
            ) {
                // Check if it looks like an ObjectId (24 hex chars) or other ID field
                if (
                    key.toLowerCase().includes("id") &&
                    /^[0-9a-fA-F]{24}$/.test(filterValue)
                ) {
                    // Use exact match for ID fields
                    filterQuery[key] = filterValue;
                } else {
                    // Use regex for partial string matching (case-insensitive)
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
