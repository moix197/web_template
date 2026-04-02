import { Schema, model, models, Types } from "mongoose";
import { basicModels } from "./models";
import { getNextSeqId } from "@moix197/db";
import { computeShootSessionAggregates } from "@moix197/server-helpers";

export type ShootSessionKind =
    | "prep"
    | "rehearsal"
    | "ceremony"
    | "reception"
    | "party"
    | "photoshoot"
    | "full"
    | "other";

export interface ShootSessionStopContact {
    contactId?: Types.ObjectId;
    role?: string;
    display?: { name?: string; email?: string; phone?: string };
    notes?: string;
}

export interface ShootSessionStop {
    _id?: Types.ObjectId;
    kind: string;
    startAt?: Date;
    endAt?: Date;
    hours?: number;
    location?: {
        name?: string;
        address?: string;
        geo?: { lat: number; lng: number };
        room?: string;
    };
    contacts?: ShootSessionStopContact[];
    notes?: string;
}

export interface ShootSessionDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;

    scope: string;
    scopeId: Types.ObjectId;

    label?: string;
    projectTitle?: string;
    kind: string;
    status: string;
    date?: Date;
    notes?: string;

    // Computed from stops
    startAt?: Date;
    endAt?: Date;
    totalHours?: number;

    stops: ShootSessionStop[];

    visibility: string;
    createdAt: Date;
    updatedAt: Date;
}

const StopSchema = new Schema<ShootSessionStop>(
    {
        kind: {
            type: String,
            enum: [
                "getting_ready",
                "ceremony",
                "reception",
                "party",
                "photoshoot",
                "prep",
                "other",
            ],
            default: "other",
        },
        startAt: { type: Date },
        endAt: { type: Date },
        hours: { type: Number, min: 0 },
        location: {
            name: String,
            address: String,
            geo: { lat: Number, lng: Number },
            room: String,
        },
        contacts: [
            {
                contactId: { type: Schema.Types.ObjectId, ref: "Contact" },
                role: String,
                display: { name: String, email: String, phone: String },
                notes: String,
            },
        ],
        notes: String,
    },
    { _id: true },
);

const ShootSessionSchema = new Schema<ShootSessionDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        seqId: { type: Number, index: true, required: true },

        scope: { type: String, required: true },
        scopeId: {
            type: Schema.Types.ObjectId,
            required: true,
            index: true,
            refPath: "scope",
        },

        label: { type: String },
        projectTitle: { type: String },
        kind: {
            type: String,
            enum: [
                "prep",
                "rehearsal",
                "ceremony",
                "reception",
                "party",
                "photoshoot",
                "full",
                "other",
            ],
            required: true,
        },
        status: {
            type: String,
            enum: ["pending", "scheduled", "completed", "cancelled"],
            default: "pending",
        },
        date: { type: Date },
        notes: String,

        // Computed from stops (auto-calculated, never set manually)
        startAt: { type: Date },
        endAt: { type: Date },
        totalHours: { type: Number },

        stops: { type: [StopSchema], default: [] },

        visibility: {
            type: String,
            enum: ["private", "public", "hidden"],
            default: "private",
        },
    },
    {
        timestamps: true,
        toJSON: { virtuals: true },
        toObject: { virtuals: true },
    },
);

// Indexes
ShootSessionSchema.index({ tenantId: 1, scopeId: 1 });
ShootSessionSchema.index({ tenantId: 1, date: 1 });
ShootSessionSchema.index({ tenantId: 1, seqId: 1 });
ShootSessionSchema.index({ tenantId: 1, visibility: 1 });

// SeqId generation
ShootSessionSchema.pre("validate", async function (next) {
    try {
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId as any,
                category: "shoot_sessions",
                counterModel: basicModels.counters,
            });
        }
        next();
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        next(
            new Error(
                `Failed to generate seqId for shoot session: ${errorMessage}`,
            ),
        );
    }
});

// Auto-compute aggregates from stops
ShootSessionSchema.pre("validate", function (next) {
    const aggregates = computeShootSessionAggregates(this.stops || []);
    if (aggregates.startAt !== undefined) this.startAt = aggregates.startAt;
    if (aggregates.endAt !== undefined) this.endAt = aggregates.endAt;
    this.totalHours = aggregates.totalHours;
    next();
});

const ShootSessionModel =
    models.ShootSession ||
    model<ShootSessionDoc>("ShootSession", ShootSessionSchema);

export default ShootSessionModel;
