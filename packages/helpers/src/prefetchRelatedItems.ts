import {
    prefetchDashboardData,
    type PrefetchGetAllItems,
} from "./prefetchDashboardData";

/** A `forms.update.related` entry, as far as prefetching reads it. */
interface PrefetchRelatedEntry {
    readonly name: string;
    readonly relatedValue?: string;
    readonly showAtMain?: boolean;
    readonly showAtMainTop?: boolean;
    readonly aditionalDataForFetching?: Readonly<Record<string, unknown>>;
}

/** Category config slice read for prefetching (trusted, static config). */
export interface PrefetchCategoryConfig {
    readonly forms?: {
        readonly update?: { readonly related?: readonly PrefetchRelatedEntry[] };
    };
}

/**
 * Prefetch related items that will be shown on the detail page
 * Reads config to determine which related items have showAtMain/showAtMainTop
 * and prefetches their data before navigation
 *
 * @param getAllItems - The getAllItems function from DashboardDataContext
 * @param category - Category name (e.g., "projects", "tasks")
 * @param itemId - ID of the main item
 * @param config - Config object containing category configurations
 *
 * @example
 * // Prefetch project's related tasks and assets
 * prefetchRelatedItems(getAllItems, "projects", "abc123", config);
 * // This will prefetch all related items with showAtMain: true or showAtMainTop: true
 */
export function prefetchRelatedItems<TData>(
    getAllItems: PrefetchGetAllItems<TData>,
    category: string,
    itemId: string,
    config: Readonly<Record<string, PrefetchCategoryConfig | undefined>> | null | undefined
): void {
    try {
        // Get related items configuration for this category
        const relatedConfig =
            config?.[category]?.forms?.update?.related || [];

        if (!Array.isArray(relatedConfig) || relatedConfig.length === 0) {
            return;
        }

        // Filter for items that are shown immediately on the detail page
        // These are displayed in the main view (not in tabs)
        const relatedEntries: readonly PrefetchRelatedEntry[] = relatedConfig;
        const showAtMainItems = relatedEntries.filter(
            (item) => item.showAtMain || item.showAtMainTop
        );

        if (showAtMainItems.length === 0) {
            return;
        }

        // Prefetch all related items in parallel
        // Each will be cached by DashboardDataContext
        showAtMainItems.forEach((relatedItem) => {
            // Build filter object matching what the detail page will request
            const filters = {
                // A missing `relatedValue` keys the filter "undefined", as before.
                [String(relatedItem.relatedValue)]: itemId,
                ...(relatedItem.aditionalDataForFetching || {}),
            };

            // Trigger prefetch
            prefetchDashboardData(getAllItems, {
                category: relatedItem.name,
                filters: filters,
            });
        });
    } catch (error) {
        // Silently fail - prefetch is an optimization, not critical
        console.error("Error prefetching related items:", error);
    }
}
