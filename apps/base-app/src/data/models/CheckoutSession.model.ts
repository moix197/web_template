// models/CheckoutSession.ts
import { Schema, model, models, Types } from "mongoose";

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
            index: true,
        },
        targetId: {
            type: Types.ObjectId,
            required: true,
            refPath: "targetModel",
            index: true,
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
            index: true,
        },
        billToId: {
            type: Types.ObjectId,
            required: true,
            index: true,
        },

        meta: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true }
);

export default models.CheckoutSession ||
    model("CheckoutSession", CheckoutSessionSchema);
