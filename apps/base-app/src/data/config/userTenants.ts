const userTenants = {
    data: {
        name: "userTenants",
        singularName: "Member",
        pluralName: "Members",
        hideFromNav: true,
    },
    itemsTable: {
        values: ["account", "role", "status"],
    },
    forms: {
        new: [{}],
        read: {
            values: [
                { name: "role" },
                { name: "displayName" },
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
                    options: [
                        { value: "viewer", name: "Viewer" },
                        { value: "member", name: "Member" },
                        { value: "admin", name: "Admin" },
                        { value: "owner", name: "Owner" },
                    ],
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
