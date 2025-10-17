import { FaHandPaper } from "@react-icons/all-files/fa/FaHandPaper";

const interests = {
    data: {
        name: "interests",
        singularName: "Interest",
        pluralName: "Interests",
        icon: FaHandPaper,
        hideFromNav: true,
    },

    // Use existing "addValue" hook
    beforeNew: [
        {
            type: "addValue",
            userValues: {
                userTenantId: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
                "userDisplay.name": "userTenant.display.name",
                "userDisplay.email": "userTenant.display.email",
            },
            staticValues: {
                status: "pending",
            },
            fromDbValues: [
                {
                    name: "{scope}", // Dynamic: uses scope field value
                    dynamicData: [
                        {
                            key: "_id",
                            value: "scopeId",
                        },
                    ],
                    skipNotFound: false, // Throws error if scopeId not found
                    valuesToUse: [], // Just validate, don't extract values
                },
            ],
        },
    ],

    afterNew: [
        // First: Fetch the owner/creator from the scoped item
        {
            type: "addValue",
            fromDbValues: [
                {
                    name: "{scope}", // Dynamic: uses scope field value (tasks, projects, etc.)
                    dynamicData: [
                        {
                            key: "_id",
                            value: "scopeId",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "_scopeItemCreatedBy", // Store owner ID with underscore prefix
                            value: "createdBy", // Get createdBy from scoped item
                        },
                    ],
                },
            ],
        },
        // Then: Send notification to the owner
        {
            type: "sendNotification",
            recipients: {
                type: "specificUsers",
                fields: ["_scopeItemCreatedBy"], // Now this field exists!
            },
            notification: {
                title: "New Application Received",
                message: "{userDisplay.name} applied for your task",
                type: "info",
                priority: "high",
                linkTo: {
                    category: "{scope}",
                    itemId: "scopeId",
                },
            },
        },
    ],

    // Use existing hooks: newItem + addValue
    forms: {
        read: {
            values: [
                { name: "status" },
                { name: "userDisplay" },
                { name: "scope" },
                { name: "scopeId" },
            ],
        },
        new: [
            /* { name: "scope", type: "hidden", validation: "text" },
            { name: "scopeId", type: "hidden", validation: "text" },
            {
                name: "note",
                label: "Why are you interested?",
                type: "textarea",
                validation: "textAllowEmptyString",
                placeholder: "Share your experience or availability...",
            },*/
            { name: "scopeId", type: "hidden", validation: "text" },
            { name: "scope", type: "hidden", validation: "text" },
        ],
        update: {
            hideForm: true,
            // Trigger parent hooks when status changes to accepted
            triggerParentHooks: {
                when: {
                    field: "status",
                    equals: "accepted",
                },
                parentField: "scope", // Field containing parent category name
                parentIdField: "scopeId", // Field containing parent item ID
                hookName: "onAcceptance", // Which hook to run from parent config
            },
            afterUpdate: [
                // When accepted/declined → add timestamp and responder info
                {
                    type: "addValue",
                    condition: {
                        path: "status",
                        equals: "accepted",
                    },
                    staticValues: {
                        respondedAt: new Date(),
                    },
                    userValues: {
                        respondedBy: "userTenant._id",
                        "respondedByDisplay.name": "userTenant.display.name",
                        "respondedByDisplay.email": "userTenant.display.email",
                    },
                },
                // Notify user when application is accepted
                {
                    type: "sendNotification",
                    triggerFields: ["status"],
                    condition: {
                        path: "status",
                        equals: "accepted",
                    },
                    recipients: {
                        type: "specificUsers",
                        fields: ["userTenantId"],
                    },
                    notification: {
                        title: "Application Accepted!",
                        message: "Your application has been accepted",
                        type: "success",
                        priority: "high",
                        linkTo: {
                            category: "{scope}",
                            itemId: "scopeId",
                        },
                    },
                },
                // Notify user when application is declined
                {
                    type: "sendNotification",
                    triggerFields: ["status"],
                    condition: {
                        path: "status",
                        equals: "declined",
                    },
                    recipients: {
                        type: "specificUsers",
                        fields: ["userTenantId"],
                    },
                    notification: {
                        title: "Application Update",
                        message: "Your application was not accepted this time",
                        type: "info",
                        priority: "normal",
                        linkTo: {
                            category: "{scope}",
                            itemId: "scopeId",
                        },
                    },
                },
            ],
            values: [
                {
                    name: "status",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
            ],
        },
    },
};

export default interests;
