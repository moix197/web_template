// models/WeddingData.model.ts
import { Schema, model, models, Types, type Model } from "mongoose";
import { basicModels } from "./models";
import { getNextSeqId } from "@moix197/db";

export type WeddingPartyRole =
    | "bride"
    | "groom"
    | "partner"
    | "planner"
    | "coordinator"
    | "vendor"
    | "other";

export interface ContactRef {
    contactId: Types.ObjectId; // ref Contact (canonical)
    role: WeddingPartyRole;
    display?: { name?: string; email?: string; phone?: string }; // UX snapshot
    notes?: string;
}

export interface WeddingDataDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    scope?: string;
    scopeId?: Types.ObjectId;
    seqId: number;

    // Main event date (for quick filters). Now synced from shoot_sessions via config hooks.
    eventDate: Date;
    timezone?: string;
    city?: string;
    coverageHours?: number;

    couple?: { partnerA?: string; partnerB?: string };
    contacts?: ContactRef[];

    // Optional: extra planning aids
    timeline?: Array<{
        startAt: Date;
        endAt?: Date;
        title: string;
        location?: string;
        notes?: string;
    }>;
    shotList?: Array<{
        section: string;
        label: string;
        required: boolean;
        notes?: string;
    }>;
    vendors?: Array<{
        kind: string;
        contactId?: Types.ObjectId;
        name?: string;
        contact?: string;
        notes?: string;
    }>;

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

    visibility: string;
    notes?: string;

    createdAt: Date;
    updatedAt: Date;
}

const WeddingSchema = new Schema<WeddingDataDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        scope: { type: String, required: false }, // Dynamic collection name (e.g., "projects", "tasks")
        scopeId: {
            type: Schema.Types.ObjectId,
            required: false,
            index: true,
            refPath: "scope", // Dynamic reference based on scope field
        },
        seqId: { type: Number, index: true, required: true },

        eventDate: { type: Date, required: true },

        timezone: String,
        city: String,
        coverageHours: Number,

        couple: { partnerA: String, partnerB: String },

        contacts: [
            {
                contactId: {
                    type: Schema.Types.ObjectId,
                    ref: "Contact",
                    required: true,
                },
                role: {
                    type: String,
                    enum: [
                        "bride",
                        "groom",
                        "partner",
                        "planner",
                        "coordinator",
                        "vendor",
                        "other",
                    ],
                    required: true,
                },
                display: { name: String, email: String, phone: String },
                notes: String,
            },
        ],

        timeline: [
            {
                startAt: { type: Date, required: true },
                endAt: Date,
                title: { type: String, required: true },
                location: String,
                notes: String,
            },
        ],

        shotList: [
            {
                section: { type: String, required: true },
                label: { type: String, required: true },
                required: { type: Boolean, default: true },
                notes: String,
            },
        ],

        visibility: {
            type: String,
            enum: ["private", "public", "hidden"],
            default: "private",
        },

        vendors: [
            {
                kind: String,
                contactId: { type: Schema.Types.ObjectId, ref: "Contact" },
                name: String,
                contact: String,
                notes: String,
            },
        ],

        documentReferences: {
            type: Schema.Types.Mixed,
            default: {},
        },

        notes: String,
    },
    {
        timestamps: true,
        toJSON: { virtuals: true },
        toObject: { virtuals: true },
    },
);

// Indexes
WeddingSchema.index({ tenantId: 1, scopeId: 1 }); // Filter by parent scope
WeddingSchema.index({ tenantId: 1, eventDate: 1 });
WeddingSchema.index({ tenantId: 1, seqId: 1 });
WeddingSchema.index({ tenantId: 1, visibility: 1 }); // For visibility-based access control

WeddingSchema.pre("validate", async function () {
    try {
        // Only generate seqId for new documents
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId,
                category: "weddings",
                counterModel: basicModels.counters,
            });
        }
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        throw new Error(`Failed to generate seqId for task: ${errorMessage}`);
    }
});


const WeddingModel: Model<WeddingDataDoc> =
    models.Wedding || model<WeddingDataDoc>("Wedding", WeddingSchema);

export default WeddingModel;
