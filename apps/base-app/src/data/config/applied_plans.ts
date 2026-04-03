import { FaFileContract } from "@react-icons/all-files/fa/FaFileContract";

const applied_plans = {
    data: {
        name: "applied_plans",
        singularName: "Applied Plan",
        pluralName: "Applied Plans",
        icon: FaFileContract,
        hideFromNav: true, // Managed through parent project items
        scope: "related",
    },

    itemsTable: {
        values: [
            { key: "Plan", value: "planName", className: "col-span-2" },
            {
                key: "Base Price",
                value: "basePrice",
                className: "justify-center",
            },
            {
                key: "Agreed Total",
                value: "agreedTotal",
                className: "justify-center",
            },
            {
                key: "Balance Due",
                value: "balanceDue",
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
                status: "active", // Always active on creation
                appliedAt: new Date(),
                customPricing: false,
                depositReceived: false,
            },
            fromDbValues: [
                // Validate project exists + fetch title for downstream hooks
                {
                    name: "projects",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "scopeId",
                        },
                    ],
                    skipNotFound: false,
                    valuesToUse: [
                        { key: "projectTitle", value: "title" },
                    ],
                },
                // Validate plan exists + enrich with snapshot data
                {
                    name: "plans",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "planId",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "planName",
                            value: "name",
                        },
                        {
                            key: "planDescription",
                            value: "description",
                        },
                        {
                            key: "basePrice",
                            value: "price",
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
                            key: "totalPrice",
                            value: "totalPrice",
                        },
                        {
                            key: "currency",
                            value: "currency",
                        },
                    ],
                },
            ],
        },
    ],

    afterNew: [
        // GUARD: Must remain at index 0. Checks if any plan (any status) was ever
        // applied to this project. committedReadCb won't see the just-created plan
        // (uncommitted), so this only finds previously committed plans.
        // If found → _guard_existingPlanId is set → newItemsFromArray hooks are skipped.
        // If not found → first plan ever → cascading creation proceeds.
        {
            type: "addValue",
            fromDbValues: [
                {
                    name: "applied_plans",
                    dynamicData: [{ key: "scopeId", value: "scopeId" }],
                    skipNotFound: true,
                    valuesToUse: [
                        { key: "_guard_existingPlanId", value: "_id" },
                    ],
                },
            ],
        },
        {
            type: "newItem",
            category: "relationships",
            staticValues: {
                rel: "applied_to",
                "from.kind": "applied_plans",
            },
            insertedItemValues: {
                "from.id": "_id", // Applied plan ID
                "to.id": "scopeId", // Parent ID (project, subscription, etc.)
                "to.kind": "scope", // Gets value from applied_plan.scope field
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
                "from.id": "_id", // Delete relationships where applied_plan is the "from" side
                "from.kind": "applied_plans",
            },
        },
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "to.id": "_id", // Delete relationships where applied_plan is the "to" side
                "to.kind": "applied_plans",
            },
        },
    ],

    forms: {
        read: {
            values: [
                { name: "scope" },
                { name: "scopeId" },
                { name: "planName" },
                { name: "planDescription" },
                { name: "basePrice" },
                { name: "taxSnapshot" },
                { name: "discountSnapshot" },
                { name: "currency" },
                { name: "totalPrice" },
                { name: "customPricing" },
                { name: "agreedTotal" },
                { name: "balanceDue" },
                { name: "depositAmount" },
                { name: "depositReceived" },
                { name: "status" },
                { name: "appliedByDisplay" },
                { name: "appliedAt" },
                { name: "notes" },
                { name: "projectTitle" },
            ],
        },
        create: {
            values: [
                {
                    name: "planId",
                    label: "Select Plan",
                    allowAddNew: true,
                    type: "searchableSelect",
                    validation: "text",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "name",
                    options: "plans",
                    optionsFilter: {
                        key: "status",
                        value: "active",
                    },
                },
                {
                    name: "notes",
                    label: "Notes (Optional)",
                    placeholder: "Add any notes about this plan application",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "basePrice",
                    type: "hidden",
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
                    name: "totalPrice",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "currency",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "basePrice",
                    label: "Base Price",
                    placeholder: "Enter the base price",
                    type: "number",
                    validation: "price",
                },
                {
                    name: "taxSnapshot",
                    label: "Tax %",
                    placeholder: "Enter the tax percentage",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "discountSnapshot",
                    label: "Discount %",
                    placeholder: "Enter the discount percentage",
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
                        tax: "taxSnapshot",
                        discount: "discountSnapshot",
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
                    placeholder: "Add any notes about this plan",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
        },
    },
};

export default applied_plans;
