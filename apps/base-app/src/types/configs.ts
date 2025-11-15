/**
 * Proper type definitions for dashboard configs to avoid dynamic key access issues
 */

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
    [key: string]: any;
};

export type DashboardConfigs = Record<string, CategoryConfig>;
