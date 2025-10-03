import { Schema, model, models, Types } from "mongoose";
import { basicModels } from "./models";
import { getNextSeqId } from "@moix197/db";

export type TaskStatus =
    | "todo"
    | "in_progress"
    | "blocked"
    | "review"
    | "done"
    | "canceled";
export type TaskPriority = "low" | "normal" | "high" | "urgent";

export interface TaskDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    projectId: Types.ObjectId; // ref Project
    parentTaskId?: Types.ObjectId; // ref Task (subtask)
    seqId: number;

    // Keep this a free string. Validation/allowed values come from your industry config.
    kind?: string; // e.g. "shoot", "edit", "inspection", "consult", ...

    title: string;
    description?: string;

    status: TaskStatus;
    priority: TaskPriority;
    labels?: string[]; // free tags: ["drone","church","rush"]

    estimateMin?: number;
    actualMin?: number;

    // Generic scheduling
    startAt?: Date;
    dueAt?: Date;
    completedAt?: Date;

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

    // Assignees (multi-user, multi-role)
    assignees?: Array<{
        subjectId: Types.ObjectId; // UserTenant or Team
        subjectModel: "UserTenant" | "Team";
        display?: { name?: string; email?: string };
    }>;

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

    // Industry-specific payload (validated in service layer by your config/Zod)
    custom?: Record<string, any>;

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
        projectId: {
            type: Schema.Types.ObjectId,
            ref: "Project",
            required: true,
            index: true,
        },
        seqId: { type: Number, index: true, unique: true, required: true },
        parentTaskId: { type: Schema.Types.ObjectId, ref: "Task" },
        kind: { type: String, trim: true, index: true },
        title: { type: String, required: true, trim: true },
        description: { type: String, trim: true },
        status: {
            type: String,
            enum: [
                "todo",
                "in_progress",
                "blocked",
                "review",
                "done",
                "canceled",
            ],
            default: "todo",
            index: true,
        },
        priority: {
            type: String,
            enum: ["low", "normal", "high", "urgent"],
            default: "normal",
        },
        labels: [{ type: String, trim: true }],

        estimateMin: Number,
        actualMin: Number,
        startAt: Date,
        dueAt: Date,
        completedAt: Date,
        event: {
            timezone: String,
            startAt: Date,
            endAt: Date,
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
                },
            ],
        },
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
        custom: { type: Schema.Types.Mixed },
        createdBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
        createdByDisplay: { name: String, email: String },
    },
    { timestamps: true }
);

// Indexes for speed
TaskSchema.index({ tenantId: 1, projectId: 1, status: 1 });
TaskSchema.index({ tenantId: 1, "event.startAt": 1 });
TaskSchema.index({ tenantId: 1, "assignees.subjectId": 1 });
TaskSchema.index({ tenantId: 1, parentTaskId: 1 });
TaskSchema.index({ tenantId: 1, seqId: 1 });
TaskSchema.index({ tenantId: 1, visibility: 1 }); // For visibility-based access control

// Pre-save hook to generate seqId for new documents
TaskSchema.pre("validate", async function (next) {
    try {
        // Only generate seqId for new documents
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId as any,
                category: "tasks",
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

const Task = models.Task || model<TaskDoc>("Task", TaskSchema);

export default Task;
