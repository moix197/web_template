/**
 * Provider-agnostic payment connector contract.
 *
 * Every payment provider (PayPal, MercadoPago, …) implements the
 * {@link PaymentProvider} interface so the rest of the platform can drive
 * one-time checkouts, subscription billing, and webhook processing without
 * knowing which provider is behind a given merchant account.
 *
 * This file is pure types — it introduces NO runtime behaviour. It is the
 * infrastructure prerequisite for the connector layer: the registry
 * (`registry.ts`) resolves provider factories that return objects shaped like
 * `PaymentProvider`, and `helpers/provider.ts#initializePaymentProvider`
 * returns this interface instead of a provider union.
 *
 * ----------------------------------------------------------------------------
 * Phase 2 wiring map — these helpers ALREADY EXIST; do NOT reimplement them.
 * The shared webhook dispatcher built in Phase 2 must consume them as-is:
 *   - processPaymentWebhook              → src/helpers/webhook.ts
 *   - updateSubscriptionFromWebhook      → src/helpers/webhook.ts
 *   - createRecurringInvoiceAndTransaction → src/helpers/webhook.ts
 *   - calculateProratedCharge / shouldProrate → src/helpers/proration.ts
 *   - calculatePeriodEnd / calculateDaysBetween / calculateDaysInInterval
 *                                        → src/helpers/periods.ts
 *   - findOrReturnExistingPaymentSession (dedup) → src/helpers/deduplication.ts
 * ----------------------------------------------------------------------------
 *
 * @package @moix197/payments
 */

import type { PaymentStatus } from "@moix197/helpers";
import type {
    CreateCheckoutSessionParams,
    CheckoutSessionResponse,
} from "./types";
import type { ProratedChargeResult } from "./helpers/proration";
import type {
    GetDataFromDb,
    MerchantAccountDoc,
    ModelRegistry,
    PlanDoc,
    UpdateItemFromDb,
} from "./documents";

/**
 * Result of capturing an authorized one-time payment.
 *
 * Normalized across providers — the underlying provider response (e.g.
 * `PayPalCaptureResponse`) is mapped into this shape by the provider's
 * `capturePayment` implementation.
 */
export interface CaptureResponse {
    /** Provider capture id (e.g. PayPal capture id) — used as `captureId` on the canonical event. */
    captureId: string;
    /** Normalized payment status from `statusTypes.ts`. */
    status: PaymentStatus;
    /** Captured amount as a number (major units). */
    amount: number;
    /** ISO-4217 currency code (e.g. "USD", "ARS"). */
    currency: string;
}

/**
 * Normalized payment status snapshot returned by `getPaymentDetails`.
 */
export interface PaymentDetails {
    /** Provider payment / order id. */
    paymentId: string;
    /** Normalized payment status from `statusTypes.ts`. */
    status: PaymentStatus;
    /** Amount as a number (major units), when the provider exposes it. */
    amount?: number;
    /** ISO-4217 currency code, when the provider exposes it. */
    currency?: string;
}

/**
 * Normalized subscription status snapshot returned by `getSubscriptionDetails`.
 */
export interface SubscriptionDetails {
    /** Provider subscription id (PayPal subscription id / MP PreApproval id). */
    providerSubscriptionId: string;
    /** Raw provider status string (provider-specific vocabulary). */
    status: string;
    /** Provider billing-plan id this subscription is bound to, when available. */
    billingPlanId?: string;
}

/**
 * Dependencies injected into `createSubscriptionPlan` so providers can read and
 * cache the provider-side billing-plan id on `Plan.meta` without importing the
 * DB layer directly (keeps providers unit-testable).
 */
export interface CreateSubscriptionPlanDeps {
    getDataFromDb: GetDataFromDb;
    updateItemFromDb: UpdateItemFromDb;
    models: ModelRegistry;
    /** Return URL for providers that bind one to the plan (none of the built-in providers read it). */
    backUrl?: string;
}

/** The `Plan` fields providers read to create a billing plan / subscription. */
export type BillablePlan = SubscriptionPlanInput &
    Pick<PlanDoc, "_id"> &
    Partial<Pick<PlanDoc, "tenantId" | "meta" | "desc">>;

/** The `Plan` fields providers read when creating a (prorated) subscription. */
export type SubscriptionPlanInput = Pick<PlanDoc, "name" | "price"> &
    Partial<Pick<PlanDoc, "currency" | "interval" | "intervalCount">>;

/**
 * Dependencies injected into `parseWebhookEvent`. MercadoPago needs to GET full
 * event details from its API and resolve our subscription `_id` from the
 * external reference, so the parser needs DB and tenant context.
 */
