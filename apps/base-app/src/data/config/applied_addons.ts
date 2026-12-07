import { defineCategoryConfig } from "@moix197/helpers";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";

const applied_addons = defineCategoryConfig({
    data: {
        name: "applied_addons",
        singularName: { en: "Applied Addon", es: "Complemento Aplicado" },
        pluralName: { en: "Applied Addons", es: "Complementos Aplicados" },
        icon: FaPlus,
        hideFromNav: true, // Like memberships/interests - managed through parent items
    },

    itemsTable: {
        values: [
            { key: "Addon", label: { en: "Addon", es: "Complemento" }, value: "addonName", className: "col-span-2" },
            { key: "Qty", label: { en: "Qty", es: "Cant." }, value: "quantity", className: "justify-center" },
            {
                key: "Price",
                label: { en: "Price", es: "Precio" },
                value: "priceSnapshot",
                className: "justify-center",
            },
            {
                key: "Total",
                label: { en: "Total", es: "Total" },
                value: "totalPrice",
                className: "justify-center",
            },
            {
                key: "Status",
                label: { en: "Status", es: "Estado" },
                value: "status",
                className: "justify-center",
            },
            {
                key: "Actions",
                label: { en: "Actions", es: "Acciones" },
                value: "actions",
                type: "quickMenu",
                className: "sm:justify-center",
            },
        ],
    },

    beforeNew: [
        {
            type: "addValue",
            userValues: {
                appliedBy: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
                "appliedByDisplay.name": "userTenant.display.name",
                "appliedByDisplay.email": "userTenant.display.email",
            },
            staticValues: {
                status: "pending",
            },
            modifiedValues: [{ name: "appliedAt", rule: "now" }],
            fromDbValues: [
                // Validate that the scope item exists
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
                // Validate addon exists + enrich with snapshot data
                {
                    name: "addons",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "addonId",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "addonName",
                            value: "name",
                        },
                        {
                            key: "addonDescription",
                            value: "description",
                        },
                        {
                            key: "priceSnapshot",
                            value: "basePrice",
                        },
                        {
                            key: "taxSnapshot",
                            value: "tax",
                        },
                        {
                            key: "totalPrice",
                            value: "totalPrice",
                        },
                        {
                            key: "taxSnapshot",
                            value: "tax",
                        },
                        {
                            key: "discountSnapshot",
                            value: "discount",
                        },
                        {
                            key: "currency",
                            value: "currency",
                        },
                        {
                            key: "unit",
                            value: "unit",
                        },
                    ],
                },
            ],
        },
    ],

    afterNew: [
        {
            type: "newItem",
            category: "relationships",
            staticValues: {
                rel: "applied_to",
                "from.kind": "applied_addons",
            },
            insertedItemValues: {
                "from.id": "_id", // Applied addon ID
                "to.id": "scopeId", // Parent ID (project, subscription, etc.)
                "to.kind": "scope", // Gets value from applied_addon.scope field
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
        },
    ],

    afterDelete: [
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "from.id": "_id", // Delete relationships where applied_addon is the "from" side
                "from.kind": "applied_addons",
            },
        },
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "to.id": "_id", // Delete relationships where applied_addon is the "to" side
                "to.kind": "applied_addons",
            },
        },
    ],

    forms: {
        read: {
            values: [
                { name: "scope" },
                { name: "scopeId" },
                { name: "addonName" },
                { name: "addonDescription" },
                { name: "priceSnapshot" },
                { name: "taxSnapshot" },
                { name: "discountSnapshot" },
                { name: "currency" },
                { name: "unit" },
                { name: "quantity" },
                { name: "totalPrice" },
                { name: "status" },
                { name: "appliedByDisplay" },
                { name: "appliedAt" },
                { name: "notes" },
            ],
        },
        create: {
            values: [
                {
                    name: "addonId",
                    label: { en: "Select Addon", es: "Seleccionar Complemento" },
                    type: "searchableSelect",
                    allowAddNew: true,
                    validation: "text",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "name",
                    options: "addons",
                    optionsFilter: {
                        key: "status",
                        value: "active",
                    },
                    required: true,
                },
                {
                    name: "quantity",
                    label: { en: "Quantity", es: "Cantidad" },
                    placeholder: { en: "Enter quantity", es: "Ingresa la cantidad" },
                    type: "number",
                    defaultValue: 1,
                    validation: "number",
                },
                {
                    name: "notes",
                    label: { en: "Notes (Optional)", es: "Notas (Opcional)" },
                    placeholder: {
                        en: "Add any notes about this addon",
                        es: "Agrega cualquier nota sobre este complemento",
                    },
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "totalPrice",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "unit",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "priceSnapshot",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "taxSnapshot",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "discountSnapshot",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "scopeId",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "scope",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "quantity",
                    label: { en: "Quantity", es: "Cantidad" },
                    placeholder: { en: "Enter quantity", es: "Ingresa la cantidad" },
                    type: "number",
                    validation: "number",
                },
                {
                    name: "priceSnapshot",
                    label: { en: "Base Price", es: "Precio Base" },
                    placeholder: { en: "Enter the base price", es: "Ingresa el precio base" },
                    type: "number",
                    validation: "price",
                },
                {
                    name: "taxSnapshot",
                    label: { en: "Tax %", es: "Impuesto %" },
                    placeholder: { en: "Enter the plan tax here", es: "Ingresa el impuesto del plan aquí" },
                    type: "number",
                    validation: "number",
                },
                {
                    name: "discountSnapshot",
                    label: { en: "Discount %", es: "Descuento %" },
                    placeholder: { en: "Enter the plan discount here", es: "Ingresa el descuento del plan aquí" },
                    type: "number",
                    validation: "number",
                },
                {
                    name: "totalPrice",
                    label: { en: "Total Price (Auto-calculated)", es: "Precio Total (Auto-calculado)" },
                    type: "calculated",
                    calculation: "priceWithTaxDiscountAndQuantity",
                    calculationFields: {
                        basePrice: "priceSnapshot",
                        tax: "taxSnapshot",
                        discount: "discountSnapshot",
                        quantity: "quantity",
                        currency: "currency",
                    },
                    validation: "price",
                },
                {
                    name: "status",
                    label: { en: "Status", es: "Estado" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "pending", name: { en: "Pending", es: "Pendiente" } },
                        { value: "active", name: { en: "Active", es: "Activo" } },
                        { value: "cancelled", name: { en: "Cancelled", es: "Cancelado" } },
                    ],
                },
                {
                    name: "notes",
                    label: { en: "Notes", es: "Notas" },
                    placeholder: {
                        en: "Add any notes about this addon",
                        es: "Agrega cualquier nota sobre este complemento",
                    },
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
        },
    },
});

export default applied_addons;
