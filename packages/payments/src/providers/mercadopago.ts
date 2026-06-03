// MercadoPago provider — implements the PaymentProvider interface.
//
// Scope: PLATFORM subscription billing only (ARS, SYSTEM-tenant). One-time
// payments are intentionally unsupported in v1.
//
// SECURITY: this file owns MercadoPago webhook authenticity. The ONLY auth gate
// for the `[provider]` webhook route is `verifyWebhookSignature` — it performs
// REAL HMAC-SHA256 verification of the `x-signature` header (implemented in
// Phase 4 and NOT changed here). The MP SDK is imported here for subscription
// methods only; this file is reachable ONLY via `server.ts` (server-only),
// never via the client-safe `index.ts`.
import crypto from "crypto";
import { MercadoPagoConfig, PreApproval, PreApprovalPlan, Payment, Preference, User } from "mercadopago";
import type {
    PaymentProvider,
    CaptureResponse,
    PaymentDetails,
    SubscriptionDetails,
    CreateSubscriptionPlanDeps,
    ParseWebhookEventDeps,
    CanonicalPaymentEvent,
    CreateSubscriptionParams,
} from "../interface";
import type {
    MercadoPagoCredentials,
    CreateCheckoutSessionParams,
    CheckoutSessionResponse,
} from "../types";

// =========================================================================
// Internal helpers
// =========================================================================

/**
 * Parse `external_reference` in one of two formats:
 *   - Standard recurring:  `"${systemTenantId}:${subscriptionId}"`
 *   - Proration one-off:   `"${systemTenantId}:${subscriptionId}:proration"`
 *
 * Returns null if the format is invalid.
 * `isProration` is true for the `:proration`-suffixed format.
 */
function parseExternalReference(
    externalReference: string | undefined | null
): { systemTenantId: string; subscriptionId: string; isProration: boolean } | null {
    if (!externalReference || !externalReference.includes(":")) return null;
    const parts = externalReference.split(":");
    if (parts.length < 2) return null;
    const systemTenantId = parts[0];
    // parts[1] is subscriptionId; parts[2] (if present) is "proration"
    const subscriptionId = parts[1];
    const isProration = parts.length >= 3 && parts[2] === "proration";
    if (!systemTenantId || !subscriptionId) return null;
    return { systemTenantId, subscriptionId, isProration };
}

// =========================================================================
// MercadoPagoProvider
// =========================================================================

export class MercadoPagoProvider implements PaymentProvider {
    private credentials: MercadoPagoCredentials;
    private tenantId: string;
    private mode: "sandbox" | "live";

    // =========================================================================
    // Credential validation (Phase 6)
    // =========================================================================

    /**
     * Validate MercadoPago credentials by calling GET /users/me via the SDK's
     * `User` client. This is a read-only, no-charge, access-token-scope-only
     * probe — the lightest safe API call available in the mercadopago SDK.
     *
     * Confirmation: (1) GET /users/me triggers NO charge; (2) it requires only
     * the access_token scope — no additional OAuth scopes needed.
     *
     * Returns `{ ok: true }` on success; `{ ok: false, error: message }` on any
     * error. Never throws — callers receive a typed result.
     */
    static async validateCredentials(
        credentials: MercadoPagoCredentials
    ): Promise<{ ok: boolean; error?: string }> {
        try {
            const client = new MercadoPagoConfig({
                accessToken: credentials.mp_access_token,
            });
            await new User(client).get();
            return { ok: true };
        } catch (err: any) {
            return { ok: false, error: err?.message ?? "MercadoPago credential validation failed" };
        }
    }

    constructor(
        credentials: MercadoPagoCredentials,
        tenantId: string,
        mode: "sandbox" | "live" = "sandbox"
    ) {
        this.credentials = credentials ?? ({} as MercadoPagoCredentials);
        this.tenantId = tenantId;
        this.mode = mode;
    }

    /** Build a MercadoPagoConfig from stored credentials. */
    private buildConfig(): MercadoPagoConfig {
        return new MercadoPagoConfig({
            accessToken: this.credentials.mp_access_token,
        });
    }

