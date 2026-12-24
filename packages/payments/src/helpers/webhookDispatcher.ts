/**
 * Provider-agnostic webhook dispatcher.
 *
 * Receives a {@link CanonicalPaymentEvent} (already parsed and verified by a
 * PaymentProvider) and performs all DB-writing business logic: subscription
 * state transitions, invoice/transaction creation, tenant status updates, and
 * WebhookEvent dedup.  No PayPal-specific knowledge lives here — this module
 * can be driven by any future provider whose `parseWebhookEvent` produces a
 * canonical event.
 *
 * All heavy-lifting helpers are REUSED, never re-implemented:
 *   - processPaymentWebhook       → ./webhook.ts
 *   - updateSubscriptionFromWebhook → ./webhook.ts
 *   - createRecurringInvoiceAndTransaction → ./webhook.ts
 *   - updateTenantStatusFromPlan   → ./tenantStatus.ts
 *
 * @package @moix197/payments
 */

import type { CanonicalPaymentEvent } from "../interface";
import type { PaymentStatus } from "@moix197/helpers";
import {
    processPaymentWebhook,
    parsePaymentReference,
    updateSubscriptionFromWebhook,
    createRecurringInvoiceAndTransaction,
    hasPaidProrationInvoice,
} from "./webhook";
import { updateTenantStatusFromPlan, type UpdateTenantStatusDeps } from "./tenantStatus";
import { isObjectIdString } from "@moix197/helpers";
import {
    isRecord,
    type AddItemToDb,
    type CheckoutSessionDoc,
    type DeleteItemFromDb,
    type GetDataFromDb,
    type InvoiceDoc,
    type ModelRegistry,
    type SecureBroadcast,
    type SubscriptionDoc,
    type TransactionDoc,
    type UpdateItemFromDb,
    type WebhookEventDoc,
} from "../documents";
import { readPayPalWebhookResource } from "./paypalPayload";
import { assertWriteMatched } from "./assertWriteMatched";
import {
    scopeWebhookEventId,
    systemOnlyWebhookAuthority,
    type WebhookAuthority,
} from "./webhookAuthority";
import { findTransactionsByProviderPaymentId, type PartialRefundEntry, type StoredTransaction } from "./transactionLookup";
import { isEndedSubscriptionStatus } from "./subscriptionQueries";
import { hasVerifiedPlatformPayment, isProviderSubscriptionAuthorized } from "./platformPaymentVerification";
import {
    checkActivation,
    coversCurrentPeriod,
    findOtherActiveSubscriptions,
    isAwaitingActivation,
} from "./activationGuard";
import {
    backfillProviderSubscription,
    findProviderSubscriptionSession,
    markProviderSubscriptionAuthorized,
    storedProviderSubscription,
} from "./providerSubscriptionRef";
import { cancelActivatedAfterEnd, endRefusedPeriodSwitch, markSubscriptionSuperseded, restoreSupersededSubscriptions } from "./supersededSubscriptions";
import { writeSystemAuditLog } from "./systemAudit";
import { SYSTEM_BILLING_AUDIT_ACTIONS } from "./billingAuditActions";
import {
    failedPaymentPauseDate,
    grantedTenantAccess,
    isPlatformSubscription,
    pendingTenantSyncMarker,
    resolveTenantStatusForEndedSubscription,
    type EndedSubscriptionDeps,
    type PendingTenantSync,
} from "./endedSubscriptionTenant";
import type { SendLifecycleEmails } from "./subscriptionLifecycle";
import { ensurePaymentIndexes } from "./paymentIndexGate";

// ==================== TYPES ====================

export interface WebhookDispatchDeps {
    getDataFromDb: GetDataFromDb;
    addItemToDb: AddItemToDb;
    updateItemFromDb: UpdateItemFromDb;
    secureBroadcast: SecureBroadcast;
    /**
     * Map a raw provider status string to a PaymentStatus.
     * The PayPal route injects `provider.mapPaymentStatus`; other providers
     * supply their own mapping. Defaults to treating unknown strings as
     * "pending" when omitted.
     */
    mapPaymentStatus?: (status: string) => PaymentStatus;
    /**
     * Used to release the WebhookEvent dedup claim when processing throws, so
     * the provider's retry is re-processed instead of short-circuiting as
     * `already_processed`. When omitted the claim is only marked `failed`.
     */
    deleteItemFromDb?: DeleteItemFromDb;
    models: ModelRegistry;
    /**
     * Which tenants the verifying merchant account may affect (see
     * webhookAuthority.ts). Omitted = system tenant only (fail-closed).
     */
    authority?: WebhookAuthority;
    /**
     * How long after `event.occurredAt` a "record not found" miss is still
     * retried (5xx). Default {@link WEBHOOK_RETRY_WINDOW_MS}.
     */
    retryWindowMs?: number;
    /**
     * Lapse email when a subscription that ended (suspension, refund,
     * provider expiry) pauses its tenant (`@moix197/mailer/server`). Optional:
     * without it the tenant is still paused, only the email is skipped.
     */
    sendEmails?: SendLifecycleEmails;
    /**
     * Billing off for an industry: platform events never change its tenants'
     * status (`UpdateTenantStatusDeps`). Absent: every tenant is billed.
     */
    isBillingEnabledForIndustry?: UpdateTenantStatusDeps["isBillingEnabledForIndustry"];
}

export interface WebhookDispatchResult {
    status:
        | "processed"
        | "already_processed"
        | "ignored"
        | "error";
    transactionId?: string;
    invoiceStatus?: string;
    message?: string;
    /**
     * With `status: "error"`: the record may appear later (e.g. a refund that
     * arrives before its capture was recorded), so the dispatcher throws and
     * the provider retries. Other errors are acknowledged; neither is marked
     * `success`, so a redelivery is reprocessed.
     */
    retryable?: boolean;
}

/** Thrown for a retryable `error` result: the route answers 5xx so the provider retries. */
export class RetryableWebhookError extends Error {}

/**
 * Default retry window for a "record not found" miss, measured from the
 * provider's event time. Past it the miss is permanent: the event is marked
 * `failed`, logged at error, and answered 200.
 *
 * Provider retry schedules this relies on (neither documents disabling an
 * endpoint for repeated non-2xx; the window keeps a permanent miss from
 * being redelivered for days anyway):
 * - PayPal: "Any non-2xx status code will cause PayPal to reattempt delivery
 *   up to 25 times over the course of 3 days" (https://developer.paypal.com/api/rest/webhooks/).
 * - MercadoPago: "will retry sending every 15 minutes until a response is
 *   received. After the third attempt, the interval will be extended, but the
 *   attempts will continue." (https://www.mercadopago.com.ar/developers/en/docs/your-integrations/notifications/webhooks).
 */
export const WEBHOOK_RETRY_WINDOW_MS = 6 * 60 * 60 * 1000;

function isPastRetryWindow(event: CanonicalPaymentEvent, windowMs: number): boolean {
    const occurredAtMs = event.occurredAt ? Date.parse(event.occurredAt) : NaN;
    return Number.isFinite(occurredAtMs) && Date.now() - occurredAtMs > windowMs;
}

// ==================== DISPATCHER ====================

/**
 * Process a pre-verified, pre-parsed canonical webhook event.
 *
 * This is the canonical entry-point for all provider webhook processing.
 * It first attempts a WebhookEvent dedup insert keyed on
 * (tenantId, provider, providerEventId). A duplicate-key error (code 11000)
 * short-circuits with `"already_processed"`.
 *
 * The caller is responsible for:
 * - Verifying the webhook signature via `provider.verifyWebhookSignature`.
 * - Parsing the raw event via `provider.parseWebhookEvent`.
 * - Passing a `providerName` string (e.g. "paypal") for the dedup record.
 */
