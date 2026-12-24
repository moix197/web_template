/**
 * Hard cap on getDataFromDb reads (DB_MAX_QUERY_LIMIT).
 *
 * Logging uses console like the rest of this package: @moix197/db does not
 * depend on @moix197/observability.
 */

/**
 * Generous on purpose: most dashboard categories are fetched without
 * pagination, so the cap is a safety net against runaway reads, not a page
 * size. Lower it per deployment via DB_MAX_QUERY_LIMIT.
 */
export const DEFAULT_MAX_QUERY_LIMIT = 5000;

/** Hard maximum rows per getDataFromDb read; env-overridable. */
export function getMaxQueryLimit(): number {
    const parsed = Number(process.env.DB_MAX_QUERY_LIMIT);
    return Number.isInteger(parsed) && parsed > 0
        ? parsed
        : DEFAULT_MAX_QUERY_LIMIT;
}

/**
 * Effective limit for a read. Returns `capped: true` when the cap replaced
 * the caller's limit (none given, 0, or larger than the cap).
 */
export function resolveQueryLimit(
    limit: number | undefined,
    unbounded = false,
): { limit: number; capped: true } | { limit: number | undefined; capped: false } {
    if (unbounded) return { limit, capped: false };
    const max = getMaxQueryLimit();
    if (limit !== undefined && limit > 0 && limit <= max) {
        return { limit, capped: false };
    }
    return { limit: max, capped: true };
}

const truncationWarned = new Set<string>();

/** Logs once per category per process when the cap truncated a read. */
export function warnQueryTruncated(category: string, max: number): void {
    if (truncationWarned.has(category)) return;
    truncationWarned.add(category);
    console.warn(
        `[db] getDataFromDb("${category}") hit DB_MAX_QUERY_LIMIT=${max}; ` +
            "result truncated. Paginate, or pass `unbounded: true` for internal callers that need every row.",
    );
}

/** Test-only: reset the once-per-category truncation log. */
export function resetQueryGuardWarnings(): void {
    truncationWarned.clear();
}