    // =========================================================================
    // Webhook authenticity — REAL HMAC-SHA256 x-signature verification
    // DO NOT MODIFY — implemented and security-reviewed in Phase 4.
    // =========================================================================

    /**
     * Verify a MercadoPago webhook by recomputing the HMAC-SHA256 of the
     * canonical manifest and comparing it to the `v1` value in the
     * `x-signature` header using a timing-safe comparison.
     *
     * Algorithm (MercadoPago `x-signature` spec):
     *   1. Guard: if `mp_webhook_secret` is absent/empty → return false.
     *      NEVER fall through to unsigned acceptance.
     *   2. Parse `x-signature` (`ts=<epoch>,v1=<hex>`) into `ts` and `v1`.
     *   3. Read `data.id` from the body and `x-request-id` from the headers.
     *   4. Build the manifest `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`.
     *   5. Compute HMAC-SHA256(manifest, secret) (hex).
     *   6. Compare to `v1` with `crypto.timingSafeEqual` — NEVER `===`.
     *   7. Return false on any missing field / length mismatch / failed compare.
     *
     * SECURITY: `mp_webhook_secret` is never logged or returned.
     */
    async verifyWebhookSignature(headers: any, body: any): Promise<boolean> {
        // (1) Missing-secret guard — reject, do not accept unsigned.
        const secret = this.credentials?.mp_webhook_secret;
        if (!secret || typeof secret !== "string" || secret.length === 0) {
            return false;
        }

        // (2) Parse the x-signature header.
        const signatureHeader = this.readHeader(headers, "x-signature");
        if (!signatureHeader) {
            return false;
        }

        const { ts, v1 } = this.parseSignatureHeader(signatureHeader);
        if (!ts || !v1) {
            return false;
        }

        // (3) Extract data.id and x-request-id.
        const dataId = body?.data?.id;
        const requestId = this.readHeader(headers, "x-request-id");
        if (dataId === undefined || dataId === null || !requestId) {
            return false;
        }

        // (4) Build the manifest exactly as MercadoPago specifies.
        const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;

        // (5) Compute HMAC-SHA256(manifest, secret) → hex.
        const computed = crypto
            .createHmac("sha256", secret)
            .update(manifest)
            .digest("hex");

        // (6 + 7) Timing-safe compare. Buffers must be equal length, otherwise
        // timingSafeEqual throws — so length-check first and reject on mismatch.
        return this.timingSafeEqualHex(computed, v1);
    }

    /**
     * Parse the MercadoPago `x-signature` header (`ts=<epoch>,v1=<hex>`).
     * Returns empty strings for any part that is absent.
     */
    private parseSignatureHeader(header: string): { ts: string; v1: string } {
        let ts = "";
        let v1 = "";
        for (const part of header.split(",")) {
            const [rawKey, ...rest] = part.split("=");
            const key = rawKey?.trim();
            const value = rest.join("=").trim();
            if (key === "ts") ts = value;
            else if (key === "v1") v1 = value;
        }
        return { ts, v1 };
    }

    /**
     * Case-insensitive header read. The route lowercases header keys, but guard
     * against either casing so the provider is robust in isolation.
     */
    private readHeader(headers: any, name: string): string {
        if (!headers) return "";
        const lower = name.toLowerCase();
        const direct = headers[name] ?? headers[lower];
        if (typeof direct === "string") return direct;
        for (const key of Object.keys(headers)) {
            if (key.toLowerCase() === lower) {
                const value = headers[key];
                return typeof value === "string" ? value : "";
            }
        }
        return "";
    }

    /**
     * Constant-time hex-string comparison. Rejects (returns false) when the
     * decoded buffers differ in length, since `timingSafeEqual` throws on
     * unequal-length inputs. Uses `crypto.timingSafeEqual` — NEVER `===`.
     */
    private timingSafeEqualHex(a: string, b: string): boolean {
        let bufA: Buffer;
        let bufB: Buffer;
        try {
            bufA = Buffer.from(a, "hex");
            bufB = Buffer.from(b, "hex");
        } catch {
            return false;
        }
        if (bufA.length === 0 || bufB.length === 0) return false;
        if (bufA.length !== bufB.length) return false;
        return crypto.timingSafeEqual(bufA, bufB);
    }

