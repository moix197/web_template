import { defineCategoryConfig } from "@moix197/helpers";
import { FaLink } from "@react-icons/all-files/fa/FaLink";

const relationships = defineCategoryConfig({
    data: {
        name: "relationships",
        model: "relationships",
        singularName: { en: "Relationship", es: "Relación" },
        pluralName: { en: "Relationships", es: "Relaciones" },
        icon: FaLink,
        scope: "all",
    },
    itemsTable: {
        values: [
            { key: "From", value: "from.kind", label: { en: "From", es: "Desde" } },
            { key: "To", value: "to.kind", label: { en: "To", es: "Hacia" } },
            { key: "Type", value: "rel", label: { en: "Type", es: "Tipo" } },
            { key: "Created", value: "createdAt", type: "date", label: { en: "Created", es: "Creado" } },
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
                    label: { en: "From Collection", es: "Colección de origen" },
                    type: "text",
                    validation: "text",
                    required: true,
                    placeholder: {
                        en: "e.g., tasks, projects, weddings",
                        es: "ej.: tasks, projects, weddings",
                    },
                },
                {
                    name: "from.id",
                    label: { en: "From ID", es: "ID de origen" },
                    type: "text",
                    validation: "text",
                    required: true,
                    placeholder: {
                        en: "ObjectId of source item",
                        es: "ObjectId del elemento de origen",
                    },
                },
                {
                    name: "to.kind",
                    label: { en: "To Collection", es: "Colección de destino" },
                    type: "text",
                    validation: "text",
                    required: true,
                    placeholder: {
                        en: "e.g., projects, weddings",
                        es: "ej.: projects, weddings",
                    },
                },
                {
                    name: "to.id",
                    label: { en: "To ID", es: "ID de destino" },
                    type: "text",
                    validation: "text",
                    required: true,
                    placeholder: {
                        en: "ObjectId of target item",
                        es: "ObjectId del elemento de destino",
                    },
                },
                {
                    name: "rel",
                    label: { en: "Relationship Type", es: "Tipo de relación" },
                    type: "select",
                    validation: "text",
                    required: true,
                    options: [
                        { value: "parent_of", name: { en: "Parent Of", es: "Padre de" } },
                        { value: "child_of", name: { en: "Child Of", es: "Hijo de" } },
                        { value: "has_data", name: { en: "Has Data", es: "Tiene datos" } },
                        { value: "data_for", name: { en: "Data For", es: "Datos para" } },
                        { value: "created_from", name: { en: "Created From", es: "Creado desde" } },
                        { value: "assigned_to", name: { en: "Assigned To", es: "Asignado a" } },
                        { value: "references", name: { en: "References", es: "Referencias" } },
                        { value: "depends_on", name: { en: "Depends On", es: "Depende de" } },
                    ],
                },
                {
                    name: "meta",
                    label: { en: "Metadata (JSON)", es: "Metadatos (JSON)" },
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
                    label: { en: "From Collection", es: "Colección de origen" },
                    type: "text",
                    validation: "text",
                },
                {
                    name: "from.id",
                    label: { en: "From ID", es: "ID de origen" },
                    type: "text",
                    validation: "text",
                },
                {
                    name: "to.kind",
                    label: { en: "To Collection", es: "Colección de destino" },
                    type: "text",
                    validation: "text",
                },
                {
                    name: "to.id",
                    label: { en: "To ID", es: "ID de destino" },
                    type: "text",
                    validation: "text",
                },
                {
                    name: "rel",
                    label: { en: "Relationship Type", es: "Tipo de relación" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "parent_of", name: { en: "Parent Of", es: "Padre de" } },
                        { value: "child_of", name: { en: "Child Of", es: "Hijo de" } },
                        { value: "has_data", name: { en: "Has Data", es: "Tiene datos" } },
                        { value: "data_for", name: { en: "Data For", es: "Datos para" } },
                        { value: "created_from", name: { en: "Created From", es: "Creado desde" } },
                        { value: "assigned_to", name: { en: "Assigned To", es: "Asignado a" } },
                        { value: "references", name: { en: "References", es: "Referencias" } },
                        { value: "depends_on", name: { en: "Depends On", es: "Depende de" } },
                    ],
                },
                {
                    name: "meta",
                    label: { en: "Metadata (JSON)", es: "Metadatos (JSON)" },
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
});

export default relationships;
