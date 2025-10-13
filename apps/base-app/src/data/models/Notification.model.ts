import { Schema, model, models, Types } from "mongoose";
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

    // Sender info (denormalized)
    senderId: Types.ObjectId;
    senderDisplay: {
        name?: string;
        email?: string;
    };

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
            index: true,
        },
        recipientId: {
            type: Schema.Types.ObjectId,
            required: true,
            ref: "UserTenant",
            index: true,
        },
        recipientDisplay: {
            name: String,
            email: String,
        },
        senderId: {
            type: Schema.Types.ObjectId,
            required: true,
            ref: "UserTenant",
        },
        senderDisplay: {
            name: String,
            email: String,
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
            index: true,
        },
        readAt: Date,
        seqId: { type: Number, required: true, index: true },
    },
    { timestamps: true }
);

// Compound indexes for efficient queries
NotificationSchema.index({ recipientId: 1, tenantId: 1, createdAt: -1 });
NotificationSchema.index({ recipientId: 1, tenantId: 1, read: 1 });
NotificationSchema.index({ tenantId: 1, type: 1, createdAt: -1 });

// Auto-generate seqId
NotificationSchema.pre("validate", async function (next) {
    if (this.isNew && !this.seqId) {
        this.seqId = await getNextSeqId({
            tenantId: this.tenantId as any,
            category: "notifications",
            counterModel: Counter,
        });
    }
    next();
});

const Notification =
    models.Notification ||
    model<NotificationDoc>("Notification", NotificationSchema);
export default Notification;