    // =========================================================================
    // Webhook parsing — REAL implementation (Phase 5)
    // =========================================================================

    /**
     * Translate a verified MercadoPago webhook into a CanonicalPaymentEvent.
     *
     * MP webhooks carry only `data.id`; full details require a GET to the MP API.
     * If the GET fails, this method throws so the caller's apiHandler returns a
     * non-2xx status and the MP delivery service retries the webhook.
     *
     * providerEventId stability:
     *   - subscription_preapproval: data.id from the webhook body (the PreApproval id)
     *   - subscription_authorized_payment: the fetched Payment's `id` field (numeric,
     *     stringified). Using the payment id (not the webhook data.id) makes the
     *     dedup key stable across webhook retries that may carry different request ids.
     *
     * Webhook-before-session race: the dispatcher's updateSubscriptionFromWebhook
     * throws "Subscription not found" if no CheckoutSession/Subscription record exists
     * yet. That throw propagates to the route, which returns non-2xx, causing MP to
     * retry. No silent drop. (See webhookDispatcher.ts and webhook.ts.)
     */
    async parseWebhookEvent(
        _headers: any,
        body: any,
        deps: ParseWebhookEventDeps
    ): Promise<CanonicalPaymentEvent> {
        const { systemTenantId } = deps;
        const eventType: string = body?.type ?? "";
        const dataId: string =
            body?.data?.id !== undefined && body?.data?.id !== null
                ? String(body.data.id)
                : "";

        // subscription_preapproval — GET PreApproval to read status + external_reference
        if (eventType === "subscription_preapproval") {
            return this.parsePreApprovalEvent(dataId, systemTenantId, body);
        }

        // subscription_authorized_payment — GET Payment to read amount + external_reference
        if (eventType === "subscription_authorized_payment") {
            return this.parseAuthorizedPaymentEvent(dataId, systemTenantId, body);
        }

        // payment — one-off Checkout Pro payment (used for prorated difference)
        // external_reference ends in ":proration" → record as subscription.payment_completed.
        // A rejected proration payment (status != approved) → subscription.payment_failed.
        if (eventType === "payment") {
            return this.parseOneOffPaymentEvent(dataId, systemTenantId, body);
        }

        // All other event types → ignored
        return {
            type: "ignored",
            tenantId: systemTenantId,
            providerEventId: dataId,
            raw: body,
        };
    }

    /**
     * Parse a `subscription_preapproval` webhook event.
     *
     * providerEventId = data.id from the webhook body (the PreApproval id).
     * Throws if the GET to the MP API fails.
     */
    private async parsePreApprovalEvent(
        preApprovalId: string,
        systemTenantId: string,
        rawBody: unknown
    ): Promise<CanonicalPaymentEvent> {
        const config = this.buildConfig();
        const preApprovalClient = new PreApproval(config);

        let preApproval: Awaited<ReturnType<PreApproval["get"]>>;
        try {
            preApproval = await preApprovalClient.get({ id: preApprovalId });
        } catch (err: any) {
            throw new Error(
                `MercadoPago: failed to GET PreApproval ${preApprovalId}: ${err?.message ?? err}`
            );
        }

        const mpStatus = preApproval.status ?? "";
        const externalRef = preApproval.external_reference ?? "";

        const parsed = parseExternalReference(externalRef);
        // subscriptionId from external_reference (may be undefined if not set yet)
        const subscriptionId = parsed?.subscriptionId;

        const canonicalType = this.mapPreApprovalStatusToEventType(mpStatus);

        return {
            type: canonicalType,
            tenantId: systemTenantId,
            providerEventId: preApprovalId, // stable: the PreApproval id from webhook body
            providerSubscriptionId: preApprovalId, // dispatcher looks up CheckoutSession by this
            subscriptionId,
            raw: rawBody,
        };
    }

