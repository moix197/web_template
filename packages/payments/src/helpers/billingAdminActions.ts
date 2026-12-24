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
import { paidRenewalFields } from "./periods";
import { cancelProviderSubscription, type CancelProviderSubscriptionResult, type ProviderCancelCode } from "./subscription";
import { storedProviderSubscription } from "./providerSubscriptionRef";
import { updateTenantStatusFromPlan, type UpdateTenantStatusDeps } from "./tenantStatus";
import {
    hasActivePaidPlatformSubscription,
    grantedTenantAccess,
    pendingTenantSyncMarker,
    resolveTenantStatusForEndedSubscription,
} from "./endedSubscriptionTenant";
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
    type BillingActionBody,
    type BillingActionResult,
    type BillingOperator,
} from "./billingAdminCore";
import { isRecord, toDate, type InvoiceDoc, type SubscriptionDoc, type TenantDoc } from "../documents";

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

/**
 * `BillingActionDeps` plus the app's industry check (`UpdateTenantStatusDeps`):
 * platform-subscription and tenant-status actions are refused for a tenant
 * whose industry has billing off. Absent: every tenant is billed.
 */
type IndustryAwareBillingDeps = BillingActionDeps & Pick<UpdateTenantStatusDeps, "isBillingEnabledForIndustry">;

// ==================== LOOKUPS (always pinned to SYSTEM) ====================

function loadPlatformSubscription(id: string, deps: BillingActionDeps) {
    return loadOne<SubscriptionDoc>(
        deps,
        "subscriptions",
        { _id: id, tenantId: deps.systemTenantId, parentModel: "Tenant" },
        "Platform subscription not found."
    );
}

function loadPlatformInvoice(id: string, deps: BillingActionDeps) {
    return loadOne<InvoiceDoc>(
        deps,
        "invoices",
        { _id: id, tenantId: deps.systemTenantId },
        "Platform invoice not found."
    );
}

function invoiceSubscriptionId(invoice: InvoiceDoc): string | undefined {
    if (invoice.subscriptionId) return idToString(invoice.subscriptionId);
    return invoice.parentModel === "Subscription" ? idToString(invoice.parent_id) : undefined;
}

// ==================== BILLING-OFF INDUSTRIES ====================

function assertIndustryBilled(industry: unknown, deps: IndustryAwareBillingDeps): void {
    if (deps.isBillingEnabledForIndustry && !deps.isBillingEnabledForIndustry(industry)) {
        throw new Error("Billing is not enabled for this workspace's industry.");
    }
}

/** Refuses (before any write) when the subscription's tenant is of a billing-off industry. */
async function assertSubscriptionTenantBilled(sub: SubscriptionDoc, deps: IndustryAwareBillingDeps): Promise<void> {
    if (!deps.isBillingEnabledForIndustry) return;
    const tenants = await deps.getDataFromDb<TenantDoc & { industry?: unknown }>({
        category: "tenants",
        data: { _id: idToString(sub.parent_id) },
        models: deps.models,
        limit: 1,
    });
    assertIndustryBilled(tenants?.[0]?.industry, deps);
}

// ==================== PROVIDER CANCELLATION ====================

/** What happened at the provider; recorded in the audit `after.providerCancel`. */
export type ProviderCancelOutcome = "cancelled" | "already_ended" | "skipped_no_provider_subscription";

async function refuseWrite(): Promise<never> {
    throw new Error("Provider cancellation must not write to the database.");
}

/**
 * Cancels the platform subscription at its provider (SYSTEM merchant account)
 * BEFORE any DB write, so a failure leaves our records untouched. A row that
 * never had a provider subscription (free, trial) = skipped; a paid row whose
 * provider id is missing = failure until `confirmProviderCancelled`; "already
 * cancelled" = success. Provider HTTP calls carry timeouts (PayPal 15 s via
 * AbortSignal, MercadoPago SDK default 10 s).
 */
async function cancelAtProvider(sub: SubscriptionDoc, deps: BillingActionDeps): Promise<ProviderCancelOutcome> {
    return providerCancelOutcome(await requestProviderCancel(sub, deps));
}

