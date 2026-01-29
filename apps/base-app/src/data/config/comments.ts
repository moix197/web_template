const comments = {
    data: {
        name: "comments",
        singularName: "Comment",
        pluralName: "Comments",
        hideFromNav: true,
        scope: "related",
    },
    beforeNew: [
        {
            type: "addValue",
            userValues: {
                createdBy: "userTenant._id",
                "createdByDisplay.name": "userTenant.display.name",
                "createdByDisplay.email": "userTenant.display.email",
                tenantId: "userTenant.tenantId",
            },
        },
    ],
    afterNew: [
        /*{
            type: "sendNotification",
            recipients: {
                type: "relatedMembers",
                relationField: "scopeId",
                scope: "scope",
            },
            notification: {
                title: "New comment",
                message: "{createdByDisplay.name} commented",
                type: "info",
                priority: "low",
                linkTo: {
                    category: "{scope}",
                    itemId: "scopeId",
                },
            },
        },*/
        {
            type: "sendNotification",
            recipients: {
                type: "specificUsers",
                fields: ["mentions.*.subjectId"],
            },
            notification: {
                title: "You were mentioned",
                message: "{createdByDisplay.name} mentioned you in a comment",
                type: "info",
                priority: "normal",
                linkTo: {
                    category: "{scope}",
                    itemId: "scopeId",
                },
            },
        },
    ],
    afterDelete: [
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "from.id": "_id",
                "from.kind": "comments",
            },
        },
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "to.id": "_id",
                "to.kind": "comments",
            },
        },
    ],
    forms: {
        read: {
            values: [
                { name: "_id" },
                { name: "tenantId" },
                { name: "scope" },
                { name: "scopeId" },
                { name: "parentId" },
                { name: "createdAt" },
                { name: "body" },
                { name: "visibilityy" },
                { name: "createdBy" },
                { name: "createdByDisplay" },
            ],
        },
        create: {
            values: [
                {
                    name: "scope",
                    type: "hidden",
                    validation: "text",
                },
                {
                    name: "scopeId",
                    type: "hidden",
                    validation: "text",
                },
                {
                    name: "parentId",
                    type: "hidden",
                    validation: "text",
                },
                {
                    name: "body",
                    label: "Comment",
                    type: "textarea",
                    validation: "richText",
                    placeholder: "Write a comment...",
                },
                {
                    name: "mentions",
                    type: "hidden",
                    validation: "mentionsArray",
                },
                {
                    name: "visibility",
                    label: "Visibility",
                    type: "select",
                    validation: "text",
                    defaultValue: "team",
                    options: [
                        { value: "internal", name: "Internal Only" },
                        { value: "team", name: "Team" },
                        { value: "assignees", name: "Assignees Only" },
                        { value: "client", name: "Visible to Client" },
                    ],
                },
            ],
        },
        update: {
            values: [
                {
                    name: "body",
                    label: "Comment",
                    type: "textarea",
                    validation: "richText",
                },
                {
                    name: "visibility",
                    label: "Visibility",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "internal", name: "Internal Only" },
                        { value: "team", name: "Team" },
                        { value: "assignees", name: "Assignees Only" },
                        { value: "client", name: "Visible to Client" },
                    ],
                },
            ],
        },
    },
};

export default comments;
