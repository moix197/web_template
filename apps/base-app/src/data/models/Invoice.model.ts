import mongoose, { Schema, Types } from "mongoose";
import type { HydratedDocument, InferSchemaType, Model } from "mongoose";
import Counter from "./Counter.model";
import { getNextSeqId } from "@moix197/db";
import { PaymentStatusValues } from "@moix197/helpers";
import { recheckFields } from "../../lib/recheckFields";
import {
    ITEM_INVOICE_KEYS,
    OTHER_ITEM_INVOICE_INDEXES,
    PLAN_INVOICE_FILTER,
    PLAN_INVOICE_INDEX_NAME,
    PLAN_INVOICE_KEYS,
} from "./invoiceItemIndexes";

const invoiceSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        seqId: { type: Number, index: true, required: true },

        // one_time for Book etc; recurring for subscription periods
        kind: {
            type: String,
            enum: ["one_time", "recurring"],
            required: true,
            index: true,
        },

        // what this invoice is for (polymorphic)
        parentModel: { type: String, required: true },
        parent_id: {
            type: Types.ObjectId,
            required: true,
            refPath: "parentModel",
            index: true,
        },

        payerCustomerId: {
            type: Types.ObjectId,
            ref: "Customer",
            required: true,
            index: true,
        },
        billToName: {
            type: String,
            required: true,
        },
        billToEmail: {
            type: String,
            required: true,
        },
        provider: {
            type: String,
            enum: ["mercadopago", "paypal"],
            default: undefined,
        },

        // link to subscription for recurring invoices
        subscriptionId: {
            type: Types.ObjectId,
            ref: "Subscription",
            default: null,
        },

        // the billed period for recurring; null for one_time
        periodStart: { type: Date, default: null },
        periodEnd: { type: Date, default: null },

        // amounts
        amountDue: { type: Number, required: true }, // total due for this invoice
        discount: { type: Number, default: 0 },
        currency: { type: String, default: "USD" },

        // The plan a one-time invoice sells, and what it included (lib/soldPlanContents.ts).
        // Server-only: in no form.
        planName: { type: String },
        planContents: { type: Schema.Types.Mixed },

        // status derived from transactions
        status: {
            type: String,
            enum: PaymentStatusValues,
            default: "pending",
            index: true,
        },

        // references to Transaction docs (your existing model)
        transactions: [{ type: Types.ObjectId, ref: "Transaction" }],

        notes: { type: String, default: "" },
        meta: { type: Schema.Types.Mixed, default: {} },

        // Holds the invoice while one order is captured for it (captureInvoice.ts,
        // @moix197/payments). Server-only: in no category config.
        captureClaim: {
            type: new Schema(
                {
                    token: { type: String, required: true },
                    claimedAt: { type: Date, required: true },
                    orderId: { type: String, required: true },
                    provider: { type: String, enum: ["paypal", "mercadopago"], required: true },
                    merchantAccountId: { type: Types.ObjectId, ref: "MerchantAccount", required: true },
                    providerApp: { type: String },
                    recheck: { type: new Schema(recheckFields, { _id: false, id: false }), default: undefined },
                },
                { _id: false, id: false },
            ),
            default: undefined,
        },
    },
    { timestamps: true }
);

// Uniqueness for one_time: one invoice per item, and per customer for a plan
for (const { name, partialFilterExpression } of OTHER_ITEM_INVOICE_INDEXES) {
    invoiceSchema.index(ITEM_INVOICE_KEYS, { name, unique: true, partialFilterExpression });
}

// Abandoned captures, over all tenants (the check-unfinished-payments job).
invoiceSchema.index(
    { "captureClaim.claimedAt": 1 },
    { partialFilterExpression: { "captureClaim.claimedAt": { $exists: true } } }
);

// Uniqueness: one invoice per subscription per period (start timestamp)
invoiceSchema.index(
    { tenantId: 1, kind: 1, subscriptionId: 1, periodStart: 1 },
    { unique: true, partialFilterExpression: { kind: "recurring" } }
);

// Per-tenant seqId uniqueness
invoiceSchema.index({ tenantId: 1, seqId: 1 }, { unique: true });

// Last: until the migration `plan-invoice-per-customer` has run, the index of 1.0.0
// holds this name and the build fails, which would skip the ones after it.
invoiceSchema.index(PLAN_INVOICE_KEYS, {
    name: PLAN_INVOICE_INDEX_NAME,
    unique: true,
    partialFilterExpression: PLAN_INVOICE_FILTER,
});

/** Fields the seqId hook reads: `type: Types.ObjectId` (the bson class) defeats mongoose's path inference. */
type InvoiceSeqIdFields = { tenantId: Types.ObjectId; seqId?: number };

// Pre-save hook to generate seqId for new documents
invoiceSchema.pre<HydratedDocument<InvoiceSeqIdFields>>("validate", async function () {
    try {
        // Only generate seqId for new documents
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId,
                category: "invoices",
                counterModel: Counter,
            });
        }
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        throw new Error(`Failed to generate seqId for invoice: ${errorMessage}`);
    }
});

const Invoice: Model<InferSchemaType<typeof invoiceSchema>> =
    mongoose.models.Invoice || mongoose.model("Invoice", invoiceSchema);

export default Invoice;
