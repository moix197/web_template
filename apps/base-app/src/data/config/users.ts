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
            // Ban (or any system role change): drop every live socket so the
            // user must re-authenticate; the handshake rejects banned users.
            afterUpdate: [
                { type: "disconnectRealtimeUser", by: "userId", field: "_id", triggerFields: ["role"] },
            ],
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
                {
                    name: "role",
                    label: { en: "User Role", es: "Rol del Usuario" },
                    placeholder: {
                        en: "Enter the user role here",
                        es: "Ingresa el rol del usuario aquí",
                    },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "banned", name: { en: "Banned", es: "Bloqueado" } },
                        { value: "owner", name: { en: "Owner", es: "Propietario" } },
                        { value: "user", name: { en: "User", es: "Usuario" } },
                    ],
                },
            ],
        },
    },
});

export default users;
