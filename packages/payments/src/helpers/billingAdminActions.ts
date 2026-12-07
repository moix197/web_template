/**
 * Audited operator billing actions for PLATFORM billing (SYSTEM tenant).
 *
 * Platform subscriptions, invoices and transactions are not editable through
 * the generic CRUD routes, so operators correct billing problems here. Every
 * action:
 *  - requires the top-ranked SYSTEM role (`assertBillingOperator`) and a
 *    non-empty `reason`;
 *  - takes the target's expected current status and applies as a
 *    compare-and-set, so a double submit is a no-op (`applied: false`);
 *  - writes the change and its `auditLogs` record(s) in one transaction.
 *
 * Targets are always looked up pinned to the SYSTEM tenant server-side; the
 * client only supplies target ids.
 *
 * @package @moix197/payments
 */

import {
    SubscriptionStatusValues,
    idToString,
    type SubscriptionStatus,
} from "@moix197/helpers";
import {
    BILLING_AUDIT_ACTIONS,
    MANUAL_PAYMENT_PROVIDER,
    manualTransactionRef,
} from "./billingAuditActions";
import { evaluatePaymentSufficiency, invoiceStatusesAllowedToReach } from "./invoiceStatus";
import {
    beginAction,
    billedTenantId,
    commitAuditedChanges,
    loadOne,
    notApplied,
    nowFrom,
    requireObjectId,
    requireOneOf,
    type ActionContext,
    type AuditedChange,
    type BillingActionDeps,
    type BillingActionResult,
    type BillingOperator,
} from "./billingAdminCore";

const ENDED_SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = ["cancelled", "expired"];
const CANCELLABLE_SUBSCRIPTION_STATUSES = SubscriptionStatusValues.filter(
    (s) => !ENDED_SUBSCRIPTION_STATUSES.includes(s)
);
const REACTIVATABLE_TENANT_STATUSES = ["paused", "inactive"] as const;
const EXTERNAL_REFERENCE_MAX_LENGTH = 200;

/** Statuses (other than `to` itself) an invoice may move to `to` from. */
function invoiceSourcesFor(to: "paid" | "void") {
    return invoiceStatusesAllowedToReach(to).filter((s) => s !== to);
}

// ==================== LOOKUPS (always pinned to SYSTEM) ====================

function loadPlatformSubscription(id: string, deps: BillingActionDeps) {
    return loadOne(
        deps,
        "subscriptions",
        { _id: id, tenantId: deps.systemTenantId, parentModel: "Tenant" },
        "Platform subscription not found."
    );
}

function loadPlatformInvoice(id: string, deps: BillingActionDeps) {
    return loadOne(
        deps,
        "invoices",
        { _id: id, tenantId: deps.systemTenantId },
        "Platform invoice not found."
    );
}

// ==================== CHANGE BUILDERS ====================

function subscriptionChange(
    sub: any,
    expectedStatus: string,
    set: Record<string, unknown>,
    deps: BillingActionDeps
): AuditedChange {
    return {
        category: "subscriptions",
        targetModel: "Subscription",
        doc: sub,
        expectedStatus,
        set,
        targetTenantId: billedTenantId(sub),
        auditLogId: deps.generateId(),
    };
}

function invoiceChange(
    invoice: any,
    expectedStatus: string,
    set: Record<string, unknown>,
    deps: BillingActionDeps
): AuditedChange {
    return {
        category: "invoices",
        targetModel: "Invoice",
        doc: invoice,
        expectedStatus,
        set,
        targetTenantId: billedTenantId(invoice),
        auditLogId: deps.generateId(),
    };
}

async function commitSingle(
    deps: BillingActionDeps,
    ctx: ActionContext,
    change: AuditedChange
): Promise<BillingActionResult> {
    const auditLogIds = await commitAuditedChanges(deps, ctx, [change]);
    return {
        applied: true,
        action: ctx.action,
        targetId: idToString(change.doc._id)!,
        status: String(change.set.status),
        auditLogIds,
    };
}

