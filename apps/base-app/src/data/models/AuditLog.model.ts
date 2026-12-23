// models/AuditLog.model.ts
// Append-only audit trail of privileged operator actions (e.g. billing
// corrections). SYSTEM-tenant infra rows: tenantId = SYSTEM_TENANT_ID, the
// affected tenant is targetTenantId. Written with `auditLogInsertOperation` /
// `writeAuditLog` (@moix197/db/server) in the same transaction as the change.
// No category config exists, so the generic CRUD routes can't touch it.
import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";
import { auditLogRetentionSeconds } from "@moix197/db";

const AuditLogSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, ref: "Tenant", required: true },
        actorUserId: { type: Types.ObjectId, ref: "User", required: true },
        actorUserTenantId: { type: Types.ObjectId, ref: "UserTenant", default: null },
        actorRole: { type: String, required: true },
        action: { type: String, required: true },
        targetModel: { type: String, required: true },
        targetId: { type: Types.ObjectId, required: true },
        targetTenantId: { type: Types.ObjectId, ref: "Tenant", required: true },
        reason: { type: String, required: true, maxlength: 1000 },
        // Only the fields the action changed
        before: { type: Schema.Types.Mixed, default: {} },
        after: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
);

// Newest-first listing for the system tenant, optionally by action
AuditLogSchema.index({ tenantId: 1, createdAt: -1 });
AuditLogSchema.index({ tenantId: 1, action: 1, createdAt: -1 });
// History of one target (manual payment verification looks up by targetId)
AuditLogSchema.index({ tenantId: 1, targetId: 1 });
// History of one affected tenant
AuditLogSchema.index({ targetTenantId: 1, createdAt: -1 });
// Retention: TTL from AUDIT_LOG_RETENTION_DAYS (default 2555 ≈ 7 years;
// invalid values fall back to the default with a warning). Changing it on an
// existing deployment needs the index updated (README: "Audit log retention").
AuditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: auditLogRetentionSeconds() });

// Append-only: audit rows are never edited in place
async function rejectAuditLogUpdate() {
    throw new Error("Audit log entries are append-only.");
}
AuditLogSchema.pre(
    ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace"],
    rejectAuditLogUpdate
);

const AuditLog: Model<InferSchemaType<typeof AuditLogSchema>> =
    models.AuditLog || model("AuditLog", AuditLogSchema);

export default AuditLog;
