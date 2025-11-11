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
 *
 * @example
 * // For nav items (parse from href)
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
 */
export function prefetchDashboardData(
    getAllItems: Function,
    options: {
        category?: string;
        itemId?: string;
        filters?: Record<string, any>;
        href?: string;
    }
): void {
    try {
        let category = options.category;
        let filters = options.filters || {};

        // Parse from href if provided (for nav items)
        if (options.href && !category) {
            // Extract category from URL pattern: /dashboard/{tenantSlug}/{category}
            const urlMatch = options.href.match(/\/dashboard\/[^/]+\/([^/?]+)/);
            if (!urlMatch) return;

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

        if (!category) return;

        // Trigger prefetch via DashboardDataContext
        // Uses existing cache infrastructure, prevents duplicate requests
        getAllItems(category, options.itemId || null, filters);
    } catch (error) {
        // Silently fail - prefetch is an optimization, not critical
        console.error("Prefetch error:", error);
    }
}
