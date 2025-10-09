import { Schema, model, models, Types } from "mongoose";
import { getNextSeqId } from "@moix197/db";
import Counter from "./Counter.model";

export interface AppliedAddonDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;

    // Generic scope pattern (no enum restriction - works with any future category)
    scope: string; // "projects", "products", "services", any future category
    scopeId: Types.ObjectId;

    // Addon reference
    addonId: Types.ObjectId;

    // Denormalized snapshot data (avoid joins for 95% of queries)
    addonName: string;
    addonDescription?: string;
    unit: string;
    priceSnapshot: number;
    taxSnapshot: number;
    discountSnapshot: number;
    currency: string;

    // Application details
    quantity: number;
    totalPrice: number; // priceSnapshot * quantity

    // Lifecycle
    status: "pending" | "active" | "cancelled";

    // Audit trail
    appliedBy?: Types.ObjectId;
    appliedByDisplay?: { name?: string; email?: string };
    appliedAt: Date;
    notes?: string;

    createdAt: Date;
    updatedAt: Date;
}

const AppliedAddonSchema = new Schema<AppliedAddonDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        seqId: { type: Number, required: true, index: true },

        scope: {
            type: String,
            required: true,
            // No enum restriction - allows any category name for flexibility
        },
        scopeId: {
            type: Schema.Types.ObjectId,
            required: true,
            refPath: "scope", // Dynamic reference based on scope
        },

        addonId: {
            type: Schema.Types.ObjectId,
            ref: "Addon",
            required: true,
            index: true,
        },

        // Denormalized data
        addonName: { type: String, required: true, trim: true },
        addonDescription: { type: String, trim: true },
        unit: { type: String, required: true, trim: true },
        priceSnapshot: { type: Number, required: true, min: 0 },
        taxSnapshot: { type: Number, required: true, min: 0 },
        discountSnapshot: { type: Number, required: true, min: 0 },

        currency: {
            type: String,
            enum: ["USD", "EUR", "ARS"],
            default: "USD",
        },

        quantity: { type: Number, required: true, default: 1, min: 1 },
        totalPrice: { type: Number, required: true, min: 0 },

        status: {
            type: String,
            enum: ["pending", "active", "cancelled"],
            default: "pending",
            index: true,
        },

        appliedBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
        appliedByDisplay: { name: String, email: String },
        appliedAt: { type: Date, required: true, default: Date.now },
        notes: { type: String, trim: true },
    },
    {
        timestamps: true,
        collection: "applied_addons",
    }
);

// Indexes for performance
AppliedAddonSchema.index({ tenantId: 1, scope: 1, scopeId: 1 }); // Get all addons for a project/product
AppliedAddonSchema.index({ tenantId: 1, addonId: 1 }); // Analytics per addon type
AppliedAddonSchema.index({ tenantId: 1, status: 1 }); // Filter by status
AppliedAddonSchema.index(
    { tenantId: 1, scope: 1, scopeId: 1, addonId: 1 },
    { unique: true }
); // Prevent duplicate addon applications (optional)

// Pre-save hook to generate seqId
AppliedAddonSchema.pre("validate", async function (next) {
    try {
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId as any,
                category: "applied_addons",
                counterModel: Counter,
            });
        }
        next();
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        next(
            new Error(
                `Failed to generate seqId for applied addon: ${errorMessage}`
            )
        );
    }
});

const AppliedAddon =
    models.AppliedAddon ||
    model<AppliedAddonDoc>("AppliedAddon", AppliedAddonSchema);

export default AppliedAddon;