export async function dispatchWebhookEvent(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps,
    providerName: string = "unknown"
): Promise<WebhookDispatchResult> {
    const { addItemToDb, updateItemFromDb, models } = deps;
    const authority = deps.authority ?? systemOnlyWebhookAuthority(providerName, event.tenantId);

    // Authority BEFORE the dedup claim: an event naming a tenant the verifying
    // account may not affect is rejected with no write at all. Answered 200
    // (status "error"): it is authentic for that account, so a redelivery can
    // never succeed and a non-2xx would only make the provider retry for days.
    const deniedTenantId = await findUnauthorizedClaim(event, authority, providerName);
    if (deniedTenantId !== null) {
        logAuthorityMismatch(event, authority, deniedTenantId);
        return { status: "error", message: AUTHORITY_MISMATCH_MESSAGE };
    }
    const providerEventId = scopeWebhookEventId(event.providerEventId, authority, event.tenantId);

    // The dedup claim and the transaction writes below rely on unique indexes;
    // refused (non-2xx, so the provider retries) until they exist.
    await ensurePaymentIndexes(models);

    // Event-level dedup: insert a WebhookEvent record. Duplicate-key (11000)
    // means the event was seen before — see `reclaimWebhookEvent`.
    let webhookEventRecord: WebhookEventDoc | null;
    try {
        webhookEventRecord = await addItemToDb<WebhookEventDoc>({
            category: "webhookEvents",
            data: {
                provider: providerName,
                providerEventId,
                eventType: event.type,
                processedAt: new Date(),
                resultStatus: "processing",
                tenantId: event.tenantId,
            },
            models,
        });
    } catch (err) {
        if (!isRecord(err) || err.code !== 11000) throw err;
        webhookEventRecord = await reclaimWebhookEvent(event, providerEventId, deps, providerName);
        if (!webhookEventRecord) return { status: "already_processed" };
    }

    const markWebhookEvent = async (resultStatus: "success" | "failed") => {
        if (!webhookEventRecord?._id) return;
        try {
            await updateItemFromDb({
                category: "webhookEvents",
                id: webhookEventRecord._id.toString(),
                data: { resultStatus },
                models,
                filterValues: { tenantId: event.tenantId },
            });
        } catch {
            // Best-effort bookkeeping — never block the webhook response
            // on a failure to update the dedup record.
        }
    };

    // Release the claim so the provider's retry (triggered by the non-2xx the
    // re-thrown error produces) is processed again rather than being swallowed
    // by the unique index as `already_processed`. Falls back to marking the
    // record `failed` when no delete dep is wired or the delete itself fails.
    const releaseWebhookEvent = async () => {
        if (webhookEventRecord?._id && deps.deleteItemFromDb) {
            try {
                await deps.deleteItemFromDb({
                    category: "webhookEvents",
                    id: webhookEventRecord._id.toString(),
                    models,
                    filterValues: { tenantId: event.tenantId },
                });
                return;
            } catch {
                // Fall through to best-effort "failed" bookkeeping.
            }
        }
        await markWebhookEvent("failed");
    };

    let result: WebhookDispatchResult;
    try {
        result = await dispatchEventInner(event, deps, providerName, authority);
    } catch (err) {
        await releaseWebhookEvent();
        throw err;
    }
    // Only real outcomes consume the dedup claim. A miss is retried while the
    // event is young; past the window it is a permanent failure (200).
    if (result.status === "error" && result.retryable) {
        if (isPastRetryWindow(event, deps.retryWindowMs ?? WEBHOOK_RETRY_WINDOW_MS)) {
            console.error("[payments] Webhook miss past its retry window; giving up", {
                provider: providerName,
                eventType: event.type,
                providerEventId,
                occurredAt: event.occurredAt,
                message: result.message,
            });
            await markWebhookEvent("failed");
            return { status: "error", message: result.message };
        }
        await releaseWebhookEvent();
        throw new RetryableWebhookError(result.message ?? "Webhook event not processable yet; retry later");
    }
    await markWebhookEvent(result.status === "error" ? "failed" : "success");
    return result;
}

const AUTHORITY_MISMATCH_MESSAGE = "Webhook event not authorized for the referenced tenant";

/** Tenant prefix of a `"<tenantId>:<id>"` reference, or null when it has none. */
function referenceTenantId(reference: string | undefined, providerName: string): string | null {
    if (!reference) return null;
    const ref = parsePaymentReference({
        referenceString: reference,
        provider: providerName === "mercadopago" ? "mercadopago" : "paypal",
    });
    return ref?.tenantId ?? null;
}

/**
 * Every tenant this event would touch or names, known before any DB read:
 * subscription events write in the event's (system) tenant and may name one
 * in their reference; one-time payments write in their reference's tenant.
 * Refund/reversal owners come from the stored transaction (checked there).
 */
function claimedTenantIds(event: CanonicalPaymentEvent, providerName: string): string[] {
    const claims: string[] = [];
    if (event.type.startsWith("subscription.")) claims.push(event.tenantId);
    if (event.referenceTenantId) claims.push(event.referenceTenantId);
    if (event.type === "payment.completed" || event.type === "payment.failed") {
        const tenantId = referenceTenantId(event.paymentReference, providerName);
        if (tenantId) claims.push(tenantId);
    }
    return claims;
}

/** First claimed tenant the verifying account may not affect, else null. */
async function findUnauthorizedClaim(
    event: CanonicalPaymentEvent,
    authority: WebhookAuthority,
    providerName: string
): Promise<string | null> {
    for (const tenantId of claimedTenantIds(event, providerName)) {
        if (!(await authority.canAffectTenant(tenantId))) return tenantId;
    }
    return null;
}

function logAuthorityMismatch(
    event: CanonicalPaymentEvent,
    authority: WebhookAuthority,
    claimedTenantId: string
): void {
    console.error("[payments] Webhook authority mismatch; event rejected", {
        provider: authority.provider,
        merchantAccountId: authority.merchantAccountId,
        accountOwnerTenantId: authority.ownerTenantId,
        claimedTenantId,
        eventType: event.type,
        providerEventId: event.providerEventId,
    });
}

/**
 * A claim older than this while still `processing` belongs to an attempt that
 * died without releasing it (function timeout / crash).
 */
export const WEBHOOK_CLAIM_STALE_MS = 10 * 60 * 1000;

/**
 * Resolve a duplicate-key collision on the WebhookEvent claim.
 *
 * - `success` (or record gone) → null: a true replay, acknowledge it.
 * - `processing`, fresh → throw: another attempt is in flight; a non-2xx makes
 *   the provider retry later instead of the event being dropped if that
 *   attempt dies.
 * - `failed`, or `processing` but stale → take the claim over with a
 *   compare-and-set on (resultStatus, processedAt) and reprocess, so a
 *   consumed-but-unfinished claim never blocks the provider's retry.
 */
async function reclaimWebhookEvent(
    event: CanonicalPaymentEvent,
    providerEventId: string | undefined,
    deps: WebhookDispatchDeps,
    providerName: string
): Promise<WebhookEventDoc | null> {
    const existing = (
        await deps.getDataFromDb<WebhookEventDoc>({
            category: "webhookEvents",
            data: {
                tenantId: event.tenantId,
                provider: providerName,
                providerEventId,
            },
            models: deps.models,
        })
    )?.[0];
    if (!existing || existing.resultStatus === "success") return null;

    const ageMs = Date.now() - new Date(existing.processedAt ?? 0).getTime();
    const isStale = !(ageMs < WEBHOOK_CLAIM_STALE_MS);
    if (existing.resultStatus === "processing" && !isStale) {
        throw new Error("Webhook event is already being processed; retry later");
    }

    const res = await deps.updateItemFromDb({
        category: "webhookEvents",
        id: existing._id.toString(),
        data: { resultStatus: "processing", processedAt: new Date() },
        filterValues: {
            tenantId: event.tenantId,
            resultStatus: existing.resultStatus,
            processedAt: existing.processedAt,
        },
        models: deps.models,
    });
    // Lost the takeover race to a concurrent retry.
    if (isRecord(res) && typeof res.matchedCount === "number" && res.matchedCount === 0) {
        throw new Error("Webhook event is already being processed; retry later");
    }
    return existing;
}

// ==================== INNER DISPATCH (no dedup) ====================

