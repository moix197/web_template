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
import { MercadoPagoConfig, Invoice, PreApproval, Payment, Preference, User } from "mercadopago";
import { isObjectIdString } from "@moix197/helpers";
import type {
    PaymentProvider,
    CaptureResponse,
    PaymentDetails,
    SubscriptionDetails,
    CreateSubscriptionPlanDeps,
    ParseWebhookEventDeps,
    CanonicalPaymentEvent,
    CreateSubscriptionParams,
    BillablePlan,
    WebhookHeaders,
} from "../interface";
import { isRecord } from "../documents";
import type {
    MercadoPagoCredentials,
    CreateCheckoutSessionParams,
    CheckoutSessionResponse,
} from "../types";

// =========================================================================
// Internal helpers
// =========================================================================

/**
 * Maximum accepted age (either direction) of the `ts` in a MercadoPago
 * `x-signature` header. Wide on purpose: MP retries may reuse the original
 * `ts`, and a short window would drop real updates. Replays inside the window
 * are absorbed by the dispatcher's WebhookEvent dedup (90-day TTL), and
 * `parseWebhookEvent` always re-fetches current state from the MP API.
 */
export const MERCADOPAGO_SIGNATURE_MAX_AGE_MS = 72 * 60 * 60 * 1000;

/**
 * SDK 2 request budget, pinned because SDK 3 raised the defaults (timeout 60s,
 * 3 retries, also on 429), which would stretch webhook handling past
 * serverless limits. Writes keep one SDK-generated idempotency key across retries.
 */
const MERCADOPAGO_REQUEST_OPTIONS: NonNullable<MercadoPagoConfig["options"]> = {
    timeout: 10_000,
    maxRetries: 2,
    retryOn: [500, 502, 503, 504],
};

/**
 * MP payment statuses that are a failed charge. `pending` / `in_process` /
 * `authorized` / `in_mediation` are unsettled (not failures) and map to
 * `ignored`; only `approved` records a payment.
 */
const MP_FAILED_PAYMENT_STATUSES: readonly string[] = ["rejected", "cancelled", "refunded", "charged_back"];

/** True when `ts` (MP documents seconds; some deliveries carry ms) is within the window. */
function isMercadoPagoTimestampFresh(ts: string, now: number = Date.now()): boolean {
    if (!/^\d+$/.test(ts)) return false;
    const value = Number(ts);
    const tsMs = value < 1e12 ? value * 1000 : value;
    return Math.abs(now - tsMs) <= MERCADOPAGO_SIGNATURE_MAX_AGE_MS;
}

/**
 * Dedup key for a MercadoPago resource *state*: `<id>:<status>:<lastUpdated>`.
 *
 * MP notifications only carry `data.id`, and the same resource is notified
 * again on every change (authorized → cancelled, approved → refunded, …).
 * Keying on the id alone made the dispatcher drop every later change as a
 * duplicate. Including the fetched status and last-update timestamp makes
 * each real state change a distinct event, while redeliveries / replays of
 * an already-processed state still collide on the unique index.
 */
export function buildMercadoPagoEventId(
    resourceId: string,
    status: string | undefined | null,
    lastUpdated: string | undefined | null
): string {
    return `${resourceId}:${(status ?? "").toLowerCase()}:${lastUpdated ?? ""}`;
}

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

/**
 * Dedup key of a subscription charge: `charge:<id>:<payment id>:<payment status>`.
 * A settled payment is one event however often the charge is modified or
 * notified again; a failure keeps the timestamp, since the next attempt can
 * fail with the same payment id.
 */
function buildChargeEventId(
    chargeId: string,
    paymentId: string,
    paymentStatus: string,
    lastModified: string | undefined
): string {
    const settled = ["approved", "refunded", "charged_back"].includes(paymentStatus);
    return buildMercadoPagoEventId(`charge:${chargeId}:${paymentId}`, paymentStatus, settled ? "" : lastModified);
}

