import { FaHandPaper } from "@react-icons/all-files/fa/FaHandPaper";

const interests = {
    data: {
        name: "interests",
        singularName: "Interest",
        pluralName: "Interests",
        icon: FaHandPaper,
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
    // Use existing hooks: newItem + addValue
    forms: {
        read: { values: [{ name: "status" }, { name: "userDisplay" }] },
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
            ],
            values: [
                {
                    name: "status",
                    label: "Status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "pending", name: "Pending" },
                        { value: "accepted", name: "Accepted" },
                        { value: "declined", name: "Declined" },
                    ],
                },
                {
                    name: "responseNote",
                    label: "Response Note",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
        },
    },
};

export default interests;
