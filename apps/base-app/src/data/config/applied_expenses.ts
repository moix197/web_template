import { GiPayMoney } from "@react-icons/all-files/gi/GiPayMoney";

const applied_expenses = {
    data: {
        name: "applied_expenses",
        singularName: "Applied Expense",
        pluralName: "Applied Expenses",
        icon: GiPayMoney,
        hideFromNav: true,
        scope: "related",
    },

    itemsTable: {
        values: [
            {
                key: "Expense",
                value: "expenseTitle",
                className: "col-span-2",
            },
            {
                key: "Category",
                value: "category",
                className: "justify-center",
            },
            {
                key: "Amount",
                value: "amountSnapshot",
                className: "justify-center",
            },
            {
                key: "Qty",
                value: "quantity",
                className: "justify-center",
            },
            {
                key: "Total",
                value: "totalAmount",
                className: "justify-center",
            },
            {
                key: "Status",
                value: "status",
                className: "justify-center",
            },
            {
                key: "Actions",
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
                appliedAt: new Date(),
                customPricing: false,
            },
            fromDbValues: [
                // Validate that the scope item exists
                {
                    name: "projects",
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
                    label: "Select Expense",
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
                    label: "Quantity",
                    placeholder: "Enter quantity",
                    type: "number",
                    defaultValue: 1,
                    validation: "number",
                },
                {
                    name: "notes",
                    label: "Notes (Optional)",
                    placeholder: "Add any notes about this expense",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "scope",
                    type: "hidden",
                    defaultValue: "projects",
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
                    label: "Unit Amount",
                    placeholder: "Enter the unit amount",
                    type: "number",
                    validation: "price",
                },
                {
                    name: "quantity",
                    label: "Quantity",
                    placeholder: "Enter quantity",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "totalAmount",
                    label: "Total Amount (Auto-calculated)",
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
                    label: "Custom Pricing",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: false, name: "No (Use Calculated)" },
                        { value: true, name: "Yes (Manual Pricing)" },
                    ],
                },
                {
                    name: "status",
                    label: "Status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "active", name: "Active" },
                        { value: "cancelled", name: "Cancelled" },
                    ],
                },
                {
                    name: "notes",
                    label: "Notes",
                    placeholder: "Add any notes about this expense",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
        },
    },
};

export default applied_expenses;
