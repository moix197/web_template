import type { CacheKey } from "../types/dashboard.types";

// Deterministic cache key used by every dashboard fetcher and cache lookup.
// Sort-stable: filters `{ a: 1, b: 2 }` and `{ b: 2, a: 1 }` produce the
// same key so semantically-equal requests share a dedup/cache slot.
//
// Variant is an optional segment (e.g. "assigned") that partitions keys for
// endpoints that return a different data shape for the same category/filters.
export function buildCacheKey(
    category: string,
    tenantId: string | null | undefined,
    filters: Record<string, unknown> | null | undefined,
    variant?: string,
): CacheKey {
    // System categories (`system.<cat>`) are global, not tenant-scoped, so
    // their STATUS key stays unscoped — this unifies the key form between the
    // writer (`useBulkFetch`) and the reader (`useCategoryStatus`).
    if (category.startsWith("system.")) return category;
    const tenantPart = tenantId || "none";
    const filterPart = serializeFilters(filters);
    return variant
        ? `${category}::${tenantPart}::${variant}::${filterPart}`
        : `${category}::${tenantPart}::${filterPart}`;
}

function serializeFilters(
    filters: Record<string, unknown> | null | undefined,
): string {
    if (!filters) return "none";
    const keys = Object.keys(filters);
    if (keys.length === 0) return "none";
    const sortedKeys = keys.sort();
    const normalized: Record<string, unknown> = {};
    for (const k of sortedKeys) normalized[k] = filters[k];
    return JSON.stringify(normalized);
}
