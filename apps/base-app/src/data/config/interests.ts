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
            afterUpdate: [
                // When accepted → create membership (existing "newItem" hook)
                {
                    type: "newItem",
                    condition: {
                        path: "status",
                        equals: "accepted",
                    },
                    category: "memberships",
                    staticValues: {
                        respondedAt: new Date(),
                    },
                },
                // When accepted → add timestamp (existing "addValue" hook)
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
