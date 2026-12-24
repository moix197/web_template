import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";
import { paymentParents } from "../../lib/productPayments";

// Subscription (recurring only)
const subscriptionSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },

        // what’s being billed (polymorphic target)
        parentModel: {
            type: String,
            required: true,
            enum: ["Tenant", ...Object.keys(paymentParents.checkout)],
        },

        ownerType: {
            type: String,
            required: true,
            enum: ["tenant", "user", "customer"],
            default: "customer",
        },

        parent_id: {
            type: Types.ObjectId,
            required: true,
            refPath: "parentModel",
            index: true,
        },

        // plan snapshot
        planId: {
            type: Types.ObjectId,
            ref: "Plan",
            required: true,
            index: true,
        },
        planName: {
            type: String,
            required: true,
        },
        price: { type: Number, required: true, default: 0 }, // copy from plan at subscribe time
        currency: {
            type: String,
            default: "USD",
            enum: ["USD", "ARS", "EUR"],
        },
        interval: {
            type: String,
            enum: ["day", "week", "month", "year", "unlimited"],
            default: "month",
            required: true,
        },
        intervalCount: { type: Number, default: 1 },

        appliedEntitlements: [{ type: String }], // ["payments","api_access",...]

        appliedLimits: {
            type: Schema.Types.Mixed,
            default: () => ({}), // flexible bag
        },

        // What the plan included when it was agreed (lib/soldPlanContents.ts); renewals keep it.
        // Server-only: in no form.
        planContents: { type: Schema.Types.Mixed },

        // Trial tracking (sparse data - only free plan uses this)
        meta: {
            type: Schema.Types.Mixed,
            default: () => ({}),
        },

        // payer & state
        billingAccountCustomerId: {
            type: Types.ObjectId,
            ref: "Customer",
            required: true,
            index: true,
        },
        billToDisplay: { name: String, email: String, phone: String },
        status: {
            type: String,
            enum: [
                "active",
                "pending",
                "payment_session_pending",
                "pending_activation",
                "paused",
                "suspended",
                "cancelled",
                "scheduled",
                "expired",
            ],
            default: "pending",
            index: true,
        },
        startAt: { type: Date, default: Date.now },
        cancelAt: { type: Date, default: null },
        paypalCancelledAt: { type: Date, default: null }, // When the provider cancel API was called (any provider; prevents duplicate cancellations)
        // Start of the last PAID period (renewal webhook / manual mark-paid). Unlike
        // currentPeriodStart it is not moved by comps or operator activations.
        lastBilledAt: { type: Date, default: null },
        currentPeriodStart: { type: Date, default: Date.now },
        currentPeriodEnd: { type: Date },
        scheduledActivationDate: {
            type: Date,
            default: null,
            // When subscription should activate (for downgrades scheduled for future)
        },
        // The subscription at the payment provider. Outlives the checkout session;
        // server-only (in no category config).
        providerSubscription: {
            type: new Schema(
                {
                    provider: { type: String, enum: ["paypal", "mercadopago"], required: true },
                    id: { type: String, required: true },
                    merchantAccountId: { type: Types.ObjectId, ref: "MerchantAccount", default: null },
                    authorizedAt: { type: Date, default: null },
                },
                { _id: false, id: false },
            ),
            default: undefined,
        },
        // Held while a plan change is scheduled or cancelled (lib/planChangeLock.ts);
        // server-only (in no category config).
        planChangeClaim: {
            type: new Schema(
                { token: { type: String, required: true }, claimedAt: { type: Date, required: true } },
                { _id: false, id: false },
            ),
            default: undefined,
        },
    },
    { timestamps: true },
);

// Prevent two active subscriptions for the same tenant (race condition guard)
subscriptionSchema.index(
    { tenantId: 1, parentModel: 1, parent_id: 1 },
    { unique: true, partialFilterExpression: { status: "active" } }
);
// At most one scheduled (downgrade) subscription per tenant: makes concurrent
// downgrade requests collide on insert (the route then reuses the winner).
// Operator note: the build fails while legacy duplicates exist; list them
// with `npm run subscriptions:find-duplicate-scheduled -w web_template`.
subscriptionSchema.index(
    { tenantId: 1, parent_id: 1 },
    { unique: true, partialFilterExpression: { status: "scheduled" } }
);
// cancel-expired's scan for due tenant syncs (`syncPendingTenantStatuses`,
// @moix197/payments): only rows that carry a marker are indexed.
subscriptionSchema.index(
    { tenantId: 1, "meta.pendingTenantSync.notBefore": 1 },
    { partialFilterExpression: { "meta.pendingTenantSync.notBefore": { $exists: true } } }
);
// Provider webhooks find their subscription by the provider's id.
subscriptionSchema.index(
    { tenantId: 1, "providerSubscription.id": 1 },
    { partialFilterExpression: { "providerSubscription.id": { $exists: true } } }
);
/*subscriptionSchema.pre(/^find/, function (next) {
    (this as any).populate({ path: "planId", select: "name" });
    next();
});*/

const Subscription: Model<InferSchemaType<typeof subscriptionSchema>> =
    models.Subscription || model("Subscription", subscriptionSchema);

export default Subscription;