function requestProviderCancel(sub: SubscriptionDoc, deps: BillingActionDeps): Promise<CancelProviderSubscriptionResult> {
    return cancelProviderSubscription(
        {
            subscriptionId: sub._id.toString(),
            systemTenantId: deps.systemTenantId,
            reason: "Cancelled by the platform operator",
            updateCancelAt: false,
            models: deps.models,
        },
        {
            getDataFromDb: deps.getDataFromDb,
            updateItemFromDb: refuseWrite,
            initializePaymentProvider: deps.initializePaymentProvider,
        }
    );
}

/** The recorded outcome of a provider cancellation; throws when it failed. */
function providerCancelOutcome(result: CancelProviderSubscriptionResult): ProviderCancelOutcome {
    if (result.code === "no_provider_subscription") return "skipped_no_provider_subscription";
    if (result.success) return result.code === "already_ended" ? "already_ended" : "cancelled";
    if (result.code === "provider_id_missing") throw new Error(`${result.message}. Nothing was changed.`);
    throw new Error(
        `Provider cancellation failed (${result.message ?? result.code}); nothing was changed. Try again later.`
    );
}

/** Cancels at the provider first, then returns the audited cancellation change. */
async function cancellationChange(sub: SubscriptionDoc, expectedStatus: string, deps: BillingActionDeps): Promise<AuditedChange<SubscriptionDoc>> {
    const providerCancel = await cancelAtProvider(sub, deps);
    const now = nowFrom(deps);
    const set: Record<string, unknown> = { status: "cancelled", cancelAt: now };
    if (providerCancel !== "skipped_no_provider_subscription") set.paypalCancelledAt = now;
    const change = subscriptionChange(sub, expectedStatus, set, deps);
    // A row that granted access owes a tenant sync, committed with it
    // (finished by cancel-expired if the post-commit `pauseTenantIfNoActivePlan`
    // never runs). Ending a row that never granted access owes none.
    if (grantedTenantAccess(expectedStatus)) {
        change.rawUpdate = { $set: { ...set, "meta.pendingTenantSync": pendingTenantSyncMarker("cancelled", now, now) } };
    }
    change.auditAfter = { ...set, providerCancel };
    return change;
}

/**
 * After a committed cancellation: the workspace goes read-only unless the
 * tenant has another active paid plan (`resolveTenantStatusForEndedSubscription`).
 * Best-effort like `syncTenantStatus`; the pending marker lets the
 * `cancel-expired` job finish it.
 */