// ==================== 1. COMP / EXTEND A SUBSCRIPTION ====================

function parseFuturePeriodEnd(value: unknown, now: Date): Date {
    const date = typeof value === "string" || value instanceof Date ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime()) || date <= now) {
        throw new Error("periodEnd must be a valid future date.");
    }
    return date;
}

function compFields(sub: any, periodEnd: Date, ctx: ActionContext, auditLogId: string, now: Date) {
    const meta: Record<string, unknown> = {
        compedBy: {
            userId: ctx.operator.userId,
            userTenantId: ctx.operator.userTenantId,
            auditLogId,
            at: now,
            until: periodEnd,
        },
    };
    // A trial ends through expireTrials: move its end to the comp end.
    if (sub.meta?.trial?.isTrial) meta.trial = { endDate: periodEnd, expiredAt: null };
    return {
        status: "active",
        ...(sub.status === "active" ? {} : { currentPeriodStart: now }),
        currentPeriodEnd: periodEnd,
        meta,
    };
}

/** Activates (or extends) a platform subscription without payment. */
export async function compPlatformSubscription(
    body: any,
    operator: BillingOperator,
    deps: BillingActionDeps
): Promise<BillingActionResult> {
    const ctx = beginAction(operator, body, BILLING_AUDIT_ACTIONS.compSubscription, deps);
    const id = requireObjectId(body?.subscriptionId, "subscriptionId");
    const expectedStatus = requireOneOf(body?.expectedStatus, SubscriptionStatusValues, "expectedStatus");
    const now = nowFrom(deps);
    const periodEnd = parseFuturePeriodEnd(body?.periodEnd, now);

    const sub = await loadPlatformSubscription(id, deps);
    if (sub.status !== expectedStatus) return notApplied(ctx.action, sub);

    const change = subscriptionChange(sub, expectedStatus, {}, deps);
    change.set = compFields(sub, periodEnd, ctx, change.auditLogId, now);
    return commitSingle(deps, ctx, change);
}

// ==================== 2. MARK AN INVOICE PAID (OFFLINE) ====================

function parseManualPayment(body: any) {
    const amount = Number(body?.amount);
    if (typeof body?.amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
        throw new Error("amount must be a positive number.");
    }
    const currency = typeof body?.currency === "string" ? body.currency.trim().toUpperCase() : "";
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error("currency must be a 3-letter ISO code.");
    const externalReference =
        typeof body?.externalReference === "string" ? body.externalReference.trim() : "";
    if (!externalReference || externalReference.length > EXTERNAL_REFERENCE_MAX_LENGTH) {
        throw new Error(`externalReference is required (max ${EXTERNAL_REFERENCE_MAX_LENGTH} characters).`);
    }
    return { amount, currency, externalReference };
}

function assertCoversInvoice(invoice: any, amount: number, currency: string): void {
    const check = evaluatePaymentSufficiency({
        paidAmount: amount,
        paidCurrency: currency,
        amountDue: invoice.amountDue,
        dueCurrency: invoice.currency,
    });
    if (!check.sufficient) {
        throw new Error(`The payment does not cover the invoice (${check.reason}).`);
    }
}

function manualTransactionDoc(invoice: any, payment: ReturnType<typeof parseManualPayment>, ids: { tx: string; audit: string }, ctx: ActionContext, deps: BillingActionDeps) {
    return {
        _id: ids.tx,
        tenantId: deps.systemTenantId,
        status: "paid",
        transactionId: manualTransactionRef(ids.audit),
        amount: payment.amount,
        currency: payment.currency,
        invoiceId: idToString(invoice._id),
        provider: MANUAL_PAYMENT_PROVIDER,
        payerCustomerId: idToString(invoice.payerCustomerId),
        payerEmail: invoice.billToEmail,
        meta: {
            manual: true,
            auditLogId: ids.audit,
            externalReference: payment.externalReference,
            recordedBy: ctx.operator.userId,
        },
    };
}

