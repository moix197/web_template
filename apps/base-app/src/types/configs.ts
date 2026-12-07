/**
 * Types of the app-level config registries. Category configs themselves are
 * typed by `CategoryConfig` (`@moix197/helpers`, declared with
 * `defineCategoryConfig`); `data/config/configs.ts` types the registry.
 */
import type { ConfigLiteralMap } from "@moix197/helpers";

/**
 * Dashboard widget configuration types for industry home pages
 */
export interface DashboardWidget {
    type: "stats" | "recent" | "upcoming";
    layout?: {
        className?: string; // Tailwind classes like "col-span-1 md:col-span-2 lg:col-span-3"
    };
    props: {
        title: string;
        category: string;
        statType?: "count" | "sum" | "average";
        field?: string;
        icon?: string;
        limit?: number;
        dateField?: string;
        displayFields?: Array<{ key: string; label: string; type?: string }>;
        linkPattern?: string;
        /** Item filter; `{userTenantId}`-style placeholders are resolved at read time. */
        filters?: ConfigLiteralMap;
    };
}

export interface HomeConfig {
    dashboardWidgets: {
        [role: string]: DashboardWidget[];
    };
}
