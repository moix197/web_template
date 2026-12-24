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
                    title: { en: "Total Books", es: "Total de Libros" },
                    category: "books",
                    statType: "count",
                    icon: "FaBook",
                },
            },
            {
                type: "recent",
                props: {
                    title: { en: "Recent Books", es: "Libros Recientes" },
                    category: "books",
                    limit: 5,
                    displayFields: [
                        { key: "title", label: { en: "Title", es: "Título" } },
                        { key: "author", label: { en: "Author", es: "Autor" } },
                        { key: "status", label: { en: "Status", es: "Estado" } },
                    ],
                    linkPattern: "/dashboard/{tenantSlug}/books/{_id}",
                },
            },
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
        user: [
            {
                type: "stats",
                props: {
                    title: { en: "Total Books", es: "Total de Libros" },
                    category: "books",
                    statType: "count",
                },
            },
        ],
        viewer: [
            {
                type: "stats",
                props: {
                    title: { en: "Total Books", es: "Total de Libros" },
                    category: "books",
                    statType: "count",
                },
            },
        ],
    },
};

export default homeSystemConfig;