/**
 * Records an offline (bank transfer, cash...) payment of a platform invoice:
 * a `provider: "manual"` transaction bound to the audit record, and the
 * invoice moved to `paid`. `hasVerifiedPlatformPayment` accepts it only
 * through that audit record.
 */
export async function markPlatformInvoicePaid(
    body: any,
    operator: BillingOperator,
    deps: BillingActionDeps
): Promise<BillingActionResult> {
    const ctx = beginAction(operator, body, BILLING_AUDIT_ACTIONS.markInvoicePaid, deps);
    const id = requireObjectId(body?.invoiceId, "invoiceId");
    const expectedStatus = requireOneOf(body?.expectedStatus, invoiceSourcesFor("paid"), "expectedStatus");
    const payment = parseManualPayment(body);

    const invoice = await loadPlatformInvoice(id, deps);
    if (invoice.status !== expectedStatus) return notApplied(ctx.action, invoice);
    if (!invoice.payerCustomerId) throw new Error("This invoice has no payer.");
    assertCoversInvoice(invoice, payment.amount, payment.currency);

    const txId = deps.generateId();
    const transactions = [...(invoice.transactions ?? []).map((t: unknown) => idToString(t)), txId];
    const change = invoiceChange(invoice, expectedStatus, { status: "paid", transactions }, deps);
    change.auditBefore = { status: invoice.status };
    change.auditAfter = { status: "paid", transactionId: txId, ...payment };
    const txDoc = manualTransactionDoc(invoice, payment, { tx: txId, audit: change.auditLogId }, ctx, deps);

    const auditLogIds = await commitAuditedChanges(deps, ctx, [change], [
        { type: "insert", category: "transactions", data: txDoc },
    ]);
    return { applied: true, action: ctx.action, targetId: id, status: "paid", auditLogIds };
}

// ==================== 3. VOID AN INVOICE / CANCEL A SUBSCRIPTION ====================

/** Voids an unpaid/pending/failed platform invoice. */
export async function voidPlatformInvoice(
    body: any,
    operator: BillingOperator,
    deps: BillingActionDeps
): Promise<BillingActionResult> {
    const ctx = beginAction(operator, body, BILLING_AUDIT_ACTIONS.voidInvoice, deps);
    const id = requireObjectId(body?.invoiceId, "invoiceId");
    const expectedStatus = requireOneOf(body?.expectedStatus, invoiceSourcesFor("void"), "expectedStatus");

    const invoice = await loadPlatformInvoice(id, deps);
    if (invoice.status !== expectedStatus) return notApplied(ctx.action, invoice);
    return commitSingle(deps, ctx, invoiceChange(invoice, expectedStatus, { status: "void" }, deps));
}

/**
 * Cancels a platform subscription now (bookkeeping: the provider-side
 * subscription, if any, is not called).
 */
export async function cancelPlatformSubscription(
    body: any,
    operator: BillingOperator,
    deps: BillingActionDeps
): Promise<BillingActionResult> {
    const ctx = beginAction(operator, body, BILLING_AUDIT_ACTIONS.cancelSubscription, deps);
    const id = requireObjectId(body?.subscriptionId, "subscriptionId");
    const expectedStatus = requireOneOf(body?.expectedStatus, CANCELLABLE_SUBSCRIPTION_STATUSES, "expectedStatus");

    const sub = await loadPlatformSubscription(id, deps);
    if (sub.status !== expectedStatus) return notApplied(ctx.action, sub);
    const set = { status: "cancelled", cancelAt: nowFrom(deps) };
    return commitSingle(deps, ctx, subscriptionChange(sub, expectedStatus, set, deps));
}

// ==================== 4. RE-ACTIVATE A TENANT ====================

