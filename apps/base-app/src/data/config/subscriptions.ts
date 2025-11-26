const subscriptions = {
    data: {
        name: "subscriptions",
        singularName: "Subscription",
        pluralName: "Subscriptions",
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
                    label: "Plan",
                    type: "select",
                    validation: "text",
                    options: "system.plans",
                },
                {
                    name: "price",
                    label: "Price",
                    placeholder: "Subscription price",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "currency",
                    label: "Currency",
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
                    label: "Interval",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "day", name: "day" },
                        { value: "week", name: "week" },
                        { value: "month", name: "month" },
                        { value: "year", name: "year" },
                        { value: "unlimited", name: "unlimited" },
                    ],
                },
                {
                    name: "status",
                    label: "Select the status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "active", name: "Active" },
                        { value: "paused", name: "Paused" },
                        { value: "canceled", name: "Canceled" },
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
