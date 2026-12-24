import { defineCategoryConfig } from "@moix197/helpers";
import { FaClipboardList } from "@react-icons/all-files/fa/FaClipboardList";

const userActivity = defineCategoryConfig({
    data: {
        name: "userActivity",
        model: "userActivity",
        singularName: { en: "User Activity", es: "Actividad del usuario" },
        pluralName: { en: "User Activity", es: "Actividad del usuario" },
        icon: FaClipboardList,
        hideFromNav: false,
        navParent: "system-admin",
    },
    preventNewItemFromCategoryPage: true,
    // Records are kept (the model refuses deletes too, see lib/keptRecords).
    preventDelete: true,
    dataSource: {
        getAll: "/api/admin/user-activity",
    },

    beforeNew: [
        {
            type: "addValue",
            userValues: {
                tenantId: "userTenant.tenantId._id",
            },
            staticValues: {
                source: "server",
            },
            modifiedValues: [{ name: "recordedAt", rule: "now" }],
        },
    ],

    forms: {
        read: {
            values: [
                { name: "tenantId" },
                { name: "userTenantId" },
                { name: "userId" },
                { name: "category" },
                { name: "action" },
                { name: "source" },
                { name: "requestId" },
                { name: "durationMs" },
                { name: "outcome" },
                { name: "metadata" },
                { name: "recordedAt" },
                { name: "_id" },
            ],
        },
        create: {
            values: [
                {
                    name: "tenantId",
                    label: { en: "Tenant ID", es: "ID del workspace" },
                    type: "text",
                    validation: "text",
                },
                {
                    name: "category",
                    label: { en: "Category", es: "Categoría" },
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "action",
                    label: { en: "Action", es: "Acción" },
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "source",
                    label: { en: "Source", es: "Origen" },
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "userId",
                    label: { en: "User ID", es: "ID de usuario" },
                    type: "text",
                    validation: "text",
                },
                {
                    name: "userTenantId",
                    label: { en: "User Tenant ID", es: "ID del miembro del workspace" },
                    type: "text",
                    validation: "text",
                },
                {
                    name: "requestId",
                    label: { en: "Request ID", es: "ID de solicitud" },
                    type: "text",
                    validation: "text",
                },
                {
                    name: "durationMs",
                    label: { en: "Duration (ms)", es: "Duración (ms)" },
                    type: "number",
                    validation: "number",
                },
                {
                    name: "outcome",
                    label: { en: "Outcome", es: "Resultado" },
                    type: "text",
                    validation: "text",
                },
                {
                    name: "metadata",
                    label: { en: "Metadata", es: "Metadatos" },
                    type: "object",
                    validation: "object",
                },
                {
                    name: "recordedAt",
                    label: { en: "Recorded At", es: "Registrado el" },
                    type: "date",
                    validation: "date",
                },
            ],
        },
        update: {
            values: [],
        },
    },

    itemsTable: {
        values: [
            { key: "Category", value: "category", label: { en: "Category", es: "Categoría" } },
            { key: "Action", value: "action", label: { en: "Action", es: "Acción" } },
            { key: "Outcome", value: "outcome", label: { en: "Outcome", es: "Resultado" } },
            { key: "Source", value: "source", label: { en: "Source", es: "Origen" } },
            { key: "User Tenant", value: "userTenantId", label: { en: "User Tenant", es: "Miembro del workspace" } },
            { key: "Duration (ms)", value: "durationMs", label: { en: "Duration (ms)", es: "Duración (ms)" } },
            { key: "Recorded At", value: "recordedAt", type: "date", label: { en: "Recorded At", es: "Registrado el" } },
        ],
        pageSize: 25,
    },
});

export default userActivity;
