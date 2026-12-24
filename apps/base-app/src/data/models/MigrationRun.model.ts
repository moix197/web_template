// models/MigrationRun.model.ts
// System-level bookkeeping for the claimed-once database migration runner
// (`runPendingMigrations` in @moix197/db). tenantId is always the system tenant.
// No TTL: rows are permanent history; an expired row would re-run its migration.
import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";
import { MigrationRunStatusValues } from "@moix197/helpers/src/types/statusTypes";

const MigrationRunSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, required: true },
        migrationId: { type: String, required: true }, // `YYYY-MM-DD-slug`
        status: { type: String, enum: MigrationRunStatusValues, required: true },
        leaseUntil: { type: Date, required: true },
        completedAt: { type: Date },
        error: { type: String },
    },
    { timestamps: true }
);

// One row per {tenantId, migrationId}; the unique index makes concurrent claims safe
MigrationRunSchema.index({ tenantId: 1, migrationId: 1 }, { unique: true });

const MigrationRun: Model<InferSchemaType<typeof MigrationRunSchema>> =
    models.MigrationRun || model("MigrationRun", MigrationRunSchema);

export default MigrationRun;