    /**
     * Parse a `subscription_authorized_payment` webhook event.
     *
     * providerEventId = the fetched Payment's numeric id (stringified) — stable
     * across webhook retries because it is the payment's own id, not a request id.
     * Throws if the GET to the MP API fails.
     */
    private async parseAuthorizedPaymentEvent(
        paymentId: string,
        systemTenantId: string,
        rawBody: unknown
    ): Promise<CanonicalPaymentEvent> {
        const config = this.buildConfig();
        const paymentClient = new Payment(config);

        let payment: Awaited<ReturnType<Payment["get"]>>;
        try {
            payment = await paymentClient.get({ id: paymentId });
        } catch (err: any) {
            throw new Error(
                `MercadoPago: failed to GET Payment ${paymentId}: ${err?.message ?? err}`
            );
        }

        // payment.id is numeric; stringify for use as providerEventId
        const stablePaymentId = payment.id !== undefined ? String(payment.id) : paymentId;
        const amount = payment.transaction_amount ?? 0;
        const currency = payment.currency_id ?? "ARS";
        const externalRef = payment.external_reference ?? "";

        const parsed = parseExternalReference(externalRef);
        const subscriptionId = parsed?.subscriptionId;
        const mpStatus = (payment.status ?? "").toLowerCase();

        // A recurring charge that did not succeed → subscription.payment_failed → dispatcher
        // suspends the subscription. This covers rejected and cancelled charges, and also a
        // `refunded` recurring charge: a refund here means the period's payment effectively did
        // not stand, so the subscription must be suspended rather than treated as a money-back
        // refund. (Standalone refunds arrive as `payment`/`payment.updated` events and are routed
        // to `payment.refunded` by parseOneOffPaymentEvent — not through this recurring path.)
        // The dispatcher's dispatchSubscriptionSuspended path supports direct subscriptionId
        // lookup (no providerSubscriptionId required) for exactly this case.
        if (mpStatus === "rejected" || mpStatus === "cancelled" || mpStatus === "refunded") {
            return {
                type: "subscription.payment_failed",
                tenantId: systemTenantId,
                providerEventId: stablePaymentId,
                subscriptionId,
                amount,
                currency,
                raw: rawBody,
            };
        }

        // The MP Payment response does NOT expose the PreApproval id, so we cannot
        // populate providerSubscriptionId for recurring-charge events. Instead we
        // resolve our own subscription _id from external_reference (systemTenantId:
        // subscriptionId) and leave providerSubscriptionId undefined. The dispatcher's
        // subscription.payment_completed path (webhookDispatcher.ts,
        // dispatchSubscriptionPaymentCompleted) supports a direct subscriptionId
        // lookup when providerSubscriptionId is absent — added for MP in this phase.

        return {
            type: "subscription.payment_completed",
            tenantId: systemTenantId,
            providerEventId: stablePaymentId,
            subscriptionId, // our MongoDB subscription _id (from external_reference)
            amount,
            currency,
            captureId: stablePaymentId, // used for idempotency in createRecurringInvoiceAndTransaction
            raw: rawBody,
        };
    }

