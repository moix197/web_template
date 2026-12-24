import { defineCategoryConfig } from "@moix197/helpers";
import { FaClipboardList } from "@react-icons/all-files/fa/FaClipboardList";

const title = {
    name: "title",
    label: { en: "Title", es: "Título" },
    placeholder: { en: "What the customer asked for", es: "Qué pidió el cliente" },
    type: "text",
    validation: "text",
} as const;

/** Owners and members see all contacts. A role of your own needs `contacts:read` and `globalVisibility: ["contacts"]`, or its list is empty. */
const customer = {
    name: "customer",
    label: { en: "Customer", es: "Cliente" },
    type: "searchableSelect",
    validation: "objectId",
    options: "contacts",
    keyToUseAsValue: "_id",
    keyToDisplay: "displayName",
    allowAddNew: true,
    required: false,
} as const;

const status = {
    name: "status",
    label: { en: "Status", es: "Estado" },
    type: "select",
    validation: "text",
    defaultValue: "active",
    options: [
        { value: "active", name: { en: "Active", es: "Activo" } },
        { value: "on_hold", name: { en: "On hold", es: "En pausa" } },
        { value: "completed", name: { en: "Completed", es: "Completado" } },
        { value: "cancelled", name: { en: "Cancelled", es: "Cancelado" } },
    ],
} as const;

const dueAt = { name: "dueAt", label: { en: "Due date", es: "Fecha de entrega" }, type: "date", validation: "date", required: false } as const;

const notes = { name: "notes", label: { en: "Notes", es: "Notas" }, type: "textarea", validation: "textAllowEmptyString", required: false } as const;

/** Keeps the customer's name with the order, for the list. */
const customerName = {
    name: "contacts",
    dynamicData: [{ key: "_id", value: "customer" }],
    skipNotFound: true,
    valuesToUse: [{ key: "customerDisplay.name", value: "displayName" }],
} as const;

/** The columns every section of the order's page ends with. */
const lastColumns = [
    { key: "status", label: { en: "Status", es: "Estado" }, value: "status", type: "badge" },
    { key: "actions", label: { en: "Actions", es: "Acciones" }, value: "actions", type: "quickMenu" },
] as const;

/** A section of the order's page with the items that belong to it. It needs its own `itemsTable`. */
const section = { relatedValue: "scopeId", passedValue: "_id", showAtMain: true, showAsArrayList: true, useDrawerToUpdate: true, additionalDataValues: { scope: "orders" } } as const;

const orders = defineCategoryConfig({
    data: {
        name: "orders",
        singularName: { en: "Order", es: "Pedido" },
        pluralName: { en: "Orders", es: "Pedidos" },
        icon: FaClipboardList,
        scope: "all",
        navOrder: 1,
    },
    itemsTable: {
        values: [
            { key: "title", label: { en: "Title", es: "Título" }, value: "title" },
            { key: "customer", label: { en: "Customer", es: "Cliente" }, value: "customerDisplay.name" },
            { key: "dueAt", label: { en: "Due date", es: "Fecha de entrega" }, value: "dueAt", type: "date" },
            { key: "status", label: { en: "Status", es: "Estado" }, value: "status", type: "badge" },
            { key: "actions", label: { en: "Actions", es: "Acciones" }, value: "actions", type: "quickMenu" },
        ],
    },
    beforeNew: [{ type: "addValue", fromDbValues: [customerName] }],
    forms: {
        create: { values: [title, customer, status, dueAt, notes] },
        read: { values: ["title", "customer", "customerDisplay", "status", "dueAt", "notes", "tenantId", "seqId"].map((name) => ({ name })) },
        update: {
            values: [title, customer, status, dueAt, notes],
            beforeUpdate: [{ type: "addValue", triggerFields: ["customer"], fromDbValues: [customerName] }],
            related: [
                {
                    ...section,
                    name: "visits",
                    sectionTitle: { en: "Visits", es: "Visitas" },
                    sectionTitleSingular: { en: "Visit", es: "Visita" },
                    itemsTable: {
                        values: [
                            { key: "title", label: { en: "Title", es: "Título" }, value: "title" },
                            { key: "scheduledAt", label: { en: "Date", es: "Fecha" }, value: "scheduledAt", type: "date" },
                            ...lastColumns,
                        ],
                    },
                },
                {
                    ...section,
                    name: "applied_plans",
                    sectionTitle: { en: "Plans", es: "Planes" },
                    sectionTitleSingular: { en: "Plan", es: "Plan" },
                    itemsTable: {
                        values: [
                            { key: "plan", label: { en: "Plan", es: "Plan" }, value: "planName" },
                            { key: "total", label: { en: "Total", es: "Total" }, value: "totalPrice" },
                            ...lastColumns,
                        ],
                    },
                },
                {
                    ...section,
                    name: "applied_addons",
                    sectionTitle: { en: "Add-ons", es: "Complementos" },
                    sectionTitleSingular: { en: "Add-on", es: "Complemento" },
                    itemsTable: {
                        values: [
                            { key: "addon", label: { en: "Add-on", es: "Complemento" }, value: "addonName" },
                            { key: "total", label: { en: "Total", es: "Total" }, value: "totalPrice" },
                            ...lastColumns,
                        ],
                    },
                },
                {
                    ...section,
                    name: "applied_expenses",
                    sectionTitle: { en: "Expenses", es: "Gastos" },
                    sectionTitleSingular: { en: "Expense", es: "Gasto" },
                    itemsTable: {
                        values: [
                            { key: "expense", label: { en: "Expense", es: "Gasto" }, value: "expenseTitle" },
                            { key: "total", label: { en: "Total", es: "Total" }, value: "totalAmount" },
                            ...lastColumns,
                        ],
                    },
                },
            ],
        },
    },
});

export default orders;
