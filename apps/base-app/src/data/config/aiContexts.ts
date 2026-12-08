import { defineCategoryConfig } from "@moix197/helpers";
const aiContexts = defineCategoryConfig({
    data: {
        name: "aiContexts",
        singularName: { en: "AI Context", es: "Contexto de IA" },
        pluralName: { en: "AI Contexts", es: "Contextos de IA" },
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
                    label: { en: "AI Instructions", es: "Instrucciones de IA" },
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
                    label: { en: "AI Instructions", es: "Instrucciones de IA" },
                    maxLength: 600,
                },
                {
                    name: "status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "active", name: { en: "Active", es: "Activo" } },
                        { value: "inactive", name: { en: "Inactive", es: "Inactivo" } },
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
});

export default aiContexts;
