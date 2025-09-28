const invites = {
    data: {
        name: "invites",
        singularName: "Invite",
        pluralName: "Invites",
        hideFromNav: true,
    },
    endpoints: {
        new: "/api/generateWorkspaceInvite",
    },
    itemsTable: {
        values: [
            {
                key: "Email",
                value: "account",
            },
            {
                key: "role",
                value: "role",
            },
            {
                key: "status",
                value: "status",
            },
            {
                key: "expires at",
                value: "expiresAt",
                className: "",
            },
        ],
    },
    beforeNew: [
        {
            type: "addValue",
            modifiedValues: [
                {
                    name: "expiresAt",
                    rule: "futureDate",
                    days: 14,
                },
            ],
            userValues: {
                createdBy: "userTenant._id",
                "createdByDisplay.name": "userTenant.display.name",
                "createdByDisplay.email": "userTenant.display.email",
            },
            staticValues: {
                status: "pending",
            },
        },
    ],
    forms: {
        read: {
            values: [
                { name: "role" },
                { name: "account" },
                { name: "status" },
                { name: "account" },
                { name: "expiresAt" },
            ],
        },
        new: [
            {
                name: "account",
                label: "Invitee Email",
                placeholder: "Enter the invited user email here",
                type: "text",
                validation: "email",
            },
            {
                name: "role",
                label: "Role",
                type: "select",
                validation: "text",
                defaultValue: "user",
                options: [
                    { value: "visitor", name: "Visitor" },
                    { value: "user", name: "User" },
                    { value: "admin", name: "Admin" },
                ],
            },
        ],
        update: {
            values: [
                {
                    name: "status",
                    label: "Update Status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "used", name: "used" },
                        { value: "cancelled", name: "cancelled" },
                    ],
                },
            ],
        },
    },
};

export default invites;
