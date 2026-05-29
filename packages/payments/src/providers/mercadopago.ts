// MercadoPago provider — implements the PaymentProvider interface (Phase 4).
//
// Scope: PLATFORM subscription billing only (ARS, SYSTEM-tenant). One-time
// payments are intentionally unsupported in v1. Subscription methods are
// stubbed here and implemented in Phase 5.
//
// SECURITY: this file owns MercadoPago webhook authenticity. The ONLY auth gate
// for the `[provider]` webhook route is `verifyWebhookSignature` — it performs
// REAL HMAC-SHA256 verification of the `x-signature` header. There is NO live
// MercadoPago SDK usage in Phase 4 (signature verification uses Node `crypto`
// only); the `mercadopago` SDK is deliberately NOT imported at top level so the
// provider stays server-only and dependency-light until Phase 5.
import crypto from "crypto";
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

export class MercadoPagoProvider implements PaymentProvider {
    private credentials: MercadoPagoCredentials;
    private tenantId: string;
    private mode: "sandbox" | "live";

    constructor(
        credentials: MercadoPagoCredentials,
        tenantId: string,
        mode: "sandbox" | "live" = "sandbox"
    ) {
        this.credentials = credentials ?? ({} as MercadoPagoCredentials);
        this.tenantId = tenantId;
        this.mode = mode;
    }

    // =========================================================================
    // Webhook authenticity — REAL HMAC-SHA256 x-signature verification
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
    // Webhook parsing — async STUB (full parsing lands in Phase 5)
    // =========================================================================

    /**
     * Phase 4 stub: returns an `ignored` canonical event for every webhook.
     * Phase 5 implements the real MP event-type → canonical-type mapping
     * (PreApproval / authorized-payment), including the GET to the MP API.
     */
    async parseWebhookEvent(
        _headers: any,
        body: any,
        deps: ParseWebhookEventDeps
    ): Promise<CanonicalPaymentEvent> {
        const providerEventId =
            body?.data?.id !== undefined && body?.data?.id !== null
                ? String(body.data.id)
                : "";
        return {
            type: "ignored",
            tenantId: deps.systemTenantId,
            providerEventId,
            raw: body,
        };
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

    // =========================================================================
    // Subscriptions — stubbed; implemented in Phase 5
    // =========================================================================

    async createSubscriptionPlan(
        _plan: any,
        _deps: CreateSubscriptionPlanDeps
    ): Promise<{ billingPlanId: string; productId?: string }> {
        throw new Error("MercadoPago: not yet implemented (Phase 5)");
    }

    async createSubscription(
        _params: CreateSubscriptionParams
    ): Promise<{ subscriptionId: string; approvalUrl: string }> {
        throw new Error("MercadoPago: not yet implemented (Phase 5)");
    }

    async getSubscriptionDetails(
        _providerSubscriptionId: string
    ): Promise<SubscriptionDetails> {
        throw new Error("MercadoPago: not yet implemented (Phase 5)");
    }

    async cancelSubscription(
        _providerSubscriptionId: string,
        _reason?: string
    ): Promise<void> {
        throw new Error("MercadoPago: not yet implemented (Phase 5)");
    }
}