async function dispatchEventInner(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps,
    providerName: string,
    authority: WebhookAuthority
): Promise<WebhookDispatchResult> {
    if (event.type.startsWith("subscription.")) {
        await backfillProviderSubscription(
            {
                providerSubscriptionId: event.providerSubscriptionId,
                subscriptionId: event.subscriptionId,
                provider: providerName,
                merchantAccountId: authority.merchantAccountId,
            },
            { ...deps, systemTenantId: event.tenantId }
        );
    }
    switch (event.type) {
        case "subscription.activated":
            return dispatchSubscriptionActivated(event, deps);

        case "subscription.cancelled":
            return dispatchSubscriptionCancelled(event, deps);

        case "subscription.expired":
            return dispatchSubscriptionExpired(event, deps);

        case "subscription.suspended":
            return dispatchSubscriptionSuspended(event, deps, "Subscription suspended");

        case "subscription.payment_failed":
            return dispatchSubscriptionSuspended(event, deps, "Subscription payment failed — suspended");

        case "subscription.payment_completed":
            return dispatchSubscriptionPaymentCompleted(event, deps, providerName);

        case "payment.completed": {
            // One-time payment capture — needs invoice lookup
            // The captureId is stored on the event; we also need the raw body
            // to find customId / invoice reference. Fall through to the
            // PayPal-style refund-lookup helper below.
            return dispatchPaymentCompleted(event, deps);
        }

        case "payment.failed": {
            return dispatchPaymentFailed(event, deps);
        }

        case "payment.refunded":
        case "payment.reversed": {
            // Owner = tenant of the stored capture transaction, bound to the
            // verifying account; the reference is only a cross-check.
            const target = await resolveRefundTarget(event, deps, authority, providerName);
            if ("status" in target) return target;
            // A partial refund never refunds the invoice nor suspends.
            const partial = event.type === "payment.refunded" ? await recordPartialRefund(event, target, deps) : null;
            if (partial) return partial;
            const handler = event.type === "payment.refunded" ? handleRefund : handleReversal;
            const result = await handler(event, target, deps.models, {
                getDataFromDb: deps.getDataFromDb,
                updateItemFromDb: deps.updateItemFromDb,
                secureBroadcast: deps.secureBroadcast,
            });
            // Also on a replay: an earlier delivery may have crashed before this step (idempotent).
            if (result.status === "processed" || result.status === "already_processed") {
                await suspendIfRefundUncovers(target, event.tenantId, deps);
            }
            return result;
        }

        case "ignored":
            return {
                status: "ignored",
                message: `Event type '${event.type}' not processed`,
            };

        default:
            return {
                status: "ignored",
                message: `Unknown canonical event type`,
            };
    }
}

// ==================== SUBSCRIPTION HANDLERS ====================

async function dispatchSubscriptionActivated(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult> {
    const {
        getDataFromDb,
        updateItemFromDb,
        secureBroadcast,
        models,
    } = deps;
    const systemTenantId = event.tenantId;

    // Step 1: Resolve the Subscription record without writing (readOnly).
    // We need parent_id to scope the cancel query before flipping this sub to
    // active — otherwise the unique-active index can reject activation when an
    // old active sub still exists.
    const resolved = await updateSubscriptionFromWebhook(
        {
            providerSubscriptionId: event.providerSubscriptionId,
            subscriptionData: {},
            tenantId: systemTenantId,
            models,
            readOnly: true,
        },
        { getDataFromDb, updateItemFromDb }
    );

    // A locally cancelled/expired subscription is never resurrected: the
    // dedup key is state-aware, so a re-notified `authorized` PreApproval
    // (e.g. metadata change before the provider-side cancel lands) must not
    // re-activate it and cancel the subscription that replaced it.
    if (isEndedSubscriptionStatus(resolved.subscription.status)) {
        const authorized = await markProviderSubscriptionAuthorized(resolved.subscription, resolved.checkoutSession, { ...deps, systemTenantId });
        await cancelActivatedAfterEnd(authorized, systemTenantId, deps);
        return {
            status: "ignored",
            message: `Subscription already ${resolved.subscription.status}; activation ignored`,
        };
    }

    const { refusal, others, periodSwitchFrom } = await checkActivation(resolved.subscription, systemTenantId, deps);
    // The payer approved it, so a later "not found" at the provider is no proof
    // that it ended.
    const refused = refusal
        ? await markProviderSubscriptionAuthorized(resolved.subscription, resolved.checkoutSession, { ...deps, systemTenantId })
        : resolved.subscription;
    if (periodSwitchFrom) {
        await endRefusedPeriodSwitch(
            { subscription: refused, activeSubscription: periodSwitchFrom, systemTenantId, models },
            deps
        );
    }
    // An older checkout approved after a newer plan became active must not bill
    // too. A `pending_activation` row is left to the activate-paid job, which
    // audits its payment before ending it.
    const [newerActive] = others;
    const { status } = resolved.subscription;
    if (refusal && !periodSwitchFrom && newerActive && isAwaitingActivation(status) && status !== "pending_activation") {
        await markSubscriptionSuperseded(
            { subscription: refused, supersededBy: newerActive._id, reason: "newer_subscription_active", systemTenantId, models, fromStatus: status },
            deps
        );
    }
    if (refusal) {
        console.warn("[Webhook] Activation refused", { subscriptionId: resolved.subscription._id.toString(), reason: refusal });
        return { status: "ignored", message: refusal };
    }

    // A suspended row comes back only with money for the current period: MP
    // re-sends `authorized` after every charge attempt, paid or not.
    if (resolved.subscription.status === "suspended") {
        if (!(await coversCurrentPeriod(resolved.subscription, systemTenantId, deps))) {
            await recordProviderAuthorization(resolved, systemTenantId, deps);
            return {
                status: "processed",
                message: "Authorization recorded; a suspended subscription reactivates only with a payment covering the current period",
            };
        }
        return activateResolvedSubscription(resolved, others, event.providerSubscriptionId, systemTenantId, deps);
    }

    if (awaitsProrationPayment(resolved.subscription)) {
        const subscription = await recordProviderAuthorization(resolved, systemTenantId, deps);
        const paid = await hasVerifiedPlatformPayment({ subscription, systemTenantId, getDataFromDb, models });
        if (!paid) {
            return {
                status: "processed",
                message: "Upgrade authorized; it activates once the proration payment is verified",
            };
        }
    } else if (await failedBeforeAnyPayment(resolved.subscription, systemTenantId, deps)) {
        // A new subscription activates on authorization alone only while no
        // charge has failed: after a failure it needs a verified payment.
        await recordProviderAuthorization(resolved, systemTenantId, deps);
        return {
            status: "processed",
            message: "Authorization recorded; the first charge failed, so it activates once a payment is verified",
        };
    }

    return activateResolvedSubscription(resolved, others, event.providerSubscriptionId, systemTenantId, deps);
}

/** An awaiting subscription whose charge failed (`meta.lastPaymentFailure`) and that has no verified payment. */
async function failedBeforeAnyPayment(
    subscription: SubscriptionDoc,
    systemTenantId: string,
    deps: WebhookDispatchDeps
): Promise<boolean> {
    if (!isAwaitingActivation(subscription.status) || !subscription.meta?.lastPaymentFailure) return false;
    const { getDataFromDb, models } = deps;
    return !(await hasVerifiedPlatformPayment({ subscription, systemTenantId, getDataFromDb, models }));
}

/**
 * An upgrade that charges a proration (`meta.proratedAmount > 0`) needs both
 * the provider authorization (PreApproval authorized / PayPal ACTIVATED) and
 * a verified paid proration; whichever of the two events arrives last
 * activates it. Any not-active, not-ended row is gated (a `suspended` former
 * upgrade has its proration paid already, a never-activated one has not).
 * Who may be (re)activated at all is decided by `activationRefusal`.
 */
function awaitsProrationPayment(subscription: SubscriptionDoc): boolean {
    const amount = subscription.meta?.proratedAmount;
    return (
        typeof amount === "number" &&
        amount > 0 &&
        subscription.status !== "active" &&
        !isEndedSubscriptionStatus(subscription.status)
    );
}

/**
 * Records the provider authorization on the subscription and on its pending
 * checkout session (`approved`, compare-and-set). Returns the row as written.
 */
async function recordProviderAuthorization(
    resolved: { subscription: SubscriptionDoc; checkoutSession?: CheckoutSessionDoc | null },
    systemTenantId: string,
    deps: WebhookDispatchDeps
): Promise<SubscriptionDoc> {
    const session = resolved.checkoutSession;
    const subscription = await markProviderSubscriptionAuthorized(resolved.subscription, session, { ...deps, systemTenantId });
    if (!session || session.status !== "pending") return subscription;
    await deps.updateItemFromDb({
        category: "checkoutSessions",
        id: session._id.toString(),
        data: { status: "approved" },
        filterValues: { tenantId: systemTenantId, status: "pending" },
        models: deps.models,
    });
    await deps.secureBroadcast({
        event: "category:itemUpdated",
        category: "checkoutSessions",
        itemId: session._id.toString(),
        tenantId: resolved.subscription.parent_id.toString(),
    });
    return subscription;
}

/**
 * A verified payment for a row the provider already authorized while it waited for money: an upgrade's proration
 * (`awaitsProrationPayment`) or a new subscription whose first charge failed
 * (`meta.lastPaymentFailure`). The payment is the later event, so it activates.
 */
async function activateAuthorizedAwaitingPayment(
    subscription: SubscriptionDoc,
    systemTenantId: string,
    deps: WebhookDispatchDeps
): Promise<void> {
    const { getDataFromDb, models } = deps;
    const verify = { subscription, systemTenantId, getDataFromDb, models };
    if (!(await isProviderSubscriptionAuthorized(verify)) || !(await hasVerifiedPlatformPayment(verify))) return;
    const { refusal, others, periodSwitchFrom } = await checkActivation(subscription, systemTenantId, deps);
    if (periodSwitchFrom) {
        await endRefusedPeriodSwitch({ subscription, activeSubscription: periodSwitchFrom, systemTenantId, models }, deps);
    }
    if (refusal) return;
    const checkoutSession = await findProviderSubscriptionSession(subscription._id, systemTenantId, getDataFromDb, models);
    await activateResolvedSubscription(
        { subscription, checkoutSession },
        others,
        storedProviderSubscription(subscription)?.id ?? checkoutSession?.providerSessionId ?? "",
        systemTenantId,
        deps
    );
}

/** Ends the tenant's other active subscriptions (`oldSubscriptions`), activates this one and syncs the tenant. */
async function activateResolvedSubscription(
    resolved: { subscription: SubscriptionDoc; checkoutSession?: CheckoutSessionDoc | null },
    oldSubscriptions: SubscriptionDoc[],
    providerSubscriptionId: string | undefined,
    systemTenantId: string,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast, models } = deps;
    await markProviderSubscriptionAuthorized(resolved.subscription, resolved.checkoutSession, { ...deps, systemTenantId });
    // Step 2: End the other active subs for this tenant BEFORE activating
    // (read by `checkActivation`).
    // Ended here; the provider subscription of each is cancelled by the
    // cancel-superseded lifecycle job (retried until the provider confirms).
    const now = new Date();
    const superseded: SubscriptionDoc[] = [];
    for (const oldSub of oldSubscriptions) {
        const ended = await markSubscriptionSuperseded(
            {
                subscription: oldSub,
                supersededBy: resolved.subscription._id,
                reason: "replaced_by_activation",
                systemTenantId,
                models,
                now,
            },
            { updateItemFromDb, secureBroadcast }
        );
        if (ended) superseded.push(oldSub);
    }

    // Step 3: Activate the new subscription. A compare-and-set miss throws
    // (the provider retries); the plans ended in step 2 are restored first.
    let result: Awaited<ReturnType<typeof updateSubscriptionFromWebhook>>;
    try {
        result = await updateSubscriptionFromWebhook(
            {
                providerSubscriptionId,
                subscriptionData: { status: "active" },
                updateCheckoutSession: true,
                tenantId: systemTenantId,
                models,
                preResolved: resolved,
            },
            { getDataFromDb, updateItemFromDb }
        );
    } catch (error) {
        await restoreSupersededSubscriptions(
            { subscriptions: superseded, supersededBy: resolved.subscription._id, now, systemTenantId, models },
            deps
        );
        throw error;
    }

    // An active row owes no lapse and no tenant sync (a stale one would make
    // cancel-expired re-derive the tenant from it later).
    if (resolved.subscription.meta?.unpaidLapse || resolved.subscription.meta?.pendingTenantSync) {
        await updateItemFromDb({
            category: "subscriptions",
            id: resolved.subscription._id.toString(),
            data: {},
            customUpdateField: { $unset: { "meta.unpaidLapse": "", "meta.pendingTenantSync": "" } },
            models,
            filterValues: { tenantId: systemTenantId, status: "active" },
        });
    }

    // Handle mid-trial upgrade: clear trial flag and unfreeze tenant
    if (result.subscription?.meta?.trial?.isTrial) {
        console.log(
            `[Webhook] Subscription ${result.subscription._id} was upgraded from trial`
        );
        await updateItemFromDb({
            category: "subscriptions",
            id: result.subscription._id.toString(),
            data: { "meta.trial.isTrial": false },
            models,
            filterValues: { tenantId: systemTenantId },
        });
        console.log(
            `[Webhook] Cleared trial flag for subscription ${result.subscription._id}`
        );
    }

    await updateTenantStatusFromPlan(
        {
            planId: result.subscription.planId?.toString(),
            tenantId: result.subscription.parent_id.toString(),
            models,
        },
        { getDataFromDb, updateItemFromDb, secureBroadcast, isBillingEnabledForIndustry: deps.isBillingEnabledForIndustry }
    );

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: result.subscription._id.toString(),
        tenantId: result.subscription.parent_id.toString(),
    });

    if (result.checkoutSession) {
        await secureBroadcast({
            event: "category:itemUpdated",
            category: "checkoutSessions",
            itemId: result.checkoutSession._id.toString(),
            tenantId: result.subscription.parent_id.toString(),
        });
    }

    return {
        status: "processed",
        message: "Subscription activated",
        invoiceStatus: result.subscription.status,
    };
}

