import { Schema, model, models, Types, type Model } from "mongoose";
import Counter from "./Counter.model";
import { getNextSeqId } from "@moix197/db";

export interface UserPreferencesDoc {
    _id: Types.ObjectId;
    preferences: Record<string, unknown>;
    userTenantId: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;
    createdAt: Date;
    updatedAt: Date;
}

const UserPreferencesSchema = new Schema<UserPreferencesDoc>(
    {
        preferences: { type: Schema.Types.Mixed, default: {} },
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
    },
    { timestamps: true }
);

// Compound unique index: one preferences document per user per tenant
UserPreferencesSchema.index({ userTenantId: 1, tenantId: 1 }, { unique: true });

// Standard tenantId + seqId index
UserPreferencesSchema.index({ tenantId: 1, seqId: 1 });

// Auto-generate seqId
UserPreferencesSchema.pre("validate", async function () {
    if (this.isNew && !this.seqId) {
        this.seqId = await getNextSeqId({
            tenantId: this.tenantId,
            category: "userPreferences",
            counterModel: Counter,
        });
    }
});

const UserPreferences: Model<UserPreferencesDoc> =
    models.UserPreferences ||
    model<UserPreferencesDoc>("UserPreferences", UserPreferencesSchema);
export default UserPreferences;
