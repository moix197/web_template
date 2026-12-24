// models/Book.model.ts
import mongoose from "mongoose";
import type { InferSchemaType, Model } from "mongoose";
import { BOOK_PAGE_TYPES } from "../choices";

const bookSchema = new mongoose.Schema(
    {
        tenantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
        },
        plan: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Plan",
            required: true,
            index: true,
        },

        contact: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Contact",
            required: true,
        },
        contactDisplay: { type: String, required: true },

        // 💰 Price snapshot for this job (contracted amount)
        priceCents: { type: Number, required: true }, // set from plan.priceCents by default
        currency: {
            type: String,
            required: true,
            uppercase: true,
            default: "USD",
        },
        billingInterval: {
            type: String,
            enum: ["once", "day", "week", "month", "year", "unlimited"],
            default: "once",
            required: true,
        },

        // Optional quick breakdown (keep 0 if you track these only on invoices)
        discountCents: { type: Number, default: 0, min: 0, max: 100 },
        taxCents: { type: Number, default: 0, min: 0, max: 100 },

        // 🔗 Financial docs
        invoiceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Invoice",
        },
        paymentId: { type: mongoose.Schema.Types.ObjectId, ref: "Payment" }, // optional legacy/direct-pay

        // Your existing fields
        name: { type: String, required: true },
        isActive: { type: Boolean, default: false },
        status: {
            type: String,
            required: true,
            enum: [
                "on hold",
                "paused",
                "preparation",
                "review",
                "wating for client assets",
                "ready to build",
                "building",
                "qa",
                "client review",
                "done",
            ],
            default: "preparation",
        },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "UserTenant" },
        createdByDisplay: { type: String, required: true },
        owner: { type: mongoose.Schema.Types.ObjectId, ref: "UserTenant" },
        ownerDisplay: { type: String, required: true },
        visibility: {
            type: String,
            enum: ["private", "tenant", "public"],
            default: "private",
            required: true,
        },
        participants: [
            {
                subjectId: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "UserTenant",
                    required: true,
                },
                subjectType: {
                    type: String,
                    enum: ["user", "team"],
                    default: "user",
                },
                role: { type: String },
                displayName: { type: String, required: true },
            },
        ],
        pages: [
            {
                title: { type: String, required: true },
                type: {
                    type: String,
                    enum: BOOK_PAGE_TYPES,
                    required: true,
                },
                content: { type: String, required: true },
            },
        ],
    },
    { timestamps: true }
);

// Indexes (yours + a couple for finance)
bookSchema.index({ tenantId: 1 });
bookSchema.index({ tenantId: 1, owner: 1 });
bookSchema.index({ tenantId: 1, createdBy: 1 });
bookSchema.index({ tenantId: 1, visibility: 1 });
bookSchema.index({ tenantId: 1, isActive: 1 });
bookSchema.index({ invoiceId: 1 }); // fast lookup from invoice to job
bookSchema.index({ tenantId: 1, contact: 1 });
bookSchema.index({ tenantId: 1, status: 1 });

const BookModel: Model<InferSchemaType<typeof bookSchema>> =
    mongoose.models.Book || mongoose.model("Book", bookSchema);
export default BookModel;
