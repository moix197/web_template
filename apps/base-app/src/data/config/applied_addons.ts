import { FaPlus } from "@react-icons/all-files/fa/FaPlus";

const applied_addons = {
    data: {
        name: "applied_addons",
        singularName: "Applied Addon",
        pluralName: "Applied Addons",
        icon: FaPlus,
        hideFromNav: true, // Like memberships/interests - managed through parent items
    },

    itemsTable: {
        values: [
            { key: "Addon", value: "addonName", className: "col-span-2" },
            { key: "Qty", value: "quantity", className: "justify-center" },
            {
                key: "Price",
                value: "priceSnapshot",
                className: "justify-center",
            },
            {
                key: "Total",
                value: "totalPrice",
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
                status: "pending",
                appliedAt: new Date(),
            },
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
                    label: "Select Addon",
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
                    label: "Quantity",
                    placeholder: "Enter quantity",
                    type: "number",
                    defaultValue: 1,
                    validation: "number",
                },
                {
                    name: "notes",
                    label: "Notes (Optional)",
                    placeholder: "Add any notes about this addon",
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
                    label: "Quantity",
                    placeholder: "Enter quantity",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "priceSnapshot",
                    label: "base Price",
                    placeholder: "Enter the base price",
                    type: "number",
                    validation: "price",
                },
                {
                    name: "taxSnapshot",
                    label: "tax %",
                    placeholder: "Enter the plan tax here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "discountSnapshot",
                    label: "discount %",
                    placeholder: "Enter the plan discount here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "totalPrice",
                    label: "Total Price (Auto-calculated)",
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
                    label: "Status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "pending", name: "Pending" },
                        { value: "active", name: "Active" },
                        { value: "cancelled", name: "Cancelled" },
                    ],
                },
                {
                    name: "notes",
                    label: "Notes",
                    placeholder: "Add any notes about this addon",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
        },
    },
};

export default applied_addons;