async function dispatchSubscriptionCancelled(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast, models } = deps;
    const systemTenantId = event.tenantId;

    const result = await updateSubscriptionFromWebhook(
        {
            providerSubscriptionId: event.providerSubscriptionId,
            subscriptionData: {},
            tenantId: systemTenantId,
            models,
        },
        { getDataFromDb, updateItemFromDb }
    );

    const updateData: Pick<SubscriptionDoc, "paypalCancelledAt"> & { cancelAt?: SubscriptionDoc["currentPeriodEnd"] } = {};
    // Kept apart from the end date: cancelling a scheduled downgrade clears
    // that, and nobody would bill the plan any more.
    if (!result.subscription.paypalCancelledAt) updateData.paypalCancelledAt = new Date();
    if (
        !result.subscription.cancelAt &&
        result.subscription.currentPeriodEnd
    ) {
        updateData.cancelAt = result.subscription.currentPeriodEnd;
    }

    if (Object.keys(updateData).length > 0) {
        // Compare-and-set on the end date read: when it changed meanwhile this throws and the provider's retry reads it again.
        assertWriteMatched(await updateItemFromDb({
            category: "subscriptions",
            id: result.subscription._id.toString(),
            data: updateData,
            models,
            filterValues: { tenantId: systemTenantId, cancelAt: result.subscription.cancelAt ?? null },
        }), "subscription cancellation");
        console.log(
            `Subscription ${result.subscription._id} was cancelled at the provider; it ends at ${updateData.cancelAt ?? result.subscription.cancelAt}`
        );
        await secureBroadcast({
            event: "category:itemUpdated",
            category: "subscriptions",
            itemId: result.subscription._id.toString(),
            tenantId: result.subscription.parent_id.toString(),
        });
    }

    return {
        status: "processed",
        message:
            "Subscription will remain active until end of billing period",
        invoiceStatus: result.subscription.status,
    };
}

async function dispatchSubscriptionExpired(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast, models } = deps;
    const systemTenantId = event.tenantId;

    const lookup = {
        providerSubscriptionId: event.providerSubscriptionId,
        tenantId: systemTenantId,
        models,
    };
    const dbDeps = { getDataFromDb, updateItemFromDb };
    const resolved = await updateSubscriptionFromWebhook({ ...lookup, subscriptionData: {}, readOnly: true }, dbDeps);
    // Only ending a row that granted access re-derives the tenant: a
    // never-activated row, or a redelivery (row already expired), does not.
    const endsAccess = grantedTenantAccess(resolved.subscription.status)
        && isPlatformSubscription(resolved.subscription, systemTenantId);
    const now = new Date();
    const result = await updateSubscriptionFromWebhook(
        {
            ...lookup,
            subscriptionData: {
                status: "expired",
                cancelAt: now,
                paypalCancelledAt: now,
                // Crash safety: cancel-expired finishes the sync if this run dies.
                ...(endsAccess ? { "meta.pendingTenantSync": pendingTenantSyncMarker("expired", now, now) } : {}),
            },
            preResolved: resolved,
        },
        dbDeps
    );

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: result.subscription._id.toString(),
        tenantId: result.subscription.parent_id.toString(),
    });
    if (endsAccess) {
        await resolveTenantStatusForEndedSubscription(result.subscription, endedSubscriptionDeps(deps, systemTenantId));
    }

    return {
        status: "processed",
        message: "Subscription expired",
        invoiceStatus: result.subscription.status,
    };
}

/** Resolves the subscription of a suspension / failed-payment event (read only). */
async function resolveEventSubscription(event: CanonicalPaymentEvent, deps: WebhookDispatchDeps): Promise<SubscriptionDoc> {
    const { getDataFromDb, updateItemFromDb, models } = deps;
    // MercadoPago payment events carry our _id (subscriptionId), not the PreApproval id.
    if (!event.providerSubscriptionId && event.subscriptionId) {
        const subs = await getDataFromDb<SubscriptionDoc>({
            category: "subscriptions",
            data: { _id: event.subscriptionId, tenantId: event.tenantId },
            models,
        });
        const subscription = subs?.[0];
        if (!subscription) {
            throw new Error(`Subscription not found for ${event.type} event: ${event.subscriptionId}`);
        }
        return subscription;
    }
    const resolved = await updateSubscriptionFromWebhook(
        { providerSubscriptionId: event.providerSubscriptionId, subscriptionData: {}, tenantId: event.tenantId, models, readOnly: true },
        { getDataFromDb, updateItemFromDb }
    );
    return resolved.subscription;
}

