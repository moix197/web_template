// models/Expense.model.ts
import mongoose from "mongoose";
import type { HydratedDocument, Types as MongooseTypes } from "mongoose";
const { Schema, model, models, Types } = mongoose;
import Counter from "./Counter.model";
import { getNextSeqId } from "@moix197/db";

const expenseSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            index: true,
            required: true,
        },
        seqId: { type: Number, index: true, required: true },

        // 🔗 Polymorphic owner (optional = global expense)
        parentModel: { type: String }, // e.g., "Book", "Wedding", "Dog"
        parent_id: {
            type: Types.ObjectId,
            refPath: "parentModel",
        },

        // Optional provenance to the plan that spawned this cost
        planId: { type: Types.ObjectId, ref: "Plan" },

        // Money snapshot
        title: { type: String, required: true, trim: true },
        amount: { type: Number, required: true, min: 0 },
        currency: {
            type: String,
            required: true,
            uppercase: true,
            minlength: 3,
            maxlength: 3,
            enum: ["ARS", "USD"],
        },
        cadence: {
            type: String,
            enum: ["one_time", "per_hour", "per_unit", "monthly", "annual"],
            required: true,
        },
        quantity: { type: Number, default: 1, min: 0 },
        vendor: { type: Types.ObjectId, ref: "Contact", index: true }, // optional
        vendorDisplay: { name: String, email: String, phone: String }, // snapshot for audit/UX
        category: { type: String, trim: true }, // e.g., "labor","gear","travel","marketing"
        variable: { type: Boolean, default: false },
        notes: { type: String, trim: true },
        tags: { type: [String], default: [] },

        // Template provenance
        source: {
            type: String,
            enum: ["manual", "template"],
            default: "manual",
        },
        originTemplateId: {
            type: Types.ObjectId,
            ref: "ExpenseTemplate",
        },

        // Posting controls
        status: {
            type: String,
            enum: ["pending", "posted", "void"],
            default: "posted",
        },
        incurredAt: { type: Date, required: true }, // when it applies

        periodMonth: {
            type: String,
            required: true,
            match: [/^\d{4}-(0[1-9]|1[0-2])$/, "periodMonth must be 'YYYY-MM'"],
        },
        meta: { type: Schema.Types.Mixed, default: () => ({}) },
    },
    { timestamps: true },
);

// Validation: if one of parentModel/parent_id is provided, both must be provided
expenseSchema.pre("validate", function (next) {
    const hasModel = !!this.parentModel;
    const hasId = !!this.parent_id;
    if (hasModel !== hasId) {
        return next(
            new Error("Both parentModel and parent_id are required together."),
        );
    }
    next();
});

// Helpful compound indexes for reporting
expenseSchema.index({ tenantId: 1, periodMonth: 1, status: 1 });
expenseSchema.index({ tenantId: 1, parentModel: 1, parent_id: 1, status: 1 });
expenseSchema.index({ tenantId: 1, category: 1, periodMonth: 1, status: 1 });
expenseSchema.index({ tenantId: 1, seqId: 1 });

/** Fields the seqId hook reads: `type: Types.ObjectId` (the bson class) defeats mongoose's path inference. */
type ExpenseSeqIdFields = { tenantId: MongooseTypes.ObjectId; seqId?: number };

// Pre-save hook to generate seqId for new documents
expenseSchema.pre<HydratedDocument<ExpenseSeqIdFields>>("validate", async function (next) {
    try {
        // Only generate seqId for new documents
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId,
                category: "expenses",
                counterModel: Counter,
            });
        }
        next();
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        next(
            new Error(`Failed to generate seqId for expense: ${errorMessage}`),
        );
    }
});

const Expense = models.Expense || model("Expense", expenseSchema);
export default Expense;
