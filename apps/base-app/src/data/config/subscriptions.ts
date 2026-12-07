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

            // Plan, price, currency, interval and status drive entitlement and
            // are written only by the payment routes, webhooks and lifecycle
            // jobs, never through the generic update routes.
            values: [],
        },
    },
};

export default subscriptions;
