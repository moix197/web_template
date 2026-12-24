import type { DashboardWidget, HomeConfig } from "@moix197/helpers";

const openOrders: DashboardWidget = {
    type: "stats",
    layout: { className: "col-span-1" },
    props: { title: { en: "Active orders", es: "Pedidos activos" }, category: "orders", filters: { status: "active" }, statType: "count", icon: "FaClipboardList" },
};

const nextVisits: DashboardWidget = {
    type: "upcoming",
    layout: { className: "col-span-1 md:col-span-2" },
    props: {
        title: { en: "Next visits", es: "Próximas visitas" },
        category: "visits",
        dateField: "scheduledAt",
        limit: 5,
        displayFields: [
            { key: "title", label: { en: "Title", es: "Título" } },
            { key: "projectTitle", label: { en: "Order", es: "Pedido" } },
            { key: "scheduledAt", label: { en: "Date", es: "Fecha" }, type: "date" },
        ],
        linkPattern: "/dashboard/{tenantSlug}/visits/{_id}",
    },
};

const recentOrders: DashboardWidget = {
    type: "recent",
    layout: { className: "col-span-1 md:col-span-3" },
    props: {
        title: { en: "Recent orders", es: "Pedidos recientes" },
        category: "orders",
        limit: 5,
        displayFields: [
            { key: "title", label: { en: "Title", es: "Título" } },
            { key: "status", label: { en: "Status", es: "Estado" } },
        ],
        linkPattern: "/dashboard/{tenantSlug}/orders/{_id}",
    },
};

const everything = [openOrders, nextVisits, recentOrders];

/** The first page of the dashboard, by role. */
export const servicesHome: HomeConfig = {
    dashboardWidgets: { owner: everything, member: everything, viewer: everything, assistant: [nextVisits] },
};
