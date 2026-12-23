import { defineCategoryConfig } from "@moix197/helpers";
import { FaUsers } from "@react-icons/all-files/fa/FaUsers";

const users = defineCategoryConfig({
    data: {
        name: "users",
        singularName: { en: "user", es: "usuario" },
        pluralName: { en: "users", es: "usuarios" },
        icon: FaUsers,
        hideFromNav: true,
    },
    requiresActiveTenant: false, // Bootstrap category — can be created with no active tenant
    // Deleted user: drop every live socket (all tenants).
    afterDelete: [{ type: "disconnectRealtimeUser", by: "userId", field: "_id" }],
    access: {
        system: {
            create: ["owner"],
            read: ["owner"],
            update: ["owner"],
            delete: ["owner"],
        },
        tenant: {
            create: ["owner"],
            read: ["owner"],
            update: ["owner"],
            delete: ["owner"],
        },
    },
    itemsTable: {
        values: ["account", "role"],
        indexValueName: "",
    },
    forms: {
        defaultValues: {
            isActive: false,
        },
        create: {
            values: [],
        },
        update: {
            // Never add `role` here: it is the platform-wide system role, and any
            // workspace owner holding "*" can write this form's fields on their own user.
            values: [
                {
                    name: "name",
                    label: { en: "User Name", es: "Nombre del Usuario" },
                    placeholder: {
                        en: "Enter the user name here",
                        es: "Ingresa el nombre del usuario aquí",
                    },
                    type: "text",
                    validation: "text",
                },
            ],
        },
    },
});

export default users;
