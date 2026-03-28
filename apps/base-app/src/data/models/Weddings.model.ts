// models/WeddingData.model.ts
import { Schema, model, models, Types } from "mongoose";
import Project from "./Project.model";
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

export type SegmentKind =
    | "prep"
    | "rehearsal"
    | "ceremony"
    | "reception"
    | "party"
    | "photoshoot"
    | "full"
    | "other";

export interface ContactRef {
    contactId: Types.ObjectId; // ref Contact (canonical)
    role: WeddingPartyRole;
    display?: { name?: string; email?: string; phone?: string }; // UX snapshot
    notes?: string;
}

export interface Segment {
    _id?: Types.ObjectId;
    kind: SegmentKind;
    startAt: Date; // absolute start (date + time)
    endAt: Date; // absolute start (date + time)
    hours: number; // duration in hours (can be decimal, e.g. 2.5)
    timezone?: string;

    location?: {
        name?: string;
        address?: string;
        geo?: { lat: number; lng: number };
        room?: string;
    };

    contacts?: Array<{
        contactId?: Types.ObjectId; // ref Contact
        role?: string;
        display?: { name?: string; email?: string; phone?: string };
        notes?: string;
    }>;

    notes?: string;
}

export interface WeddingDataDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    scope?: string;
    scopeId?: Types.ObjectId;
    seqId: number;

    // Main event date (for quick filters). Auto-set to earliest segment start.
    eventDate: Date;
    timezone?: string; // default if a segment doesn’t specify
    city?: string;
    coverageHours?: number; // auto-sum of segment.hours unless set
    // (removed: packageName — keep/edit on Project)
    // (removed: top-level locations — segments carry locations)

    couple?: { partnerA?: string; partnerB?: string };
    contacts?: ContactRef[];

    // Core multi-day structure
    segments?: Segment[];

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

const SegmentSchema = new Schema<Segment>(
    {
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
            default: "other",
            required: true,
        },
        startAt: { type: Date, required: true, index: true },
        endAt: { type: Date, required: true, index: true },
        hours: { type: Number, min: 0, default: 0 },

        timezone: String,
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
    { _id: true, toJSON: { virtuals: true }, toObject: { virtuals: true } },
);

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

        eventDate: { type: Date, required: true }, // auto-set from segments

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

        segments: { type: [SegmentSchema], default: [] },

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
WeddingSchema.index({ tenantId: 1, "segments.startAt": 1 });
WeddingSchema.index({ tenantId: 1, seqId: 1 });
WeddingSchema.index({ tenantId: 1, visibility: 1 }); // For visibility-based access control

WeddingSchema.pre("validate", async function (next) {
    try {
        // Only generate seqId for new documents
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId as any,
                category: "weddings",
                counterModel: basicModels.counters,
            });
        }
        next();
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        next(new Error(`Failed to generate seqId for task: ${errorMessage}`));
    }
});

// ---- Helpers ----
function sumCoverageHours(segments: Segment[] | undefined) {
    if (!segments?.length) return 0;
    return (
        Math.round(segments.reduce((acc, s) => acc + (s.hours || 0), 0) * 100) /
        100
    );
}
function deriveEventDateFromSegments(
    segments: Segment[] | undefined,
    fallback?: Date,
) {
    if (!segments?.length) return fallback ?? new Date();
    return segments.reduce<Date>(
        (acc, s) => (acc && acc < s.startAt ? acc : s.startAt),
        segments[0].startAt,
    );
}
function derivePrimaryLocationFromSegments(segments: Segment[] | undefined) {
    if (!segments?.length) return undefined;
    const earliest = segments
        .slice()
        .sort((a, b) => +a.startAt - +b.startAt)[0];
    const loc = earliest.location;
    if (loc && (loc.name || loc.address))
        return { name: loc.name, address: loc.address };
    return undefined;
}

// ---- Pre-validate: ensure eventDate/coverageHours from segments if missing ----
WeddingSchema.pre("validate", function (next) {
    const doc = this as any as WeddingDataDoc;
    if (!doc.eventDate) {
        (this as any).eventDate = deriveEventDateFromSegments(
            doc.segments,
            doc.eventDate,
        );
    }
    if (typeof doc.coverageHours !== "number") {
        (this as any).coverageHours = sumCoverageHours(doc.segments);
    }
    next();
});

// ---- Post-save: keep Project quick fields in sync ----
/*WeddingSchema.post("save", async function (doc) {
    try {
        const eventDate = deriveEventDateFromSegments(
            doc.segments,
            doc.eventDate
        );
        const primaryLocation = derivePrimaryLocationFromSegments(doc.segments);

        const patch: any = { eventDate };
        if (primaryLocation) patch.primaryLocation = primaryLocation;

        await Project.updateOne(
            { _id: doc.projectId, tenantId: doc.tenantId },
            { $set: patch }
        ).exec();
    } catch {
        // swallow; optional logging here
    }
});*/

const WeddingModel =
    models.Wedding || model<WeddingDataDoc>("Wedding", WeddingSchema);

export default WeddingModel;