async function pauseTenantIfNoActivePlan(sub: SubscriptionDoc, previousStatus: string, deps: BillingActionDeps): Promise<void> {
    if (!grantedTenantAccess(previousStatus)) return;
    try {
        await resolveTenantStatusForEndedSubscription(sub, deps);
    } catch (error) {
        console.error("[billingAdmin] Tenant sync failed after a committed cancellation", {
            subscriptionId: idToString(sub._id),
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

// ==================== CHANGE BUILDERS ====================

function subscriptionChange(
    sub: SubscriptionDoc,
    expectedStatus: string,
    set: Record<string, unknown>,
    deps: BillingActionDeps
): AuditedChange<SubscriptionDoc> {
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
    invoice: InvoiceDoc,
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
        targetId: change.doc._id.toString(),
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

function compFields(sub: SubscriptionDoc, periodEnd: Date, ctx: ActionContext, auditLogId: string, now: Date) {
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

/**
 * The comp write: `meta.compedBy` is `$set` as a whole object, because a paid
 * renewal leaves it `null` and a nested `$set` under null fails in Mongo. The
 * pending tenant sync is always removed. The end the row already had:
 * - an active row with a FUTURE `cancelAt` (the user cancelled at period
 *   end): `cancelAt` moves to the comp end, so the provider subscription is
 *   still cancelled 48h before it (`cancelPayPalSubscriptionsBeforeExpiry`)
 *   and the user is not billed during or after the comp;
 * - an ended row, or a `cancelAt` already past: `cancelAt` and
 *   `paypalCancelledAt` are removed (else `cancel-expired` would cancel the
 *   comped row again at once); the comp ends at `meta.compedBy.until`.
 */
function compRawUpdate(sub: SubscriptionDoc, set: ReturnType<typeof compFields>, now: Date): Record<string, unknown> {
    const { meta, ...top } = set;
    const $set: Record<string, unknown> = { ...top, "meta.compedBy": meta.compedBy };
    if (isRecord(meta.trial)) {
        $set["meta.trial.endDate"] = meta.trial.endDate;
        $set["meta.trial.expiredAt"] = null;
    }
    const $unset: Record<string, ""> = { "meta.pendingTenantSync": "" };
    const scheduledCancel = sub.status === "active" && !!sub.cancelAt && toDate(sub.cancelAt).getTime() > now.getTime();
    if (scheduledCancel) $set.cancelAt = set.currentPeriodEnd;
    else Object.assign($unset, { cancelAt: "", paypalCancelledAt: "" });
    return { $set, $unset };
}

/**
 * A comp is refused while the tenant has a `scheduled` plan change: the comped
 * row would stay active past the change's date and block its activation (one
 * active per tenant). Cancel the scheduled row first.
 */
async function assertNoScheduledPlanChange(sub: SubscriptionDoc, deps: BillingActionDeps): Promise<void> {
    const rows = await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: { tenantId: deps.systemTenantId, parentModel: "Tenant", parent_id: sub.parent_id, status: "scheduled" },
        models: deps.models,
        limit: 1,
    });
    if ((rows ?? []).length > 0) {
        throw new Error("The tenant has a scheduled plan change. Cancel the scheduled subscription before comping.");
    }
}

/**
 * Re-derives the billed tenant's status from the subscription's plan after a
 * committed change (unpauses a tenant frozen for non-payment). Best-effort:
 * the billing change is already committed, so a failure is logged, not thrown.
 */
async function syncTenantStatus(sub: SubscriptionDoc, deps: IndustryAwareBillingDeps): Promise<void> {
    try {
        const tenantId = idToString(sub.parent_id);
        if (tenantId === undefined) throw new Error("The subscription has no tenant.");
        await updateTenantStatusFromPlan(
            { planId: idToString(sub.planId), tenantId, models: deps.models },
            {
                getDataFromDb: deps.getDataFromDb,
                updateItemFromDb: deps.updateItemFromDb,
                secureBroadcast: deps.secureBroadcast,
                isBillingEnabledForIndustry: deps.isBillingEnabledForIndustry,
            }
        );
    } catch (error) {
        console.error("[billingAdmin] Tenant status sync failed after a committed action", {
            subscriptionId: idToString(sub._id),
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

/** Activates (or extends) a platform subscription without payment, then unpauses the tenant. */
export async function compPlatformSubscription(
    body: BillingActionBody,
    operator: BillingOperator,
    deps: IndustryAwareBillingDeps
): Promise<BillingActionResult> {
    const ctx = beginAction(operator, body, BILLING_AUDIT_ACTIONS.compSubscription, deps);
    const id = requireObjectId(body?.subscriptionId, "subscriptionId");
    const expectedStatus = requireOneOf(body?.expectedStatus, SubscriptionStatusValues, "expectedStatus");
    const now = nowFrom(deps);
    const periodEnd = parseFuturePeriodEnd(body?.periodEnd, now);

    const sub = await loadPlatformSubscription(id, deps);
    await assertSubscriptionTenantBilled(sub, deps);
    if (sub.status !== expectedStatus) return notApplied(ctx.action, sub);
    await assertNoScheduledPlanChange(sub, deps);

    const change = subscriptionChange(sub, expectedStatus, {}, deps);
    const set = compFields(sub, periodEnd, ctx, change.auditLogId, now);
    change.set = set;
    change.rawUpdate = compRawUpdate(sub, set, now);
    const result = await commitSingle(deps, ctx, change);
    await syncTenantStatus(sub, deps);
    return result;
}

// ==================== 2. MARK AN INVOICE PAID (OFFLINE) ====================

function parseManualPayment(body: BillingActionBody) {
    const amount = Number(body?.amount);
    if (typeof body?.amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
        throw new Error("amount must be a positive number.");
    }
    const rawCurrency = body?.currency;
    const currency = typeof rawCurrency === "string" ? rawCurrency.trim().toUpperCase() : "";
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error("currency must be a 3-letter ISO code.");
    const rawReference = body?.externalReference;
    const externalReference = typeof rawReference === "string" ? rawReference.trim() : "";
    if (!externalReference || externalReference.length > EXTERNAL_REFERENCE_MAX_LENGTH) {
        throw new Error(`externalReference is required (max ${EXTERNAL_REFERENCE_MAX_LENGTH} characters).`);
    }
    return { amount, currency, externalReference };
}

function assertCoversInvoice(invoice: InvoiceDoc, amount: number, currency: string): void {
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

function manualTransactionDoc(invoice: InvoiceDoc, payment: ReturnType<typeof parseManualPayment>, ids: { tx: string; audit: string }, ctx: ActionContext, deps: BillingActionDeps) {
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

async function hasOtherActiveSubscription(sub: SubscriptionDoc, deps: BillingActionDeps): Promise<boolean> {
    const rows = await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: { tenantId: deps.systemTenantId, parent_id: sub.parent_id, parentModel: "Tenant", status: "active" },
        models: deps.models,
    });
    return (rows ?? []).some((row) => idToString(row._id) !== idToString(sub._id));
}

/**
 * Late payment of a suspended subscription (unpaid sweep, failed charge or
 * refund): advance the period like a renewal, reactivate it and drop the
 * lapse / pending tenant sync markers (`$unset`, so a later lapse can set
 * them again), like the webhook's reactivation.
 */
function lapseRecoveryChange(sub: SubscriptionDoc, deps: BillingActionDeps): AuditedChange<SubscriptionDoc> {
    const renewal = paidRenewalFields(sub, nowFrom(deps));
    const change = subscriptionChange(sub, "suspended", { ...renewal, status: "active" }, deps);
    change.rawUpdate = {
        $set: {
            status: "active",
            lastBilledAt: renewal.lastBilledAt,
            currentPeriodStart: renewal.currentPeriodStart,
            currentPeriodEnd: renewal.currentPeriodEnd,
            "meta.compedBy": null,
        },
        $unset: { "meta.unpaidLapse": "", "meta.pendingTenantSync": "" },
    };
    change.auditAfter = { ...renewal, status: "active", unpaidLapseCleared: !!sub.meta?.unpaidLapse };
    return change;
}

/**
 * Manual renewal: an `active` subscription's period advances by one interval
 * exactly like a provider-paid renewal (`paidRenewalFields`, which also clears
 * a comp marker); a `suspended` one (unpaid sweep, failed charge or refund)
 * is also reactivated when the invoice is its renewal (`paysSuspendedRenewal`),
 * unless the tenant already has another active subscription. Once per invoice: the invoice compare-and-set
 * only lets it reach `paid` once, and both writes share the transaction. A
 * `pending_activation` subscription is left to the activation job; other
 * statuses are not advanced.
 */
async function renewalChange(invoice: InvoiceDoc, deps: BillingActionDeps): Promise<AuditedChange<SubscriptionDoc> | null> {
    const subId = invoiceSubscriptionId(invoice);
    if (!subId) return null;
    const rows = await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: { _id: subId, tenantId: deps.systemTenantId, parentModel: "Tenant" },
        models: deps.models,
        limit: 1,
    });
    const sub = rows?.[0];
    if (!sub) return null;
    if (sub.status === "active") return subscriptionChange(sub, "active", paidRenewalFields(sub, nowFrom(deps)), deps);
    if (sub.status === "suspended" && paysSuspendedRenewal(invoice, sub) && !(await hasOtherActiveSubscription(sub, deps))) {
        return lapseRecoveryChange(sub, deps);
    }
    return null;
}

/**
 * The invoice is the renewal a suspension is about: a full (not proration)
 * charge whose billing period ends no earlier than the row's current period
 * (the current or the next period). An older or period-less invoice only
 * records the payment.
 */
function paysSuspendedRenewal(invoice: InvoiceDoc, sub: SubscriptionDoc): boolean {
    if (invoice.meta?.chargeKind === "proration" || !invoice.periodEnd) return false;
    const invoiceEnd = toDate(invoice.periodEnd).getTime();
    if (!Number.isFinite(invoiceEnd)) return false;
    return !sub.currentPeriodEnd || invoiceEnd >= toDate(sub.currentPeriodEnd).getTime();
}

/**
 * Records an offline (bank transfer, cash...) payment of a platform invoice:
 * a `provider: "manual"` transaction bound to the audit record, and the
 * invoice moved to `paid` (plus a manual renewal, see `renewalChange`).
 * `hasVerifiedPlatformPayment` accepts it only through that audit record.
 */
export async function markPlatformInvoicePaid(
    body: BillingActionBody,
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

    const renewal = await renewalChange(invoice, deps);
    const txId = deps.generateId();
    const transactions = [...(invoice.transactions ?? []).map((t: unknown) => idToString(t)), txId];
    const change = invoiceChange(invoice, expectedStatus, { status: "paid", transactions }, deps);
    change.auditBefore = { status: invoice.status };
    const reactivated = renewal?.expectedStatus === "suspended";
    change.auditAfter = {
        status: "paid",
        transactionId: txId,
        ...payment,
        subscriptionPeriodAdvanced: !!renewal,
        subscriptionReactivated: reactivated,
    };
    const txDoc = manualTransactionDoc(invoice, payment, { tx: txId, audit: change.auditLogId }, ctx, deps);

    const changes = renewal ? [change, renewal] : [change];
    const auditLogIds = await commitAuditedChanges(deps, ctx, changes, [
        { type: "insert", category: "transactions", data: txDoc },
    ]);
    // Unpauses the tenant (reactivation, or a renewal of an active plan).
    if (renewal) await syncTenantStatus(renewal.doc, deps);
    return { applied: true, action: ctx.action, targetId: id, status: "paid", auditLogIds };
}

// ==================== 3. VOID AN INVOICE / CANCEL A SUBSCRIPTION ====================

/** Voids an unpaid/pending/failed platform invoice. */
export async function voidPlatformInvoice(
    body: BillingActionBody,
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
 * Cancels a platform subscription now: first at the provider (see
 * `cancelAtProvider`), then in our records.
 */
export async function cancelPlatformSubscription(
    body: BillingActionBody,
    operator: BillingOperator,
    deps: IndustryAwareBillingDeps
): Promise<BillingActionResult> {
    const ctx = beginAction(operator, body, BILLING_AUDIT_ACTIONS.cancelSubscription, deps);
    const id = requireObjectId(body?.subscriptionId, "subscriptionId");
    const expectedStatus = requireOneOf(body?.expectedStatus, CANCELLABLE_SUBSCRIPTION_STATUSES, "expectedStatus");

    const sub = await loadPlatformSubscription(id, deps);
    await assertSubscriptionTenantBilled(sub, deps);
    if (sub.status !== expectedStatus) return notApplied(ctx.action, sub);
    const result = await commitSingle(deps, ctx, await cancellationChange(sub, expectedStatus, deps));
    await pauseTenantIfNoActivePlan(sub, expectedStatus, deps);
    return result;
}

/** Failures no retry can fix: the account we would cancel with is gone, or doesn't know the id. */
const CANCEL_IMPOSSIBLE_CODES: ReadonlySet<ProviderCancelCode | undefined> = new Set(["merchant_account_not_found", "not_found_at_provider"]);

/**
 * With a stored id the cancellation is tried too, so a wrong confirmation
 * can't leave a subscription billing that we could have stopped. The
 * operator's word stands only when we can't cancel it at all; any other
 * failure (timeout, provider down) throws.
 */
async function confirmedCancelOutcome(sub: SubscriptionDoc, deps: BillingActionDeps): Promise<ProviderCancelOutcome | "operator_confirmed"> {
    if (!storedProviderSubscription(sub)) return "operator_confirmed";
    const result = await requestProviderCancel(sub, deps);
    return CANCEL_IMPOSSIBLE_CODES.has(result.code) ? "operator_confirmed" : providerCancelOutcome(result);
}

/**
 * The operator cancelled (or checked) the subscription at the provider by
 * hand, because its id is lost or its payment account is gone: marks the
 * provider side as ended and clears the retry flag. Moves no status.
 */
export async function confirmProviderCancelled(
    body: BillingActionBody,
    operator: BillingOperator,
    deps: BillingActionDeps
): Promise<BillingActionResult> {
    const ctx = beginAction(operator, body, BILLING_AUDIT_ACTIONS.confirmProviderCancelled, deps);
    const id = requireObjectId(body?.subscriptionId, "subscriptionId");
    const expectedStatus = requireOneOf(body?.expectedStatus, SubscriptionStatusValues, "expectedStatus");

    const sub = await loadPlatformSubscription(id, deps);
    if (sub.status !== expectedStatus || sub.paypalCancelledAt) return notApplied(ctx.action, sub);
    const code = await confirmedCancelOutcome(sub, deps);
    const now = nowFrom(deps);
    const change = subscriptionChange(sub, expectedStatus, { status: sub.status, paypalCancelledAt: now }, deps);
    change.rawUpdate = {
        $set: { paypalCancelledAt: now, "meta.providerCancel": { at: now, code } },
        $unset: { "meta.pendingProviderCancel": "" },
    };
    change.auditAfter = { status: sub.status, paypalCancelledAt: now, providerCancel: code };
    return commitSingle(deps, ctx, change);
}

// ==================== 4. RE-ACTIVATE A TENANT ====================

/**
 * Moves a paused (billing freeze) or inactive tenant back to `active`. Only
 * when its active platform subscription is on a paid plan (what billing
 * derives anyway); otherwise it throws and writes nothing.
 */
export async function reactivateTenant(
    body: BillingActionBody,
    operator: BillingOperator,
    deps: IndustryAwareBillingDeps
): Promise<BillingActionResult> {
    const ctx = beginAction(operator, body, BILLING_AUDIT_ACTIONS.reactivateTenant, deps);
    const id = requireObjectId(body?.tenantId, "tenantId");
    const expectedStatus = requireOneOf(body?.expectedStatus, REACTIVATABLE_TENANT_STATUSES, "expectedStatus");

    const tenant = await loadOne<TenantDoc & { industry?: unknown }>(deps, "tenants", { _id: id }, "Tenant not found.");
    assertIndustryBilled(tenant.industry, deps);
    if (tenant.status !== expectedStatus) return notApplied(ctx.action, tenant);
    // Billing would leave it read-only: an unpaid tenant is unpaused by a comp
    // or a recorded payment, never silently by this action.
    if (!(await hasActivePaidPlatformSubscription(id, deps))) {
        throw new Error(
            "The tenant has no active paid subscription. Comp its subscription or record its payment instead."
        );
    }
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

async function endSubscriptionChange(invoice: InvoiceDoc, body: BillingActionBody, deps: BillingActionDeps) {
    const expected = requireOneOf(
        body?.expectedSubscriptionStatus,
        CANCELLABLE_SUBSCRIPTION_STATUSES,
        "expectedSubscriptionStatus"
    );
    const subId = invoiceSubscriptionId(invoice);
    if (!subId) throw new Error("This invoice is not linked to a subscription.");
    const sub = await loadPlatformSubscription(subId, deps);
    await assertSubscriptionTenantBilled(sub, deps);
    if (sub.status !== expected) {
        throw new Error("The subscription status changed; reload and try again.");
    }
    return cancellationChange(sub, expected, deps);
}

/**
 * Marks a paid platform invoice refunded (bookkeeping: no money moves through
 * the provider) and, with `endSubscription: true`, cancels its subscription
 * through the same provider-first path as `cancel-subscription`, in the same
 * transaction as the refund.
 */
export async function refundPlatformInvoice(
    body: BillingActionBody,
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
    const refund = invoiceChange(invoice, expectedStatus, { status: "refunded" }, deps);
    const ending = body?.endSubscription ? await endSubscriptionChange(invoice, body, deps) : null;

    const auditLogIds = await commitAuditedChanges(deps, ctx, ending ? [refund, ending] : [refund]);
    if (ending) await pauseTenantIfNoActivePlan(ending.doc, ending.expectedStatus, deps);
    return { applied: true, action: ctx.action, targetId: id, status: "refunded", auditLogIds };
}

// ==================== DISPATCH ====================

export const BILLING_ADMIN_ACTIONS = {
    "comp-subscription": compPlatformSubscription,
    "cancel-subscription": cancelPlatformSubscription,
    "confirm-provider-cancelled": confirmProviderCancelled,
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
    body: BillingActionBody,
    operator: BillingOperator,
    deps: BillingActionDeps
): Promise<BillingActionResult> {
    if (!isBillingAdminActionName(name)) throw new Error("Unknown billing action.");
    return BILLING_ADMIN_ACTIONS[name](body, operator, deps);
}
