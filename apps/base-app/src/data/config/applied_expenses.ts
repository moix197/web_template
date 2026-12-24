import { defineCategoryConfig } from "@moix197/helpers";
import { defaultParent, parentLookup } from "../../lib/productExtras";
import { GiPayMoney } from "@react-icons/all-files/gi/GiPayMoney";

const applied_expenses = defineCategoryConfig({
    data: {
        name: "applied_expenses",
        singularName: { en: "Applied Expense", es: "Gasto Aplicado" },
        pluralName: { en: "Applied Expenses", es: "Gastos Aplicados" },
        icon: GiPayMoney,
        hideFromNav: true,
        scope: "related",
    },

    itemsTable: {
        values: [
            {
                key: "Expense",
                label: { en: "Expense", es: "Gasto" },
                value: "expenseTitle",
                className: "col-span-2",
            },
            {
                key: "Category",
                label: { en: "Category", es: "Categoría" },
                value: "category",
                className: "justify-center",
            },
            {
                key: "Amount",
                label: { en: "Amount", es: "Monto" },
                value: "amountSnapshot",
                className: "justify-center",
            },
            {
                key: "Qty",
                label: { en: "Qty", es: "Cant." },
                value: "quantity",
                className: "justify-center",
            },
            {
                key: "Total",
                label: { en: "Total", es: "Total" },
                value: "totalAmount",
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
                status: "active",
                customPricing: false,
            },
            modifiedValues: [{ name: "appliedAt", rule: "now" }],
            fromDbValues: [
                // Validate that the scope item exists
                {
                    name: parentLookup,
                    dynamicData: [
                        {
                            key: "_id",
                            value: "scopeId",
                        },
                    ],
                    skipNotFound: false,
                    valuesToUse: [],
                },
                // Validate expense exists + enrich with snapshot data
                {
                    name: "expenses",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "expenseId",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "expenseTitle",
                            value: "title",
                        },
                        {
                            key: "amountSnapshot",
                            value: "amount",
                        },
                        {
                            key: "totalAmount",
                            value: "amount",
                        },
                        {
                            key: "currency",
                            value: "currency",
                        },
                        {
                            key: "cadence",
                            value: "cadence",
                        },
                        {
                            key: "category",
                            value: "category",
                        },
                        {
                            key: "vendorDisplay.name",
                            value: "vendorDisplay.name",
                        },
                        {
                            key: "vendorDisplay.email",
                            value: "vendorDisplay.email",
                        },
                        {
                            key: "vendorDisplay.phone",
                            value: "vendorDisplay.phone",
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
                "from.kind": "applied_expenses",
            },
            insertedItemValues: {
                "from.id": "_id",
                "to.id": "scopeId",
                "to.kind": "scope",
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
                "from.id": "_id",
                "from.kind": "applied_expenses",
            },
        },
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "to.id": "_id",
                "to.kind": "applied_expenses",
            },
        },
    ],

    forms: {
        read: {
            values: [
                { name: "scope" },
                { name: "scopeId" },
                { name: "expenseTitle" },
                { name: "amountSnapshot" },
                { name: "currency" },
                { name: "cadence" },
                { name: "category" },
                { name: "vendorDisplay" },
                { name: "quantity" },
                { name: "totalAmount" },
                { name: "customPricing" },
                { name: "status" },
                { name: "appliedByDisplay" },
                { name: "appliedAt" },
                { name: "notes" },
            ],
        },
        create: {
            values: [
                {
                    name: "expenseId",
                    label: { en: "Select Expense", es: "Seleccionar Gasto" },
                    type: "searchableSelect",
                    allowAddNew: true,
                    validation: "text",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "title",
                    options: "expenses",
                    optionsFilter: {
                        key: "status",
                        value: "posted",
                    },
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
                        en: "Add any notes about this expense",
                        es: "Agrega cualquier nota sobre este gasto",
                    },
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "scope",
                    type: "hidden",
                    defaultValue: defaultParent,
                    validation: "text",
                },
                {
                    name: "scopeId",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "amountSnapshot",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "currency",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "cadence",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "category",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "totalAmount",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "amountSnapshot",
                    label: { en: "Unit Amount", es: "Monto Unitario" },
                    placeholder: { en: "Enter the unit amount", es: "Ingresa el monto unitario" },
                    type: "number",
                    validation: "price",
                },
                {
                    name: "quantity",
                    label: { en: "Quantity", es: "Cantidad" },
                    placeholder: { en: "Enter quantity", es: "Ingresa la cantidad" },
                    type: "number",
                    validation: "number",
                },
                {
                    name: "totalAmount",
                    label: { en: "Total Amount (Auto-calculated)", es: "Monto Total (Auto-calculado)" },
                    type: "calculated",
                    calculation: "priceWithTaxDiscountAndQuantity",
                    calculationFields: {
                        basePrice: "amountSnapshot",
                        tax: "taxSnapshot",
                        discount: "discountSnapshot",
                        quantity: "quantity",
                        currency: "currency",
                    },
                    validation: "price",
                },
                {
                    name: "customPricing",
                    label: { en: "Custom Pricing", es: "Precio Personalizado" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: false, name: { en: "No (Use Calculated)", es: "No (Usar Calculado)" } },
                        { value: true, name: { en: "Yes (Manual Pricing)", es: "Sí (Precio Manual)" } },
                    ],
                },
                {
                    name: "status",
                    label: { en: "Status", es: "Estado" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "active", name: { en: "Active", es: "Activo" } },
                        { value: "cancelled", name: { en: "Cancelled", es: "Cancelado" } },
                    ],
                },
                {
                    name: "notes",
                    label: { en: "Notes", es: "Notas" },
                    placeholder: {
                        en: "Add any notes about this expense",
                        es: "Agrega cualquier nota sobre este gasto",
                    },
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
        },
    },
});

export default applied_expenses;
