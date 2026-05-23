import { FaHistory } from "@react-icons/all-files/fa/FaHistory";

const queueJobHistory = {
    data: {
        name: "queueJobHistory",
        model: "queueJobHistory",
        singularName: "Queue Job History",
        pluralName: "Queue Job History",
        icon: FaHistory,
        hideFromNav: false,
        navParent: "system-admin",
    },
    preventNewItemFromCategoryPage: true,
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
                completedAt: new Date(),
                source: "server",
            },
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
                    label: "Tenant ID",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "jobId",
                    label: "Job ID",
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "queueName",
                    label: "Queue Name",
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "status",
                    label: "Status",
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "durationMs",
                    label: "Duration (ms)",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "error",
                    label: "Error",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "requestId",
                    label: "Request ID",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "jobData",
                    label: "Job Data",
                    type: "object",
                    validation: "object",
                },
                {
                    name: "returnValue",
                    label: "Return Value",
                    type: "object",
                    validation: "object",
                },
                {
                    name: "completedAt",
                    label: "Completed At",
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
            { key: "Job ID", value: "jobId" },
            { key: "Queue", value: "queueName" },
            { key: "Status", value: "status" },
            { key: "Duration (ms)", value: "durationMs" },
            { key: "Error", value: "error" },
            { key: "Completed At", value: "completedAt", type: "date" },
        ],
        pageSize: 25,
    },
};

export default queueJobHistory;
