import { FaLink } from "@react-icons/all-files/fa/FaLink";

const relationships = {
    data: {
        name: "relationships",
        model: "relationships",
        singularName: "Relationship",
        pluralName: "Relationships",
        icon: FaLink,
        scope: "all",
    },
    itemsTable: {
        values: [
            { key: "From", value: "from.kind" },
            { key: "To", value: "to.kind" },
            { key: "Type", value: "rel" },
            { key: "Created", value: "createdAt", type: "date" },
        ],
    },
    forms: {
        read: {
            values: [
                { name: "from" },
                { name: "to" },
                { name: "rel" },
                { name: "meta" },
                { name: "tenantId" },
                { name: "createdAt" },
                { name: "updatedAt" },
            ],
        },
        create: {
            values: [
                {
                    name: "from.kind",
                    label: "From Collection",
                    type: "text",
                    validation: "text",
                    required: true,
                    placeholder: "e.g., tasks, projects, weddings",
                },
                {
                    name: "from.id",
                    label: "From ID",
                    type: "text",
                    validation: "text",
                    required: true,
                    placeholder: "ObjectId of source item",
                },
                {
                    name: "to.kind",
                    label: "To Collection",
                    type: "text",
                    validation: "text",
                    required: true,
                    placeholder: "e.g., projects, weddings",
                },
                {
                    name: "to.id",
                    label: "To ID",
                    type: "text",
                    validation: "text",
                    required: true,
                    placeholder: "ObjectId of target item",
                },
                {
                    name: "rel",
                    label: "Relationship Type",
                    type: "select",
                    validation: "text",
                    required: true,
                    options: [
                        { value: "parent_of", name: "Parent Of" },
                        { value: "child_of", name: "Child Of" },
                        { value: "has_data", name: "Has Data" },
                        { value: "data_for", name: "Data For" },
                        { value: "created_from", name: "Created From" },
                        { value: "assigned_to", name: "Assigned To" },
                        { value: "references", name: "References" },
                        { value: "depends_on", name: "Depends On" },
                    ],
                },
                {
                    name: "meta",
                    label: "Metadata (JSON)",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                    placeholder: '{"segmentId": "...", "role": "primary"}',
                },
            ],
        },
        update: {
            values: [
                {
                    name: "from.kind",
                    label: "From Collection",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "from.id",
                    label: "From ID",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "to.kind",
                    label: "To Collection",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "to.id",
                    label: "To ID",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "rel",
                    label: "Relationship Type",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "parent_of", name: "Parent Of" },
                        { value: "child_of", name: "Child Of" },
                        { value: "has_data", name: "Has Data" },
                        { value: "data_for", name: "Data For" },
                        { value: "created_from", name: "Created From" },
                        { value: "assigned_to", name: "Assigned To" },
                        { value: "references", name: "References" },
                        { value: "depends_on", name: "Depends On" },
                    ],
                },
                {
                    name: "meta",
                    label: "Metadata (JSON)",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
        },
    },
    beforeNew: [
        {
            type: "addValue",
            userValues: {
                tenantId: "userTenant.tenantId",
            },
        },
    ],
};

export default relationships;
