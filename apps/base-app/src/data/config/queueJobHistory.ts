import { FaHistory } from "@react-icons/all-files/fa/FaHistory";
import { defineCategoryConfig } from "@moix197/helpers";

// jobData/returnValue are written by the server and PII-sanitised in
// writeJobHistory, and real job payloads are deeper and hold arrays. The
// `$` / `__` key rejections and the size cap still apply.
const SERVER_WRITTEN_OBJECT_RULE = { maxDepth: 8, allowArrays: true };

const queueJobHistory = defineCategoryConfig({
    data: {
        name: "queueJobHistory",
        model: "queueJobHistory",
        singularName: { en: "Queue Job History", es: "Historial de trabajos en cola" },
        pluralName: { en: "Queue Job History", es: "Historial de trabajos en cola" },
        icon: FaHistory,
        hideFromNav: false,
        navParent: "system-admin",
    },
    preventNewItemFromCategoryPage: true,
    // Records are kept (the model refuses deletes too, see lib/keptRecords).
    preventDelete: true,
    dataSource: {
        getAll: "/api/admin/queue-history",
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
            modifiedValues: [{ name: "completedAt", rule: "now" }],
        },
    ],

    forms: {
        read: {
            values: [
                { name: "jobId" },
                { name: "queueName" },
                { name: "status" },
                { name: "tenantId" },
                { name: "requestId" },
                { name: "durationMs" },
                { name: "error" },
                { name: "jobData" },
                { name: "returnValue" },
                { name: "completedAt" },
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
                    name: "jobId",
                    label: { en: "Job ID", es: "ID del trabajo" },
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "queueName",
                    label: { en: "Queue Name", es: "Nombre de la cola" },
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "status",
                    label: { en: "Status", es: "Estado" },
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "durationMs",
                    label: { en: "Duration (ms)", es: "Duración (ms)" },
                    type: "number",
                    validation: "number",
                },
                {
                    name: "error",
                    label: { en: "Error", es: "Error" },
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
                    name: "jobData",
                    label: { en: "Job Data", es: "Datos del trabajo" },
                    type: "object",
                    validation: "object",
                    ...SERVER_WRITTEN_OBJECT_RULE,
                },
                {
                    name: "returnValue",
                    label: { en: "Return Value", es: "Valor de retorno" },
                    type: "object",
                    validation: "object",
                    ...SERVER_WRITTEN_OBJECT_RULE,
                },
                {
                    name: "completedAt",
                    label: { en: "Completed At", es: "Completado el" },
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
            { key: "Job ID", value: "jobId", label: { en: "Job ID", es: "ID del trabajo" } },
            { key: "Queue", value: "queueName", label: { en: "Queue", es: "Cola" } },
            { key: "Status", value: "status", label: { en: "Status", es: "Estado" } },
            { key: "Duration (ms)", value: "durationMs", label: { en: "Duration (ms)", es: "Duración (ms)" } },
            { key: "Error", value: "error", label: { en: "Error", es: "Error" } },
            { key: "Completed At", value: "completedAt", type: "date", label: { en: "Completed At", es: "Completado el" } },
        ],
        pageSize: 25,
    },
});

export default queueJobHistory;
