import { FaUserCog } from "@react-icons/all-files/fa/FaUserCog";

const userPreferences = {
    data: {
        name: "userPreferences",
        model: "userPreferences",
        singularName: "User Preference",
        pluralName: "User Preferences",
        icon: FaUserCog,
        hideFromNav: true,
    },

    // Auto-populate user and tenant info from session (never from request body)
    beforeNew: [
        {
            type: "addValue",
            userValues: {
                userTenantId: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
            },
        },
        {
            type: "preventDuplicateCreate",
            category: "userPreferences",
            matchFields: {
                userTenantId: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
            },
            errorMessage: "A preferences document already exists for this user",
        },
    ],

    forms: {
        read: {
            values: [
                { name: "preferences" },
                { name: "userTenantId" },
                { name: "seqId" },
                { name: "_id" },
            ],
        },
        create: {
            values: [
                {
                    name: "preferences",
                    label: "Preferences",
                    type: "hidden",
                    validation: "object",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "preferences",
                    label: "Preferences",
                    type: "hidden",
                    validation: "object",
                },
            ],
        },
    },

    optimisticUpdate: {
        enabled: true,
        retryOnError: true,
        debounceMs: 300,
    },

    itemsTable: {
        values: [
            { key: "User", value: "userTenantId" },
            { key: "Updated", value: "updatedAt", type: "date" },
        ],
    },
};

export default userPreferences;
