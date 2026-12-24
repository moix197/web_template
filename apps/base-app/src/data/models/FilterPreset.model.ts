import { Schema, model, models, Types, type Model } from "mongoose";
import Counter from "./Counter.model";
import { getNextSeqId } from "@moix197/db";

export interface FilterPresetDoc {
    _id: Types.ObjectId;
    name: string;
    category: string;
    filters: Record<string, unknown>;
    sortField?: string;
    sortOrder?: "asc" | "desc";
    isDefault: boolean;
    userTenantId: Types.ObjectId; // userTenant._id
    tenantId: Types.ObjectId;
    seqId: number;

    // Future team presets support
    isShared?: boolean;
    visibility?: "private" | "team" | "public";
    sharedWith?: Types.ObjectId[];

    createdAt: Date;
    updatedAt: Date;
}

const FilterPresetSchema = new Schema<FilterPresetDoc>(
    {
        name: { type: String, required: true },
        category: { type: String, required: true, index: true },
        filters: { type: Schema.Types.Mixed, required: true },
        sortField: { type: String },
        sortOrder: { type: String, enum: ["asc", "desc"] },
        isDefault: { type: Boolean, default: false },
        userTenantId: {
            type: Schema.Types.ObjectId,
            required: true,
            ref: "UserTenant",
        },
        tenantId: {
            type: Schema.Types.ObjectId,
            required: true,
            ref: "Tenant",
        },
        seqId: { type: Number, required: true },

        // Future team presets
        isShared: { type: Boolean, default: false },
        visibility: {
            type: String,
            enum: ["private", "team", "public"],
            default: "private",
        },
        sharedWith: [{ type: Schema.Types.ObjectId, ref: "UserTenant" }],
    },
    { timestamps: true }
);

// Indexes
FilterPresetSchema.index({ userTenantId: 1, tenantId: 1, category: 1 });
FilterPresetSchema.index({ category: 1, tenantId: 1 });
FilterPresetSchema.index(
    { userTenantId: 1, tenantId: 1, category: 1, isDefault: 1 },
    {
        unique: true,
        partialFilterExpression: { isDefault: true },
    }
);
FilterPresetSchema.index({ tenantId: 1, seqId: 1 });

// Auto-generate seqId
FilterPresetSchema.pre("validate", async function () {
    if (this.isNew && !this.seqId) {
        this.seqId = await getNextSeqId({
            tenantId: this.tenantId,
            category: "filterPresets",
            counterModel: Counter,
        });
    }
});

const FilterPreset: Model<FilterPresetDoc> =
    models.FilterPreset ||
    model<FilterPresetDoc>("FilterPreset", FilterPresetSchema);
export default FilterPreset;
