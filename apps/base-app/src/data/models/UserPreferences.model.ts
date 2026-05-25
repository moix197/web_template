import { Schema, model, models, Types } from "mongoose";
import Counter from "./Counter.model";
import { getNextSeqId } from "@moix197/db";

export interface UserPreferencesDoc {
    _id: Types.ObjectId;
    preferences: Record<string, any>;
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

// Compound query index for tenant-scoped lookups
UserPreferencesSchema.index({ tenantId: 1, userTenantId: 1 });

// Standard tenantId + seqId index
UserPreferencesSchema.index({ tenantId: 1, seqId: 1 });

// Auto-generate seqId
UserPreferencesSchema.pre("validate", async function (next) {
    if (this.isNew && !this.seqId) {
        this.seqId = await getNextSeqId({
            tenantId: this.tenantId as any,
            category: "userPreferences",
            counterModel: Counter,
        });
    }
    next();
});

const UserPreferences =
    models.UserPreferences ||
    model<UserPreferencesDoc>("UserPreferences", UserPreferencesSchema);
export default UserPreferences;