export interface ParseWebhookEventDeps {
    systemTenantId: string;
    models: ModelRegistry;
    getDataFromDb: GetDataFromDb;
}

/**
 * Parameters for creating a per-subscriber subscription.
 *
 * `proration` is populated on upgrades (Phase 6+). When present, the provider
 * creates a two-billing-cycle plan: trial cycle = prorated amount for remaining
 * days, then the regular plan price.
 *
 * Providers that do not implement proration must still accept the parameter
 * (optional) so the route can call `provider.createSubscription(params, proration)`
 * uniformly for all providers.
 */
export interface CreateSubscriptionParams {
    /** Undefined only when PayPal's create-plan response carried no id. */
    billingPlanId: string | undefined;
    /** The provider-side product id — required by PayPal for dynamic billing plans. */
    productId?: string;
    tenantId: string;
    /** Our MongoDB subscription `_id`, embedded into the provider external reference. */
    subscriptionId: string;
    successUrl: string;
    cancelUrl: string;
    payerEmail: string;
    /** Plan metadata needed by providers that create dynamic plans for proration. */
    plan?: SubscriptionPlanInput;
    /** Proration details — when present, provider creates a two-cycle prorated plan. */
    proration?: ProratedChargeResult;
}

// Re-export ProratedChargeResult so callers can import it from the interface module.
export type { ProratedChargeResult };

/**
 * Canonical, provider-agnostic webhook event.
 *
 * Each provider's `parseWebhookEvent` translates its native event vocabulary
 * into one of these. The shared dispatcher (Phase 2) acts ONLY on this shape,
 * so no DB-writing logic is provider-specific.
 *
 * `subscriptionId` is OUR MongoDB `_id`, resolved by the provider from the
 * external reference / `custom_id` (`"${systemTenantId}:${subscriptionId}"`).
 */
export interface CanonicalPaymentEvent {
    type:
        | "payment.completed"
        | "payment.failed"
        | "payment.refunded"
        | "payment.reversed"
        | "subscription.activated"
        | "subscription.cancelled"
        | "subscription.expired"
        | "subscription.suspended"
        | "subscription.payment_completed"
        | "subscription.payment_failed"
        | "ignored";
    /** Tenant the event belongs to (system tenant for platform billing). */
    tenantId: string;
    /**
     * Stable per-event id used for the `WebhookEvent` dedup unique index.
     * Undefined only when a PayPal body carries no string `id` (the claim insert
     * then fails schema validation, as it always has).
     */
    providerEventId: string | undefined;
    /** Provider subscription id (PayPal subscription id / MP PreApproval id). */
    providerSubscriptionId?: string;
    /** Invoice id resolved from the event, when applicable. */
    invoiceId?: string;
    /** Our MongoDB subscription `_id`, resolved from external_reference / custom_id. */
    subscriptionId?: string;
    /** Amount as a number (major units), when applicable. */
    amount?: number;
    /** ISO-4217 currency code, when applicable. */
    currency?: string;
    /**
     * What a subscription payment event is about, when the provider says so:
     * `proration` = the separate upgrade proration charge (MercadoPago
     * `:proration` Preference). A proration failure after the proration was
     * paid never suspends.
     */
    chargeKind?: "proration";
    /**
     * Refunds: what the provider says has been refunded on the original
     * payment so far, this refund included (PayPal `total_refunded_amount`).
     * `amount` is this refund alone. Both absent = a full refund.
     */
    refundedTotal?: number;
    /**
     * On `subscription.payment_completed`: part of this very payment was
     * refunded already (`amount`: the latest refund, `total`: all so far). For a
     * payment whose approval has no other message: it is recorded first, then the refund.
     */
    refunded?: { amount: number; total: number };
    /**
     * Refunds: the provider's id of THIS refund (PayPal refund resource id).
     * PayPal delivers one refund under several event types (e.g.
     * `PAYMENT.CAPTURE.REFUNDED` and `PAYMENT.REFUND.COMPLETED`, two event
     * ids): partial refunds are keyed by it so it is counted once. Absent →
     * the event id is the key.
     */
    refundId?: string;
    /** Provider capture / payment id, used to resolve invoices on refunds/reversals. */
    captureId?: string;
    /**
     * The payment's reference (`"<tenantId>:<id>"`, PayPal `custom_id` / MP
     * `external_reference`) from the signed payload or the provider API.
     * One-time payments: names the invoice. Refunds/reversals: a cross-check
     * only (the owner comes from the stored transaction). Always a CLAIM: its
     * tenant must be one the verifying account may affect.
     */
    paymentReference?: string;
    /**
     * Tenant named by the provider-side reference of a subscription event
     * (MP `external_reference` prefix). A claim, checked like `paymentReference`.
     */
    referenceTenantId?: string;
    /**
     * When the provider says the event happened (ISO 8601): PayPal's signed
     * `create_time`, MP's fetched `date_last_updated` / `last_modified`. Bounds
     * how long a "record not found" miss is retried.
     */
    occurredAt?: string;
    /** The untouched provider payload, for auditing/debugging. */
    raw: unknown;
}

