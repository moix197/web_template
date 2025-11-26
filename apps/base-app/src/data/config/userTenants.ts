const userTenants = {
    data: {
        name: "userTenants",
        singularName: "Member",
        pluralName: "Members",
        hideFromNav: true,
        scope: "all",
    },
    itemsTable: {
        values: ["account", "role", "status"],
    },
    forms: {
        create: {
            values: [{}],
        },
        read: {
            values: [
                { name: "role" },
                { name: "display" },
                { name: "status" },
                { name: "userId" },
            ],
        },
        update: {
            values: [
                {
                    name: "role",
                    label: "Role",
                    type: "select",
                    validation: "text",
                    options: "roles",
                },
                {
                    name: "status",
                    label: "Status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "invited", name: "Invited" },
                        { value: "active", name: "active" },
                        { value: "banned", name: "Banned" },
                        { value: "paused", name: "Paused" },
                    ],
                },
            ],
        },
    },
};

export default userTenants;
