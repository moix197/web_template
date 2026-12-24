import type { HomeConfig } from "@/types/configs";

/**
 * Dashboard home page configuration for the System tenant
 *
 * Defines role-based widgets shown on the dashboard homepage. A role gets only
 * widgets of categories it may read (`data/roles/registry.ts`).
 */
export const homeSystemConfig: HomeConfig = {
    dashboardWidgets: {
        owner: [
            {
                type: "stats",
                props: {
                    title: { en: "Total Tenants", es: "Total de Espacios" },
                    category: "tenants",
                    statType: "count",
                    icon: "FaBuilding",
                },
            },
        ],
    },
};

export default homeSystemConfig;