/**
 * Provider suspension / failed payment. Only an `active` subscription is
 * suspended (compare-and-set). A never-activated one (failed first or
 * proration payment) stays pending with the attempt recorded in
 * `meta.lastPaymentFailure`; any other status is left unchanged.
 */
async function dispatchSubscriptionSuspended(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps,
    message: string = "Subscription suspended"
): Promise<WebhookDispatchResult> {
    const { updateItemFromDb, secureBroadcast, models } = deps;
    const systemTenantId = event.tenantId;
    const subscription = await resolveEventSubscription(event, deps);
    const id = subscription._id.toString();

    if (isAwaitingActivation(subscription.status)) {
        await updateItemFromDb({
            category: "subscriptions",
            id,
            data: {},
            customUpdateField: {
                $set: { "meta.lastPaymentFailure": { at: new Date(), type: event.type, providerEventId: event.providerEventId } },
            },
            filterValues: { tenantId: systemTenantId, status: subscription.status },
            models,
        });
        return { status: "processed", message: "Payment not completed; subscription left awaiting activation", invoiceStatus: subscription.status };
    }
    if (subscription.status !== "active") {
        return { status: "ignored", message: `Subscription is ${subscription.status}; not suspended` };
    }
    const paidReason = await failureOutweighedByPayment(event, subscription, systemTenantId, deps);
    if (paidReason) {
        console.warn("[Webhook] Failure ignored for a paid subscription", { subscriptionId: id, eventType: event.type, reason: paidReason });
        return { status: "ignored", message: `Not suspended: ${paidReason}` };
    }

    // The tenant pause waits for the unpaid grace after the last verified paid
    // period (the same tolerance the unpaid sweep gives); the marker makes it
    // resumable. Only platform subscriptions pause a tenant.
    const now = new Date();
    const pauseAt = isPlatformSubscription(subscription, systemTenantId)
        ? await failedPaymentPauseDate(subscription, endedSubscriptionDeps(deps, systemTenantId), now)
        : now;
    const suspended = await suspendActiveSubscription(subscription, systemTenantId, pendingTenantSyncMarker("payment_failed", pauseAt, now), deps);
    if (!suspended) {
        return { status: "ignored", message: "Subscription changed meanwhile; not suspended" };
    }
    // A payment recorded between the coverage check and this write saw the
    // row still active and did not reactivate it: undo (CAS on `suspended`),
    // unless the tenant activated another subscription meanwhile (one active
    // per tenant; same rule as `reactivateSuspendedIfCovered`).
    if (await revertableSuspension(subscription, systemTenantId, deps)) {
        await updateItemFromDb({
            category: "subscriptions",
            id,
            data: {},
            customUpdateField: { $set: { status: "active" }, $unset: { "meta.pendingTenantSync": "" } },
            filterValues: { tenantId: systemTenantId, status: "suspended" },
            models,
        });
        return { status: "ignored", message: "Not suspended: a payment for the current period landed meanwhile" };
    }
    await secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: id,
        tenantId: subscription.parent_id.toString(),
    });
    if (pauseAt.getTime() <= now.getTime()) {
        await resolveTenantStatusForEndedSubscription(subscription, endedSubscriptionDeps(deps, systemTenantId));
    }
    return { status: "processed", message, invoiceStatus: "suspended" };
}

/** The just-suspended row is covered by a payment that landed meanwhile and no other subscription of the tenant is active. */
async function revertableSuspension(subscription: SubscriptionDoc, systemTenantId: string, deps: WebhookDispatchDeps): Promise<boolean> {
    if (!(await coversCurrentPeriod(subscription, systemTenantId, deps))) return false;
    if ((await findOtherActiveSubscriptions(subscription, systemTenantId, deps)).length === 0) return true;
    console.error("[payments] Payment landed for a suspended subscription while another is active; not reverted", {
        subscriptionId: subscription._id.toString(),
        tenantId: subscription.parent_id.toString(),
    });
    return false;
}

/**
 * Compare-and-set `active → suspended`, writing the pending tenant sync (a
 * platform subscription only) in the same update (whole object, see
 * "Writing meta markers"). False when the row was no longer active.
 */
async function suspendActiveSubscription(
    subscription: SubscriptionDoc,
    tenantId: string,
    marker: PendingTenantSync | null,
    deps: WebhookDispatchDeps
): Promise<boolean> {
    const write = await deps.updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: {},
        customUpdateField: { $set: { status: "suspended", ...(marker ? { "meta.pendingTenantSync": marker } : {}) } },
        filterValues: { tenantId, status: "active" },
        models: deps.models,
    });
    return !(isRecord(write) && write.matchedCount === 0);
}

/** The deps of `resolveTenantStatusForEndedSubscription` from the dispatcher's. */
function endedSubscriptionDeps(
    deps: WebhookDispatchDeps,
    systemTenantId: string
): EndedSubscriptionDeps & Pick<UpdateTenantStatusDeps, "isBillingEnabledForIndustry"> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast, models, sendEmails, isBillingEnabledForIndustry } = deps;
    return { getDataFromDb, updateItemFromDb, secureBroadcast, models, systemTenantId, sendEmails, isBillingEnabledForIndustry };
}

/** Fresh copy of a subscription row (null when it is gone). */
async function readSubscriptionById(subscription: SubscriptionDoc, systemTenantId: string, deps: WebhookDispatchDeps): Promise<SubscriptionDoc | null> {
    const rows = await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: { _id: subscription._id, tenantId: systemTenantId },
        models: deps.models,
    });
    return rows?.[0] ?? null;
}

/** A comp granted by the system owner that has not reached its end date. */
function isCompRunning(subscription: SubscriptionDoc, now: number = Date.now()): boolean {
    const until = subscription.meta?.compedBy?.until;
    return until != null && new Date(until).getTime() > now;
}

/**
 * Latest `createdAt` (ms) of a paid SYSTEM transaction on this subscription's
 * invoices whose period ends after `failureMs` (it paid the failure's period
 * or a later one; a late-recorded payment for an older period does not
 * count); 0 when none.
 */
async function latestPaidTransactionMs(
    subscription: SubscriptionDoc,
    systemTenantId: string,
    deps: WebhookDispatchDeps,
    failureMs: number
): Promise<number> {
    const paidInvoices = await deps.getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: { tenantId: systemTenantId, subscriptionId: subscription._id, status: "paid" },
        models: deps.models,
    });
    const invoices = (paidInvoices ?? []).filter(
        (invoice) => invoice.periodEnd != null && new Date(invoice.periodEnd).getTime() > failureMs
    );
    if (invoices.length === 0) return 0;
    const transactions = await deps.getDataFromDb<TransactionDoc>({
        category: "transactions",
        data: { tenantId: systemTenantId, invoiceId: { $in: invoices.map((invoice) => invoice._id) }, status: "paid" },
        models: deps.models,
    });
    return (transactions ?? []).reduce((latest, tx) => {
        const ms = tx.createdAt ? new Date(tx.createdAt).getTime() : NaN;
        return Number.isFinite(ms) && ms > latest ? ms : latest;
    }, 0);
}

/**
 * Why a failure / provider suspension must NOT suspend this active row
 * (null = suspend): money already covers the current period, the failure is
 * older than the latest successful payment (delivered late), or it is a
 * proration failure after the proration was paid.
 */
async function failureOutweighedByPayment(
    event: CanonicalPaymentEvent,
    subscription: SubscriptionDoc,
    systemTenantId: string,
    deps: WebhookDispatchDeps
): Promise<string | null> {
    if (event.chargeKind === "proration" && (await hasPaidProrationInvoice(subscription, systemTenantId, deps.models, deps.getDataFromDb))) {
        return "the proration is already paid";
    }
    if (isCompRunning(subscription)) return "a comp covers the current period";
    if (await coversCurrentPeriod(subscription, systemTenantId, deps)) return "a verified payment covers the current period";
    const occurredMs = event.occurredAt ? new Date(event.occurredAt).getTime() : NaN;
    if (Number.isFinite(occurredMs) && occurredMs < (await latestPaidTransactionMs(subscription, systemTenantId, deps, occurredMs))) {
        return "the failure predates the latest successful payment";
    }
    return null;
}