    /**
     * Parse a `payment` webhook event from a one-off Checkout Pro Preference
     * OR a standalone payment with a refund/chargeback status.
     *
     * Three distinct cases are handled:
     *
     * 1. Proration Preference payment (external_reference ends in ":proration"):
     *    - approved → `subscription.payment_completed` (records the prorated charge)
     *    - all other statuses → `subscription.payment_failed`
     *
     * 2. Refund (status === "refunded"):
     *    → `payment.refunded` with captureId = stablePaymentId so the dispatcher
     *      can look up the original transaction and mark both it and its invoice
     *      refunded. Works for both subscription-invoice and one-time-invoice contexts
     *      — the dispatcher resolves the invoice from the transaction record, not
     *      from a subscription lookup.
     *
     * 3. Chargeback (status === "charged_back"):
     *    → `payment.reversed` with captureId = stablePaymentId so the dispatcher
     *      marks the transaction failed without touching the invoice.
     *
     * 4. Non-proration payment with any other status → `ignored` (not our event).
     *
     * Throws if the GET to the MP API fails (causes non-2xx → MP retry).
     */
    private async parseOneOffPaymentEvent(
        paymentId: string,
        systemTenantId: string,
        rawBody: unknown
    ): Promise<CanonicalPaymentEvent> {
        const config = this.buildConfig();
        const paymentClient = new Payment(config);

        let payment: Awaited<ReturnType<Payment["get"]>>;
        try {
            payment = await paymentClient.get({ id: paymentId });
        } catch (err: any) {
            throw new Error(
                `MercadoPago: failed to GET Payment ${paymentId}: ${err?.message ?? err}`
            );
        }

        const stablePaymentId = payment.id !== undefined ? String(payment.id) : paymentId;
        const mpStatus = (payment.status ?? "").toLowerCase();

        // Case 2: Refund — marks original transaction + invoice refunded.
        // captureId = stablePaymentId because MP uses the original payment id
        // as the refund reference (there is no separate refund id in webhooks).
        if (mpStatus === "refunded") {
            return {
                type: "payment.refunded",
                tenantId: systemTenantId,
                providerEventId: stablePaymentId,
                captureId: stablePaymentId,
                raw: rawBody,
            };
        }

        // Case 3: Chargeback — marks transaction failed; invoice left untouched.
        if (mpStatus === "charged_back") {
            return {
                type: "payment.reversed",
                tenantId: systemTenantId,
                providerEventId: stablePaymentId,
                captureId: stablePaymentId,
                raw: rawBody,
            };
        }

        const externalRef = payment.external_reference ?? "";
        const parsed = parseExternalReference(externalRef);

        // Case 1: Only handle proration Preference events from here on.
        // Non-proration payment with any other status → ignored (not our event).
        if (!parsed || !parsed.isProration) {
            return {
                type: "ignored",
                tenantId: systemTenantId,
                providerEventId: stablePaymentId,
                raw: rawBody,
            };
        }

        const { subscriptionId } = parsed;
        const amount = payment.transaction_amount ?? 0;
        const currency = payment.currency_id ?? "ARS";

        // approved → record the prorated charge; any other status → payment_failed
        if (mpStatus === "approved") {
            return {
                type: "subscription.payment_completed",
                tenantId: systemTenantId,
                providerEventId: stablePaymentId,
                subscriptionId,
                amount,
                currency,
                captureId: stablePaymentId,
                raw: rawBody,
            };
        }

        return {
            type: "subscription.payment_failed",
            tenantId: systemTenantId,
            providerEventId: stablePaymentId,
            subscriptionId,
            amount,
            currency,
            raw: rawBody,
        };
    }

    /**
     * Map MP PreApproval status to a canonical event type.
     * Unknown statuses map to "ignored".
     */
    private mapPreApprovalStatusToEventType(
        mpStatus: string
    ): CanonicalPaymentEvent["type"] {
        switch (mpStatus) {
            case "authorized":
                return "subscription.activated";
            case "cancelled":
                return "subscription.cancelled";
            case "paused":
                return "subscription.suspended";
            default:
                return "ignored";
        }
    }

    /**
     * Map a raw MP payment/subscription status string to a subscription status string.
     *
     * Target string validation against statusTypes.ts:
     *   - "active"       → LifecycleStatus ✓ (also used as subscription status in models.ts)
     *   - "pending"      → PaymentStatus ✓ (also used as subscription status)
     *   - "suspended"    → subscription status enum in models.ts ✓
     *   - "cancelled"    → subscription status enum in models.ts ✓
     *
     * NOTE: "payment_session_pending" is NOT in PaymentStatusValues — it is a
     * domain-specific subscription status defined in the Subscription model enum.
     * The plan mentions mapping "pending → payment_session_pending" but that string
     * is only valid as a subscription status, not a PaymentStatus. This method is
     * not currently called from the dispatcher (which uses subscription statuses
     * directly). Keeping the mapping here for reference but noting the constraint.
     */
    mapPaymentStatus(
        mpStatus: string
    ): string {
        switch (mpStatus) {
            case "authorized":
                return "active";
            case "pending":
                // "payment_session_pending" is a valid subscription status (in model enum)
                // but NOT in PaymentStatusValues. For PaymentStatus contexts use "pending".
                return "pending";
            case "paused":
                return "suspended";
            case "cancelled":
                return "cancelled";
            default:
                return "pending";
        }
    }

