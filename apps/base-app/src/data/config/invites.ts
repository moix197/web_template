const invites = {
    data: {
        name: "invites",
        singularName: "Invite",
        pluralName: "Invites",
        hideFromNav: true,
    },
    dataSource: {
        create: "/api/generateWorkspaceInvite",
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
        create: {
            values: [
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
                    options: "roles",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "status",
                    label: "Update Status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "accepted", name: "accepted" },
                        { value: "declined", name: "declined" },
                        { value: "revoked", name: "revoked" },
                        { value: "expired", name: "expired" },
                    ],
                },
            ],
        },
    },
};

export default invites;
