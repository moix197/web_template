const checkoutSessions = {
    data: {
        name: "checkoutSessions",
        singularName: { en: "Checkout Session", es: "Sesion de pago" },
        pluralName: { en: "Checkout Sessions", es: "Sesiones de pago" },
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
                    label: { en: "Select Plan", es: "Selecciona un plan" },
                    type: "select",
                    validation: "text",
                    options: "plans", // Loads tenant's available plans
                },
                {
                    name: "merchantAccountId",
                    label: { en: "Payment Provider", es: "Proveedor de pago" },
                    type: "select",
                    validation: "text",
                    options: "merchantAccounts", // Loads tenant's connected providers
                },
                {
                    name: "invoiceId",
                    label: { en: "Invoice (Optional)", es: "Factura (opcional)" },
                    type: "select",
                    validation: "textAllowEmptyString",
                    options: "invoices", // If paying for specific invoice
                },
                {
                    name: "subscriptionId",
                    label: { en: "Subscription (Optional)", es: "Suscripcion (opcional)" },
                    type: "select",
                    validation: "textAllowEmptyString",
                    options: "subscriptions", // If paying for subscription
                },
                {
                    name: "contactId",
                    label: { en: "Customer (Optional - auto-detected for logged-in users)", es: "Cliente (opcional - detectado automaticamente para usuarios autenticados)" },
                    type: "select",
                    validation: "textAllowEmptyString",
                    options: "contacts",
                },
                {
                    name: "parentModel",
                    label: { en: "Parent Model (Optional - defaults to Plan)", es: "Modelo padre (opcional - por defecto Plan)" },
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "parentId",
                    label: { en: "Parent ID (Optional - defaults to Plan ID)", es: "ID padre (opcional - por defecto ID del plan)" },
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "billToModel",
                    label: { en: "Bill To Model (Optional - auto-detected)", es: "Modelo del facturado (opcional - detectado automaticamente)" },
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "billToId",
                    label: { en: "Bill To ID (Optional - auto-detected)", es: "ID del facturado (opcional - detectado automaticamente)" },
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
