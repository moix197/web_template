// models/Plan.model.ts (or .js)
import mongoose from "mongoose";
import type { HydratedDocument, Types as MongooseTypes, InferSchemaType, Model } from "mongoose";
const { Schema, model, models, Types } = mongoose;
import Counter from "./Counter.model";
import { getNextSeqId } from "@moix197/db";
import { LifecycleStatusValues } from "@moix197/helpers";

/**
 * One model for both:
 * - System plans (ownerType: "system", ownerId: null)
 * - Tenant plans/packages (ownerType: "tenant", ownerId: <tenantId>)
 */
const planSchema = new Schema(
    {
        // Who owns this plan?
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            default: null,
            index: true,
        },
        seqId: { type: Number, required: true, index: true },

        // Catalog fields
        code: { type: String, required: true }, // e.g. "FREE", "PRO", or tenant-defined slug
        name: { type: String, required: true },
        desc: { type: String, default: "" },

        // Pricing/interval
        price: { type: Number, required: true }, // major units (e.g., 99.99)
        discount: { type: Number, default: 0, min: 0, max: 100 },
        tax: { type: Number, default: 0, min: 0, max: 100 },
        totalPrice: { type: Number, default: 0, min: 0 },

        currency: { type: String, default: "USD", uppercase: true },
        interval: {
            type: String,
            enum: ["once", "unit", "hour", "month", "year", "unlimited"],
            default: "once",
        },
        intervalCount: { type: Number, default: 1 }, // every N intervals
        status: {
            type: String,
            default: "active",
            enum: LifecycleStatusValues,
        },

        // Optional: tenant-defined payment method restrictions
        paymentMethods: [{ type: Types.ObjectId, ref: "PaymentMethod" }],

        // Optional: restrict which addons can be applied with this plan
        allowedAddons: [{ type: Types.ObjectId, ref: "Addon" }],

        ownerType: {
            type: String,
            enum: ["system", "tenant"],
            default: "tenant",
        },
        targetType: {
            type: String,
            enum: ["tenant", "user", "customer"],
            default: "customer",
        },

        // “Features”/entitlements; for system plans this is where you put limits
        features: [
            {
                description: { type: String },
                status: {
                    type: String,
                    enum: ["highlight", "regular", "deEmphasize"],
                    default: "regular",
                },
                isActive: { type: Boolean, default: true },
            },
        ],

        // What the plan includes (template for auto-generation)
        includedSessions: [
            {
                label: { type: String },
                kind: { type: String, required: true },
                count: { type: Number, default: 1 },
            },
        ],
        includedDeliverables: [
            {
                deliverableId: { type: Types.ObjectId, ref: "Deliverable" },
                name: { type: String },
            },
        ],

        // System-plan entitlements (limits/flags your app enforces)
        entitlements: [{ type: String }],
        limits: { type: Schema.Types.Mixed, default: () => ({}) },
        meta: { type: Schema.Types.Mixed, default: () => ({}) },
    },
    { timestamps: true },
);

// Uniqueness per owner scope (same code can exist per owner)
planSchema.index({ ownerType: 1, tenantId: 1, code: 1 }, { unique: true });
planSchema.index({ tenantId: 1, seqId: 1 });
planSchema.index({ tenantId: 1, ownerType: 1, status: 1 });

/** Convenience: expose price in cents without changing your existing API */
planSchema.virtual("priceCents").get(function () {
    const p = this.price ?? 0;
    return Math.round(p * 100);
});

// Pre-save hook to generate seqId for new documents
// tenantId defaults to null (system plans).
type PlanSeqIdFields = { tenantId: MongooseTypes.ObjectId | null; seqId?: number };

planSchema.pre<HydratedDocument<PlanSeqIdFields>>("validate", async function () {
    try {
        // Only generate seqId for new documents
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId,
                category: "plans",
                counterModel: Counter,
            });
        }
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        throw new Error(`Failed to generate seqId for plan: ${errorMessage}`);
    }
});

const Plan: Model<InferSchemaType<typeof planSchema>> =
    models.Plan || model("Plan", planSchema);
export default Plan;
