import type { HomeConfig } from "@/types/configs";

/**
 * Dashboard home page configuration for the Gyms industry
 *
 * Defines role-based widgets shown on the dashboard homepage.
 * Widgets can reference any category within the gyms industry.
 */
export const homeGymsConfig: HomeConfig = {
    dashboardWidgets: {
        owner: [
            {
                type: "stats",
                props: {
                    title: "Total Transactions",
                    category: "transactions",
                    statType: "count",
                    icon: "FaDollarSign",
                },
            },
            {
                type: "recent",
                props: {
                    title: "Recent Transactions",
                    category: "transactions",
                    limit: 5,
                    displayFields: [
                        { key: "description", label: "Description" },
                        { key: "amount", label: "Amount" },
                        { key: "createdAt", label: "Date" },
                    ],
                    linkPattern: "/dashboard/{tenantSlug}/transactions/{_id}",
                },
            },
        ],
        user: [
            {
                type: "stats",
                props: {
                    title: "My Transactions",
                    category: "transactions",
                    filters: { "createdBy": "{userTenantId}" },
                    statType: "count",
                },
            },
        ],
        viewer: [
            {
                type: "stats",
                props: {
                    title: "Total Transactions",
                    category: "transactions",
                    statType: "count",
                },
            },
        ],
    },
};

export default homeGymsConfig;
