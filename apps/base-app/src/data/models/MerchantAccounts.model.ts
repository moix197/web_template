// models/MerchantAccount.ts
import { Schema, model, models, Types } from "mongoose";

const MerchantAccountSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        provider: {
            type: String,
            enum: ["mercadopago", "paypal"],
            required: true,
            index: true,
        },
        mode: { type: String, enum: ["live", "sandbox"], default: "sandbox" },
        // Store encrypted at rest in production
        credentials: {
            // Mercado Pago
            mp_access_token: { type: String, default: "null" },
            mp_user_id: { type: String, default: null },
            // PayPal
            pp_client_id: { type: String, default: null },
            pp_client_secret: { type: String, default: null },
            pp_merchant_id: { type: String, default: null },
        },
        supportedCurrencies: [{ type: String }],
        defaultCurrency: { type: String, default: null },
        webhookSecret: { type: String, default: null },
        status: {
            type: String,
            enum: ["connected", "disconnected"],
            default: "disconnected",
        },

        meta: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true }
);

MerchantAccountSchema.index({ tenantId: 1, provider: 1 }, { unique: true });

const MerchantAccountModel =
    models.MerchantAccount || model("MerchantAccount", MerchantAccountSchema);

export default MerchantAccountModel;
