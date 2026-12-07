/**
 * Prefetch dashboard data using DashboardDataContext's getAllItems
 * Supports URL parsing (for nav items) or direct params (for edit buttons)
 *
 * @param getAllItems - The getAllItems function from DashboardDataContext
 * @param options - Configuration object for prefetching
 * @param options.category - Direct category name (e.g., "projects", "tasks")
 * @param options.itemId - For individual item prefetch (e.g., item._id)
 * @param options.filters - Query filters (e.g., { status: "active" })
 * @param options.href - URL to parse category and filters from (e.g., "/dashboard/tenant/projects?status=active")
 * @returns Promise that resolves to the fetched data (for chaining), or undefined if prefetch was skipped
 *
 * @example
 * // Fire-and-forget (backward compatible)
 * prefetchDashboardData(getAllItems, {
 *   href: "/dashboard/tenant/projects?status=active"
 * });
 *
 * @example
 * // For edit button (direct params)
 * prefetchDashboardData(getAllItems, {
 *   category: "projects",
 *   itemId: "abc123"
 * });
 *
 * @example
 * // For list with filters
 * prefetchDashboardData(getAllItems, {
 *   category: "tasks",
 *   filters: { status: "active" }
 * });
 *
 * @example
 * // Await pattern for chaining (new capability)
 * const data = await prefetchDashboardData(getAllItems, {
 *   category: "weddings",
 *   filters: { projectId: "abc123" }
 * });
 * // Chain with prefetchRelatedItems
 * if (data?.[0]?._id) {
 *   prefetchRelatedItems(getAllItems, "weddings", data[0]._id, config);
 * }
 */
/** DashboardDataContext's `getAllItems`, as far as prefetching uses it. */
export type PrefetchGetAllItems<TData> = (
    category: string,
    data: null,
    filters: Record<string, unknown>
) => Promise<{ data?: TData } | null | undefined>;

export async function prefetchDashboardData<TData>(
    getAllItems: PrefetchGetAllItems<TData>,
    options: {
        category?: string;
        itemId?: string;
        filters?: Record<string, unknown>;
        href?: string;
    }
): Promise<TData | undefined> {
    try {
        let category = options.category;
        let filters = options.filters || {};

        // Parse from href if provided (for nav items)
        if (options.href && !category) {
            // Extract category from URL pattern: /dashboard/{tenantSlug}/{category}
            const urlMatch = options.href.match(/\/dashboard\/[^/]+\/([^/?]+)/);
            if (!urlMatch) return undefined;

            category = urlMatch[1];

            // Parse query parameters from URL
            const url = new URL(options.href, window.location.origin);
            url.searchParams.forEach((value, key) => {
                // Skip internal params like 'view'
                if (key !== "view") {
                    filters[key] = value;
                }
            });
        }

        if (!category) return undefined;

        // Trigger prefetch via DashboardDataContext
        // Returns promise for chaining, but can still be used fire-and-forget
        const result = await getAllItems(
            category,
            null,
            options.itemId ? { _id: options.itemId, ...filters } : filters
        );
        // Handle undefined from inflight/race conditions with optional chaining
        return result?.data;
    } catch (error) {
        // Silently fail - prefetch is an optimization, not critical
        console.error("Prefetch error:", error);
        return undefined;
    }
}
