import { Schema, model, models, Types } from "mongoose";

export type ProjectStage =
    | "lead"
    | "booked"
    | "pre_production"
    | "production"
    | "post"
    | "delivered"
    | "archived";
export type ProjectPriority = "low" | "normal" | "high" | "urgent";

export interface ProjectDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    industry: string; // e.g. "wedding_videography"
    title: string;
    code?: string;
    clientId?: Types.ObjectId; // ref Client
    clientDisplay?: { name?: string; email?: string; phone?: string };

    stage: ProjectStage;
    priority: ProjectPriority;
    status: "active" | "on_hold" | "cancelled" | "completed";

    // canonical dates
    leadAt?: Date;
    bookedAt?: Date;
    eventDate?: Date; // denormalized for sort/filter (e.g. main wedding date)
    dueAt?: Date;

    // ---- Finance (DENORMALIZED SUMMARY ONLY) ----
    currency?: string; // "USD","ARS", etc.
    packageName?: string; // display-only label
    agreedTotal?: number; // sum of contract/agreement (from invoices/plans)
    paidTotal?: number; // sum of captured payments
    costTotal?: number; // sum of expenses allocated to this project
    balanceDue?: number; // agreedTotal - paidTotal (compute on write)
    marginPct?: number; // ((agreedTotal - costTotal)/agreedTotal)*100

    // assignments
    ownerId?: Types.ObjectId; // ref UserTenant
    ownerDisplay?: { name?: string; email?: string };
    assignees?: Array<{
        subjectId: Types.ObjectId; // UserTenant or Team
        subjectModel: "UserTenant" | "Team";
        display?: { name?: string; email?: string };
        role?: string;
    }>;

    // link to industry-specific doc (optional)
    bookingModel?: string; // e.g., "WeddingBooking"
    bookingId?: Types.ObjectId;

    tags?: string[];
    notes?: string;

    createdBy?: Types.ObjectId; // ref UserTenant
    createdByDisplay?: { name?: string; email?: string };

    createdAt: Date;
    updatedAt: Date;
}

const ProjectSchema = new Schema<ProjectDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        industry: { type: String, required: true, index: true },
        title: { type: String, required: true, trim: true },
        code: { type: String, trim: true, index: true },

        clientId: { type: Schema.Types.ObjectId, ref: "Contact" },
        clientDisplay: { name: String, email: String, phone: String },

        stage: {
            type: String,
            enum: [
                "lead",
                "booked",
                "pre_production",
                "production",
                "post",
                "delivered",
                "archived",
            ],
            default: "lead",
            index: true,
        },
        priority: {
            type: String,
            enum: ["low", "normal", "high", "urgent"],
            default: "normal",
        },
        status: {
            type: String,
            enum: ["active", "on_hold", "cancelled", "completed"],
            default: "active",
            index: true,
        },

        leadAt: Date,
        bookedAt: Date,
        eventDate: Date,
        dueAt: Date,

        currency: { type: String, default: "USD" },
        packageName: String,
        agreedTotal: { type: Number, default: 0 },
        paidTotal: { type: Number, default: 0 },
        costTotal: { type: Number, default: 0 },
        balanceDue: { type: Number, default: 0 },
        marginPct: Number,

        ownerId: {
            type: Schema.Types.ObjectId,
            ref: "UserTenant",
            index: true,
        },
        ownerDisplay: { name: String, email: String },
        assignees: [
            {
                subjectId: { type: Schema.Types.ObjectId, required: true },
                subjectModel: {
                    type: String,
                    enum: ["UserTenant", "Team"],
                    required: true,
                },
                display: { name: String, email: String },
                role: { type: String, trim: true },
            },
        ],

        bookingModel: { type: String },
        bookingId: { type: Schema.Types.ObjectId },

        tags: [{ type: String, trim: true }],
        notes: { type: String, trim: true },

        createdBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
        createdByDisplay: { name: String, email: String },
    },
    { timestamps: true }
);

// helpful indexes
ProjectSchema.index({ tenantId: 1, industry: 1, stage: 1 });
ProjectSchema.index({ tenantId: 1, eventDate: 1 });
ProjectSchema.index({ tenantId: 1, code: 1 }, { unique: false });

const Project = models.Project || model<ProjectDoc>("Project", ProjectSchema);

export default Project;
