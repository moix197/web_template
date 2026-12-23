// models/PaymentCustomer.ts
import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";

const PaymentCustomerSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        customerId: {
            type: Types.ObjectId,
            ref: "Customer",
            required: true,
            index: true,
        },
        provider: {
            type: String,
            enum: ["mercadopago", "paypal"],
            required: true,
            index: true,
        },

        // e.g., Mercado Pago customer id or PayPal payer id
        providerCustomerId: { type: String, required: true, index: true },

        meta: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true }
);

PaymentCustomerSchema.index(
    { tenantId: 1, customerId: 1, provider: 1 },
    { unique: true }
);

const PaymentCustomerModel: Model<InferSchemaType<typeof PaymentCustomerSchema>> =
    models.PaymentCustomer ||
    model("PaymentCustomer", PaymentCustomerSchema);

export default PaymentCustomerModel;
