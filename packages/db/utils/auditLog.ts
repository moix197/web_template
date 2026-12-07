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
import type { ClientSession, InsertModel, Models } from "./types";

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
    models: Models<InsertModel>;
    session?: ClientSession | null;
}) {
    const model: InsertModel | undefined = models?.[AUDIT_LOG_CATEGORY];
    if (!model) throw new Error("Server misconfiguration: missing auditLogs model.");
    return insertDocument(model, buildAuditLogEntry(entry), undefined, session);
}

// ==================== LISTING ====================

export const AUDIT_LIST_DEFAULT_LIMIT = 25;
export const AUDIT_LIST_MAX_LIMIT = 100;
/** Deep offsets scan the whole index; page by date (`to`) instead. */
export const AUDIT_LIST_MAX_OFFSET = 10_000;

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const ACTION_KEY = /^[a-z][a-z0-9_.]{0,63}$/;

function parseIntParam(raw: string | null, fallback: number, min: number, field: string): number {
    if (raw === null || raw === "") return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min) throw new Error(`${field} must be an integer >= ${min}.`);
    return value;
}

function optionalMatch(params: URLSearchParams, key: string, pattern: RegExp): string | undefined {
    const value = params.get(key);
    if (value === null || value === "") return undefined;
    if (!pattern.test(value)) throw new Error(`${key} is invalid.`);
    return value;
}

function optionalDate(params: URLSearchParams, key: string): Date | undefined {
    const value = params.get(key);
    if (!value) return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error(`${key} must be a valid date.`);
    return date;
}

/**
 * Validated query for listing SYSTEM audit records, newest first. Always
 * pinned to `systemTenantId`; optional exact filters: targetTenantId,
 * targetId, action, from/to (createdAt). `_limit` is capped at
 * AUDIT_LIST_MAX_LIMIT, `_offset` at AUDIT_LIST_MAX_OFFSET.
 */
export function parseAuditLogListQuery(params: URLSearchParams, systemTenantId: string) {
    if (!OBJECT_ID.test(systemTenantId ?? "")) throw new Error("Server misconfiguration: SYSTEM_TENANT_ID.");
    const filter: Record<string, unknown> = { tenantId: systemTenantId };
    const targetTenantId = optionalMatch(params, "targetTenantId", OBJECT_ID);
    const targetId = optionalMatch(params, "targetId", OBJECT_ID);
    const action = optionalMatch(params, "action", ACTION_KEY);
    if (targetTenantId) filter.targetTenantId = targetTenantId;
    if (targetId) filter.targetId = targetId;
    if (action) filter.action = action;

    const from = optionalDate(params, "from");
    const to = optionalDate(params, "to");
    if (from || to) filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };

    const limit = Math.min(parseIntParam(params.get("_limit"), AUDIT_LIST_DEFAULT_LIMIT, 1, "_limit"), AUDIT_LIST_MAX_LIMIT);
    const skip = parseIntParam(params.get("_offset"), 0, 0, "_offset");
    if (skip > AUDIT_LIST_MAX_OFFSET) {
        throw new Error(`_offset must be at most ${AUDIT_LIST_MAX_OFFSET}; narrow the range with "to".`);
    }
    return { filter, limit, skip };
}