async function dispatchSubscriptionPaymentCompleted(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps,
    providerName: string = "unknown"
): Promise<WebhookDispatchResult> {
    const result = await recordSubscriptionPayment(event, deps, providerName);
    const { refunded, tenantId, captureId } = event;
    if (!refunded || !result.transactionId) return result;
    const [transaction] = await deps.getDataFromDb<StoredTransaction>({
        category: "transactions",
        data: { _id: result.transactionId, tenantId },
        models: deps.models,
    });
    if (!transaction) return result;
    const refund: CanonicalPaymentEvent = {
        type: "payment.refunded",
        tenantId,
        providerEventId: event.providerEventId,
        captureId,
        amount: refunded.amount,
        refundedTotal: refunded.total,
        raw: event.raw,
    };
    const partial = await recordPartialRefund(refund, { tenantId, transaction }, deps);
    return partial ? { ...result, message: `${result.message}. ${partial.message}` } : result;
}

async function recordSubscriptionPayment(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps,
    providerName: string = "unknown"
): Promise<WebhookDispatchResult> {
    const {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        secureBroadcast,
        models,
    } = deps;
    const systemTenantId = event.tenantId;
    // Refused before the status change below: the charge could never be recorded.
    if (!event.captureId) throw new Error("subscription.payment_completed event carries no charge id");

    // Resolve the subscription record.
    //
    // PayPal path: providerSubscriptionId is set (the PayPal subscription id,
    //   stored on the subscription as providerSubscription.id).
    //
    // MercadoPago subscription_authorized_payment path: providerSubscriptionId is
    //   NOT set because the MP Payment API does not return the PreApproval id.
    //   Instead, the canonical event carries subscriptionId (our MongoDB _id,
    //   resolved from external_reference = "tenantId:subscriptionId").
    //
    // Webhook-before-session race: if neither providerSubscriptionId nor
    //   subscriptionId yields a record, updateSubscriptionFromWebhook throws
    //   "Subscription not found…". That throw propagates to the route, causing a
    //   non-2xx response so the provider retries the webhook.
    let subscription: SubscriptionDoc;

    if (event.providerSubscriptionId) {
        // Standard path: look up via the stored provider subscription id.
        ({ subscription } = await updateSubscriptionFromWebhook(
            {
                providerSubscriptionId: event.providerSubscriptionId,
                subscriptionData: {},
                tenantId: systemTenantId,
                models,
            },
            { getDataFromDb, updateItemFromDb }
        ));
    } else if (event.subscriptionId) {
        // MP authorized_payment path: subscriptionId is our MongoDB _id.
        // Direct lookup by _id + tenantId (no CheckoutSession traversal needed).
        const subs = await getDataFromDb<SubscriptionDoc>({
            category: "subscriptions",
            data: {
                _id: event.subscriptionId,
                tenantId: systemTenantId,
            },
            models,
        });
        const found = subs?.[0];
        if (!found) {
            // Explicit check — webhook arrived before CheckoutSession/Subscription
            // was committed. Non-2xx response triggers MP retry.
            throw new Error(
                `CheckoutSession not found: ${event.subscriptionId} (webhook-before-session race — MP will retry)`
            );
        }
        subscription = found;
    } else {
        throw new Error(
            "subscription.payment_completed event is missing both providerSubscriptionId and subscriptionId"
        );
    }

    // GUARD: Update status to pending_activation on first payment only
    // (compare-and-set: never overwrites a row activated meanwhile).
    if (subscription.status === "payment_session_pending") {
        await updateItemFromDb({
            category: "subscriptions",
            id: subscription._id.toString(),
            data: { status: "pending_activation" },
            models,
            filterValues: { tenantId: systemTenantId, status: "payment_session_pending" },
        });
        subscription = { ...subscription, status: "pending_activation" };
        await secureBroadcast({
            event: "category:itemUpdated",
            category: "subscriptions",
            itemId: subscription._id.toString(),
            tenantId: subscription.parent_id.toString(),
        });
        console.log(
            `✓ First payment completed - subscription ${subscription._id} moved to pending_activation`
        );
    }

    const { invoice, transaction, chargeKind, refundReview } =
        await createRecurringInvoiceAndTransaction(
            {
                subscription,
                saleId: event.captureId,
                amount: event.amount ?? 0,
                currency: event.currency ?? "USD",
                tenantId: systemTenantId,
                provider: (providerName === "mercadopago" || providerName === "paypal")
                    ? providerName
                    : "paypal",
                meta: event.raw,
                models,
            },
            { addItemToDb, updateItemFromDb, getDataFromDb }
        );

    if (refundReview) {
        await flagChargeForRefundReview({ subscription, transaction, invoice, providerName, systemTenantId }, deps);
    }
    if (!invoice) return missingChargeInvoiceResult(transaction, subscription);
    if (refundReview) {
        return {
            status: "processed",
            transactionId: transaction._id.toString(),
            invoiceStatus: invoice.status,
            message: "Charge on an ended subscription recorded for refund review",
        };
    }

    if (invoice.status === "paid" && chargeKind === "full") {
        // Re-read: a failure may have suspended the row while this payment was recorded.
        subscription = (await readSubscriptionById(subscription, systemTenantId, deps)) ?? subscription;
        if (isAwaitingActivation(subscription.status) && subscription.meta?.lastPaymentFailure) {
            await activateAuthorizedAwaitingPayment(subscription, systemTenantId, deps);
        } else {
            await reactivateSuspendedIfCovered(subscription, systemTenantId, deps);
        }
    }
    // A proration invoice is paid once per subscription, so a later full
    // charge on a former upgrade can never (re)activate it here.
    if (invoice.status === "paid" && chargeKind === "proration" && awaitsProrationPayment(subscription)) {
        await activateAuthorizedAwaitingPayment(subscription, systemTenantId, deps);
    }

    return {
        status: "processed",
        transactionId: transaction._id.toString(),
        invoiceStatus: invoice.status,
        message: "Recurring payment processed",
    };
}

/**
 * A redelivered charge whose transaction exists but whose invoice was deleted.
 * No retry can bring the invoice back, so the event is acknowledged as an
 * error (never as processed): nothing is recreated and no period is granted.
 */
function missingChargeInvoiceResult(transaction: TransactionDoc, subscription: SubscriptionDoc): WebhookDispatchResult {
    const message = `Invoice not found for recorded transaction ${transaction._id}`;
    console.error("[payments] Redelivered charge has no invoice; needs a manual check", {
        transactionId: transaction._id.toString(),
        providerTransactionId: transaction.transactionId,
        subscriptionId: subscription._id.toString(),
    });
    return { status: "error", transactionId: transaction._id.toString(), message };
}

/**
 * A provider charged a cancelled / expired subscription (e.g. superseded on
 * upgrade, provider cancellation still pending): the money is recorded but
 * grants nothing. Flag it once per transaction in the audit log for an
 * operator to refund (never refunded automatically).
 */
async function flagChargeForRefundReview(
    params: {
        subscription: SubscriptionDoc;
        transaction: TransactionDoc;
        invoice: InvoiceDoc | undefined;
        providerName: string;
        systemTenantId: string;
    },
    deps: WebhookDispatchDeps
): Promise<void> {
    const { subscription, transaction, invoice, providerName, systemTenantId } = params;
    const action = SYSTEM_BILLING_AUDIT_ACTIONS.paymentRefundReview;
    const existing = await deps.getDataFromDb({
        category: "auditLogs",
        data: { tenantId: systemTenantId, action, targetId: subscription._id, "after.transactionId": transaction._id },
        models: deps.models,
    });
    const details = {
        subscriptionId: subscription._id.toString(),
        tenantId: subscription.parent_id.toString(),
        subscriptionStatus: subscription.status,
        provider: providerName,
        providerTransactionId: transaction.transactionId,
        amount: transaction.amount,
        currency: transaction.currency,
    };
    console.error("[payments] Charge on an ended subscription; flagged for refund review", details);
    if ((existing ?? []).length > 0) return;
    await writeSystemAuditLog(
        {
            systemTenantId,
            action,
            targetModel: "Subscription",
            targetId: subscription._id.toString(),
            targetTenantId: subscription.parent_id.toString(),
            reason: `Provider charge on a ${subscription.status} subscription: recorded, no period advanced. Review for refund.`,
            before: { status: subscription.status, currentPeriodEnd: subscription.currentPeriodEnd },
            after: { transactionId: transaction._id, ...(invoice ? { invoiceId: invoice._id } : {}), ...details },
        },
        { addItemToDb: deps.addItemToDb, models: deps.models }
    );
}

/**
 * A verified payment covering the current period on a `suspended`
 * subscription (unpaid-sweep lapse or provider suspension / failed charge)
 * reactivates it and unfreezes the tenant, unless the tenant already has
 * another active one. Compare-and-set on `suspended`; the lapse and pending
 * tenant sync markers are `$unset` (a later lapse sets them again; a nested
 * `$set` under null fails).
 */
