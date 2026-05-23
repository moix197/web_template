import { FaClipboardList } from "@react-icons/all-files/fa/FaClipboardList";

const userActivity = {
    data: {
        name: "userActivity",
        model: "userActivity",
        singularName: "User Activity",
        pluralName: "User Activity",
        icon: FaClipboardList,
        hideFromNav: false,
        navParent: "system-admin",
    },
    preventNewItemFromCategoryPage: true,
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
                recordedAt: new Date(),
                source: "server",
            },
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
                { name: "metadata" },
                { name: "recordedAt" },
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
                    name: "category",
                    label: "Category",
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "action",
                    label: "Action",
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "source",
                    label: "Source",
                    type: "text",
                    validation: "text",
                    required: true,
                },
                {
                    name: "userId",
                    label: "User ID",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "userTenantId",
                    label: "User Tenant ID",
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
                    name: "durationMs",
                    label: "Duration (ms)",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "metadata",
                    label: "Metadata",
                    type: "object",
                    validation: "object",
                },
                {
                    name: "recordedAt",
                    label: "Recorded At",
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
            { key: "Category", value: "category" },
            { key: "Action", value: "action" },
            { key: "Source", value: "source" },
            { key: "User Tenant", value: "userTenantId" },
            { key: "Duration (ms)", value: "durationMs" },
            { key: "Recorded At", value: "recordedAt", type: "date" },
        ],
        pageSize: 25,
    },
};

export default userActivity;
