import { FaBoxes } from "@react-icons/all-files/fa/FaBoxes";

const addons = {
    data: {
        name: "addons",
        singularName: "Addon",
        pluralName: "Addons",
        icon: FaBoxes,
        scope: "all",
    },
    postCreationBehavior: {
        action: "redirect",
        delay: 5000, // 3-second countdown
        showToast: true,
        clearForm: true,
    },
    itemsTable: {
        values: [
            { key: "name", value: "name", className: "col-span-2" },
            {
                key: "basePrice",
                value: "basePrice",
                className: "justify-center",
            },
            { key: "currency", value: "currency", className: "justify-center" },
            { key: "unit", value: "unit", className: "justify-center" },
            {
                key: "status",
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
                createdBy: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
                "createdByDisplay.name": "userTenant.display.name",
                "createdByDisplay.email": "userTenant.display.email",
            },
            staticValues: {
                status: "active",
                applicableScopes: ["projects"],
            },
        },
    ],

    forms: {
        read: {
            values: [
                { name: "name" },
                { name: "description" },
                { name: "basePrice" },
                { name: "tax" },
                { name: "discount" },
                { name: "currency" },
                { name: "unit" },
                { name: "applicableScopes" },
                { name: "status" },
                { name: "seqId" },
            ],
        },
        create: {
            values: [
                {
                    name: "name",
                    label: "Addon Name",
                    placeholder:
                        "e.g., Raw Footage, Extra Hour, Additional Photographer",
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "currency",
                    label: "Currency",
                    placeholder: "Select currency",
                    defaultValue: "USD",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "USD", name: "USD" },
                        { value: "EUR", name: "EUR" },
                        { value: "ARS", name: "ARS" },
                    ],
                },
                {
                    name: "unit",
                    label: "measurement Unit",
                    type: "select",
                    validation: "text",
                    defaultValue: "per_unit",
                    options: [
                        { value: "once", name: "Once" },
                        { value: "unit", name: "Unit" },
                        { value: "hour", name: "Hour" },
                        { value: "month", name: "monthly" },
                        { value: "year", name: "annual" },
                    ],
                },
                {
                    name: "basePrice",
                    label: "base Price",
                    placeholder: "Enter the base price",
                    type: "number",
                    validation: "price",
                },
                {
                    name: "tax",
                    label: "tax %",
                    placeholder: "Enter the plan tax here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "discount",
                    label: "discount %",
                    placeholder: "Enter the plan discount here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "totalPrice",
                    label: "Total Price (Auto-calculated)",
                    type: "calculated",
                    calculation: "priceWithTaxAndDiscount",
                    calculationFields: {
                        basePrice: "basePrice",
                        tax: "tax",
                        discount: "discount",
                        currency: "currency",
                    },
                    validation: "price",
                },

                {
                    name: "description",
                    label: "Description",
                    placeholder: "Describe what this addon includes",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "name",
                    label: "Addon Name",
                    placeholder: "e.g., Raw Footage, Extra Hour",
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "currency",
                    label: "Currency",
                    placeholder: "Select currency",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "USD", name: "USD" },
                        { value: "EUR", name: "EUR" },
                        { value: "ARS", name: "ARS" },
                    ],
                },
                {
                    name: "basePrice",
                    label: "Price",
                    placeholder: "Enter the base price",
                    type: "number",
                    validation: "price",
                },
                {
                    name: "tax",
                    label: "tax %",
                    placeholder: "Enter the plan tax here",
                    type: "number",
                    validation: "price",
                },
                {
                    name: "discount",
                    label: "discount %",
                    placeholder: "Enter the plan discount here",
                    type: "number",
                    validation: "price",
                },
                {
                    name: "totalPrice",
                    label: "Total Price (Auto-calculated)",
                    type: "calculated",
                    calculation: "priceWithTaxAndDiscount",
                    calculationFields: {
                        basePrice: "basePrice",
                        tax: "tax",
                        discount: "discount",
                        currency: "currency",
                    },
                    validation: "price",
                },
                {
                    name: "unit",
                    label: "measurement Unit",
                    type: "select",
                    validation: "text",
                    defaultValue: "per_unit",
                    options: [
                        { value: "once", name: "Once" },
                        { value: "unit", name: "Unit" },
                        { value: "hour", name: "Hour" },
                        { value: "montth", name: "monthly" },
                        { value: "year", name: "annual" },
                    ],
                },

                /*{
                    name: "applicableScopes",
                    label: "Applicable To (Optional)",
                    placeholder: "Select which categories can use this addon",
                    type: "multiValue",
                    validation: "textAllowEmptyString",
                },*/
                {
                    name: "status",
                    label: "Status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "active", name: "Active" },
                        { value: "inactive", name: "Inactive" },
                        { value: "paused", name: "Paused" },
                    ],
                },
                {
                    name: "description",
                    label: "Description",
                    placeholder: "Describe what this addon includes",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
        },
    },
};

export default addons;
