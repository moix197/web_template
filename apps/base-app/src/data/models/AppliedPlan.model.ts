import { Schema, model, models, Types } from "mongoose";
import { getNextSeqId } from "@moix197/db";
import Counter from "./Counter.model";

export interface AppliedPlanDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;

    // Project reference
    projectId: Types.ObjectId;

    // Plan reference
    planId: Types.ObjectId;

    // Denormalized snapshot data (avoid joins for 95% of queries)
    planName: string;
    planDescription?: string;
    basePrice: number;
    taxSnapshot: number;
    discountSnapshot: number;
    currency: string;

    // Calculated pricing
    totalPrice: number; // Calculated from basePrice + tax - discount

    // Payment tracking
    customPricing: boolean; // True if prices were manually adjusted

    // Lifecycle
    status: "active" | "cancelled";

    // Audit trail
    appliedBy?: Types.ObjectId;
    appliedByDisplay?: { name?: string; email?: string };
    appliedAt: Date;
    notes?: string;

    createdAt: Date;
    updatedAt: Date;
}

const AppliedPlanSchema = new Schema<AppliedPlanDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        seqId: { type: Number, required: true, index: true },

        projectId: {
            type: Schema.Types.ObjectId,
            ref: "Project",
            required: true,
            index: true,
        },

        planId: {
            type: Schema.Types.ObjectId,
            ref: "Plan",
            required: true,
            index: true,
        },

        // Denormalized data
        planName: { type: String, required: true, trim: true },
        planDescription: { type: String, trim: true },
        basePrice: { type: Number, required: true, min: 0 },
        taxSnapshot: { type: Number, required: true, min: 0, default: 0 },
        discountSnapshot: { type: Number, required: true, min: 0, default: 0 },
        currency: {
            type: String,
            enum: ["USD", "EUR", "ARS"],
            default: "USD",
        },

        totalPrice: { type: Number, required: true, min: 0 },

        // Payment tracking
        customPricing: { type: Boolean, default: false },

        status: {
            type: String,
            enum: ["active", "cancelled"],
            default: "active",
            index: true,
        },

        appliedBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
        appliedByDisplay: { name: String, email: String },
        appliedAt: { type: Date, required: true, default: Date.now },
        notes: { type: String, trim: true },
    },
    {
        timestamps: true,
        collection: "applied_plans",
    }
);

// Indexes for performance
AppliedPlanSchema.index({ tenantId: 1, projectId: 1 }); // Get plan for a project
AppliedPlanSchema.index({ tenantId: 1, planId: 1 }); // Analytics per plan type
AppliedPlanSchema.index({ tenantId: 1, status: 1 }); // Filter by status
AppliedPlanSchema.index({ tenantId: 1, projectId: 1, status: 1 }); // Active plan for project

// Pre-save hook to compute totalPrice from base pricing

// Pre-save hook to generate seqId
AppliedPlanSchema.pre("validate", async function (next) {
    try {
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId as any,
                category: "applied_plans",
                counterModel: Counter,
            });
        }
        next();
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        next(
            new Error(
                `Failed to generate seqId for applied plan: ${errorMessage}`
            )
        );
    }
});

const AppliedPlan =
    models.AppliedPlan ||
    model<AppliedPlanDoc>("AppliedPlan", AppliedPlanSchema);

export default AppliedPlan;
