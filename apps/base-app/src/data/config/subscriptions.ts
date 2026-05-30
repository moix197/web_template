const subscriptions = {
    data: {
        name: "subscriptions",
        singularName: { en: "Subscription", es: "Suscripcion" },
        pluralName: { en: "Subscriptions", es: "Suscripciones" },
        hideFromNav: true,
    },
    itemsTable: {
        values: ["name", "totalAmount"],
        indexValueName: "",
    },
    afterNew: [
        {
            type: "updateItem",
            category: "subscriptions",
            filter: {
                tenantId: "tenantId",
                parent_id: "parent_id",
                parentModel: "parentModel",
                status: "active",
                _id: { $ne: "_id" },
            },
            data: {
                status: "canceled",
                cancelAt: new Date(),
            },
        },
    ],
    forms: {
        create: {
            values: [],
        },
        read: {
            values: [
                { name: "isActive" },
                { name: "_id" },
                { name: "price" },
                { name: "currency" },
                { name: "planId" },
                { name: "parent_id" },
                { name: "tenantId" },
                { name: "ownerType" },
                { name: "planName" },
                { name: "interval" },
                { name: "status" },
                { name: "cancelAt" },
                { name: "scheduledActivationDate" },
            ],
        },
        update: {
            /* related: [
                {*/
            /*name: "transactions",
                    relatedValue: "paymentId",
                    passedValue: "_id",
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: ["transactionId", "amount", "status"],
                    },*/
            /*newItem: {
							amount: "0",
							paymentMethod: null,
							status: "pending",
							transactionId: "0f",
						},*/
            /*},
            ],*/

            /*arrayList: [
					{
						name: "transactions",
						sectionTitle: "Transactions",
						itemsTable: {
							values: ["transactionId", "amount", "paymentMethod"],
							indexValueName: "transaction",
						},
						newItem: {
							title: "My Title",
							type: "page",
							content: "New Page content",
						},
					},
				],*/

            values: [
                {
                    name: "plans",
                    label: { en: "Plan", es: "Plan" },
                    type: "select",
                    validation: "text",
                    options: "system.plans",
                },
                {
                    name: "price",
                    label: { en: "Price", es: "Precio" },
                    placeholder: { en: "Subscription price", es: "Precio de la suscripcion" },
                    type: "number",
                    validation: "number",
                },
                {
                    name: "currency",
                    label: { en: "Currency", es: "Moneda" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "usd", name: "USD" },
                        { value: "eur", name: "EUR" },
                        { value: "gbp", name: "GBP" },
                        { value: "ars", name: "ARS" },
                    ],
                },

                {
                    name: "interval",
                    label: { en: "Interval", es: "Intervalo" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "day", name: { en: "day", es: "dia" } },
                        { value: "week", name: { en: "week", es: "semana" } },
                        { value: "month", name: { en: "month", es: "mes" } },
                        { value: "year", name: { en: "year", es: "ano" } },
                        { value: "unlimited", name: { en: "unlimited", es: "ilimitado" } },
                    ],
                },
                {
                    name: "status",
                    label: { en: "Select the status", es: "Selecciona el estado" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "active", name: { en: "Active", es: "Activa" } },
                        { value: "paused", name: { en: "Paused", es: "Pausada" } },
                        { value: "canceled", name: { en: "Canceled", es: "Cancelada" } },
                    ],
                },

                /*{
                    name: "notes",
                    label: "Payment notes",
                    placeholder: "Enter your payment notes here",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },*/
            ],
        },
    },
};

export default subscriptions;
