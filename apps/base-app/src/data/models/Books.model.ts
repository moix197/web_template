import mongoose from "mongoose";

// Define the schema directly inside the bookSchema
const bookSchema = new mongoose.Schema(
    {
        tenantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        name: {
            type: String,
            required: true,
        },
        isActive: {
            type: Boolean,
            default: false,
        },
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
        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "UserTenant",
        },
        createdByDisplay: {
            type: String,
            required: true,
        },
        owner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "UserTenant",
        },
        ownerDisplay: {
            type: String,
            required: true,
        },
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
                role: { type: String }, // "assignee", "collaborator", "viewer" etc.
                displayName: {
                    type: String,
                    required: true,
                },
            },
        ],
        paymentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Payment",
        },
        pages: [
            {
                title: {
                    type: String,
                    required: true,
                },
                type: {
                    type: String,
                    enum: ["frontCover", "backCover", "page"],
                    required: true,
                },
                content: {
                    type: String,
                    required: true,
                },
            },
        ],
    },
    { timestamps: true }
);

// Always scope by tenant
bookSchema.index({ tenantId: 1 });

// Fast owner/creator lookups within a tenant
bookSchema.index({ tenantId: 1, owner: 1 });
bookSchema.index({ tenantId: 1, createdBy: 1 });

// Visibility filters (useful for tenant-wide/public views)
bookSchema.index({ tenantId: 1, visibility: 1 });

// Participants (array of subdocs) — two targeted multikey indexes
// 1) user participants
bookSchema.index({
    tenantId: 1,
    "participants.subjectType": 1,
    "participants.subjectId": 1,
});
// 2) team participants
// (kept separate so $or queries can use either branch efficiently)
// NOTE: this is actually covered by the one above since it includes subjectType,
// but keeping the single composite is enough; you do NOT need a second index.

// If you frequently filter by isActive too:
bookSchema.index({ tenantId: 1, isActive: 1 });

// You already have this:
bookSchema.index({ paymentId: 1 });

const BookModel = mongoose.models.Book || mongoose.model("Book", bookSchema);

export default BookModel;
