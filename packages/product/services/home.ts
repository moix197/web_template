import type { DashboardWidget, HomeConfig } from "@moix197/helpers";

const openOrders: DashboardWidget = {
    type: "stats",
    layout: { className: "col-span-1" },
    props: { title: "Active orders", category: "orders", filters: { status: "active" }, statType: "count", icon: "FaClipboardList" },
};

const nextVisits: DashboardWidget = {
    type: "upcoming",
    layout: { className: "col-span-1 md:col-span-2" },
    props: {
        title: "Next visits",
        category: "visits",
        dateField: "scheduledAt",
        limit: 5,
        displayFields: [
            { key: "title", label: "Title" },
            { key: "projectTitle", label: "Order" },
            { key: "scheduledAt", label: "Date", type: "date" },
        ],
        linkPattern: "/dashboard/{tenantSlug}/visits/{_id}",
    },
};

const recentOrders: DashboardWidget = {
    type: "recent",
    layout: { className: "col-span-1 md:col-span-3" },
    props: {
        title: "Recent orders",
        category: "orders",
        limit: 5,
        displayFields: [
            { key: "title", label: "Title" },
            { key: "status", label: "Status" },
        ],
        linkPattern: "/dashboard/{tenantSlug}/orders/{_id}",
    },
};

const everything = [openOrders, nextVisits, recentOrders];

/** The first page of the dashboard, by role. */
export const servicesHome: HomeConfig = {
    dashboardWidgets: { owner: everything, member: everything, viewer: everything, assistant: [nextVisits] },
};
