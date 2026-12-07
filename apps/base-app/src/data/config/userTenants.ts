const userTenants = {
    requiresActiveTenant: false, // Bootstrap category — can be created with no active tenant
    data: {
        name: "userTenants",
        singularName: { en: "Member", es: "Miembro" },
        pluralName: { en: "Members", es: "Miembros" },
        hideFromNav: true,
        scope: "all",
    },
    // Memberships are changed one at a time; defense in depth for the membership guard below.
    disableBulkUpdate: true,
    // Role hierarchy, self-edit and last-owner rules (server-helpers membershipGuard).
    beforeDelete: [{ type: "validateMembershipChange", operation: "delete" }],
    itemsTable: {
        values: ["account", "role", "status"],
    },
    forms: {
        read: {
            values: [
                { name: "role" },
                { name: "display" },
                { name: "status" },
                { name: "userId" },
            ],
        },
        update: {
            beforeUpdate: [{ type: "validateMembershipChange", operation: "update" }],
            values: [
                {
                    name: "role",
                    label: { en: "Role", es: "Rol" },
                    type: "select",
                    validation: "text",
                    options: "roles",
                },
                {
                    name: "status",
                    label: { en: "Status", es: "Estado" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "invited", name: { en: "Invited", es: "Invitado" } },
                        { value: "active", name: { en: "Active", es: "Activo" } },
                        { value: "banned", name: { en: "Banned", es: "Bloqueado" } },
                        { value: "paused", name: { en: "Paused", es: "Pausado" } },
                    ],
                },
            ],
        },
    },
};

export default userTenants;