    // =========================================================================
    // Subscription plan — idempotent PreApprovalPlan creation (Phase 5)
    // =========================================================================

    /**
     * Idempotently create or retrieve the MercadoPago PreApprovalPlan for a Plan.
     *
     * Caches the PreApprovalPlan id in `plan.meta.mercadopago_billing_plan_id`.
     *
     * ARS-only guard: MP subscriptions require ARS currency. Throws immediately
     * for any other currency.
     *
     * ROLLBACK NOTE: if PreApproval.create() throws AFTER a fresh PreApprovalPlan
     * was created, the plan id has already been written to plan.meta. Do NOT attempt
     * to delete it — the next call reuses the cached id idempotently. No rollback needed.
     */
    async createSubscriptionPlan(
        plan: any,
        deps: CreateSubscriptionPlanDeps
    ): Promise<{ billingPlanId: string; productId?: string }> {
        // ARS-only guard — MP subscriptions require ARS currency.
        if (plan.currency !== "ARS") {
            throw new Error("MercadoPago subscriptions require ARS currency");
        }

        const { updateItemFromDb, models, backUrl } = deps;

        // Return cached id if already created
        const existingPlanId = plan.meta?.mercadopago_billing_plan_id;
        if (existingPlanId) {
            return { billingPlanId: existingPlanId, productId: undefined };
        }

        // Map plan interval to MP frequency_type
        const frequencyTypeMapping: Record<string, string> = {
            month: "months",
            year: "years",
            week: "weeks",
            day: "days",
        };
        const frequencyType = frequencyTypeMapping[plan.interval] ?? "months";

        // Use today's day-of-month for billing_day.
        // Using new Date() is acceptable in runtime code — tests that need
        // deterministic billing_day should mock the MP SDK call directly.
        const billingDay = new Date().getDate();

        const config = this.buildConfig();
        const preApprovalPlanClient = new PreApprovalPlan(config);

        const result = await preApprovalPlanClient.create({
            body: {
                reason: plan.name,
                back_url: backUrl,
                auto_recurring: {
                    frequency: plan.intervalCount ?? 1,
                    frequency_type: frequencyType,
                    transaction_amount: plan.price,
                    currency_id: "ARS",
                    billing_day: billingDay,
                    billing_day_proportional: true,
                },
            },
        });

        const billingPlanId = result.id;
        if (!billingPlanId) {
            throw new Error("MercadoPago: PreApprovalPlan.create() returned no id");
        }

        // Persist the billing plan id to plan.meta so subsequent calls reuse it.
        // Following the same pattern as PayPalProvider.createSubscriptionPlan —
        // direct meta update without validateValuesFromDataModelAndReturnOnlyValidOnes,
        // consistent with existing plan meta update patterns in this package.
        const updatedMeta = {
            ...plan.meta,
            mercadopago_billing_plan_id: billingPlanId,
        };
        await updateItemFromDb({
            category: "plans",
            id: plan._id.toString(),
            data: { meta: updatedMeta },
            models,
        });

        return { billingPlanId, productId: undefined };
    }

    // =========================================================================
    // Subscription — PreApproval creation (Phase 5)
    // =========================================================================

