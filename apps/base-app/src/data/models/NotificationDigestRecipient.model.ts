// models/NotificationDigestRecipient.model.ts
// System-level bookkeeping of the daily notification summary: one row per
// person (system user) with the last day they were handled and where their last
// summary ended. tenantId is always the system tenant: a summary covers all of
// the person's workspaces. Written by `createNotificationDigestStore` (@moix197/db).
import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";
import { DigestStatusValues } from "@moix197/helpers/src/types/statusTypes";

const NotificationDigestRecipientSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, required: true },
        userId: { type: Types.ObjectId, required: true, ref: "User" },
        period: { type: String, required: true }, // UTC day, `YYYY-MM-DD`
        status: { type: String, enum: DigestStatusValues, required: true },
        attempts: { type: Number, required: true },
        claimedAt: { type: Date, required: true },
        coveredUntil: { type: Date, required: true },
        expiresAt: { type: Date, required: true },
    },
    { timestamps: true }
);

// One row per person; the unique index lets one run at a time claim a period
NotificationDigestRecipientSchema.index({ tenantId: 1, userId: 1 }, { unique: true });
// The summaries of a day that are still to be retried
NotificationDigestRecipientSchema.index({ tenantId: 1, period: 1, status: 1, userId: 1 });
NotificationDigestRecipientSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const NotificationDigestRecipient: Model<InferSchemaType<typeof NotificationDigestRecipientSchema>> =
    models.NotificationDigestRecipient || model("NotificationDigestRecipient", NotificationDigestRecipientSchema);

export default NotificationDigestRecipient;
