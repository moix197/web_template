import { Schema, model, models, Types } from "mongoose";
import { getNextSeqId } from "@moix197/db";
import { basicModels } from "./models";

export type ProjectPriority = "low" | "normal" | "high" | "urgent";

export interface ProjectDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;
    industry: string; // e.g. "wedding_videography"
    title: string;
    code?: string;
    plan?: Types.ObjectId; // ref Client
    client?: Types.ObjectId; // ref Client
    clientDisplay?: { name?: string; email?: string; phone?: string };

    stage: String;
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
    owner?: Types.ObjectId; // ref UserTenant
    ownerDisplay?: { name?: string; email?: string };
    assignees?: Array<{
        subjectId: Types.ObjectId; // UserTenant or Team
        subjectModel: {
            type: String;
            enum: ["UserTenant", "Team"];
            default: "UserTenant";
        };
        display?: { name?: string; email?: string };
        role?: string;
    }>;

    // link to industry-specific doc (optional)
    dataModel?: string; // e.g., "WeddingBooking"
    data?: Types.ObjectId;

    tags?: string[];
    notes?: string;

    createdBy?: Types.ObjectId; // ref UserTenant
    createdByDisplay?: { name?: string; email?: string };
    visibility: string;

    createdAt: Date;
    updatedAt: Date;
}

const ProjectSchema = new Schema<ProjectDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
        },
        seqId: { type: Number, unique: true, required: true },

        industry: { type: String, required: true },
        title: { type: String, required: true, trim: true },
        code: { type: String, trim: true },

        plan: {
            type: Schema.Types.ObjectId,
            ref: "Plan",
            required: true,
            index: true,
        },
        client: { type: Schema.Types.ObjectId, ref: "Contact" },
        clientDisplay: { name: String, email: String, phone: String },

        stage: {
            type: String,

            default: "planing",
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

        currency: { type: String, enum: ["USD", "ARS"], default: "USD" },
        packageName: String,
        agreedTotal: { type: Number, default: 0 },
        paidTotal: { type: Number, default: 0 },
        costTotal: { type: Number, default: 0 },
        balanceDue: { type: Number, default: 0 },
        marginPct: Number,

        owner: {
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
                    default: "UserTenant",
                    required: true,
                },
                display: { name: String, email: String },
                role: { type: String, trim: true },
            },
        ],

        dataModel: { type: String },
        data: { type: Schema.Types.ObjectId, refPath: "dataModel" },

        tags: [{ type: String, trim: true }],
        notes: { type: String, trim: true },

        visibility: {
            type: String,
            required: true,
            default: "private",
        },

        createdBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
        createdByDisplay: { name: String, email: String },
    },
    { timestamps: true }
);

// helpful indexes
ProjectSchema.index({ tenantId: 1, industry: 1, stage: 1 });
ProjectSchema.index({ tenantId: 1, eventDate: 1 });
ProjectSchema.index({ tenantId: 1, code: 1 }, { unique: false });
ProjectSchema.index({ tenantId: 1, seqId: 1 });
ProjectSchema.index({ tenantId: 1, visibility: 1 }); // For visibility-based access control

ProjectSchema.methods = {
    recomputeFinance(this: ProjectDoc) {
        const agreed = this.agreedTotal ?? 0;
        const paid = this.paidTotal ?? 0;
        const cost = this.costTotal ?? 0;
        this.balanceDue = Math.max(0, agreed - paid);
        this.marginPct = agreed > 0 ? ((agreed - cost) / agreed) * 100 : 0;
    },
};

// Pre-save hook to generate seqId for new documents
ProjectSchema.pre("validate", async function (next) {
    try {
        // Only generate seqId for new documents
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId as any,
                category: "projects",
                counterModel: basicModels.counters,
            });
        }
        next();
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        next(
            new Error(`Failed to generate seqId for project: ${errorMessage}`)
        );
    }
});

const Project = models.Project || model<ProjectDoc>("Project", ProjectSchema);

export default Project;