    /**
     * Create a MercadoPago PreApproval (per-subscriber subscription record).
     *
     * Sets external_reference to `"${systemTenantId}:${subscriptionId}"` so the
     * webhook parser can resolve our MongoDB subscription _id from the event.
     *
     * PRORATION — Option B (Phase 6): when `params.proration` is present and
     * `daysRemaining > 0`, TWO things are created:
     *
     *   1. A recurring `PreApprovalPlan` + `PreApproval` at the FULL new plan
     *      price (`plan.price`), with `free_trial = { frequency: daysRemaining,
     *      frequency_type: "days" }` so the first FULL recurring charge lands at
     *      the next period boundary. The `free_trial` period is NOT a free ride —
     *      the customer pays the prorated difference via (2) below.
     *
     *   2. A one-off Checkout Pro `Preference` for `proration.proratedAmount`.
     *      Its `external_reference` is `"${tenantId}:${subscriptionId}:proration"`
     *      so the webhook parser can distinguish it from recurring charges.
     *      Its `init_point` is returned as `prorationChargeUrl`.
     *
     * The frontend sequences the two redirects: prorationChargeUrl first (customer
     * pays the immediate prorated charge), then approvalUrl (customer authorises
     * the recurring PreApproval).
     *
     * When `params.proration` is absent, the standard (non-prorated) plan is used
     * and `prorationChargeUrl` is `undefined`.
     *
     * Returns:
     *   { subscriptionId: preApproval.id, approvalUrl, prorationChargeUrl? }
     */
    async createSubscription(
        params: CreateSubscriptionParams
    ): Promise<{ subscriptionId: string; approvalUrl: string; prorationChargeUrl?: string }> {
        const {
            billingPlanId,
            tenantId,
            subscriptionId,
            successUrl,
            cancelUrl,
            payerEmail,
            proration,
            plan,
        } = params;

        // Determine the effective plan id.
        // For prorated upgrades, create a dynamic PreApprovalPlan at the FULL price
        // with a free_trial for the remaining days (first full charge lands at period boundary).
        let effectivePlanId = billingPlanId;
        let prorationChargeUrl: string | undefined;

        if (proration && proration.daysRemaining > 0 && plan) {
            effectivePlanId = await this.createProratedPlan(proration, plan, successUrl);

            // Create a one-off Checkout Pro Preference for the prorated difference.
            prorationChargeUrl = await this.createProrationPreference({
                tenantId,
                subscriptionId,
                proratedAmount: proration.proratedAmount,
                currency: (plan.currency ?? "ARS") as string,
                planName: plan.name as string,
                successUrl,
                cancelUrl,
            });
        }

        const config = this.buildConfig();
        const preApprovalClient = new PreApproval(config);

        const result = await preApprovalClient.create({
            body: {
                preapproval_plan_id: effectivePlanId,
                external_reference: `${tenantId}:${subscriptionId}`,
                back_url: successUrl,
                ...(payerEmail ? { payer_email: payerEmail } : {}),
            },
        });

        if (!result.id) {
            throw new Error("MercadoPago: PreApproval.create() returned no id");
        }
        if (!result.init_point) {
            throw new Error("MercadoPago: PreApproval.create() returned no init_point");
        }

        return {
            subscriptionId: result.id, // MP PreApproval id → stored as checkoutSession.providerSessionId
            approvalUrl: result.init_point,
            prorationChargeUrl,
        };
    }

    /**
     * Create a dynamic PreApprovalPlan for a prorated upgrade (Option B).
     *
     * Recurring `auto_recurring.transaction_amount = plan.price` (FULL new price).
     * `free_trial = { frequency: daysRemaining, frequency_type: "days" }` ensures
     * the first FULL recurring charge lands at the next period boundary.
     * The customer pays the prorated difference separately via a one-off Preference.
     *
     * NOTE: this plan is NOT cached in plan.meta (it is per-subscription and
     * disposable). The base plan id in plan.meta continues to be used for
     * non-prorated subscriptions on the same plan.
     */
    private async createProratedPlan(
        proration: NonNullable<CreateSubscriptionParams["proration"]>,
        plan: any,
        backUrl: string
    ): Promise<string> {
        const frequencyTypeMapping: Record<string, string> = {
            month: "months",
            year: "years",
            week: "weeks",
            day: "days",
        };
        const regularFrequencyType = frequencyTypeMapping[plan.interval] ?? "months";
        const regularFrequencyCount = plan.intervalCount ?? 1;

        const config = this.buildConfig();
        const preApprovalPlanClient = new PreApprovalPlan(config);

        const result = await preApprovalPlanClient.create({
            body: {
                reason: `${plan.name} (Prorated Upgrade)`,
                back_url: backUrl,
                auto_recurring: {
                    frequency: regularFrequencyCount,
                    frequency_type: regularFrequencyType,
                    // FULL new plan price — NOT the prorated difference.
                    // The recurring subscription charges the customer the full amount
                    // from the first recurring invoice (after the free_trial period ends).
                    transaction_amount: plan.price,
                    currency_id: (plan.currency ?? "ARS") as string,
                    billing_day: new Date().getDate(),
                    billing_day_proportional: true,
                    // free_trial defers the first FULL charge by daysRemaining days,
                    // aligning it to the next period boundary. The customer pays the
                    // prorated difference up front via the one-off Preference (NOT free).
                    //
                    // SDK type: AutoRecurring.free_trial: { frequency, frequency_type }
                    // Ref: mercadopago/dist/clients/preApprovalPlan/commonTypes.d.ts
                    free_trial: {
                        frequency: proration.daysRemaining,
                        frequency_type: "days",
                    },
                },
            },
        });

        const dynamicPlanId = result.id;
        if (!dynamicPlanId) {
            throw new Error(
                "MercadoPago: PreApprovalPlan.create() returned no id for prorated plan"
            );
        }

        return dynamicPlanId;
    }

