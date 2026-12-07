/**
 * Checks if a filters object contains any active filter values
 * Excludes sorting parameters (_sort, _order) from the check
 *
 * @param filters - The filters object to check
 * @returns true if there are active filters (excluding sorting params)
 *
 * @example
 * hasActiveFilters({ name: "John" }) // true
 * hasActiveFilters({ _sort: "name", _order: "asc" }) // false (only sorting)
 * hasActiveFilters({ name: "John", _sort: "name" }) // true (has filter + sorting)
 * hasActiveFilters({}) // false
 * hasActiveFilters(null) // false
 */
export function hasActiveFilters(
    filters: Record<string, unknown> | null | undefined
): boolean {
    if (!filters) return false;

    const keys = Object.keys(filters);
    if (keys.length === 0) return false;

    return Object.entries(filters).some(
        ([key, value]) =>
            key !== "_sort" && // Exclude sorting params
            key !== "_order" && // Exclude sorting params
            value &&
            value.toString().trim() !== ""
    );
}
