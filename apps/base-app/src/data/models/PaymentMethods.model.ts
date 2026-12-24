// models/PaymentMethod.ts
import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";

const PaymentMethodSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        paymentCustomerId: {
            type: Types.ObjectId,
            ref: "PaymentCustomer",
            required: true,
            index: true,
        },

        provider: {
            type: String,
            enum: ["mercadopago", "paypal"],
            required: true,
            index: true,
        },

        // token/id from provider (never store real card numbers)
        providerPaymentMethodId: { type: String, required: true, index: true },

        // optional display fields
        type: {
            type: String,
            enum: ["card", "account_money", "paypal", "bank"],
            required: true,
        },
        brand: { type: String, default: null },
        last4: { type: String, default: null },
        expMonth: { type: Number, default: null },
        expYear: { type: Number, default: null },

        defaultFor: [{ type: String, enum: ["one_time", "recurring"] }],
        reusable: { type: Boolean, default: true },

        meta: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true }
);

PaymentMethodSchema.index(
    { tenantId: 1, provider: 1, providerPaymentMethodId: 1 },
    { unique: true }
);

const PaymentMethodModel: Model<InferSchemaType<typeof PaymentMethodSchema>> =
    models.PaymentMethod ||
    model("PaymentMethod", PaymentMethodSchema);

export default PaymentMethodModel;