async function reactivateSuspendedIfCovered(
    subscription: SubscriptionDoc,
    systemTenantId: string,
    deps: WebhookDispatchDeps
): Promise<void> {
    if (subscription.status !== "suspended") return;
    const { getDataFromDb, updateItemFromDb, secureBroadcast, models } = deps;
    if ((await findOtherActiveSubscriptions(subscription, systemTenantId, deps)).length > 0) {
        console.error("[payments] Payment for a suspended subscription while another is active; not reactivated", {
            subscriptionId: subscription._id.toString(),
            tenantId: subscription.parent_id.toString(),
        });
        return;
    }
    if (!(await coversCurrentPeriod(subscription, systemTenantId, deps))) return;
    const write = await updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: {},
        customUpdateField: { $set: { status: "active" }, $unset: { "meta.unpaidLapse": "", "meta.pendingTenantSync": "" } },
        models,
        filterValues: { tenantId: systemTenantId, status: "suspended" },
    });
    if (isRecord(write) && write.matchedCount === 0) return;
    await updateTenantStatusFromPlan(
        { planId: subscription.planId?.toString(), tenantId: subscription.parent_id.toString(), models },
        { getDataFromDb, updateItemFromDb, secureBroadcast, isBillingEnabledForIndustry: deps.isBillingEnabledForIndustry }
    );
    await secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: subscription._id.toString(),
        tenantId: subscription.parent_id.toString(),
    });
}

/**
 * After a refund / reversal: an `active` platform subscription whose current
 * period is no longer covered by a verified payment is suspended (CAS on
 * `active`); a platform row already `suspended` loses its unpaid grace
 * (`expireSuspensionGrace`). An old refunded charge (the current period is
 * paid by another) or a comp changes nothing.
 */
async function suspendIfRefundUncovers(target: RefundTarget, systemTenantId: string, deps: WebhookDispatchDeps): Promise<void> {
    const { tenantId, transaction } = target;
    const invoice = (await deps.getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: { _id: transaction.invoiceId, tenantId },
        models: deps.models,
    }))?.[0];
    const subscriptionId = invoice?.subscriptionId;
    if (!subscriptionId) return;
    const subscription = (await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: { _id: subscriptionId, tenantId, parentModel: "Tenant" },
        models: deps.models,
    }))?.[0];
    if (!subscription || isCompRunning(subscription)) return;
    // The money was given back: the tenant pause is due at once (no grace).
    const now = new Date();
    const marker = isPlatformSubscription(subscription, systemTenantId) ? pendingTenantSyncMarker("refund", now, now) : null;
    if (subscription.status === "suspended" && marker) {
        await expireSuspensionGrace(subscription, marker, systemTenantId, deps);
        return;
    }
    if (subscription.status !== "active") return;
    if (await coversCurrentPeriod(subscription, tenantId, deps)) return;
    if (!(await suspendActiveSubscription(subscription, tenantId, marker, deps))) return;
    await deps.secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: subscription._id.toString(),
        tenantId: subscription.parent_id.toString(),
    });
    await resolveTenantStatusForEndedSubscription(subscription, endedSubscriptionDeps(deps, systemTenantId));
}

/**
 * A refund on a platform row already `suspended` (failed payment, maybe still
 * inside its unpaid grace): the grace no longer applies, so the pending
 * tenant sync becomes due now (CAS on `suspended`) and runs at once.
 */
async function expireSuspensionGrace(
    subscription: SubscriptionDoc,
    marker: PendingTenantSync,
    systemTenantId: string,
    deps: WebhookDispatchDeps
): Promise<void> {
    const write = await deps.updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: {},
        customUpdateField: { $set: { "meta.pendingTenantSync": marker } },
        models: deps.models,
        filterValues: { tenantId: systemTenantId, status: "suspended" },
    });
    if (isRecord(write) && write.matchedCount === 0) return;
    await resolveTenantStatusForEndedSubscription(subscription, endedSubscriptionDeps(deps, systemTenantId));
}

// ==================== ONE-TIME PAYMENT HANDLERS ====================

async function dispatchPaymentCompleted(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult> {
    const {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        mapPaymentStatus = defaultMapStatus,
        models,
    } = deps;
    const systemTenantId = event.tenantId;

    // The invoice reference ("<tenantId>:<invoiceId>") is the provider's
    // signed reference, set by parseWebhookEvent (PayPal custom_id). Its tenant
    // was already checked against the verifying account.
    const raw = event.raw;
    const resource = readPayPalWebhookResource(raw);

    const referenceData = parsePaymentReference({
        referenceString: event.paymentReference ?? "",
        provider: "paypal",
    });

    if (!referenceData) {
        return { status: "error", message: "Invalid custom_id format" };
    }

    const { tenantId, invoiceId } = referenceData;

    const invoices = await getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: { _id: invoiceId, tenantId },
        models,
    });

    const invoice = invoices?.[0];
    if (!invoice) {
        return { status: "error", message: "Invoice not found", retryable: true };
    }

    const captureStatus = resource?.status ?? resource?.purchase_units?.[0]?.payments?.captures?.[0]?.status ?? "COMPLETED";
    const transactionStatus = mapPaymentStatus(captureStatus);

    const result = await processPaymentWebhook(
        {
            tenantId,
            invoiceId,
            captureId: event.captureId,
            amount: event.amount ?? 0,
            currency: event.currency ?? "USD",
            status: transactionStatus,
            provider: "paypal",
            payerCustomerId: invoice.payerCustomerId.toString(),
            payerEmail: invoice.billToEmail,
            meta: raw,
            models,
        },
        { getDataFromDb, addItemToDb, updateItemFromDb }
    );

    console.log("PayPal one-time payment processed:", {
        transactionId: result.transaction._id,
        invoiceStatus: result.invoiceStatus,
        isNew: result.isNewTransaction,
    });

    return {
        status: "processed",
        transactionId: result.transaction._id.toString(),
        invoiceStatus: result.invoiceStatus,
    };
}

async function dispatchPaymentFailed(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult> {
    const {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        mapPaymentStatus = defaultMapStatus,
        models,
    } = deps;

    const raw = event.raw;
    const resource = readPayPalWebhookResource(raw);

    const referenceData = parsePaymentReference({
        referenceString: event.paymentReference ?? "",
        provider: "paypal",
    });

    if (!referenceData) {
        return { status: "error", message: "Invalid custom_id format" };
    }

    const { tenantId, invoiceId } = referenceData;

    const invoices = await getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: { _id: invoiceId, tenantId },
        models,
    });

    const invoice = invoices?.[0];
    if (!invoice) {
        return { status: "error", message: "Invoice not found", retryable: true };
    }

    const captureStatus = resource?.status ?? "DENIED";
    const transactionStatus = mapPaymentStatus(captureStatus);

    const result = await processPaymentWebhook(
        {
            tenantId,
            invoiceId,
            captureId: event.captureId,
            amount: event.amount ?? 0,
            currency: event.currency ?? "USD",
            status: transactionStatus,
            provider: "paypal",
            payerCustomerId: invoice.payerCustomerId.toString(),
            payerEmail: invoice.billToEmail,
            meta: raw,
            models,
        },
        { getDataFromDb, addItemToDb, updateItemFromDb }
    );

    return {
        status: "processed",
        transactionId: result.transaction._id.toString(),
        invoiceStatus: result.invoiceStatus,
    };
}

// ==================== REFUND / REVERSAL HELPERS ====================

type RefundDeps = {
    getDataFromDb: WebhookDispatchDeps["getDataFromDb"];
    updateItemFromDb: WebhookDispatchDeps["updateItemFromDb"];
    secureBroadcast: WebhookDispatchDeps["secureBroadcast"];
};

/** The stored capture transaction a refund/reversal applies to, and its tenant. */
type RefundTarget = { tenantId: string; transaction: StoredTransaction };

/**
 * Find the refunded/reversed capture's transaction by the provider payment id
 * from the verified event (PayPal: the refund's capture link; MP: the payment
 * id fetched with the verifying account), across tenants. Its tenant is the
 * owner; it must be one the verifying account may affect, and a parseable
 * reference naming another tenant is a mismatch. Never writes.
 */
