// models/CheckoutSession.ts
import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";

const CheckoutSessionSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },

        kind: { type: String, enum: ["one_time", "recurring"], required: true },
        targetModel: {
            type: String,
            required: true,
            enum: ["Invoice", "Subscription"],
        },
        targetId: {
            type: Types.ObjectId,
            required: true,
            refPath: "targetModel",
        },

        provider: {
            type: String,
            enum: ["mercadopago", "paypal"],
            required: true,
        },
        merchantAccountId: {
            type: Types.ObjectId,
            ref: "MerchantAccount",
            required: true,
        },

        // for one_time; for recurring you may omit amount
        amount: { type: Number, default: null },
        currency: { type: String, default: null },

        providerSessionId: { type: String, default: null }, // MP preference id / PayPal order id
        approvalUrl: { type: String, default: null },

        status: {
            type: String,
            enum: ["pending", "approved", "canceled", "expired"],
            default: "pending",
        },
        expiresAt: {
            type: Date,
            default: () => new Date(Date.now() + 1000 * 60 * 30),
        },

        // Beneficiary tracking (who the payment is for)
        billToModel: {
            type: String,
            required: true,
        },
        billToId: {
            type: Types.ObjectId,
            required: true,
        },

        meta: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true }
);

CheckoutSessionSchema.index({ tenantId: 1, targetId: 1, status: 1 });
CheckoutSessionSchema.index({ tenantId: 1, billToId: 1, status: 1 });
CheckoutSessionSchema.index({ tenantId: 1, status: 1, expiresAt: 1 }); // for cleanup jobs
// Fast lookup by provider session/order id (sparse because new docs insert with null).
CheckoutSessionSchema.index(
    { tenantId: 1, providerSessionId: 1 },
    { sparse: true }
);
// TTL: auto-delete sessions once expiresAt has passed.
CheckoutSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const CheckoutSessionModel: Model<InferSchemaType<typeof CheckoutSessionSchema>> =
    models.CheckoutSession ||
    model("CheckoutSession", CheckoutSessionSchema);

export default CheckoutSessionModel;
