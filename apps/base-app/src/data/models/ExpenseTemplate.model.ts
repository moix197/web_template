// models/ExpenseTemplate.model.ts
import mongoose from "mongoose";
import type { InferSchemaType, Model } from "mongoose";
import { EXPENSE_CADENCES } from "../choices";
const { Schema, model, models, Types } = mongoose;
import { LifecycleStatus, LifecycleStatusValues } from "@moix197/helpers";

export type ExpenseTemplateStatus = LifecycleStatus;

const expenseTemplateSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            index: true,
            required: true,
        },

        // Where this template applies
        level: {
            type: String,
            enum: ["global", "plan"],
            required: true,
            index: true,
        },
        planId: { type: Types.ObjectId, ref: "Plan", index: true }, // required if level="plan"

        // Optional default target model (useful for global templates you often attach to a certain entity type)
        defaultParentModel: { type: String }, // e.g., "Book" (optional)

        // Template fields
        title: { type: String, required: true, trim: true },
        amountCents: { type: Number, required: true, min: 0 },
        currency: {
            type: String,
            required: true,
            uppercase: true,
            minlength: 3,
            maxlength: 3,
            default: "USD",
        },
        cadence: {
            type: String,
            enum: EXPENSE_CADENCES,
            required: true,
            default: "one_time",
        },
        quantity: { type: Number, default: 1, min: 0 },
        vendorId: { type: Types.ObjectId, ref: "Contact" },
        vendorName: { type: String, trim: true },
        category: { type: String, trim: true },
        variable: { type: Boolean, default: false },
        notes: { type: String, trim: true },
        tags: { type: [String], default: [] },

        // For auto-materializing recurring overheads
        recurrence: {
            type: String,
            enum: ["none", "monthly", "annual"],
            default: "none",
            index: true,
        },

        status: {
            type: String,
            enum: LifecycleStatusValues,
            default: "active",
            index: true,
        },
    },
    { timestamps: true }
);

expenseTemplateSchema.path("planId").validate(function (v: unknown) {
    if (this.level === "plan" && !v) return false;
    return true;
}, "planId is required when level is 'plan'");

expenseTemplateSchema.index({ tenantId: 1, level: 1, planId: 1, status: 1 });

const ExpenseTemplate: Model<InferSchemaType<typeof expenseTemplateSchema>> =
    models.ExpenseTemplate || model("ExpenseTemplate", expenseTemplateSchema);
export default ExpenseTemplate;
