import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";
import { PaymentStatusValues } from "@moix197/helpers";
import { keepRecords } from "../../lib/keptRecords";
import { recheckFields } from "../../lib/recheckFields";

const TransactionSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },

        status: {
            type: String,
            enum: PaymentStatusValues,
            default: "pending",
            required: true,
        },

        // gateway idempotency ref (from Stripe/MercadoPago/etc.)
        transactionId: {
            type: String,
            required: true,
            default: "",
        },

        amount: { type: Number, required: true, default: 0 },
        currency: { type: String, default: "USD" },

        invoiceId: {
            type: Types.ObjectId,
            ref: "Invoice",
            required: true,
            index: true,
        }, // rename from paymentId -> invoiceId

        // "manual" = offline payment recorded by the audited operator
        // mark-paid action (transactionId "manual:<auditLogId>", meta.auditLogId)
        provider: {
            type: String,
            enum: ["mercadopago", "paypal", "manual"],
            required: true,
            index: true,
        },
        payerCustomerId: {
            type: Types.ObjectId,
            ref: "Customer",
            required: true,
            index: true,
        },
        payerEmail: {
            type: String,
            required: true,
        },
        // link the vaulted token (industry: PaymentMethod) actually used
        paymentMethodId: {
            type: Types.ObjectId,
            ref: "PaymentMethod",
            default: null,
        },

        meta: { type: Schema.Types.Mixed, default: {} }, // raw gateway payload

        // Pending payments: the next look-up of the check-unfinished-payments job. Server-only: in no category config.
        recheck: { type: new Schema(recheckFields, { _id: false, id: false }), default: undefined },
    },
    { timestamps: true }
);

// Prevent duping same gateway transaction for same tenant
TransactionSchema.index({ tenantId: 1, transactionId: 1 }, { unique: true });
// Webhook refunds/reversals resolve the owning tenant from the provider's
// payment id (findTransactionsByProviderPaymentId). Not unique: uniqueness is
// per tenant, so a second match is treated as ambiguous by the caller.
TransactionSchema.index({ provider: 1, transactionId: 1 });

// Pending payments by the date of their next check, over all tenants (the check-unfinished-payments job).
TransactionSchema.index({ "recheck.nextAt": 1 }, { partialFilterExpression: { status: "pending" } });

// Never deleted. Captures, refunds and reversals still update status, amount,
// currency and meta; what identifies the payment stays as recorded.
TransactionSchema.plugin(keepRecords, {
    fixed: ["tenantId", "transactionId", "invoiceId", "provider", "payerCustomerId", "createdAt"],
});

const TransactionModel: Model<InferSchemaType<typeof TransactionSchema>> =
    models.Transaction || model("Transaction", TransactionSchema);

export default TransactionModel;
