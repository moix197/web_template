import { Schema, model, models, Types } from "mongoose";
import { getNextSeqId } from "@moix197/db";
import { basicModels } from "./models";

export type ProjectPriority = "low" | "normal" | "high" | "urgent";

export interface DateEntry {
    _id?: Types.ObjectId;
    kind: string; // "lead" | "booked" | "event" | "delivery" | "ceremony" | custom
    label?: string; // Human-readable: "Lead created", "Wedding date", etc.
    utc: Date; // Canonical timestamp (required)
    tz?: string; // IANA timezone: "America/Chicago"
    meta?: Record<string, any>; // Flexible metadata
}

export interface ProjectDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;
    industry: string; // e.g. "wedding_videography"
    title: string;
    code?: string;
    scope?: string;
    scopeId?: Types.ObjectId;
    client?: Types.ObjectId; // ref Client
    clientDisplay?: { name?: string; email?: string; phone?: string };

    stage: string;
    priority: ProjectPriority;
    status: "active" | "on_hold" | "cancelled" | "completed";

    // Root-level dates (frequently-queried, common across industries)
    startsAt?: Date; // When work begins
    dueAt?: Date; // Final deadline
    completedAt?: Date; // When completed

    // Flexible industry-specific date milestones
    dates?: DateEntry[];

    // Deprecated fields (keep for backward compatibility)
    leadAt?: Date;
    bookedAt?: Date;
    eventDate?: Date;

    // ---- Finance (DENORMALIZED SUMMARY ONLY) ----
    packageName?: string; // display-only label
    agreedTotal?: number; // total agreed price from contract/package
    paidTotal?: number; // sum of captured payments
    costTotal?: number; // sum of expenses allocated to this project
    balanceDue?: number; // agreedTotal - paidTotal
    marginPct?: number; // ((agreedTotal - costTotal)/agreedTotal)*100

    // assignments
    owner?: Types.ObjectId; // ref UserTenant
    ownerDisplay?: { name?: string; email?: string };

    // link to industry-specific doc (optional)
    dataModel?: string; // e.g., "WeddingBooking"
    dataId?: Types.ObjectId;

    tags?: string[];
    notes?: string;

    // Document references (industry-specific special documents)
    documentReferences?: {
        [key: string]: {
            // e.g., "contract", "timeline", etc.
            fileId?: Types.ObjectId;
            name?: string;
            url?: string;
            mimeType?: string;
            size?: number;
            uploadedAt?: Date;
            uploadedBy?: Types.ObjectId;
        };
    };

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
        seqId: { type: Number, required: true, index: true },

        industry: { type: String, required: true },
        title: { type: String, required: true, trim: true },
        code: { type: String, trim: true },
        scope: { type: String, required: false }, // Dynamic collection name (e.g., "projects", "weddings")
        scopeId: {
            type: Schema.Types.ObjectId,
            required: false,
            index: true,
            refPath: "scope", // Dynamic reference based on scope field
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
        },

        startsAt: { type: Date, index: true },
        dueAt: { type: Date, index: true },
        completedAt: Date,

        dates: [
            {
                kind: { type: String, required: true, index: true },
                label: String,
                utc: { type: Date, required: true },
                tz: String,
                meta: { type: Schema.Types.Mixed },
            },
        ],

        // Deprecated (backward compatibility)
        leadAt: Date,
        bookedAt: Date,
        eventDate: Date,

        packageName: String,
        agreedTotal: { type: Number, default: 0 },
        paidTotal: { type: Number, default: 0 },
        costTotal: { type: Number, default: 0 },
        balanceDue: { type: Number, default: 0 },
        marginPct: Number,

        owner: {
            type: Schema.Types.ObjectId,
            ref: "UserTenant",
        },
        ownerDisplay: { name: String, email: String },

        dataModel: { type: String },
        dataId: { type: Schema.Types.ObjectId, refPath: "dataModel" },

        tags: [{ type: String, trim: true }],
        notes: { type: String, trim: true },

        documentReferences: {
            type: Schema.Types.Mixed,
            default: {},
        },

        visibility: {
            type: String,
            required: true,
            default: "private",
        },

        createdBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
        createdByDisplay: { name: String, email: String },
    },
    { timestamps: true },
);

// helpful indexes
ProjectSchema.index({ tenantId: 1, industry: 1, stage: 1 });
ProjectSchema.index({ tenantId: 1, eventDate: 1 });
ProjectSchema.index({ tenantId: 1, code: 1 }, { unique: false });
ProjectSchema.index({ tenantId: 1, seqId: 1 });
ProjectSchema.index({ tenantId: 1, visibility: 1 }); // For visibility-based access control
ProjectSchema.index({ tenantId: 1, status: 1 });
ProjectSchema.index({ tenantId: 1, owner: 1 });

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
            new Error(`Failed to generate seqId for project: ${errorMessage}`),
        );
    }
});

const Project = models.Project || model<ProjectDoc>("Project", ProjectSchema);

export default Project;
