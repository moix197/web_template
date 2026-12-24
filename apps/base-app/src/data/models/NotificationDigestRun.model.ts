// models/NotificationDigestRun.model.ts
// System-level bookkeeping of the daily notification summary: one row per day,
// so a later run of the same day goes on where the last one stopped.
// tenantId is always the system tenant. Written by `createNotificationDigestStore` (@moix197/db).
import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";

const NotificationDigestRunSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, required: true },
        period: { type: String, required: true }, // UTC day, `YYYY-MM-DD`
        cutoff: { type: Date, required: true },
        startAfter: { type: Types.ObjectId }, // set when the previous day was cut short: its last user
        position: { type: String }, // last user handled, as `<lap>:<user id>`
        scannedAt: { type: Date }, // every user was looked at once
        completedAt: { type: Date }, // nothing left to retry either
        expiresAt: { type: Date, required: true },
    },
    { timestamps: true }
);

// One row per {tenantId, period}; the unique index makes concurrent first runs share it
NotificationDigestRunSchema.index({ tenantId: 1, period: 1 }, { unique: true });
NotificationDigestRunSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const NotificationDigestRun: Model<InferSchemaType<typeof NotificationDigestRunSchema>> =
    models.NotificationDigestRun || model("NotificationDigestRun", NotificationDigestRunSchema);

export default NotificationDigestRun;
