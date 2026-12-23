import { Schema, model, models, Types, type Model } from "mongoose";
import { getNextSeqId } from "@moix197/db";
import { basicModels } from "./models";
import { LifecycleStatus, LifecycleStatusValues } from "@moix197/helpers";

export interface AddonDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;
    name: string;
    description?: string;
    basePrice: number;
    tax: number;
    discount: number;
    totalPrice: number;
    currency: string;
    unit: string; // "per hour", "per item", "per day", etc.
    applicableScopes?: string[]; // Optional: ["projects", "products"] for UI filtering
    status: LifecycleStatus;
    createdBy?: Types.ObjectId;
    createdByDisplay?: { name?: string; email?: string };
    createdAt: Date;
    updatedAt: Date;
}

const AddonSchema = new Schema<AddonDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        seqId: { type: Number, required: true, index: true },

        name: { type: String, required: true, trim: true },
        description: { type: String, trim: true },
        currency: {
            type: String,
            enum: ["USD", "EUR", "ARS"],
            default: "USD",
        },
        basePrice: { type: Number, required: true, min: 0 },
        discount: { type: Number, default: 0, min: 0, max: 100 },
        tax: { type: Number, default: 0, min: 0, max: 100 },
        unit: { type: String, required: true, trim: true },
        totalPrice: { type: Number, required: true, min: 0 },

        applicableScopes: [{ type: String, trim: true }],
        status: {
            type: String,
            enum: LifecycleStatusValues,
            default: "active",
            index: true,
        },

        createdBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
        createdByDisplay: { name: String, email: String },
    },
    { timestamps: true },
);

// Indexes
AddonSchema.index({ tenantId: 1, status: 1 });
AddonSchema.index({ tenantId: 1, seqId: 1 });
AddonSchema.index({ tenantId: 1, name: 1 });

// Pre-save hook to generate seqId
AddonSchema.pre("validate", async function () {
    try {
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId,
                category: "addons",
                counterModel: basicModels.counters,
            });
        }
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        throw new Error(`Failed to generate seqId for addon: ${errorMessage}`);
    }
});

const Addon: Model<AddonDoc> =
    models.Addon || model<AddonDoc>("Addon", AddonSchema);

export default Addon;
