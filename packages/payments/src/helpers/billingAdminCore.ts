/**
 * Shared plumbing for the audited operator billing actions
 * (`billingAdminActions.ts`): operator authorization, input parsing, and the
 * compare-and-set commit that writes every change plus its audit record(s) in
 * ONE transaction. Pure apart from the injected db functions.
 *
 * @package @moix197/payments
 */

import { idToString, isObjectIdString } from "@moix197/helpers";
import { auditLogInsertOperation, normalizeAuditReason } from "@moix197/db/server";
import type { BillingAuditAction } from "./billingAuditActions";
import type { InitializePaymentProvider } from "./subscription";
import type { SendLifecycleEmails } from "./subscriptionLifecycle";
import {
    isRecord,
    type AddItemsWithTransaction,
    type DbId,
    type DbTransactionOperation,
    type GetDataFromDb,
    type ModelRegistry,
    type SecureBroadcast,
    type UpdateItemFromDb,
} from "../documents";

/** Request body of a billing action (parsed JSON; every field is validated before use). */
export type BillingActionBody = Record<string, unknown> | null | undefined;

/** A row a billing action changes: its id and the status the compare-and-set expects. */
export interface BillingTargetDoc {
    _id: DbId;
    status: string;
}

/**
 * Who may run operator billing actions: the top-ranked SYSTEM role. Checked on
 * both the users-level system role and the SYSTEM-tenant membership role.
 */
export const BILLING_OPERATOR_ROLES: readonly string[] = ["owner"];

export interface BillingOperator {
    userId: string;
    userTenantId: string;
    /** `users.role` (DB-verified by requireUserWithRole). */
    systemRole: string | null;
    /** Role of the caller's SYSTEM-tenant membership. */
    membershipRole: string | null;
    /** Tenant of that membership. */
    membershipTenantId: string;
}

export interface BillingActionDeps {
    getDataFromDb: GetDataFromDb;
    addItemsWithTransaction: AddItemsWithTransaction;
    /** New 24-hex ObjectId string (pre-generated so rows can link to each other). */
    generateId: () => string;
    /** Provider factory (registry), used to cancel subscriptions at the provider. */
    initializePaymentProvider: InitializePaymentProvider;
    /** Post-commit tenant status sync (`updateTenantStatusFromPlan`). */
    updateItemFromDb: UpdateItemFromDb;
    secureBroadcast: SecureBroadcast;
    models: ModelRegistry;
    systemTenantId: string;
    now?: () => Date;
    /** Lapse email when a cancellation pauses the tenant (`@moix197/mailer/server`); optional. */
    sendEmails?: SendLifecycleEmails;
}

export interface BillingActionResult {
    /** false = the target was not in the expected status: nothing was written. */
    applied: boolean;
    action: BillingAuditAction;
    targetId: string;
    /** Status after the action, or the current one when not applied. */
    status: string;
    auditLogIds: string[];
}

/** One compare-and-set row change of a billing action. */
export interface AuditedChange<TDoc extends BillingTargetDoc = BillingTargetDoc> {
    category: "subscriptions" | "invoices" | "tenants";
    targetModel: "Subscription" | "Invoice" | "Tenant";
    doc: TDoc;
    expectedStatus: string;
    set: Record<string, unknown>;
    targetTenantId: string;
    auditLogId: string;
    /**
     * Raw update operators written instead of `$set` of the flattened `set`
     * (whole-object `$set` / `$unset` of meta markers). `set` is still audited.
     */
    rawUpdate?: Record<string, unknown>;
    /** Override the audited before/after (default: the `set` fields). */
    auditBefore?: Record<string, unknown>;
    auditAfter?: Record<string, unknown>;
}

export interface ActionContext {
    operator: BillingOperator;
    reason: string;
    action: BillingAuditAction;
}

/** Throws unless `operator` holds the top system role in the SYSTEM tenant. */
export function assertBillingOperator(operator: BillingOperator | undefined, systemTenantId: string): void {
    const allowed =
        !!operator &&
        !!systemTenantId &&
        isObjectIdString(operator.userId) &&
        BILLING_OPERATOR_ROLES.includes(operator.systemRole ?? "") &&
        BILLING_OPERATOR_ROLES.includes(operator.membershipRole ?? "") &&
        idToString(operator.membershipTenantId) === systemTenantId;
    if (!allowed) throw new Error("Only a system owner can run billing actions.");
}

