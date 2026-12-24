import mongoose from "mongoose";
import type { InferSchemaType, Model } from "mongoose";
const { Schema, model, models, Types } = mongoose;

const usageSchema = new Schema(
    {
        // Owner tenant (SYSTEM_TENANT_ID for your own quotas; a real tenant for their storefront)
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },

        // Which domain this usage belongs to
        ownerType: {
            type: String,
            enum: ["system", "tenant"],
            required: true,
            index: true,
            default: "tenant",
        },

        // Who is consuming the quota
        targetId: { type: Types.ObjectId, required: true },
        targetType: {
            type: String,
            enum: ["tenant", "user", "customer"],
            required: true,
            default: "customer",
        },

        // Metric key, e.g., "forms.active", "storageMB.used", "api.calls"
        key: { type: String },

        // Billing window (closed-open interval)
        periodStart: { type: Date, default: Date.now },
        periodEnd: { type: Date },

        // Amount used in this window
        used: { Number, default: 0 },

        // Optional bag for debugging/attribution if you need it
        meta: { type: Schema.Types.Mixed, default: () => ({}) },
    },
    { timestamps: true }
);

// One doc per (domain, owner tenant, subject, key, period)
usageSchema.index(
    {
        ownerType: 1,
        tenantId: 1,
        targetId: 1,
        targetType: 1,
        key: 1,
        periodStart: 1,
        periodEnd: 1,
    },
    { unique: true }
);

// Helpful secondary indexes
usageSchema.index({ tenantId: 1, key: 1, updatedAt: -1 });
usageSchema.index({ targetType: 1, key: 1, updatedAt: -1 });
usageSchema.index({ tenantId: 1, targetId: 1, key: 1, periodStart: 1 });

const Usage: Model<InferSchemaType<typeof usageSchema>> =
    models.Usage || model("Usage", usageSchema);
export default Usage;
