/**
 * Proper type definitions for dashboard configs to avoid dynamic key access issues
 */

// Per-action custom API endpoint overrides, mirroring the canonical
// definition in @moix197/dashboard's dashboard.types.ts. Re-exported here
// so app-level config files get type coverage without importing internals.
export type DataSourceMap = {
    getAll?: string;
    create?: string;
    update?: string;
    delete?: string;
};

export type CategoryConfig = {
    data?: {
        name?: string;
        model?: string;
        singularName?: string;
        pluralName?: string;
        icon?: any;
        hideFromNav?: boolean;
        menuPosition?: number | string;
        navParent?: string; // Category name to nest under (e.g., "video_projects")
        navOrder?: number; // Order within parent (defaults to menuPosition)
        [key: string]: any;
    };
    forms?: {
        new?: any[];
        update?: {
            values?: any[];
            beforeUpdate?: any[];
            related?: any[];
            arrayList?: any[];
            fieldList?: any[];
            [key: string]: any;
        };
        [key: string]: any;
    };
    beforeNew?: any[];
    afterNew?: any[];
    visibility?: any;
    accessMirroring?: any;
    itemsTable?: any;
    access?: any;
    dataSource?: DataSourceMap;
    [key: string]: any;
};

export type DashboardConfigs = Record<string, CategoryConfig>;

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
        displayFields?: Array<{ key: string; label: string }>;
        linkPattern?: string;
        filters?: Record<string, any>;
    };
}

export interface HomeConfig {
    dashboardWidgets: {
        [role: string]: DashboardWidget[];
    };
}
