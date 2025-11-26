const checkoutSessions = {
    data: {
        name: "checkoutSessions",
        singularName: "Checkout Session",
        pluralName: "Checkout Sessions",
        hideFromNav: false, // Users should see their checkout sessions
    },
    itemsTable: {
        values: ["provider", "amount", "currency", "status", "createdAt"],
        indexValueName: "",
    },
    beforeNew: [
        {
            type: "addValue",
            modifiedValues: [
                {
                    name: "successUrl",
                    rule: "static",
                    valueToUse: `${process.env.NEXT_PUBLIC_APP_URL}/payments/success`,
                },
                {
                    name: "cancelUrl",
                    rule: "static",
                    valueToUse: `${process.env.NEXT_PUBLIC_APP_URL}/payments/cancel`,
                },
            ],
        },
    ],
    forms: {
        read: {
            values: [
                { name: "kind" },
                { name: "targetModel" },
                { name: "targetId" },
                { name: "provider" },
                { name: "currency" },
                { name: "amount" },
                { name: "approvalUrl" },
                { name: "billToId" },
                { name: "tenantId" },
                { name: "status" },
            ],
        },
        create: {
            values: [
                {
                    name: "planId",
                    label: "Select Plan",
                    type: "select",
                    validation: "text",
                    options: "plans", // Loads tenant's available plans
                },
                {
                    name: "merchantAccountId",
                    label: "Payment Provider",
                    type: "select",
                    validation: "text",
                    options: "merchantAccounts", // Loads tenant's connected providers
                },
                {
                    name: "invoiceId",
                    label: "Invoice (Optional)",
                    type: "select",
                    validation: "textAllowEmptyString",
                    options: "invoices", // If paying for specific invoice
                },
                {
                    name: "subscriptionId",
                    label: "Subscription (Optional)",
                    type: "select",
                    validation: "textAllowEmptyString",
                    options: "subscriptions", // If paying for subscription
                },
                {
                    name: "contactId",
                    label: "Customer (Optional - auto-detected for logged-in users)",
                    type: "select",
                    validation: "textAllowEmptyString",
                    options: "contacts",
                },
                {
                    name: "parentModel",
                    label: "Parent Model (Optional - defaults to Plan)",
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "parentId",
                    label: "Parent ID (Optional - defaults to Plan ID)",
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "billToModel",
                    label: "Bill To Model (Optional - auto-detected)",
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "billToId",
                    label: "Bill To ID (Optional - auto-detected)",
                    type: "text",
                    validation: "textAllowEmptyString",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "status",
                    type: "updateToggle",
                    statusLabels: [
                        "pending",
                        "approved",
                        "canceled",
                        "expired",
                    ],
                    validation: "text",
                },
            ],
        },
    },
};

export default checkoutSessions;
