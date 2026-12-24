/**
 * Mongoose models for payment integration tests.
 *
 * These are minimal inline schemas that mirror the production models
 * in apps/base-app/src/data/models/. Only fields exercised by the
 * payment handlers are included — this avoids cross-boundary imports
 * from apps/ while keeping the schemas close enough to catch real bugs.
 *
 * If a production schema adds a required field and these tests start
 * failing, that's the signal to add it here too.
 */
import mongoose, { Schema, Types, type Model, type InferSchemaType } from "mongoose";
import { PaymentStatusValues, LifecycleStatusValues } from "@moix197/helpers";
import { getNextSeqId } from "@moix197/db";

// ==================== Counter (for seqId generation) ====================

const CounterSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, required: true, index: true },
        category: { type: String, required: true },
        seq: { type: Number, required: true, default: 0 },
    },
    { timestamps: true },
);
CounterSchema.index({ tenantId: 1, category: 1 }, { unique: true });

// ==================== Invoice ====================

const InvoiceSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, ref: "Tenant", required: true, index: true },
        seqId: { type: Number, index: true, required: true },
        kind: { type: String, enum: ["one_time", "recurring"], required: true, index: true },
        parentModel: { type: String, required: true },
        parent_id: { type: Types.ObjectId, required: true, refPath: "parentModel", index: true },
        payerCustomerId: { type: Types.ObjectId, ref: "Customer", required: true, index: true },
        billToName: { type: String, required: true },
        billToEmail: { type: String, required: true },
        provider: { type: String, enum: ["mercadopago", "paypal"], default: undefined },
        subscriptionId: { type: Types.ObjectId, ref: "Subscription", default: null },
        periodStart: { type: Date, default: null },
        periodEnd: { type: Date, default: null },
        amountDue: { type: Number, required: true },
        discount: { type: Number, default: 0 },
        currency: { type: String, default: "USD" },
        status: { type: String, enum: PaymentStatusValues, default: "pending", index: true },
        transactions: [{ type: Types.ObjectId, ref: "Transaction" }],
        notes: { type: String, default: "" },
        meta: { type: Schema.Types.Mixed, default: {} },
        captureClaim: { type: Schema.Types.Mixed, default: undefined },
    },
    { timestamps: true },
);

InvoiceSchema.index(
    { tenantId: 1, kind: 1, parentModel: 1, parent_id: 1 },
    { unique: true, partialFilterExpression: { kind: "one_time" } },
);
InvoiceSchema.index(
    { tenantId: 1, kind: 1, subscriptionId: 1, periodStart: 1 },
    { unique: true, partialFilterExpression: { kind: "recurring" } },
);
InvoiceSchema.index({ tenantId: 1, seqId: 1 }, { unique: true });

// ==================== Transaction ====================

const TransactionSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, ref: "Tenant", required: true, index: true },
        status: { type: String, enum: PaymentStatusValues, default: "pending", required: true },
        transactionId: { type: String, required: true, default: "" },
        amount: { type: Number, required: true, default: 0 },
        currency: { type: String, default: "USD" },
        invoiceId: { type: Types.ObjectId, ref: "Invoice", required: true, index: true },
        provider: { type: String, enum: ["mercadopago", "paypal"], required: true, index: true },
        payerCustomerId: { type: Types.ObjectId, ref: "Customer", required: true, index: true },
        payerEmail: { type: String, required: true },
        paymentMethodId: { type: Types.ObjectId, ref: "PaymentMethod", default: null },
        meta: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true },
);
TransactionSchema.index({ tenantId: 1, transactionId: 1 }, { unique: true });

// ==================== CheckoutSession ====================

const CheckoutSessionSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, ref: "Tenant", required: true, index: true },
        kind: { type: String, enum: ["one_time", "recurring"], required: true },
        targetModel: { type: String, required: true, enum: ["Invoice", "Subscription"] },
        targetId: { type: Types.ObjectId, required: true, refPath: "targetModel" },
        provider: { type: String, enum: ["mercadopago", "paypal"], required: true },
        merchantAccountId: { type: Types.ObjectId, ref: "MerchantAccount", required: true },
        amount: { type: Number, default: null },
        currency: { type: String, default: null },
        providerSessionId: { type: String, default: null },
        approvalUrl: { type: String, default: null },
        status: { type: String, enum: ["pending", "approved", "canceled", "expired"], default: "pending" },
        expiresAt: { type: Date, default: () => new Date(Date.now() + 1000 * 60 * 30) },
        billToModel: { type: String, required: true },
        billToId: { type: Types.ObjectId, required: true },
        meta: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true },
);
CheckoutSessionSchema.index({ tenantId: 1, targetId: 1, status: 1 });

// ==================== Tenant ====================

const TenantSchema = new Schema(
    {
        name: { type: String, required: true },
        slug: { type: String, required: true, lowercase: true, trim: true },
        isSystem: { type: Boolean, default: false },
        industry: {
            type: String,
            required: true,
            enum: ["workshop", "system", "lovebooks", "custom"],
        },
        plan: { type: String, default: "starter" },
        status: { type: String, enum: LifecycleStatusValues, default: "active" },
    },
    { timestamps: true },
);
TenantSchema.index({ slug: 1 }, { unique: true });

// ==================== Plan ====================

const PlanSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, ref: "Tenant", default: null, index: true },
        seqId: { type: Number, required: true, index: true },
        code: { type: String, required: true },
        name: { type: String, required: true },
        price: { type: Number, required: true },
        currency: { type: String, default: "USD" },
        interval: {
            type: String,
            enum: ["once", "unit", "hour", "month", "year", "unlimited"],
            default: "month",
        },
        intervalCount: { type: Number, default: 1 },
        status: { type: String, enum: LifecycleStatusValues, default: "active" },
        ownerType: { type: String, enum: ["system", "tenant"], default: "tenant" },
        targetType: { type: String, enum: ["tenant", "user", "customer"], default: "tenant" },
        entitlements: [{ type: String }],
        limits: { type: Schema.Types.Mixed, default: () => ({}) },
        meta: { type: Schema.Types.Mixed, default: () => ({}) },
    },
    { timestamps: true },
);
PlanSchema.index({ ownerType: 1, tenantId: 1, code: 1 }, { unique: true });

// ==================== Subscription ====================

const SubscriptionSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, ref: "Tenant", required: true, index: true },
        parentModel: { type: String, required: true, enum: ["Tenant", "Project"] },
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
        planId: { type: Types.ObjectId, ref: "Plan", required: true, index: true },
        planName: { type: String, required: true },
        price: { type: Number, required: true, default: 0 },
        currency: { type: String, default: "USD" },
        interval: {
            type: String,
            enum: ["day", "week", "month", "year", "unlimited"],
            default: "month",
            required: true,
        },
        intervalCount: { type: Number, default: 1 },
        meta: { type: Schema.Types.Mixed, default: () => ({}) },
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
        scheduledActivationDate: { type: Date, default: null },
        paypalCancelledAt: { type: Date, default: null },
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
        lastBilledAt: { type: Date, default: null },
        currentPeriodStart: { type: Date, default: Date.now },
        currentPeriodEnd: { type: Date },
    },
    { timestamps: true },
);
SubscriptionSchema.index(
    { tenantId: 1, parentModel: 1, parent_id: 1 },
    { unique: true, partialFilterExpression: { status: "active" } },
);

// ==================== WebhookEvent ====================
// Mirrors apps/base-app/src/data/models/WebhookEvent.model.ts. The unique
// index drives event-level dedup in paypalWebhookHandler — replay tests
// rely on the 11000 duplicate-key error fired by this index.

const WebhookEventSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, ref: "Tenant", required: true, index: true },
        provider: { type: String, enum: ["paypal", "mercadopago"], required: true },
        providerEventId: { type: String, required: true },
        eventType: { type: String, required: true },
        processedAt: { type: Date, required: true, default: Date.now },
        resultStatus: {
            type: String,
            enum: ["processing", "success", "failed", "already_processed"],
            default: "processing",
        },
    },
    { timestamps: true },
);
WebhookEventSchema.index(
    { tenantId: 1, provider: 1, providerEventId: 1 },
    { unique: true },
);

// ==================== Model registration ====================

// Typed from the schema so lean() results expose the schema's fields
function getOrCreate<TSchema extends Schema>(
    name: string,
    schema: TSchema,
): Model<InferSchemaType<TSchema>> {
    return (mongoose.models[name] as Model<InferSchemaType<TSchema>> | undefined) ??
        mongoose.model<InferSchemaType<TSchema>>(name, schema);
}

const CounterModel = getOrCreate("Counter", CounterSchema);

// Wire the Invoice pre-validate hook BEFORE compiling the Invoice model so
// Mongoose registers it on the resulting model. Counter must be compiled
// first so `getNextSeqId` can reach it by reference.
InvoiceSchema.pre("validate", async function () {
    try {
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                // getNextSeqId accepts the id's string form (converted back to an ObjectId).
                tenantId: String(this.tenantId),
                category: "invoices",
                counterModel: CounterModel,
            });
        }
    } catch (error) {
        const msg = error instanceof Error ? error.message : "Unknown error";
        throw new Error(`Failed to generate seqId for invoice: ${msg}`);
    }
});

const InvoiceModel = getOrCreate("Invoice", InvoiceSchema);
const TransactionModel = getOrCreate("Transaction", TransactionSchema);
const CheckoutSessionModel = getOrCreate("CheckoutSession", CheckoutSessionSchema);
const TenantModel = getOrCreate("Tenant", TenantSchema);
const PlanModel = getOrCreate("Plan", PlanSchema);
const SubscriptionModel = getOrCreate("Subscription", SubscriptionSchema);
const WebhookEventModel = getOrCreate("WebhookEvent", WebhookEventSchema);

/**
 * The models map passed to DB functions as the `models` parameter.
 * Shape: `{ [category]: mongoose.Model }` — same as `basicModels` in
 * apps/base-app/src/data/models/models.ts, but only the categories
 * touched by payment handlers.
 */
export const paymentModels = {
    invoices: InvoiceModel,
    transactions: TransactionModel,
    checkoutSessions: CheckoutSessionModel,
    tenants: TenantModel,
    plans: PlanModel,
    subscriptions: SubscriptionModel,
    webhookEvents: WebhookEventModel,
};

export {
    CounterModel,
    InvoiceModel,
    TransactionModel,
    CheckoutSessionModel,
    TenantModel,
    PlanModel,
    SubscriptionModel,
    WebhookEventModel,
};
