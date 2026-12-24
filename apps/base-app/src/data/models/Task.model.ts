import { Schema, model, models, Types, type Model } from "mongoose";
import { basicModels } from "./models";
import { getNextSeqId } from "@moix197/db";

export type TaskStatus =
    | "todo"
    | "ready"
    | "in_progress"
    | "qa"
    | "review"
    | "done"
    | "canceled"
    | "need";
export type TaskPriority = "low" | "normal" | "high" | "urgent";

export interface DateEntry {
    _id?: Types.ObjectId;
    kind: string; // "scheduled" | "started" | "paused" | "resumed" | custom
    label?: string; // Human-readable description
    utc: Date; // Canonical timestamp (required)
    tz?: string; // IANA timezone: "America/Chicago"
    meta?: Record<string, unknown>; // Flexible metadata
}

export interface TaskDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    scope?: string;
    scopeId?: Types.ObjectId;
    parentTaskId?: Types.ObjectId; // ref Task (subtask)
    seqId: number;

    // Keep this a free string. Validation/allowed values come from your industry config.
    kind?: string; // e.g. "shoot", "edit", "inspection", "consult", ...
    subkind?: string; // e.g. "ceremony", "rough_cut", "client_meeting", ...

    title: string;
    assets?: string;
    deliverables?: string;
    description?: string;

    status: TaskStatus;
    priority: TaskPriority;
    labels?: string[]; // free tags: ["drone","church","rush"]

    // Root-level dates (frequently-queried)
    startAt?: Date;
    dueAt?: Date;
    completedAt?: Date;

    // Flexible milestone tracking
    dates?: DateEntry[];

    // Optional event block for time/place/contacts (used by weddings, field ops, etc.)
    event?: {
        timezone?: string;
        startAt?: Date;
        endAt?: Date;
        location?: {
            name?: string;
            address?: string;
            geo?: { lat: number; lng: number };
            room?: string;
        };
        contacts?: Array<{
            name?: string;
            role?: string;
            phone?: string;
            email?: string;
        }>;
    };

    // Checklist
    checklist?: Array<{
        _id?: Types.ObjectId;
        label: string;
        done: boolean;
        doneBy?: Types.ObjectId; // UserTenant
        doneAt?: Date;
    }>;

    // Files
    attachments?: Array<{
        name: string;
        url: string; // Supabase or external
        size?: number;
        kind?: string; // "proxy","raw","doc","ref"
    }>;

    // link to industry-specific doc (optional)
    dataModel?: string; // e.g., "WeddingBooking"
    dataId?: Types.ObjectId;

    // Industry-specific payload (validated in service layer by your config/Zod)
    meta?: Record<string, unknown>;

    // Audit
    createdBy?: Types.ObjectId; // UserTenant
    createdByDisplay?: { name?: string; email?: string };
    visibility: string;
    createdAt: Date;
    updatedAt: Date;
}

const TaskSchema = new Schema<TaskDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        scope: { type: String, required: false }, // Dynamic collection name (e.g., "projects", "weddings")
        scopeId: {
            type: Schema.Types.ObjectId,
            required: false,
            index: true,
            refPath: "scope", // Dynamic reference based on scope field
        },
        seqId: { type: Number, index: true, required: true },
        parentTaskId: { type: Schema.Types.ObjectId, ref: "Task" },
        kind: { type: String, trim: true },
        subkind: { type: String, trim: true },
        title: { type: String, required: true, trim: true },
        deliverables: { type: String, trim: true },
        description: { type: String, trim: true },
        status: {
            type: String,
            enum: [
                "todo",
                "ready",
                "in_progress",
                "qa",
                "review",
                "done",
                "canceled",
                "need",
            ],
            default: "todo",
        },
        priority: {
            type: String,
            enum: ["low", "normal", "high", "urgent"],
            default: "normal",
        },
        labels: [{ type: String, trim: true }],

        startAt: { type: Date },
        dueAt: { type: Date },
        completedAt: { type: Date },

        dates: [
            {
                kind: { type: String, required: true },
                label: String,
                utc: { type: Date, required: true },
                tz: String,
                meta: { type: Schema.Types.Mixed },
            },
        ],
        checklist: [
            {
                label: { type: String, required: true, trim: true },
                done: { type: Boolean, default: false },
                doneBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
                doneAt: Date,
            },
        ],
        attachments: [
            { name: String, url: String, size: Number, kind: String },
        ],
        visibility: {
            type: String,
            required: true,
            default: "private",
        },
        meta: { type: Schema.Types.Mixed },
        createdBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
        createdByDisplay: { name: String, email: String },

        dataModel: { type: String },
        dataId: { type: Schema.Types.ObjectId, refPath: "dataModel" },
    },
    { timestamps: true },
);

// Indexes for speed
TaskSchema.index({ tenantId: 1, scopeId: 1 }); // Filter by parent scope
TaskSchema.index({ tenantId: 1, scopeId: 1, status: 1 }); // Filter by parent and status
TaskSchema.index({ tenantId: 1, "event.startAt": 1 });
TaskSchema.index({ tenantId: 1, parentTaskId: 1 });
TaskSchema.index({ tenantId: 1, seqId: 1 });
TaskSchema.index({ tenantId: 1, visibility: 1 }); // For visibility-based access control
TaskSchema.index({ tenantId: 1, kind: 1, subkind: 1 }); // Filter by kind and subkind
TaskSchema.index({ tenantId: 1, dueAt: 1 });
TaskSchema.index({ tenantId: 1, startAt: 1 });
TaskSchema.index({ tenantId: 1, completedAt: 1, status: 1 });
TaskSchema.index({ tenantId: 1, "meta.shootSessionId": 1 }, { sparse: true }); // Linked filming task lookup — sparse: only indexes docs with this field
TaskSchema.index({ tenantId: 1, "meta.deliverableId": 1 }, { sparse: true }); // Linked edit task lookup — sparse: only indexes docs with this field

// Pre-save hook to generate seqId for new documents
TaskSchema.pre("validate", async function () {
    try {
        // Only generate seqId for new documents
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId,
                category: "tasks",
                counterModel: basicModels.counters,
            });
        }
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        throw new Error(`Failed to generate seqId for task: ${errorMessage}`);
    }
});

const Task: Model<TaskDoc> =
    models.Task || model<TaskDoc>("Task", TaskSchema);

export default Task;
