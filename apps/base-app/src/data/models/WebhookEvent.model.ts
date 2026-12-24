import mongoose, { Schema, Types, type InferSchemaType, type Model } from "mongoose";

const WebhookEventSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        provider: {
            type: String,
            enum: ["paypal", "mercadopago"],
            required: true,
        },
        providerEventId: {
            type: String,
            required: true,
        },
        eventType: {
            type: String,
            required: true,
        },
        processedAt: {
            type: Date,
            required: true,
            default: Date.now,
        },
        resultStatus: {
            type: String,
            enum: ["processing", "success", "failed", "already_processed"],
            default: "processing",
        },
    },
    { timestamps: true }
);

// Unique compound index — enforces dedup at the event level per tenant+provider.
WebhookEventSchema.index(
    { tenantId: 1, provider: 1, providerEventId: 1 },
    { unique: true }
);

// TTL: reap 90 days after processedAt. processedAt must always be non-null
// for the reaper to fire — enforced by required + default above.
WebhookEventSchema.index(
    { processedAt: 1 },
    { expireAfterSeconds: 60 * 60 * 24 * 90 }
);

const WebhookEventModel: Model<InferSchemaType<typeof WebhookEventSchema>> =
    mongoose.models.WebhookEvent ||
    mongoose.model("WebhookEvent", WebhookEventSchema);

export default WebhookEventModel;