/** The subscription a charge belongs to: our own reference, else the PreApproval id. */
function chargeSubscriptionLink(
    reference: string,
    preApprovalId: string | undefined
): Pick<CanonicalPaymentEvent, "subscriptionId" | "referenceTenantId" | "providerSubscriptionId"> {
    const parsed = parseExternalReference(reference);
    return parsed && isObjectIdString(parsed.subscriptionId)
        ? { subscriptionId: parsed.subscriptionId, referenceTenantId: parsed.systemTenantId }
        : { providerSubscriptionId: preApprovalId };
}

/** `plan.interval` as MP frequency: it accepts only `days` and `months`. */
function toMercadoPagoFrequency(
    interval: string | undefined,
    count: number
): { frequency: number; frequency_type: "days" | "months" } {
    switch (interval) {
        case "day":
            return { frequency: count, frequency_type: "days" };
        case "week":
            return { frequency: count * 7, frequency_type: "days" };
        case "year":
            return { frequency: count * 12, frequency_type: "months" };
        default:
            return { frequency: count, frequency_type: "months" };
    }
}

/** `message` of a thrown value (SDK 3 throws typed `MercadoPagoError`s; mocks may throw plain objects). */
function errorMessage(err: unknown): unknown {
    return isRecord(err) ? err.message : undefined;
}

/** `data.id` of an untrusted MercadoPago notification body. */
function readDataId(body: unknown): unknown {
    return isRecord(body) && isRecord(body.data) ? body.data.id : undefined;
}

/** `type` of an untrusted MercadoPago notification body ("" when absent). */
function readEventType(body: unknown): string {
    const type = isRecord(body) ? body.type : undefined;
    return typeof type === "string" ? type : "";
}

// =========================================================================
// MercadoPagoProvider
// =========================================================================

