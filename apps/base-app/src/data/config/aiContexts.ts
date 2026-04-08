const aiContexts = {
    data: {
        name: "aiContexts",
        singularName: "AI Context",
        pluralName: "AI Contexts",
        hideFromNav: true,
    },
    preventNewItemFromCategoryPage: true,
    forms: {
        create: {
            values: [
                { name: "scope", type: "hidden", validation: "textAllowEmptyString" },
                { name: "scopeId", type: "hidden", validation: "textAllowEmptyString" },
                {
                    name: "content",
                    type: "textarea",
                    validation: "text",
                    label: "AI Instructions",
                    maxLength: 600,
                },
            ],
        },
        update: {
            values: [
                {
                    name: "content",
                    type: "textarea",
                    validation: "text",
                    label: "AI Instructions",
                    maxLength: 600,
                },
                {
                    name: "status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "active", name: "Active" },
                        { value: "inactive", name: "Inactive" },
                    ],
                },
            ],
        },
        read: {
            values: [{ name: "content" }, { name: "status" }],
        },
    },
    beforeNew: [
        {
            type: "addValue",
            userValues: {
                createdBy: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
            },
            staticValues: { status: "active" },
            fromDbValues: [
                {
                    name: "{scope}",
                    dynamicData: [{ key: "_id", value: "scopeId" }],
                    skipNotFound: false,
                    valuesToUse: [],
                },
            ],
        },
        {
            type: "preventDuplicateCreate",
            category: "aiContexts",
            matchFields: { scopeId: "scopeId", scope: "scope" },
            errorMessage: "An AI context already exists for this item",
        },
    ],
};

export default aiContexts;
