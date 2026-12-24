import { defineCategoryConfig } from "@moix197/helpers";
const subscriptions = defineCategoryConfig({
    data: {
        name: "subscriptions",
        singularName: { en: "Subscription", es: "Suscripcion" },
        pluralName: { en: "Subscriptions", es: "Suscripciones" },
        hideFromNav: true,
        privateFields: ["planContents"],
    },
    itemsTable: {
        values: ["name", "totalAmount"],
        indexValueName: "",
    },
    // No afterNew: "one active subscription per tenant" is owned by
    // @moix197/payments (dispatchSubscriptionActivated / activatePaidSubscriptions
    // cancel the previous active one; cleanupDuplicateActiveSubscriptions sweeps)
    // and backed by the partial unique index on Subscription { status: "active" }.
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
                { name: "intervalCount" },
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
});

export default subscriptions;
