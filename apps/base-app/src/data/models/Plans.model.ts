import mongoose from "mongoose";
const { Schema, model, models, Types } = mongoose;

/**
 * One model for both:
 * - System plans (ownerType: "system", ownerId: null)
 * - Tenant plans/packages (ownerType: "tenant", ownerId: <tenantId>)
 * Tenants can create their own plans (e.g. "Pro", "Business", etc.) for their users to subscribe to.
 * The system has it's own plans that are offered to the tenants and the
 * owner of the tenant has to pay for them (e.g. "Free", "Pro", "Enterprise").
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

        // Catalog fields
        code: { type: String, required: true }, // e.g. "FREE", "PRO", or tenant-defined slug
        name: { type: String, required: true },
        desc: { type: String, default: "" },

        // Pricing/interval
        price: { type: Number, required: true },
        currency: { type: String, default: "USD" },
        interval: {
            type: String,
            enum: ["day", "week", "month", "year", "unlimited"],
            default: "unlimited",
        },
        intervalCount: { type: Number, default: 1 }, // every N intervals
        isActive: { type: Boolean, default: true, index: true },

        // Optional: tenant-defined payment method restrictions
        paymentMethods: [{ type: Types.ObjectId, ref: "PaymentMethod" }],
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

        // System-plan entitlements (limits/flags your app enforces)
        entitlements: [{ type: String }], // ["payments",
        limits: { type: Schema.Types.Mixed, default: () => ({}) }, // flexible bag

        meta: { type: Schema.Types.Mixed, default: () => ({}) },
    },
    { timestamps: true }
);

// Uniqueness per owner scope (same code/name can exist for different tenants or for system)
planSchema.index({ ownerType: 1, tenantId: 1, code: 1 }, { unique: true });

const Plan = models.Plan || model("Plan", planSchema);

export default Plan;
