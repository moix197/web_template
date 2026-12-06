// models/ProcessedWebhookEvent.model.ts
// System-level replay protection for payment webhooks: one doc per processed
// provider event id. Docs expire after 7 days (providers stop retrying sooner).
import { Schema, model, models, Types } from "mongoose";

export const PROCESSED_WEBHOOK_EVENT_TTL_SECONDS = 7 * 24 * 60 * 60;

const ProcessedWebhookEventSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, required: true, index: true },
        provider: { type: String, required: true }, // "paypal"
        eventId: { type: String, required: true },
    },
    { timestamps: true }
);

// Unique per {tenantId, provider, eventId}: concurrent duplicate deliveries race on insert
ProcessedWebhookEventSchema.index({ tenantId: 1, provider: 1, eventId: 1 }, { unique: true });
ProcessedWebhookEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: PROCESSED_WEBHOOK_EVENT_TTL_SECONDS });

const ProcessedWebhookEvent =
    models.ProcessedWebhookEvent || model("ProcessedWebhookEvent", ProcessedWebhookEventSchema);

export default ProcessedWebhookEvent;
