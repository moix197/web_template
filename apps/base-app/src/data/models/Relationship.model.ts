import { Schema, model, models, Types } from "mongoose";

export interface RelationshipDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;

    from: {
        kind: string; // Collection name: "tasks", "projects", "weddings", etc.
        id: Types.ObjectId;
    };

    to: {
        kind: string;
        id: Types.ObjectId;
    };

    rel: string; // Relationship type: "parent_of", "child_of", "has_data", "created_from", etc.
    meta?: Record<string, any>; // Flexible metadata (segmentId, role, etc.)

    createdAt: Date;
    updatedAt: Date;
}

const RelationshipSchema = new Schema<RelationshipDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },

        from: {
            kind: {
                type: String,
                required: true,
                index: true,
            },
            id: {
                type: Schema.Types.ObjectId,
                required: true,
                index: true,
            },
        },

        to: {
            kind: {
                type: String,
                required: true,
                index: true,
            },
            id: {
                type: Schema.Types.ObjectId,
                required: true,
                index: true,
            },
        },

        rel: {
            type: String,
            required: true,
            index: true,
        },

        meta: {
            type: Schema.Types.Mixed,
        },
    },
    { timestamps: true }
);

// Compound indexes for fast bi-directional queries
RelationshipSchema.index({ tenantId: 1, "from.kind": 1, "from.id": 1, rel: 1 });
RelationshipSchema.index({ tenantId: 1, "to.kind": 1, "to.id": 1, rel: 1 });
RelationshipSchema.index({ tenantId: 1, rel: 1 });

// Compound index for specific relationship lookups
RelationshipSchema.index({
    tenantId: 1,
    "from.kind": 1,
    "from.id": 1,
    "to.kind": 1,
    rel: 1,
});

const Relationship =
    models.Relationship ||
    model<RelationshipDoc>("Relationship", RelationshipSchema);

export default Relationship;
