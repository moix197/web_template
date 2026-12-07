/**
 * Append-only audit trail for privileged operator actions.
 *
 * Audit records are SYSTEM-tenant infra rows (`tenantId = SYSTEM_TENANT_ID`,
 * category `auditLogs`). Write them in the SAME transaction as the change they
 * describe: add `auditLogInsertOperation(...)` to the `operations` passed to
 * `addItemsWithTransaction`. `writeAuditLog` is for callers whose change is
 * already committed on its own (or that pass their own `session`).
 */
import { insertDocument } from "./crud";

export const AUDIT_LOG_CATEGORY = "auditLogs";
export const AUDIT_REASON_MAX_LENGTH = 1000;

export interface AuditLogInput {
    /** Optional pre-generated id, so other rows in the transaction can link to it. */
    _id?: string;
    systemTenantId: string;
    actorUserId: string;
    actorUserTenantId?: string;
    actorRole: string;
    /** Dotted action key, e.g. "billing.invoice.void". */
    action: string;
    targetModel: string;
    targetId: string;
    targetTenantId: string;
    reason: unknown;
    /** Only the fields the action changed, before and after. */
    before: Record<string, unknown>;
    after: Record<string, unknown>;
}

export interface AuditLogEntry extends Omit<AuditLogInput, "systemTenantId" | "reason"> {
    tenantId: string;
    reason: string;
}

/** Trimmed reason; throws when missing, blank or too long. */
export function normalizeAuditReason(reason: unknown): string {
    const text = typeof reason === "string" ? reason.trim() : "";
    if (!text) throw new Error("A reason is required for this action.");
    if (text.length > AUDIT_REASON_MAX_LENGTH) {
        throw new Error(`The reason must be at most ${AUDIT_REASON_MAX_LENGTH} characters.`);
    }
    return text;
}

/** The audit document to insert (pure; validates the reason). */
export function buildAuditLogEntry(input: AuditLogInput): AuditLogEntry {
    const { systemTenantId, reason, _id, ...rest } = input;
    if (!systemTenantId) throw new Error("Audit log requires the system tenant id.");
    return {
        ...(_id ? { _id } : {}),
        ...rest,
        tenantId: systemTenantId,
        reason: normalizeAuditReason(reason),
    };
}

/** An `addItemsWithTransaction` insert operation for one audit record. */
export function auditLogInsertOperation(input: AuditLogInput) {
    return {
        type: "insert" as const,
        category: AUDIT_LOG_CATEGORY,
        data: buildAuditLogEntry(input),
    };
}

/** Inserts one audit record on its own (optionally inside `session`). */
export async function writeAuditLog({
    entry,
    models,
    session,
}: {
    entry: AuditLogInput;
    models: any;
    session?: any;
}) {
    const model = models?.[AUDIT_LOG_CATEGORY];
    if (!model) throw new Error("Server misconfiguration: missing auditLogs model.");
    return insertDocument(model, buildAuditLogEntry(entry), undefined, session);
}
