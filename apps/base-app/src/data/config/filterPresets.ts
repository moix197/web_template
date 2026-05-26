import { FaFilter } from "@react-icons/all-files/fa/FaFilter";

const filterPresets = {
    data: {
        name: "filterPresets",
        model: "filterPresets",
        singularName: "Filter Preset",
        pluralName: "Filter Presets",
        icon: FaFilter,
        hideFromNav: true,
    },

    // Auto-populate user and tenant info
    beforeNew: [
        {
            type: "addValue",
            userValues: {
                userTenantId: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
            },
            staticValues: {
                isDefault: false,
                isShared: false,
                visibility: "private",
            },
        },
        // Limit to 5 presets per user per category
        {
            type: "validateItemsLimit",
            maxItems: 5,
            scopeFields: ["userTenantId", "tenantId", "category"],
        },
    ],

    // Ensure only one default per user per category
    beforeUpdate: [
        {
            type: "ensureSingleDefault",
            scopeFields: ["userTenantId", "tenantId", "category"],
        },
    ],

    forms: {
        read: {
            values: [
                { name: "name" },
                { name: "sortField" },
                { name: "sortOrder" },
                { name: "filters" },
                { name: "isShared" },
                { name: "isDefault" },
                { name: "seqId" },
                { name: "_id" },
            ],
        },
        create: {
            values: [
                {
                    name: "name",
                    label: "Preset Name",
                    type: "text",
                    validation: "text",
                    placeholder: "e.g., High Priority Tasks",
                    required: true,
                },
                {
                    name: "category",
                    label: "Category",
                    type: "hidden",
                    validation: "text",
                    required: true,
                },
                {
                    name: "filters",
                    label: "Filters",
                    type: "hidden",
                    validation: "object",
                    required: true,
                },
                {
                    name: "sortField",
                    label: "Sort Field",
                    type: "hidden",
                    validation: "text",
                },
                {
                    name: "sortOrder",
                    label: "Sort Order",
                    type: "hidden",
                    validation: "text",
                },
                {
                    name: "isDefault",
                    label: "Set as Default",
                    type: "checkbox",
                    validation: "boolean",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "name",
                    label: "Preset Name",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "isDefault",
                    label: "Set as Default",
                    type: "checkbox",
                    validation: "boolean",
                },
            ],
        },
    },

    optimisticUpdate: {
        enabled: true,
        retryOnError: true,
        debounceMs: 300,
    },

    // Table view (for potential management UI)
    itemsTable: {
        values: [
            { key: "Name", value: "name" },
            { key: "Category", value: "category" },
            { key: "Default", value: "isDefault", type: "boolean" },
            { key: "Created", value: "createdAt", type: "date" },
        ],
    },
};

export default filterPresets;