/**
 * The contract every payment provider implements.
 *
 * All methods are async and normalized: callers never branch on provider type.
 * Providers that do not support a capability (e.g. MercadoPago one-time
 * payments) throw `new Error(...)` from the corresponding method rather than
 * silently no-op.
 *
 * @example
 * const provider = providerRegistry.resolve("paypal")({ merchantAccount, tenantId });
 * const session = await provider.createOneTimePayment(params);
 */
export interface PaymentProvider {
    /** Create a one-time checkout session and return its approval URL. */
    createOneTimePayment(
        params: CreateCheckoutSessionParams
    ): Promise<CheckoutSessionResponse>;

    /**
     * Capture a previously authorized one-time payment. Throws
     * `CaptureRejectedError` when the provider refused it (no money moved);
     * after any other error the outcome is unknown and `findCapture` tells.
     */
    capturePayment(orderId: string): Promise<CaptureResponse>;

    /** The capture an order already has, or null when it has none. Throws `OrderNotFoundError` for an order it does not know. */
    findCapture(orderId: string): Promise<CaptureResponse | null>;

    /** Fetch the current status of a one-time payment. */
    getPaymentDetails(paymentId: string): Promise<PaymentDetails>;

    /**
     * Idempotently create or retrieve the provider-side billing plan for a
     * `Plan`, caching its id in `Plan.meta`.
     */
    createSubscriptionPlan(
        plan: BillablePlan,
        deps: CreateSubscriptionPlanDeps
    ): Promise<{ billingPlanId: string | undefined; productId?: string }>;

    /**
     * Create a per-subscriber subscription and return its approval URL.
     *
     * For MercadoPago upgrades (proration present), BOTH fields are populated:
     *   - `approvalUrl`         — the PreApproval `init_point` for the recurring subscription.
     *   - `prorationChargeUrl`  — the one-off Checkout Pro `init_point` for the prorated
     *                             difference (charged immediately, before the recurring cycle
     *                             begins). The frontend sequences these two redirects.
     *
     * For all other scenarios (new subscription, downgrade, PayPal in all cases),
     * `prorationChargeUrl` is `undefined`. PayPal handles proration natively via a
     * two-billing-cycle plan (TRIAL + REGULAR), so no separate checkout URL is needed.
     */
    createSubscription(
        params: CreateSubscriptionParams
    ): Promise<{ subscriptionId: string; approvalUrl: string; prorationChargeUrl?: string }>;

    /** Fetch normalized details for a provider subscription. */
    getSubscriptionDetails(
        providerSubscriptionId: string
    ): Promise<SubscriptionDetails>;

    /** Cancel a provider subscription. */
    cancelSubscription(
        providerSubscriptionId: string,
        reason?: string
    ): Promise<void>;

    /**
     * Verify the authenticity of an inbound webhook. MUST return `false` when
     * the signing secret is absent — never silently accept unsigned webhooks.
     */
    verifyWebhookSignature(headers: WebhookHeaders, body: unknown): Promise<boolean>;

    /**
     * Translate a verified provider webhook into a {@link CanonicalPaymentEvent}.
     *
     * Async because MercadoPago must GET full event details from its API; on a
     * failed API call the implementation must throw so the route returns a
     * non-2xx status and the provider retries delivery.
     */
    parseWebhookEvent(
        headers: WebhookHeaders,
        body: unknown,
        deps: ParseWebhookEventDeps
    ): Promise<CanonicalPaymentEvent>;
}

/**
 * A provider factory resolved from the registry. Receives the decrypted
 * merchant account and the tenant it is scoped to, and returns a fully
 * constructed {@link PaymentProvider}.
 */
export type ProviderFactory = (deps: {
    merchantAccount: MerchantAccountDoc;
    tenantId: string;
}) => PaymentProvider;

/**
 * Inbound webhook request headers (lower-cased names by the route). Values are
 * untrusted: providers read only the headers they verify.
 */
export type WebhookHeaders = Record<string, string | undefined>;
