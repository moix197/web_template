import { FaUserCog } from "@react-icons/all-files/fa/FaUserCog";

const userPreferences = {
    data: {
        name: "userPreferences",
        model: "userPreferences",
        singularName: { en: "User Preference", es: "Preferencia de Usuario" },
        pluralName: { en: "User Preferences", es: "Preferencias de Usuario" },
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
                    label: { en: "Preferences", es: "Preferencias" },
                    type: "hidden",
                    validation: "object",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "preferences",
                    label: { en: "Preferences", es: "Preferencias" },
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

    broadcastOnUpdate: false,

    itemsTable: {
        values: [
            { key: "User", label: { en: "User", es: "Usuario" }, value: "userTenantId" },
            { key: "Updated", label: { en: "Updated", es: "Actualizado" }, value: "updatedAt", type: "date" },
        ],
    },
};

export default userPreferences;
