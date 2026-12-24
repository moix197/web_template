import { defineCategoryConfig } from "@moix197/helpers";
import { FaCalendarCheck } from "@react-icons/all-files/fa/FaCalendarCheck";

const title = { name: "title", label: { en: "Title", es: "Título" }, type: "text", validation: "text" } as const;

const order = {
    name: "scopeId",
    label: { en: "Order", es: "Pedido" },
    type: "searchableSelect",
    validation: "objectId",
    options: "orders",
    keyToUseAsValue: "_id",
    keyToDisplay: "title",
} as const;

const scheduledAt = { name: "scheduledAt", label: { en: "Date", es: "Fecha" }, type: "date", includeTime: true, validation: "date", required: false } as const;

const status = {
    name: "status",
    label: { en: "Status", es: "Estado" },
    type: "select",
    validation: "text",
    defaultValue: "pending",
    options: [
        { value: "pending", name: { en: "Pending", es: "Pendiente" } },
        { value: "completed", name: { en: "Completed", es: "Completada" } },
        { value: "cancelled", name: { en: "Cancelled", es: "Cancelada" } },
    ],
} as const;

const notes = { name: "notes", label: { en: "Notes", es: "Notas" }, type: "textarea", validation: "textAllowEmptyString", required: false } as const;

const visits = defineCategoryConfig({
    data: {
        name: "visits",
        singularName: { en: "Visit", es: "Visita" },
        pluralName: { en: "Visits", es: "Visitas" },
        icon: FaCalendarCheck,
        scope: "all",
        navOrder: 2,
    },
    itemsTable: {
        values: [
            { key: "title", label: { en: "Title", es: "Título" }, value: "title" },
            { key: "order", label: { en: "Order", es: "Pedido" }, value: "orderTitle" },
            { key: "scheduledAt", label: { en: "Date", es: "Fecha" }, value: "scheduledAt", type: "date" },
            { key: "status", label: { en: "Status", es: "Estado" }, value: "status", type: "badge" },
            { key: "actions", label: { en: "Actions", es: "Acciones" }, value: "actions", type: "quickMenu" },
        ],
    },
    // The server sets what a visit belongs to, and looks the order up in the caller's workspace
    beforeNew: [
        {
            type: "addValue",
            staticValues: { scope: "orders" },
            fromDbValues: [{ name: "orders", dynamicData: [{ key: "_id", value: "scopeId" }], valuesToUse: [{ key: "orderTitle", value: "title" }] }],
        },
    ],
    forms: {
        create: { values: [order, title, scheduledAt, status, notes] },
        read: { values: ["scope", "scopeId", "orderTitle", "title", "scheduledAt", "status", "notes", "tenantId", "seqId"].map((name) => ({ name })) },
        update: { values: [title, scheduledAt, status, notes] },
    },
});

export default visits;
