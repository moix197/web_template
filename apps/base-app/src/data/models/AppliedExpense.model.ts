import { Schema, model, models, Types } from "mongoose";
import { getNextSeqId } from "@moix197/db";
import Counter from "./Counter.model";

export interface AppliedExpenseDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;

    // Parent reference
    scope?: string;
    scopeId?: Types.ObjectId;

    // Expense reference
    expenseId: Types.ObjectId;

    // Denormalized snapshot data
    expenseTitle: string;
    amountSnapshot: number;
    currency: string;
    cadence: string;
    category?: string;
    vendorDisplay?: { name?: string; email?: string; phone?: string };

    // Quantity & total
    quantity: number;
    totalAmount: number;

    // Pricing control
    customPricing: boolean;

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

const AppliedExpenseSchema = new Schema<AppliedExpenseDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        seqId: { type: Number, required: true, index: true },

        scope: { type: String, required: false },
        scopeId: {
            type: Schema.Types.ObjectId,
            required: false,
            index: true,
            refPath: "scope",
        },

        expenseId: {
            type: Schema.Types.ObjectId,
            ref: "Expense",
            required: true,
            index: true,
        },

        // Denormalized data
        expenseTitle: { type: String, required: true, trim: true },
        amountSnapshot: { type: Number, required: true, min: 0 },
        currency: {
            type: String,
            enum: ["USD", "ARS"],
            default: "USD",
        },
        cadence: {
            type: String,
            enum: ["one_time", "per_hour", "per_unit", "monthly", "annual"],
        },
        category: { type: String, trim: true },
        vendorDisplay: { name: String, email: String, phone: String },

        // Quantity & total
        quantity: { type: Number, default: 1, min: 1 },
        totalAmount: { type: Number, required: true, min: 0 },

        // Pricing control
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
        collection: "applied_expenses",
    }
);

// Indexes for performance
AppliedExpenseSchema.index({ tenantId: 1, scope: 1, scopeId: 1 });
AppliedExpenseSchema.index({ tenantId: 1, expenseId: 1 });
AppliedExpenseSchema.index({ tenantId: 1, status: 1 });
AppliedExpenseSchema.index({ tenantId: 1, scopeId: 1, status: 1 });

// Pre-validate hook to generate seqId
AppliedExpenseSchema.pre("validate", async function (next) {
    try {
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId as any,
                category: "applied_expenses",
                counterModel: Counter,
            });
        }
        next();
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        next(
            new Error(
                `Failed to generate seqId for applied expense: ${errorMessage}`
            )
        );
    }
});

const AppliedExpense =
    models.AppliedExpense ||
    model<AppliedExpenseDoc>("AppliedExpense", AppliedExpenseSchema);

export default AppliedExpense;
