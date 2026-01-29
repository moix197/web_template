import type { HomeConfig } from "@/types/configs";

/**
 * Dashboard home page configuration for the System tenant
 *
 * Defines role-based widgets shown on the dashboard homepage.
 * System tenant has access to platform-wide data and configurations.
 */
export const homeSystemConfig: HomeConfig = {
    dashboardWidgets: {
        owner: [
            {
                type: "stats",
                props: {
                    title: "Total Books",
                    category: "books",
                    statType: "count",
                    icon: "FaBook",
                },
            },
            {
                type: "recent",
                props: {
                    title: "Recent Books",
                    category: "books",
                    limit: 5,
                    displayFields: [
                        { key: "title", label: "Title" },
                        { key: "author", label: "Author" },
                        { key: "status", label: "Status" },
                    ],
                    linkPattern: "/dashboard/{tenantSlug}/books/{_id}",
                },
            },
            {
                type: "stats",
                props: {
                    title: "Total Tenants",
                    category: "tenants",
                    statType: "count",
                    icon: "FaBuilding",
                },
            },
        ],
        user: [
            {
                type: "stats",
                props: {
                    title: "Total Books",
                    category: "books",
                    statType: "count",
                },
            },
        ],
        viewer: [
            {
                type: "stats",
                props: {
                    title: "Total Books",
                    category: "books",
                    statType: "count",
                },
            },
        ],
    },
};

export default homeSystemConfig;
