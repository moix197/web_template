import { Schema, model, models, Types, type Model } from "mongoose";
import Counter from "./Counter.model";
import { getNextSeqId } from "@moix197/db";

export interface NotificationDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;

    // Recipient info (denormalized)
    recipientId: Types.ObjectId;
    recipientDisplay: {
        name?: string;
        email?: string;
    };

    // Sender info (denormalized). Null for system-generated notifications
    // (e.g. AI pipeline, background workers) — UI renders these as "System".
    senderId: Types.ObjectId | null;
    senderDisplay: {
        name?: string;
        email?: string;
    } | null;

    // Notification content
    title: string;
    message: string;
    type: "info" | "success" | "warning" | "error";
    priority: "low" | "normal" | "high";

    // Related item (denormalized)
    relatedItem?: {
        category: string;
        itemId: Types.ObjectId;
        itemTitle?: string;
    };

    /**
     * Optional idempotency key. When set, pair with the partial unique
     * compound index on `(recipientId, deduplicationKey)` to prevent duplicate
     * notifications from worker retries or stalled-job recovery.
     */
    deduplicationKey?: string;

    read: boolean;
    readAt?: Date;
    seqId: number;

    createdAt: Date;
    updatedAt: Date;
}

const NotificationSchema = new Schema<NotificationDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            required: true,
            ref: "Tenant",
        },
        recipientId: {
            type: Schema.Types.ObjectId,
            required: true,
            ref: "UserTenant",
        },
        recipientDisplay: {
            name: String,
            email: String,
        },
        senderId: {
            type: Schema.Types.ObjectId,
            required: false,
            default: null,
            ref: "UserTenant",
        },
        senderDisplay: {
            type: {
                name: String,
                email: String,
            },
            default: null,
        },
        title: {
            type: String,
            required: true,
        },
        message: {
            type: String,
            required: true,
        },
        type: {
            type: String,
            enum: ["info", "success", "warning", "error"],
            default: "info",
        },
        priority: {
            type: String,
            enum: ["low", "normal", "high"],
            default: "normal",
        },
        relatedItem: {
            category: String,
            itemId: Schema.Types.ObjectId,
            itemTitle: String,
        },
        read: {
            type: Boolean,
            default: false,
        },
        readAt: Date,
        deduplicationKey: { type: String },
        seqId: { type: Number, required: true, index: true },
    },
    { timestamps: true }
);

// Compound indexes for efficient queries
NotificationSchema.index({ recipientId: 1, tenantId: 1, createdAt: -1 });
NotificationSchema.index({ recipientId: 1, tenantId: 1, read: 1 });
NotificationSchema.index({ tenantId: 1, type: 1, createdAt: -1 });

// Idempotency guard: a recipient may only have one notification per
// deduplicationKey. Partial, so notifications without a key are unaffected (a
// sparse compound index would still hold them, because recipientId is set).
// Databases with the older sparse index: src/migrations/notificationDedupIndex.ts.
// Inserts that violate this hit MongoDB error code 11000, which callers
// must treat as "already sent" rather than a failure.
NotificationSchema.index(
    { recipientId: 1, deduplicationKey: 1 },
    { unique: true, partialFilterExpression: { deduplicationKey: { $type: "string" } } }
);

// Auto-generate seqId
NotificationSchema.pre("validate", async function () {
    if (this.isNew && !this.seqId) {
        this.seqId = await getNextSeqId({
            tenantId: this.tenantId,
            category: "notifications",
            counterModel: Counter,
        });
    }
});

const Notification: Model<NotificationDoc> =
    models.Notification ||
    model<NotificationDoc>("Notification", NotificationSchema);
export default Notification;