/** Moves a paused (billing freeze) or inactive tenant back to `active`. */
export async function reactivateTenant(
    body: any,
    operator: BillingOperator,
    deps: BillingActionDeps
): Promise<BillingActionResult> {
    const ctx = beginAction(operator, body, BILLING_AUDIT_ACTIONS.reactivateTenant, deps);
    const id = requireObjectId(body?.tenantId, "tenantId");
    const expectedStatus = requireOneOf(body?.expectedStatus, REACTIVATABLE_TENANT_STATUSES, "expectedStatus");

    const tenant = await loadOne(deps, "tenants", { _id: id }, "Tenant not found.");
    if (tenant.status !== expectedStatus) return notApplied(ctx.action, tenant);
    return commitSingle(deps, ctx, {
        category: "tenants",
        targetModel: "Tenant",
        doc: tenant,
        expectedStatus,
        set: { status: "active" },
        targetTenantId: id,
        auditLogId: deps.generateId(),
    });
}

// ==================== 5. REFUND AN INVOICE (BOOKKEEPING) ====================

function invoiceSubscriptionId(invoice: any): string | undefined {
    if (invoice.subscriptionId) return idToString(invoice.subscriptionId);
    return invoice.parentModel === "Subscription" ? idToString(invoice.parent_id) : undefined;
}

async function endSubscriptionChange(invoice: any, body: any, deps: BillingActionDeps) {
    const expected = requireOneOf(
        body?.expectedSubscriptionStatus,
        CANCELLABLE_SUBSCRIPTION_STATUSES,
        "expectedSubscriptionStatus"
    );
    const subId = invoiceSubscriptionId(invoice);
    if (!subId) throw new Error("This invoice is not linked to a subscription.");
    const sub = await loadPlatformSubscription(subId, deps);
    if (sub.status !== expected) {
        throw new Error("The subscription status changed; reload and try again.");
    }
    return subscriptionChange(sub, expected, { status: "cancelled", cancelAt: nowFrom(deps) }, deps);
}

/**
 * Marks a paid platform invoice refunded (no provider call) and, with
 * `endSubscription: true`, cancels its subscription in the same transaction.
 */
export async function refundPlatformInvoice(
    body: any,
    operator: BillingOperator,
    deps: BillingActionDeps
): Promise<BillingActionResult> {
    const ctx = beginAction(operator, body, BILLING_AUDIT_ACTIONS.refundInvoice, deps);
    const id = requireObjectId(body?.invoiceId, "invoiceId");
    const expectedStatus = requireOneOf(body?.expectedStatus, ["paid"] as const, "expectedStatus");
    if (body?.endSubscription !== undefined && typeof body.endSubscription !== "boolean") {
        throw new Error("endSubscription must be a boolean.");
    }

    const invoice = await loadPlatformInvoice(id, deps);
    if (invoice.status !== expectedStatus) return notApplied(ctx.action, invoice);
    const changes = [invoiceChange(invoice, expectedStatus, { status: "refunded" }, deps)];
    if (body.endSubscription) changes.push(await endSubscriptionChange(invoice, body, deps));

    const auditLogIds = await commitAuditedChanges(deps, ctx, changes);
    return { applied: true, action: ctx.action, targetId: id, status: "refunded", auditLogIds };
}

// ==================== DISPATCH ====================

export const BILLING_ADMIN_ACTIONS = {
    "comp-subscription": compPlatformSubscription,
    "cancel-subscription": cancelPlatformSubscription,
    "mark-invoice-paid": markPlatformInvoicePaid,
    "void-invoice": voidPlatformInvoice,
    "refund-invoice": refundPlatformInvoice,
    "reactivate-tenant": reactivateTenant,
} as const;

export type BillingAdminActionName = keyof typeof BILLING_ADMIN_ACTIONS;

export function isBillingAdminActionName(value: unknown): value is BillingAdminActionName {
    return typeof value === "string" && Object.prototype.hasOwnProperty.call(BILLING_ADMIN_ACTIONS, value);
}

/** Runs the named action; throws on an unknown name. */
export async function runBillingAdminAction(
    name: unknown,
    body: any,
    operator: BillingOperator,
    deps: BillingActionDeps
): Promise<BillingActionResult> {
    if (!isBillingAdminActionName(name)) throw new Error("Unknown billing action.");
    return BILLING_ADMIN_ACTIONS[name](body, operator, deps);
}