/** Authorizes the operator, then validates the reason (before any read). */
export function beginAction(
    operator: BillingOperator,
    body: BillingActionBody,
    action: BillingAuditAction,
    deps: BillingActionDeps
): ActionContext {
    assertBillingOperator(operator, deps.systemTenantId);
    return { operator, action, reason: normalizeAuditReason(body?.reason) };
}

export function requireObjectId(value: unknown, field: string): string {
    if (!isObjectIdString(value)) throw new Error(`${field} must be a valid id.`);
    return value;
}

export function requireOneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
    const match = allowed.find((candidate) => candidate === value);
    if (match === undefined) {
        throw new Error(`${field} must be one of: ${allowed.join(", ")}.`);
    }
    return match;
}

export function nowFrom(deps: BillingActionDeps): Date {
    return deps.now ? deps.now() : new Date();
}

/** First row matching `filter` in `category`, or throws `notFound`. */
export async function loadOne<TDoc>(
    deps: BillingActionDeps,
    category: string,
    filter: Record<string, unknown>,
    notFound: string
): Promise<TDoc> {
    const rows = await deps.getDataFromDb<TDoc>({ category, data: filter, models: deps.models, limit: 1 });
    if (!rows?.[0]) throw new Error(notFound);
    return rows[0];
}

/** Values `doc` held for the (possibly nested) fields in `shape`. */
export function pickLike(doc: unknown, shape: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(shape)) {
        const current = isRecord(doc) ? doc[key] : undefined;
        const isPlainObject = isRecord(value) && value.constructor === Object;
        out[key] = isPlainObject ? pickLike(current, value) : current ?? null;
    }
    return out;
}

/** Result for a double submit / stale form: nothing written. */
export function notApplied(action: BillingAuditAction, doc: BillingTargetDoc): BillingActionResult {
    return { applied: false, action, targetId: doc._id.toString(), status: doc.status, auditLogIds: [] };
}

function updateOperation(change: AuditedChange, systemTenantId: string) {
    // Compare-and-set on the expected status; SYSTEM rows are also pinned to the SYSTEM tenant.
    const tenantFilter = change.category === "tenants" ? {} : { tenantId: systemTenantId };
    return {
        type: "update" as const,
        category: change.category,
        filter: { ...tenantFilter, _id: idToString(change.doc._id), status: change.expectedStatus },
        update: change.set,
        ...(change.rawUpdate ? { rawUpdate: change.rawUpdate } : {}),
    };
}

function auditOperation(change: AuditedChange, ctx: ActionContext, systemTenantId: string) {
    return auditLogInsertOperation({
        _id: change.auditLogId,
        systemTenantId,
        actorUserId: ctx.operator.userId,
        actorUserTenantId: ctx.operator.userTenantId,
        actorRole: ctx.operator.membershipRole ?? "",
        action: ctx.action,
        targetModel: change.targetModel,
        targetId: change.doc._id.toString(),
        targetTenantId: change.targetTenantId,
        reason: ctx.reason,
        before: change.auditBefore ?? pickLike(change.doc, change.set),
        after: change.auditAfter ?? change.set,
    });
}

/**
 * Applies every change (compare-and-set) plus `extraInserts` and one audit
 * record per change in a single transaction. If any row is no longer in its
 * expected status the update matches nothing and the whole transaction
 * (audit included) is rolled back.
 */
export async function commitAuditedChanges(
    deps: BillingActionDeps,
    ctx: ActionContext,
    changes: AuditedChange[],
    extraInserts: Array<Extract<DbTransactionOperation, { type: "insert" }>> = []
): Promise<string[]> {
    const operations: DbTransactionOperation[] = [
        ...changes.map((change) => updateOperation(change, deps.systemTenantId)),
        ...extraInserts,
        ...changes.map((change) => auditOperation(change, ctx, deps.systemTenantId)),
    ];
    await deps.addItemsWithTransaction({ operations, models: deps.models });
    return changes.map((change) => change.auditLogId);
}

/** The tenant a platform subscription / invoice bills. */
export function billedTenantId(row: {
    payerCustomerId?: unknown;
    billingAccountCustomerId?: unknown;
    parent_id?: unknown;
}): string {
    return idToString(row.payerCustomerId ?? row.billingAccountCustomerId ?? row.parent_id) ?? "";
}
