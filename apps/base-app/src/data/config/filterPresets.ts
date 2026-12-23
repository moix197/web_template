import { FaFilter } from "@react-icons/all-files/fa/FaFilter";
import { defineCategoryConfig } from "@moix197/helpers";

const filterPresets = defineCategoryConfig({
    data: {
        name: "filterPresets",
        model: "filterPresets",
        singularName: { en: "Filter Preset", es: "Filtro guardado" },
        pluralName: { en: "Filter Presets", es: "Filtros guardados" },
        icon: FaFilter,
        hideFromNav: true,
        // Personal: owners must not get another member's presets either.
        scope: "userOnly",
    },

    // Auto-populate user and tenant info
    beforeNew: [
        {
            type: "addValue",
            userValues: {
                userTenantId: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
            },
            staticValues: {
                isDefault: false,
                isShared: false,
                visibility: "private",
            },
        },
        // Limit to 5 presets per user per category
        {
            type: "validateItemsLimit",
            category: "filterPresets",
            maxItems: 5,
            scopeFields: ["userTenantId", "tenantId", "category"],
        },
    ],

    forms: {
        read: {
            values: [
                { name: "name" },
                { name: "sortField" },
                { name: "sortOrder" },
                { name: "filters" },
                { name: "isShared" },
                { name: "isDefault" },
                { name: "seqId" },
                { name: "_id" },
            ],
        },
        create: {
            values: [
                {
                    name: "name",
                    label: { en: "Preset Name", es: "Nombre del filtro" },
                    type: "text",
                    validation: "text",
                    placeholder: {
                        en: "e.g., High Priority Tasks",
                        es: "ej.: Tareas de alta prioridad",
                    },
                    required: true,
                },
                {
                    name: "category",
                    label: { en: "Category", es: "Categoría" },
                    type: "hidden",
                    validation: "text",
                    required: true,
                },
                {
                    name: "filters",
                    label: { en: "Filters", es: "Filtros" },
                    type: "hidden",
                    validation: "object",
                    required: true,
                },
                {
                    name: "sortField",
                    label: { en: "Sort Field", es: "Campo de orden" },
                    type: "hidden",
                    validation: "text",
                },
                {
                    name: "sortOrder",
                    label: { en: "Sort Order", es: "Dirección de orden" },
                    type: "hidden",
                    validation: "text",
                },
                {
                    name: "isDefault",
                    label: { en: "Set as Default", es: "Marcar como predeterminado" },
                    type: "checkbox",
                    validation: "boolean",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "name",
                    label: { en: "Preset Name", es: "Nombre del filtro" },
                    type: "text",
                    validation: "text",
                },
                {
                    name: "isDefault",
                    label: { en: "Set as Default", es: "Marcar como predeterminado" },
                    type: "checkbox",
                    validation: "boolean",
                },
            ],
            beforeUpdate: [
                // The update carries only the changed fields: read the edited
                // preset's scope so ensureSingleDefault can resolve it.
                {
                    type: "addValue",
                    condition: { path: "isDefault", equals: true },
                    fromDbValues: [
                        {
                            name: "filterPresets",
                            dynamicData: [{ key: "_id", value: "_id" }],
                            valuesToUse: [
                                { key: "userTenantId", value: "userTenantId" },
                                { key: "category", value: "category" },
                            ],
                        },
                    ],
                },
                // Ensure only one default per user per category
                {
                    type: "ensureSingleDefault",
                    category: "filterPresets",
                    scopeFields: ["userTenantId", "tenantId", "category"],
                },
            ],
        },
    },

    optimisticUpdate: {
        enabled: true,
        retryOnError: true,
        debounceMs: 300,
    },

    // Table view (for potential management UI)
    itemsTable: {
        values: [
            { key: "Name", value: "name", label: { en: "Name", es: "Nombre" } },
            { key: "Category", value: "category", label: { en: "Category", es: "Categoría" } },
            { key: "Default", value: "isDefault", label: { en: "Default", es: "Predeterminado" } },
            { key: "Created", value: "createdAt", type: "date", label: { en: "Created", es: "Creado" } },
        ],
    },
});

export default filterPresets;