export class MercadoPagoProvider implements PaymentProvider {
    private credentials: Partial<MercadoPagoCredentials>;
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
                options: MERCADOPAGO_REQUEST_OPTIONS,
            });
            await new User(client).get();
            return { ok: true };
        } catch (err) {
            const message = errorMessage(err);
            return {
                ok: false,
                error: typeof message === "string" ? message : "MercadoPago credential validation failed",
            };
        }
    }

    /**
     * `credentials` may be incomplete (a merchant account mid-setup):
     * `verifyWebhookSignature` rejects without `mp_webhook_secret`, and API
     * calls fail at MercadoPago without `mp_access_token`.
     */
    constructor(
        credentials: Partial<MercadoPagoCredentials> | null | undefined,
        tenantId: string,
        mode: "sandbox" | "live" = "sandbox"
    ) {
        this.credentials = credentials ?? {};
        this.tenantId = tenantId;
        this.mode = mode;
    }

    /** Build a MercadoPagoConfig from stored credentials. */
    private buildConfig(): MercadoPagoConfig {
        return new MercadoPagoConfig({
            // Passed through as-is (possibly undefined: a merchant account mid-setup);
            // MercadoPago rejects the first API call. The SDK types it `string`.
            accessToken: this.credentials.mp_access_token as string,
            options: MERCADOPAGO_REQUEST_OPTIONS,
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
     *   2. Parse `x-signature` (`ts=<epoch>,v1=<hex>`) into `ts` and `v1`;
     *      reject a `ts` outside `MERCADOPAGO_SIGNATURE_MAX_AGE_MS` (replay window).
     *   3. Read `data.id` from the body and `x-request-id` from the headers.
     *   4. Build the manifest `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`
     *      (`data.id` lowercased, as MP signs alphanumeric ids in lowercase).
     *   5. Compute HMAC-SHA256(manifest, secret) (hex).
     *   6. Compare to `v1` with `crypto.timingSafeEqual` — NEVER `===`.
     *   7. Return false on any missing field / length mismatch / failed compare.
     *
     * SECURITY: `mp_webhook_secret` is never logged or returned.
     */
    async verifyWebhookSignature(headers: WebhookHeaders, body: unknown): Promise<boolean> {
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
        // Replay guard: a captured signed delivery is only valid for a bounded window.
        if (!isMercadoPagoTimestampFresh(ts)) {
            return false;
        }

        // (3) Extract data.id and x-request-id.
        const dataId = readDataId(body);
        const requestId = this.readHeader(headers, "x-request-id");
        if (dataId === undefined || dataId === null || !requestId) {
            return false;
        }

        // (4) Build the manifest exactly as MercadoPago specifies.
        const manifest = `id:${String(dataId).toLowerCase()};request-id:${requestId};ts:${ts};`;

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
    private readHeader(headers: WebhookHeaders | null | undefined, name: string): string {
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
     * providerEventId (dedup key) = `buildMercadoPagoEventId(id, status, lastUpdated)`
     * of the FETCHED resource: PreApproval id + status + last_modified, the
     * Payment's own id + status + date_last_updated, or for a subscription
     * charge `buildChargeEventId`. Retries/replays of an
     * already-processed state collide; a real state change gets a new key.
     *
     * Webhook-before-session race: the dispatcher's updateSubscriptionFromWebhook
     * throws "Subscription not found" if no CheckoutSession/Subscription record exists
     * yet. That throw propagates to the route, which returns non-2xx, causing MP to
     * retry. No silent drop. (See webhookDispatcher.ts and webhook.ts.)
     */
    async parseWebhookEvent(
        _headers: WebhookHeaders,
        body: unknown,
        deps: ParseWebhookEventDeps
    ): Promise<CanonicalPaymentEvent> {
        const { systemTenantId } = deps;
        const eventType = readEventType(body);
        const rawDataId = readDataId(body);
        const dataId: string =
            rawDataId !== undefined && rawDataId !== null
                ? String(rawDataId)
                : "";

        // subscription_preapproval — GET PreApproval to read status + external_reference
        if (eventType === "subscription_preapproval") {
            return this.parsePreApprovalEvent(dataId, systemTenantId, body);
        }

        // subscription_authorized_payment — data.id is a subscription CHARGE
        // (GET /authorized_payments/{id}), not a payment
        if (eventType === "subscription_authorized_payment") {
            return this.parseSubscriptionChargeEvent(dataId, systemTenantId, body);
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
     * providerEventId = PreApproval id (data.id) + status + last_modified.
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
        } catch (err) {
            throw new Error(
                `MercadoPago: failed to GET PreApproval ${preApprovalId}: ${errorMessage(err) ?? err}`
            );
        }

        const mpStatus = preApproval.status ?? "";
        const externalRef = preApproval.external_reference ?? "";
        const providerEventId = buildMercadoPagoEventId(
            preApprovalId,
            mpStatus,
            preApproval.last_modified
        );

        const parsed = parseExternalReference(externalRef);
        // subscriptionId from external_reference (may be undefined if not set yet)
        const subscriptionId = parsed?.subscriptionId;

        const canonicalType = this.mapPreApprovalStatusToEventType(mpStatus);

        return {
            type: canonicalType,
            tenantId: systemTenantId,
            providerEventId, // PreApproval id + status + last_modified
            providerSubscriptionId: preApprovalId, // dispatcher looks up CheckoutSession by this
            subscriptionId,
            referenceTenantId: parsed?.systemTenantId,
            occurredAt: preApproval.last_modified ?? undefined,
            raw: rawBody,
        };
    }

    /**
     * Parse a `subscription_authorized_payment` webhook event: one renewal
     * charge, notified when it is created, when it is paid and on each pending
     * or rejected attempt. `data.id` is the charge id; the charge names its
     * payment (`payment.id`, the id later refunds use) and its subscription.
     *
     * The charge status says little (`processed` also covers overdue, refunded
     * and charged-back charges): the payment status decides.
     * Throws if the GET to the MP API fails.
     */
    private async parseSubscriptionChargeEvent(
        chargeId: string,
        systemTenantId: string,
        rawBody: unknown
    ): Promise<CanonicalPaymentEvent> {
        const charge = await this.fetchSubscriptionCharge(chargeId);
        const paymentId = charge.payment?.id !== undefined ? String(charge.payment.id) : "";
        const paymentStatus = (charge.payment?.status ?? "").toLowerCase();
        const event = {
            tenantId: systemTenantId,
            providerEventId: buildChargeEventId(chargeId, paymentId, paymentStatus, charge.last_modified),
            occurredAt: charge.last_modified ?? undefined,
            raw: rawBody,
        };
        // The API may answer a numeric reference although it documents a string.
        const reference = charge.external_reference ? String(charge.external_reference) : "";

        if (paymentId && (paymentStatus === "refunded" || paymentStatus === "charged_back")) {
            return {
                ...event,
                type: paymentStatus === "refunded" ? "payment.refunded" : "payment.reversed",
                captureId: paymentId,
                paymentReference: reference || undefined,
            };
        }

        const money = {
            ...event,
            ...chargeSubscriptionLink(reference, charge.preapproval_id),
            amount: Number(charge.transaction_amount ?? 0),
            currency: charge.currency_id ?? "ARS",
        };
        if (paymentId && paymentStatus === "approved") {
            return { ...money, type: "subscription.payment_completed", captureId: paymentId };
        }
        // Rejected, also while MP still retries (`recycling`): the dispatcher
        // suspends unless money covers the current period, the workspace keeps
        // its grace, and a paid retry reactivates.
        if (MP_FAILED_PAYMENT_STATUSES.includes(paymentStatus)) {
            return { ...money, type: "subscription.payment_failed" };
        }
        // Only scheduled, or pending / in_process: the settled state is notified again.
        return { ...event, type: "ignored" };
    }

    private async fetchSubscriptionCharge(chargeId: string): Promise<Awaited<ReturnType<Invoice["get"]>>> {
        try {
            return await new Invoice(this.buildConfig()).get({ id: chargeId });
        } catch (err) {
            throw new Error(
                `MercadoPago: failed to GET authorized payment ${chargeId}: ${errorMessage(err) ?? err}`
            );
        }
    }

    /**
     * Parse a `payment` webhook event from a one-off Checkout Pro Preference
     * OR a standalone payment with a refund/chargeback status.
     *
     * Distinct cases:
     *
     * 1. Proration Preference payment (external_reference ends in ":proration"):
     *    - approved → `subscription.payment_completed` (records the prorated charge)
     *    - `rejected` / `cancelled` → `subscription.payment_failed`
     *    - `pending` / `in_process` / other unsettled statuses → `ignored`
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
     * 4. Partial refund: MP keeps the payment `approved` and only raises
     *    `transaction_amount_refunded` → `payment.refunded` with that total. A
     *    proration stays case 1 and carries it as `refunded`: its approval is announced
     *    only here, so the payment must be recorded first.
     *
     * 5. Non-proration payment with any other status → `ignored`: a renewal is
     *    announced by its charge (`parseSubscriptionChargeEvent`).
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
        } catch (err) {
            throw new Error(
                `MercadoPago: failed to GET Payment ${paymentId}: ${errorMessage(err) ?? err}`
            );
        }

        const stablePaymentId = payment.id !== undefined ? String(payment.id) : paymentId;
        const providerEventId = buildMercadoPagoEventId(
            stablePaymentId,
            payment.status,
            payment.date_last_updated
        );
        const mpStatus = (payment.status ?? "").toLowerCase();
        const occurredAt = payment.date_last_updated ?? undefined;

        // Case 2: Refund — marks original transaction + invoice refunded.
        // captureId = stablePaymentId because MP uses the original payment id
        // as the refund reference (there is no separate refund id in webhooks).
        if (mpStatus === "refunded") {
            return {
                type: "payment.refunded",
                tenantId: systemTenantId,
                providerEventId,
                captureId: stablePaymentId,
                // From the MP API, not the webhook body: "<tenantId>:<id>[:proration]".
                paymentReference: payment.external_reference ?? undefined,
                occurredAt,
                raw: rawBody,
            };
        }

        // Case 3: Chargeback — marks transaction failed; invoice left untouched.
        if (mpStatus === "charged_back") {
            return {
                type: "payment.reversed",
                tenantId: systemTenantId,
                providerEventId,
                captureId: stablePaymentId,
                paymentReference: payment.external_reference ?? undefined,
                occurredAt,
                raw: rawBody,
            };
        }

        const externalRef = payment.external_reference ?? "";
        const parsed = parseExternalReference(externalRef);

        // Case 4: Partial refund — the total is cumulative, so repeats and gaps are safe.
        const refundedTotal = Number(payment.transaction_amount_refunded ?? 0);
        const isPartlyRefunded = mpStatus === "approved" && refundedTotal > 0;
        const lastRefund = Number(payment.refunds?.at(-1)?.amount ?? refundedTotal);
        const refundEventId = `${providerEventId}:refunded-${refundedTotal}`;
        if (isPartlyRefunded && !parsed?.isProration) {
            return {
                type: "payment.refunded",
                tenantId: systemTenantId,
                providerEventId: refundEventId,
                captureId: stablePaymentId,
                paymentReference: externalRef || undefined,
                amount: lastRefund,
                refundedTotal,
                occurredAt,
                raw: rawBody,
            };
        }

        // Case 1: Only handle proration Preference events from here on.
        // Non-proration payment with any other status → ignored (not our event).
        if (!parsed || !parsed.isProration) {
            return {
                type: "ignored",
                tenantId: systemTenantId,
                providerEventId,
                raw: rawBody,
            };
        }

        const { subscriptionId } = parsed;
        const referenceTenantId = parsed.systemTenantId;
        const amount = payment.transaction_amount ?? 0;
        const currency = payment.currency_id ?? "ARS";

        // approved → record the prorated charge; rejected / cancelled → payment_failed;
        // pending / in_process (e.g. an unpaid cash ticket) → ignored until it settles.
        if (mpStatus === "approved") {
            return {
                type: "subscription.payment_completed",
                tenantId: systemTenantId,
                providerEventId: isPartlyRefunded ? refundEventId : providerEventId,
                subscriptionId,
                amount,
                currency,
                captureId: stablePaymentId,
                referenceTenantId,
                ...(isPartlyRefunded ? { refunded: { amount: lastRefund, total: refundedTotal } } : {}),
                occurredAt,
                raw: rawBody,
            };
        }

        if (!MP_FAILED_PAYMENT_STATUSES.includes(mpStatus)) {
            return { type: "ignored", tenantId: systemTenantId, providerEventId, raw: rawBody };
        }

        return {
            type: "subscription.payment_failed",
            chargeKind: "proration",
            tenantId: systemTenantId,
            providerEventId,
            subscriptionId,
            amount,
            currency,
            referenceTenantId,
            occurredAt,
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
    // Subscription plan — no-op for MP no-plan hosted flow
    // =========================================================================

    /**
     * No-op for MercadoPago.
     *
     * MP uses the no-plan hosted subscription flow: `createSubscription` builds an
     * inline `auto_recurring` body and sends `status: "pending"`, so MP returns its
     * own hosted card-capture `init_point`. A bound `PreApprovalPlan` is no longer
     * needed, so this method makes NO `PreApprovalPlan.create` API call and returns
     * a sentinel id. PayPal still implements a real `createSubscriptionPlan`.
     *
     * ARS-only guard is retained here (the route always calls this before
     * `createSubscription`): MP subscriptions require ARS currency, so reject any
     * other currency before a subscription is ever created.
     */
    async createSubscriptionPlan(
        plan: BillablePlan,
        _deps: CreateSubscriptionPlanDeps
    ): Promise<{ billingPlanId: string; productId?: string }> {
        // ARS-only guard — MP subscriptions require ARS currency.
        if (plan.currency !== "ARS") {
            throw new Error("MercadoPago subscriptions require ARS currency");
        }

        // No PreApprovalPlan needed — createSubscription builds inline auto_recurring.
        return { billingPlanId: "mp-noop", productId: undefined };
    }

    // =========================================================================
    // Subscription — PreApproval creation (Phase 5)
    // =========================================================================

    /**
     * Create a MercadoPago PreApproval (per-subscriber subscription record) using
     * the NO-PLAN hosted flow.
     *
     * The body carries an inline `auto_recurring` block plus `status: "pending"`
     * (NO `preapproval_plan_id`, NO `card_token_id`). This tells MP to return its
     * own hosted card-capture page via `init_point`, which becomes `approvalUrl`.
     *
     * Sets external_reference to `"${systemTenantId}:${subscriptionId}"` so the
     * webhook parser can resolve our MongoDB subscription _id from the event.
     *
     * PRORATION — Option B: when `params.proration` is present and
     * `daysRemaining > 0`, TWO things happen:
     *
     *   1. `free_trial = { frequency: daysRemaining, frequency_type: "days" }` is
     *      inlined into `auto_recurring`, so the first FULL recurring charge lands
     *      at the next period boundary. The `free_trial` period is NOT a free ride —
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
     * When `params.proration` is absent, no `free_trial` is sent and
     * `prorationChargeUrl` is `undefined`.
     *
     * Returns:
     *   { subscriptionId: preApproval.id, approvalUrl, prorationChargeUrl? }
     */
    async createSubscription(
        params: CreateSubscriptionParams
    ): Promise<{ subscriptionId: string; approvalUrl: string; prorationChargeUrl?: string }> {
        const {
            tenantId,
            subscriptionId,
            successUrl,
            cancelUrl,
            payerEmail,
            proration,
            plan,
        } = params;

        const activeProration = proration && proration.daysRemaining > 0 && plan ? proration : undefined;
        let prorationChargeUrl: string | undefined;

        if (activeProration && plan) {
            // Create a one-off Checkout Pro Preference for the prorated difference.
            prorationChargeUrl = await this.createProrationPreference({
                tenantId,
                subscriptionId,
                proratedAmount: activeProration.proratedAmount,
                currency: plan.currency ?? "ARS",
                planName: plan.name,
                successUrl,
                cancelUrl,
            });
        }

        const config = this.buildConfig();
        const preApprovalClient = new PreApproval(config);

        const result = await preApprovalClient.create({
            body: {
                // Inline auto_recurring (no bound plan). When prorated, defer the
                // first FULL recurring charge by daysRemaining via free_trial;
                // when not prorated, the free_trial key is omitted entirely.
                auto_recurring: {
                    ...toMercadoPagoFrequency(plan?.interval, plan?.intervalCount ?? 1),
                    transaction_amount: plan?.price,
                    // Passed through as-is: an absent currency is left out of the
                    // request JSON and MercadoPago rejects it. The SDK types it `string`.
                    currency_id: plan?.currency as string,
                    ...(activeProration
                        ? {
                              free_trial: {
                                  frequency: activeProration.daysRemaining,
                                  frequency_type: "days",
                              },
                          }
                        : {}),
                },
                // MP requires `reason` directly on the PreApproval in the no-plan
                // hosted flow (previously it lived on the PreApprovalPlan).
                reason: plan?.name ?? "Subscription",
                status: "pending",
                external_reference: `${tenantId}:${subscriptionId}`,
                back_url: successUrl,
                payer_email: payerEmail,
            },
        });

        if (!result.id) {
            throw new Error("MercadoPago: PreApproval.create() returned no id");
        }
        if (!result.init_point) {
            throw new Error("MercadoPago: PreApproval.create() returned no init_point");
        }

        return {
            subscriptionId: result.id, // MP PreApproval id → stored as subscription.providerSubscription.id
            approvalUrl: result.init_point,
            prorationChargeUrl,
        };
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

    async findCapture(_orderId: string): Promise<CaptureResponse | null> {
        throw new Error("MercadoPago: one-time payments not supported in v1");
    }

    async getPaymentDetails(_paymentId: string): Promise<PaymentDetails> {
        throw new Error("MercadoPago: one-time payments not supported in v1");
    }
}