async function resolveRefundTarget(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps,
    authority: WebhookAuthority,
    providerName: string
): Promise<RefundTarget | WebhookDispatchResult> {
    const label = event.type === "payment.refunded" ? "refund" : "reversal";
    const captureTxnId = event.captureId;
    if (!captureTxnId) {
        return { status: "error", message: `${label === "refund" ? "Refund" : "Reversal"} event missing capture reference` };
    }

    const matches = await findTransactionsByProviderPaymentId(
        { provider: providerName, providerPaymentId: captureTxnId },
        { getDataFromDb: deps.getDataFromDb, models: deps.models }
    );
    const [transaction] = matches;
    if (!transaction) {
        return { status: "error", message: `Transaction not found for ${label}`, retryable: true };
    }
    if (matches.length > 1) {
        console.error("[payments] Provider payment id matches transactions in several tenants", {
            provider: providerName,
            providerPaymentId: captureTxnId,
            tenantIds: matches.map((t) => String(t.tenantId)),
        });
        return { status: "error", message: `Ambiguous transaction for ${label}` };
    }

    const tenantId = String(transaction.tenantId);
    const claimedTenantId = referenceTenantId(event.paymentReference, providerName);
    const claimMismatch = claimedTenantId !== null && isObjectIdString(claimedTenantId) && claimedTenantId !== tenantId;
    if (claimMismatch || !(await authority.canAffectTenant(tenantId))) {
        logAuthorityMismatch(event, authority, claimMismatch ? `${claimedTenantId} (stored owner ${tenantId})` : tenantId);
        return { status: "error", message: AUTHORITY_MISMATCH_MESSAGE };
    }
    return { tenantId, transaction };
}

/** Mark the transaction's invoice refunded unless it already is; `wrote` = this call changed it. */
async function markInvoiceRefunded(
    transaction: StoredTransaction,
    tenantId: string,
    models: WebhookDispatchDeps["models"],
    deps: RefundDeps
): Promise<{ invoiceStatus?: "refunded"; wrote: boolean }> {
    const invoice = (
        await deps.getDataFromDb<InvoiceDoc>({
            category: "invoices",
            data: { _id: transaction.invoiceId, tenantId },
            models,
        })
    )?.[0];
    if (!invoice) return { wrote: false };
    if (invoice.status === "refunded") return { invoiceStatus: "refunded", wrote: false };

    assertWriteMatched(await deps.updateItemFromDb({
        category: "invoices",
        id: invoice._id.toString(),
        data: { status: "refunded" },
        models,
        filterValues: { tenantId, status: invoice.status },
    }), "refund invoice");
    await deps.secureBroadcast({
        event: "category:itemUpdated",
        category: "invoices",
        itemId: invoice._id.toString(),
        tenantId,
    });
    return { invoiceStatus: "refunded", wrote: true };
}

/** Amounts closer than this are equal (major units; covers float sums of cents). */
const REFUND_AMOUNT_EPSILON = 0.005;

/** Key of a refund: the provider's refund id, else the event id. */
function refundKey(entry: { refundId?: string; providerEventId?: string }): string | undefined {
    return entry.refundId ?? entry.providerEventId;
}

/**
 * Refunded on the payment so far, this refund included: the provider's
 * cumulative total alone when sent (authoritative), else the recorded
 * partials of OTHER refunds plus this amount. Undefined when the event has
 * no amounts (= a full refund).
 */
function cumulativeRefunded(event: CanonicalPaymentEvent, transaction: StoredTransaction): number | undefined {
    if (event.refundedTotal !== undefined) return event.refundedTotal;
    if (event.amount === undefined) return undefined;
    const key = refundKey(event);
    const earlier = (transaction.meta?.partialRefunds ?? [])
        .filter((entry) => refundKey(entry) !== key)
        .reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
    return earlier + event.amount;
}

/** This refund (same key) is already in `meta.partialRefunds`: a redelivery, or the same refund under another event type. */
function isPartialRefundRecorded(event: CanonicalPaymentEvent, transaction: StoredTransaction): boolean {
    const key = refundKey(event);
    return key !== undefined && (transaction.meta?.partialRefunds ?? []).some((entry) => refundKey(entry) === key);
}

/**
 * PayPal sends `*.REFUNDED` for partial refunds too. While the cumulative
 * refunded amount is below the charge, the refund is appended to the
 * transaction's `meta.partialRefunds[]` (CAS on its status) and the invoice
 * stays paid. Returns null when it is a full refund (handled by `handleRefund`).
 */
async function recordPartialRefund(
    event: CanonicalPaymentEvent,
    target: RefundTarget,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult | null> {
    const { tenantId, transaction } = target;
    if (transaction.status !== "refunded" && isPartialRefundRecorded(event, transaction)) {
        return { status: "already_processed", transactionId: transaction._id.toString(), message: "Partial refund already recorded" };
    }
    const refundedTotal = cumulativeRefunded(event, transaction);
    if (transaction.status === "refunded" || refundedTotal === undefined || typeof transaction.amount !== "number") return null;
    if (refundedTotal >= transaction.amount - REFUND_AMOUNT_EPSILON) return null;
    const entry: PartialRefundEntry = {
        providerEventId: event.providerEventId,
        ...(event.refundId ? { refundId: event.refundId } : {}),
        amount: event.amount ?? 0,
        refundedTotal,
    };
    // Compare-and-set on the status AND the recorded total read: a concurrent
    // partial refund recorded meanwhile makes this throw (claim released, the
    // provider retries) instead of losing one of the two from the cumulative.
    const recordedTotal = typeof transaction.meta?.refundedTotal === "number" ? transaction.meta.refundedTotal : null;
    assertWriteMatched(await deps.updateItemFromDb({
        category: "transactions",
        id: transaction._id.toString(),
        data: {},
        customUpdateField: {
            $addToSet: { "meta.partialRefunds": entry },
            $set: { "meta.refundedTotal": Math.max(recordedTotal ?? 0, refundedTotal) },
        },
        models: deps.models,
        filterValues: { tenantId, status: transaction.status, "meta.refundedTotal": recordedTotal },
    }), "partial refund transaction");
    await deps.secureBroadcast({ event: "category:itemUpdated", category: "transactions", itemId: transaction._id.toString(), tenantId });
    return {
        status: "processed",
        transactionId: transaction._id.toString(),
        message: `Partial refund recorded (${refundedTotal} of ${transaction.amount})`,
    };
}

async function handleRefund(
    event: CanonicalPaymentEvent,
    target: RefundTarget,
    models: WebhookDispatchDeps["models"],
    deps: RefundDeps
): Promise<WebhookDispatchResult> {
    const { updateItemFromDb, secureBroadcast } = deps;
    const { tenantId, transaction } = target;

    // Each step checks its own state, so a retry after a partial write (the
    // transaction refunded, the invoice write failed) finishes the invoice.
    const transactionWasRefunded = transaction.status === "refunded";
    if (!transactionWasRefunded) {
        assertWriteMatched(await updateItemFromDb({
            category: "transactions",
            id: transaction._id.toString(),
            data: { status: "refunded", meta: event.raw },
            models,
            filterValues: { tenantId, status: transaction.status },
        }), "refund transaction");
    }

    const { invoiceStatus, wrote } = await markInvoiceRefunded(transaction, tenantId, models, deps);
    if (transactionWasRefunded && !wrote) {
        return {
            status: "already_processed",
            transactionId: transaction._id.toString(),
            invoiceStatus: "refunded",
        };
    }

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "transactions",
        itemId: transaction._id.toString(),
        tenantId,
    });

    return {
        status: "processed",
        transactionId: transaction._id.toString(),
        invoiceStatus,
        message: "Refund processed",
    };
}

async function handleReversal(
    event: CanonicalPaymentEvent,
    target: RefundTarget,
    models: WebhookDispatchDeps["models"],
    deps: RefundDeps
): Promise<WebhookDispatchResult> {
    const { updateItemFromDb, secureBroadcast } = deps;
    const { tenantId, transaction } = target;

    // Reversals map to "failed". Invoice status is intentionally left untouched.
    assertWriteMatched(await updateItemFromDb({
        category: "transactions",
        id: transaction._id.toString(),
        data: { status: "failed", meta: event.raw },
        models,
        filterValues: { tenantId, status: transaction.status },
    }), "reversal transaction");

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "transactions",
        itemId: transaction._id.toString(),
        tenantId,
    });

    return {
        status: "processed",
        transactionId: transaction._id.toString(),
        message: "Payment reversal recorded",
    };
}

// ==================== DEFAULTS ====================

function defaultMapStatus(status: string): PaymentStatus {
    switch (status.toUpperCase()) {
        case "COMPLETED":
        case "APPROVED":
            return "paid";
        case "DENIED":
        case "DECLINED":
        case "FAILED":
            return "failed";
        case "REFUNDED":
            return "refunded";
        case "VOIDED":
            return "void";
        default:
            return "pending";
    }
}
