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
import mongoose, { Schema, Types } from "mongoose";
import { PaymentStatusValues } from "@moix197/helpers";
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

// ==================== Model registration ====================

function getOrCreate(name: string, schema: Schema) {
    return mongoose.models[name] ?? mongoose.model(name, schema);
}

const CounterModel = getOrCreate("Counter", CounterSchema);
const InvoiceModel = getOrCreate("Invoice", InvoiceSchema);
const TransactionModel = getOrCreate("Transaction", TransactionSchema);
const CheckoutSessionModel = getOrCreate("CheckoutSession", CheckoutSessionSchema);

// Wire the Invoice pre-validate hook for seqId auto-generation.
// Must happen after model registration so Counter is available.
InvoiceSchema.pre("validate", async function (next) {
    try {
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId as any,
                category: "invoices",
                counterModel: CounterModel,
            });
        }
        next();
    } catch (error) {
        const msg = error instanceof Error ? error.message : "Unknown error";
        next(new Error(`Failed to generate seqId for invoice: ${msg}`));
    }
});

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
};

export { CounterModel, InvoiceModel, TransactionModel, CheckoutSessionModel };