    /**
     * Create a one-off Checkout Pro Preference for the prorated amount.
     *
     * external_reference = `"${tenantId}:${subscriptionId}:proration"` so the
     * `payment` webhook handler can distinguish this from recurring charges and
     * record it against the correct subscription.
     *
     * Returns the Preference `init_point` (the customer's checkout URL).
     */
    private async createProrationPreference(params: {
        tenantId: string;
        subscriptionId: string;
        proratedAmount: number;
        currency: string;
        planName: string;
        successUrl: string;
        cancelUrl: string;
    }): Promise<string> {
        const {
            tenantId,
            subscriptionId,
            proratedAmount,
            currency,
            planName,
            successUrl,
            cancelUrl,
        } = params;

        const config = this.buildConfig();
        const preferenceClient = new Preference(config);

        const result = await preferenceClient.create({
            body: {
                items: [
                    {
                        id: `proration-${subscriptionId}`,
                        title: `Prorated upgrade to ${planName}`,
                        quantity: 1,
                        unit_price: proratedAmount,
                        currency_id: currency,
                    },
                ],
                // external_reference encodes tenantId:subscriptionId:proration so
                // parseOneOffPaymentEvent can route the webhook to the right subscription.
                external_reference: `${tenantId}:${subscriptionId}:proration`,
                back_urls: {
                    success: successUrl,
                    failure: cancelUrl,
                    pending: successUrl,
                },
                auto_return: "approved",
            },
        });

        if (!result.init_point) {
            throw new Error(
                "MercadoPago: Preference.create() returned no init_point for prorated charge"
            );
        }

        return result.init_point;
    }

    // =========================================================================
    // Subscription management (Phase 5)
    // =========================================================================

    async getSubscriptionDetails(
        providerSubscriptionId: string
    ): Promise<SubscriptionDetails> {
        const config = this.buildConfig();
        const preApprovalClient = new PreApproval(config);

        const result = await preApprovalClient.get({ id: providerSubscriptionId });

        return {
            providerSubscriptionId: result.id ?? providerSubscriptionId,
            status: result.status ?? "unknown",
            billingPlanId: undefined,
        };
    }

    async cancelSubscription(
        providerSubscriptionId: string,
        _reason?: string
    ): Promise<void> {
        const config = this.buildConfig();
        const preApprovalClient = new PreApproval(config);

        await preApprovalClient.update({
            id: providerSubscriptionId,
            body: { status: "cancelled" },
        });
    }

    // =========================================================================
    // One-time payments — unsupported in v1
    // =========================================================================

    async createOneTimePayment(
        _params: CreateCheckoutSessionParams
    ): Promise<CheckoutSessionResponse> {
        throw new Error("MercadoPago: one-time payments not supported in v1");
    }

    async capturePayment(_orderId: string): Promise<CaptureResponse> {
        throw new Error("MercadoPago: one-time payments not supported in v1");
    }

    async getPaymentDetails(_paymentId: string): Promise<PaymentDetails> {
        throw new Error("MercadoPago: one-time payments not supported in v1");
    }
}
