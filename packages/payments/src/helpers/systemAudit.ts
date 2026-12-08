/**
 * Audit records written by the billing system itself (webhooks, lifecycle
 * jobs) rather than by an operator. Same `auditLogs` collection and shape as
 * the operator actions; the actor is the SYSTEM tenant (`actorUserId =
 * SYSTEM_TENANT_ID`, `actorRole: "system"`), so they list in the operator
 * audit log and never pass `isAuditedManualTransaction` (different action).
 *
 * @package @moix197/payments
 */
import { buildAuditLogEntry } from "@moix197/db/server";
import type { AddItemToDb, ModelRegistry } from "../documents";

export const SYSTEM_AUDIT_ACTOR_ROLE = "system";

export interface SystemAuditInput {
    systemTenantId: string;
    action: string;
    targetModel: string;
    targetId: string;
    targetTenantId: string;
    reason: string;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
}

/** Inserts one SYSTEM-actor audit record. */
export async function writeSystemAuditLog(
    input: SystemAuditInput,
    deps: { addItemToDb: AddItemToDb; models: ModelRegistry }
): Promise<void> {
    const { systemTenantId, before = {}, after = {}, ...rest } = input;
    await deps.addItemToDb({
        category: "auditLogs",
        data: { ...buildAuditLogEntry({ ...rest, systemTenantId, actorUserId: systemTenantId, actorRole: SYSTEM_AUDIT_ACTOR_ROLE, before, after }) },
        models: deps.models,
    });
}
