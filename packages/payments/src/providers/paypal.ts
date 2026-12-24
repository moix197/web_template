/// <reference path="../types/paypal-checkout-server-sdk.d.ts" />
// PayPal provider — implements the PaymentProvider interface (Phase 2).
import paypal from "@paypal/checkout-server-sdk";
import { readProperty, type PaymentStatus } from "@moix197/helpers";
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
    SubscriptionPlanInput,
    WebhookHeaders,
} from "../interface";
import { isRecord, readJsonProperty, readStringField } from "../documents";
import { CaptureRejectedError, OrderNotFoundError } from "../helpers/captureErrors";
import { paypalPlanDescriptions } from "../helpers/paypalPlanDescriptions";
import {
    readPayPalWebhookPayload,
    type PayPalWebhookAmount,
    type PayPalWebhookPayload,
} from "../helpers/paypalPayload";
import type {
    PayPalCredentials,
    CreateCheckoutSessionParams,
    CheckoutSessionResponse,
} from "../types";

/** Upper bound for every outbound PayPal REST call (serverless-safe). */
export const PAYPAL_FETCH_TIMEOUT_MS = 15_000;

/**
 * PayPal retries a webhook for up to 3 days; anything signed earlier (or
 * claiming a time far in the future) is a replay and is rejected before any
 * outbound verification call.
 */
export const PAYPAL_WEBHOOK_MAX_AGE_MS = 72 * 60 * 60 * 1000;

/**
 * Cheap, local pre-checks of PayPal webhook transmission headers. Rejecting
 * here avoids spending an OAuth + verify-webhook-signature round trip on
 * garbage or replayed requests. Not a substitute for the PayPal verify call.
 */
export function hasPlausiblePayPalTransmission(
    headers: Record<string, string | undefined>,
    now: number = Date.now()
): boolean {
    const required = [
        "paypal-auth-algo",
        "paypal-cert-url",
        "paypal-transmission-id",
        "paypal-transmission-sig",
        "paypal-transmission-time",
    ];
    const certUrlHeader = headers?.["paypal-cert-url"];
    const sentAtHeader = headers?.["paypal-transmission-time"];
    if (!certUrlHeader || !sentAtHeader || required.some((h) => !headers[h])) return false;

    let certHost = "";
    try {
        const certUrl = new URL(certUrlHeader);
        if (certUrl.protocol !== "https:") return false;
        certHost = certUrl.hostname;
    } catch {
        return false;
    }
    if (certHost !== "paypal.com" && !certHost.endsWith(".paypal.com")) return false;

    const sentAt = Date.parse(sentAtHeader);
    return Number.isFinite(sentAt) && Math.abs(now - sentAt) <= PAYPAL_WEBHOOK_MAX_AGE_MS;
}

/** A finite number from a PayPal amount leaf (`total` v1 / `value` v2), else undefined. */
function readAmountNumber(amount: PayPalWebhookAmount | undefined): number | undefined {
    const parsed = parseFloat(amount?.total ?? amount?.value ?? "");
    return Number.isFinite(parsed) ? parsed : undefined;
}

function absOrUndefined(value: number | undefined): number | undefined {
    return value === undefined ? undefined : Math.abs(value);
}

/**
 * A refund's own amount and the cumulative refunded total of the original
 * payment (PayPal also sends `*.REFUNDED` for partial refunds). Absent values
 * are left out: the dispatcher then treats the refund as full.
 */
function readRefundAmounts(
    resource: PayPalWebhookPayload["resource"],
    cumulative: PayPalWebhookAmount | undefined
): { amount?: number; refundedTotal?: number } {
    // v1 refund resources carry a negative `amount.total` (e.g. "-0.15"): use the magnitude.
    const amount = absOrUndefined(readAmountNumber(resource?.amount));
    const refundedTotal = absOrUndefined(readAmountNumber(cumulative));
    return {
        ...(amount === undefined ? {} : { amount }),
        ...(refundedTotal === undefined ? {} : { refundedTotal }),
    };
}

/**
 * The refund resource's own id, when it is not the capture / sale id the
 * event refunds (`resolveCaptureId` falls back to `resource.id`).
 */
function readRefundId(resource: PayPalWebhookPayload["resource"], captureId: string | undefined): { refundId?: string } {
    const id = resource?.id;
    return typeof id === "string" && id !== "" && id !== captureId ? { refundId: id } : {};
}

/** A provider-assigned id from a PayPal REST response (undefined when absent / not a string). */
function readPayPalId(json: unknown): string | undefined {
    const id = readJsonProperty(json, "id");
    return typeof id === "string" ? id : undefined;
}

/**
 * A PayPal order / capture leaf as text: undefined when null or absent. Every
 * leaf read here is documented as a string; any other JSON value is stringified.
 */
function readPayPalText(value: unknown): string | undefined {
    return value === null || value === undefined ? undefined : String(value);
}

/** `purchase_units[0].payments.captures[0]` of an order response, undefined when any step is absent. */
function readFirstCapture(order: unknown): unknown {
    const firstUnit = readProperty(readJsonProperty(order, "purchase_units"), "0");
    return readProperty(readProperty(readProperty(firstUnit, "payments"), "captures"), "0");
}

/** `name` and `details[].issue` of a failed PayPal call (the SDK error's message is the JSON answer). */
function readPayPalIssues(error: unknown): string[] {
    const message = readProperty(error, "message");
    if (typeof message !== "string") return [];
    try {
        const body: unknown = JSON.parse(message);
        const details = readProperty(body, "details");
        const issues = Array.isArray(details) ? details.map((detail: unknown) => readProperty(detail, "issue")) : [];
        return [readProperty(body, "name"), ...issues].filter((issue) => typeof issue === "string");
    } catch {
        return [];
    }
}

/** 4xx answers to a capture that do NOT mean "nothing was captured by this order". */
const UNDECIDED_CAPTURE_ISSUES = ["ORDER_ALREADY_CAPTURED", "PREVIOUS_REQUEST_IN_PROGRESS", "RESOURCE_CONFLICT"];

/** The error `capturePayment` throws for a failed capture call: refused, or outcome unknown. */
function toCaptureError(error: unknown): Error {
    const status = Number(readProperty(error, "statusCode"));
    const issues = readPayPalIssues(error);
    const refused = status >= 400 && status < 500 && status !== 408 && status !== 409;
    if (refused && !issues.some((issue) => UNDECIDED_CAPTURE_ISSUES.includes(issue))) {
        // INSTRUMENT_DECLINED: PayPal documents letting the buyer choose another way to pay (`actions.restart()`).
        return new CaptureRejectedError(`PayPal refused the capture: ${issues.join(", ") || status}`, issues.includes("INSTRUMENT_DECLINED"));
    }
    return new Error(`Failed to capture PayPal order: ${error}`);
}

/**
 * The `approve` link of a create-order / create-subscription response ("" when
 * there is none). A response without a `links` array throws the error the
 * direct `<source>.links.find(...)` call raised.
 */
function readApprovalUrl(response: unknown, source: "order" | "result"): string {
    const links = readJsonProperty(response, "links");
    if (!Array.isArray(links)) {
        throw new TypeError(
            links === null || links === undefined
                ? `Cannot read properties of ${links} (reading 'find')`
                : `${source}.links.find is not a function`
        );
    }
    const approvalLink: unknown = links.find(
        (link: unknown) => readJsonProperty(link, "rel") === "approve"
    );
    const href = approvalLink === undefined ? undefined : readJsonProperty(approvalLink, "href");
    return typeof href === "string" ? href : "";
}

interface PayPalFrequency {
    interval_unit: "DAY" | "MONTH" | "YEAR";
    interval_count: number;
}

/** How often a plan is charged. */
function paypalFrequency(plan: SubscriptionPlanInput): PayPalFrequency {
    return { interval_unit: plan.interval === "year" ? "YEAR" : "MONTH", interval_count: plan.intervalCount || 1 };
}

export class PayPalProvider implements PaymentProvider {
    private client: paypal.core.PayPalHttpClient;
    private tenantId: string;
    private mode: "sandbox" | "live";

    // =========================================================================
    // Credential validation (Phase 6)
    // =========================================================================

    /**
     * Validate PayPal credentials by executing a probe request.
     *
     * Reuses the same environment + client construction from the constructor
     * (L27–47). Executes `OrdersGetRequest("probe-id")` — PayPal returns HTTP
     * 404 ("order not found") when auth succeeds and 401/403 when credentials
     * are invalid. A 404 is therefore treated as auth-success; any other error
     * (including AUTHENTICATION_FAILURE) is treated as auth-failure and the
     * provider's error message is surfaced verbatim.
     *
     * Confirmation: PayPal sandbox returns a message field in 401/403 responses
     * that is human-readable (e.g., "Authentication failed due to invalid
     * authentication credentials or a missing Authorization header.").
     *
     * Returns `{ ok: true }` on success; `{ ok: false, error: message }` on
     * auth failure. Never throws — callers receive a typed result.
     */
    static async validateCredentials(
        credentials: PayPalCredentials,
        mode: "sandbox" | "live" = "sandbox"
    ): Promise<{ ok: boolean; error?: string }> {
        try {
            const environment =
                mode === "live"
                    ? new paypal.core.LiveEnvironment(credentials.pp_client_id, credentials.pp_client_secret)
                    : new paypal.core.SandboxEnvironment(credentials.pp_client_id, credentials.pp_client_secret);
            const client = new paypal.core.PayPalHttpClient(environment);
            await client.execute(new paypal.orders.OrdersGetRequest("probe-id"));
            return { ok: true };
        } catch (err) {
            const failure = isRecord(err) ? err : {};
            const status = failure.statusCode ?? failure.status;
            if (status === 404) return { ok: true }; // order not found = auth succeeded
            const message = failure.message;
            return {
                ok: false,
                error: typeof message === "string" ? message : "PayPal credential validation failed",
            };
        }
    }

    constructor(
        credentials: PayPalCredentials,
        tenantId: string,
        mode: "sandbox" | "live" = "sandbox"
    ) {
        this.tenantId = tenantId;
        this.mode = mode;

        // Initialize PayPal environment
        const environment =
            mode === "live"
                ? new paypal.core.LiveEnvironment(
                      credentials.pp_client_id,
                      credentials.pp_client_secret
                  )
                : new paypal.core.SandboxEnvironment(
                      credentials.pp_client_id,
                      credentials.pp_client_secret
                  );

        this.client = new paypal.core.PayPalHttpClient(environment);
    }

    // =========================================================================
    // PaymentProvider interface — canonical method names
    // =========================================================================

    /**
     * Create a one-time payment order (canonical name required by PaymentProvider).
     */
    async createOneTimePayment(
        params: CreateCheckoutSessionParams
    ): Promise<CheckoutSessionResponse> {
        try {
            const request = new paypal.orders.OrdersCreateRequest();
            request.prefer("return=representation");
            request.requestBody({
                intent: "CAPTURE",
                purchase_units: [
                    {
                        amount: {
                            currency_code: params.currency.toUpperCase(),
                            value: params.amount.toFixed(2),
                        },
                        description: params.description || "Payment",
                        custom_id: `${params.tenantId}:${
                            params.invoiceId || params.subscriptionId
                        }`,
                    },
                ],
                application_context: {
                    brand_name: "Your Brand", // TODO: Make configurable
                    landing_page: "NO_PREFERENCE",
                    user_action: "PAY_NOW",
                    return_url: params.successUrl,
                    cancel_url: params.cancelUrl,
                },
            });

            const response = await this.client.execute(request);
            const order = response.result;
            const approvalUrl = readApprovalUrl(order, "order");
            const orderId = readPayPalText(readJsonProperty(order, "id"));

            return {
                sessionId: orderId,
                approvalUrl,
                providerSessionId: orderId,
            };
        } catch (error) {
            console.error("PayPal createOneTimePayment error:", error);
            throw new Error(`Failed to create PayPal order: ${error}`);
        }
    }

    /**
     * Capture a previously authorized one-time payment (canonical name).
     * Maps the raw PayPal capture response into a normalized CaptureResponse.
     */
    async capturePayment(orderId: string): Promise<CaptureResponse> {
        const answer = await this.captureOrder(orderId);
        // Without a capture there is no amount or id to record: the caller looks the order up.
        if (!readFirstCapture(answer)) throw new Error("PayPal answered the capture without naming it");
        return this.toCaptureResponse(answer, orderId);
    }

    /**
     * The capture of an order, read from the order itself. PayPal answers 404
     * for an order it reversed or dropped, and for one of another app.
     */
    async findCapture(orderId: string): Promise<CaptureResponse | null> {
        let order: unknown;
        try {
            order = (await this.client.execute(new paypal.orders.OrdersGetRequest(orderId))).result;
        } catch (error) {
            if (Number(readProperty(error, "statusCode")) === 404) throw new OrderNotFoundError(orderId);
            throw new Error(`Failed to get PayPal order details: ${error}`);
        }
        const capture = readFirstCapture(order);
        if (capture) {
            const found = this.toCaptureResponse(order, orderId);
            // Some of the money is still ours: not a refund of the payment.
            return readProperty(capture, "status") === "PARTIALLY_REFUNDED" ? { ...found, status: "paid" } : found;
        }
        // Completed without a readable capture: never report it as uncaptured.
        if (readProperty(order, "status") === "COMPLETED") throw new Error("PayPal order is completed but names no capture");
        return null;
    }

    /** A capture-order or get-order answer as the normalized CaptureResponse. */
    private toCaptureResponse(raw: unknown, orderId: string): CaptureResponse {
        const capture = readFirstCapture(raw);
        const captureAmount = readProperty(capture, "amount");
        const captureId =
            readPayPalText(readProperty(capture, "id")) ?? readPayPalText(readProperty(raw, "id")) ?? orderId;
        const rawStatus =
            readPayPalText(readProperty(capture, "status")) ?? readPayPalText(readProperty(raw, "status")) ?? "UNKNOWN";
        const amount = parseFloat(readPayPalText(readProperty(captureAmount, "value")) ?? "0");
        const currency = readPayPalText(readProperty(captureAmount, "currency_code")) ?? "USD";

        return {
            captureId,
            status: this.mapPaymentStatus(rawStatus),
            amount,
            currency,
        };
    }

    /**
     * Fetch the current status of a one-time payment (canonical name).
     */
    async getPaymentDetails(paymentId: string): Promise<PaymentDetails> {
        const order = await this.getOrderDetails(paymentId);
        // An uncaptured order's purchase_units don't include captures;
        // use the top-level order status directly.
        const rawStatus = readPayPalText(readJsonProperty(order, "status")) ?? "UNKNOWN";

        return {
            paymentId: readPayPalText(readProperty(order, "id")) ?? paymentId,
            status: this.mapPaymentStatus(rawStatus),
        };
    }

    /**
     * Idempotently create or retrieve the PayPal billing plan for a Plan,
     * caching the result in Plan.meta (canonical PaymentProvider method).
     *
     * This extracts the logic previously in `getOrCreateBillingPlan` in
     * subscription.ts, making it provider-owned and testable in isolation.
     */
    async createSubscriptionPlan(
        plan: BillablePlan,
        deps: CreateSubscriptionPlanDeps
    ): Promise<{ billingPlanId: string | undefined; productId?: string }> {
        const { updateItemFromDb, models } = deps;
        const billingPlanIdKey = "paypal_billing_plan_id";
        const billingPlanTermsKey = "paypal_billing_plan_terms";
        const productIdKey = "paypal_product_id";

        // A PayPal plan keeps the terms it was created with: after a change of price or period a new one is needed.
        const frequency = paypalFrequency(plan);
        const currency = (plan.currency || "USD").toUpperCase();
        const terms = `${plan.price.toFixed(2)} ${currency} ${frequency.interval_count} ${frequency.interval_unit}`;
        const sameTerms = readStringField(plan.meta, billingPlanTermsKey) === terms;
        const existingBillingPlanId = sameTerms ? readStringField(plan.meta, billingPlanIdKey) : undefined;
        const existingProductId = readStringField(plan.meta, productIdKey);

        // Both cached — return immediately
        if (existingBillingPlanId && existingProductId) {
            console.log(`Using existing PayPal billing plan: ${existingBillingPlanId}`);
            return { billingPlanId: existingBillingPlanId, productId: existingProductId };
        }

        // STEP 1: Get or create PayPal product (required for billing plan)
        let productId: string | undefined = existingProductId || "";
        if (!productId) {
            console.log(`Creating PayPal product for plan: ${plan.name}`);
            productId = await this.getOrCreateProduct({
                name: `Product: ${plan.name}`,
                description: paypalPlanDescriptions(plan).product,
            });

            const updatedMeta = { ...plan.meta, [productIdKey]: productId };
            await updateItemFromDb({
                category: "plans",
                id: plan._id.toString(),
                data: { meta: updatedMeta },
                models,
                filterValues: { tenantId: plan.tenantId },
            });
            console.log(`Saved PayPal product ID to Plan.meta`);
        } else {
            console.log(`Using existing PayPal product: ${productId}`);
        }

        // STEP 2: Create billing plan (only if it doesn't exist yet)
        if (existingBillingPlanId) {
            return { billingPlanId: existingBillingPlanId, productId };
        }

        const billingPlanId = await this.createBillingPlan({
            productId,
            name: plan.name,
            description: paypalPlanDescriptions(plan).billingPlan,
            amount: plan.price,
            currency,
            frequency,
        });

        const updatedMeta = { ...plan.meta, [billingPlanIdKey]: billingPlanId, [billingPlanTermsKey]: terms };
        await updateItemFromDb({
            category: "plans",
            id: plan._id.toString(),
            data: { meta: updatedMeta },
            models,
            filterValues: { tenantId: plan.tenantId },
        });
        console.log(`Saved PayPal billing plan ID to Plan.meta`);

        return { billingPlanId, productId };
    }

    /**
     * Create a per-subscriber subscription and return its approval URL.
     *
     * PRORATION (Phase 6): when `params.proration` is present (upgrade scenario),
     * a dynamic two-billing-cycle plan is created via `createDynamicBillingPlan`
     * and used instead of the standard billing plan:
     *   - Cycle 1 (TRIAL):   DAY interval, daysRemaining cycles, proratedAmount charge
     *   - Cycle 2 (REGULAR): normal plan interval, perpetual (total_cycles: 0), plan.price
     *
     * When `params.proration` is absent, the standard billing plan is used.
     *
     * This logic was previously inlined in `subscription/route.ts` and narrowed to
     * PayPal. Moving it here makes the route fully provider-agnostic (Phase 6).
     */
    async createSubscription(
        params: CreateSubscriptionParams
    ): Promise<{ subscriptionId: string; approvalUrl: string; prorationChargeUrl?: string }> {
        try {
            // Determine the effective billing plan id.
            // For prorated upgrades, create a transient two-cycle dynamic plan.
            let effectivePlanId = params.billingPlanId;

            if (params.proration && params.proration.daysRemaining > 0 && params.productId && params.plan) {
                const currency = (params.plan.currency ?? "USD").toUpperCase();
                effectivePlanId = await this.createDynamicBillingPlan({
                    productId: params.productId,
                    name: `${params.plan.name} (Prorated)`,
                    description: `Prorated upgrade to ${params.plan.name}`,
                    billingCycles: [
                        {
                            sequence: 1,
                            tenure_type: "TRIAL",
                            total_cycles: 1,
                            frequency: {
                                interval_unit: "DAY",
                                interval_count: params.proration.daysRemaining,
                            },
                            pricing_scheme: {
                                fixed_price: {
                                    value: params.proration.proratedAmount.toFixed(2),
                                    currency_code: currency,
                                },
                            },
                        },
                        {
                            sequence: 2,
                            tenure_type: "REGULAR",
                            total_cycles: 0,
                            frequency: paypalFrequency(params.plan),
                            pricing_scheme: {
                                fixed_price: {
                                    value: params.plan.price.toFixed(2),
                                    currency_code: currency,
                                },
                            },
                        },
                    ],
                });
            }

            const accessToken = await this.getAccessToken();

            const subscriptionData = {
                plan_id: effectivePlanId,
                custom_id: `${params.tenantId}:${params.subscriptionId}`,
                application_context: {
                    brand_name: "Your Brand", // TODO: Make configurable
                    locale: "en-US",
                    shipping_preference: "NO_SHIPPING",
                    user_action: "SUBSCRIBE_NOW",
                    payment_method: {
                        payer_selected: "PAYPAL",
                        payee_preferred: "IMMEDIATE_PAYMENT_REQUIRED",
                    },
                    return_url: params.successUrl,
                    cancel_url: params.cancelUrl,
                },
            };

            const response = await fetch(
                `https://api-m.${
                    this.mode === "live" ? "" : "sandbox."
                }paypal.com/v1/billing/subscriptions`,
                {
                    method: "POST",
                    signal: AbortSignal.timeout(PAYPAL_FETCH_TIMEOUT_MS),
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: accessToken,
                    },
                    body: JSON.stringify(subscriptionData),
                }
            );

            if (!response.ok) {
                const error = await response.text();
                throw new Error(
                    `PayPal subscription creation failed: ${error}`
                );
            }

            const result: unknown = await response.json();
            const approvalUrl = readApprovalUrl(result, "result");

            // `subscriptionId` is typed `string` by the PaymentProvider contract
            // and the subscription route; a response without one cannot satisfy it.
            const subscriptionId = readPayPalId(result);
            if (subscriptionId === undefined) {
                throw new Error("PayPal subscription response has no id");
            }

            return {
                subscriptionId,
                approvalUrl,
                // PayPal handles proration natively via a two-billing-cycle plan
                // (TRIAL cycle for proratedAmount + REGULAR cycle for full price).
                // No separate checkout URL is needed — the customer approves both
                // in a single PayPal approval flow.
                prorationChargeUrl: undefined,
            };
        } catch (error) {
            console.error("PayPal createSubscription error:", error);
            throw new Error(`Failed to create PayPal subscription: ${error}`);
        }
    }

    /**
     * Fetch normalized details for a PayPal subscription.
     */
    async getSubscriptionDetails(
        providerSubscriptionId: string
    ): Promise<SubscriptionDetails> {
        try {
            const accessToken = await this.getAccessToken();

            const response = await fetch(
                `https://api-m.${
                    this.mode === "live" ? "" : "sandbox."
                }paypal.com/v1/billing/subscriptions/${providerSubscriptionId}`,
                {
                    method: "GET",
                    signal: AbortSignal.timeout(PAYPAL_FETCH_TIMEOUT_MS),
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: accessToken,
                    },
                }
            );

            if (!response.ok) {
                const error = await response.text();
                throw new Error(`Failed to get subscription details: ${error}`);
            }

            const data: unknown = await response.json();
            const id = readJsonProperty(data, "id");
            const status = readJsonProperty(data, "status");
            const planId = readJsonProperty(data, "plan_id");
            return {
                providerSubscriptionId: typeof id === "string" ? id : providerSubscriptionId,
                status: typeof status === "string" ? status : "UNKNOWN",
                billingPlanId: typeof planId === "string" ? planId : undefined,
            };
        } catch (error) {
            console.error("PayPal getSubscriptionDetails error:", error);
            throw new Error(
                `Failed to get PayPal subscription details: ${error}`
            );
        }
    }

    /**
     * Cancel a PayPal subscription.
     */
    async cancelSubscription(
        subscriptionId: string,
        reason?: string
    ): Promise<void> {
        try {
            const accessToken = await this.getAccessToken();

            const response = await fetch(
                `https://api-m.${
                    this.mode === "live" ? "" : "sandbox."
                }paypal.com/v1/billing/subscriptions/${subscriptionId}/cancel`,
                {
                    method: "POST",
                    signal: AbortSignal.timeout(PAYPAL_FETCH_TIMEOUT_MS),
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: accessToken,
                    },
                    body: JSON.stringify({
                        reason: reason || "Customer requested downgrade",
                    }),
                }
            );

            if (!response.ok) {
                const error = await response.text();
                throw new Error(`Failed to cancel subscription: ${error}`);
            }

            console.log(
                `PayPal subscription ${subscriptionId} cancelled successfully`
            );
        } catch (error) {
            console.error("PayPal cancelSubscription error:", error);
            throw new Error(`Failed to cancel PayPal subscription: ${error}`);
        }
    }

    /**
     * Verify the authenticity of an inbound webhook.
     *
     * The `webhookId` param was dropped — reads `process.env.PAYPAL_WEBHOOK_ID`
     * internally so callers (route + shim) don't need to thread it through.
     * Returns `false` when the env var is absent (never silently accept unsigned
     * webhooks).
     */
    async verifyWebhookSignature(headers: WebhookHeaders, body: unknown): Promise<boolean> {
        const webhookId = process.env.PAYPAL_WEBHOOK_ID;
        if (!webhookId) {
            console.error(
                "PayPal webhook verification skipped: PAYPAL_WEBHOOK_ID not set"
            );
            return false;
        }

        if (!hasPlausiblePayPalTransmission(headers)) {
            console.error("PayPal webhook rejected: missing, foreign or stale transmission headers");
            return false;
        }

        try {
            const verifyRequest = {
                auth_algo: headers["paypal-auth-algo"],
                cert_url: headers["paypal-cert-url"],
                transmission_id: headers["paypal-transmission-id"],
                transmission_sig: headers["paypal-transmission-sig"],
                transmission_time: headers["paypal-transmission-time"],
                webhook_id: webhookId,
                webhook_event: body,
            };

            const response = await fetch(
                `https://api-m.${
                    this.mode === "live" ? "" : "sandbox."
                }paypal.com/v1/notifications/verify-webhook-signature`,
                {
                    method: "POST",
                    signal: AbortSignal.timeout(PAYPAL_FETCH_TIMEOUT_MS),
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: await this.getAccessToken(),
                    },
                    body: JSON.stringify(verifyRequest),
                }
            );

            const result: unknown = await response.json();
            return readJsonProperty(result, "verification_status") === "SUCCESS";
        } catch (error) {
            console.error("PayPal webhook verification error:", error);
            return false;
        }
    }

    /**
     * Translate a verified PayPal webhook into a CanonicalPaymentEvent.
     *
     * All PayPal-to-canonical event-type mappings live here; the shared
     * dispatcher (webhookDispatcher.ts) acts only on the canonical shape.
     */
    async parseWebhookEvent(
        headers: WebhookHeaders,
        body: unknown,
        deps: ParseWebhookEventDeps
    ): Promise<CanonicalPaymentEvent> {
        const event = readPayPalWebhookPayload(body);
        const { systemTenantId } = deps;

        const base = {
            tenantId: systemTenantId,
            providerEventId: event.id,
            // Signed with the body: when PayPal created the event.
            occurredAt: typeof event.create_time === "string" ? event.create_time : undefined,
            raw: body,
        };

        const providerSubscriptionId: string | undefined =
            event.resource?.id || event.resource?.billing_agreement_id;

        // Subscription state events
        switch (event.event_type) {
            case "BILLING.SUBSCRIPTION.ACTIVATED":
                return {
                    ...base,
                    type: "subscription.activated",
                    providerSubscriptionId: event.resource?.id,
                };

            case "BILLING.SUBSCRIPTION.CANCELLED":
                return {
                    ...base,
                    type: "subscription.cancelled",
                    providerSubscriptionId: event.resource?.id,
                };

            case "BILLING.SUBSCRIPTION.SUSPENDED":
                return {
                    ...base,
                    type: "subscription.suspended",
                    providerSubscriptionId: event.resource?.id,
                };

            case "BILLING.SUBSCRIPTION.PAYMENT.FAILED":
                return {
                    ...base,
                    type: "subscription.payment_failed",
                    providerSubscriptionId: event.resource?.id,
                };

            case "PAYMENT.SALE.COMPLETED":
                return {
                    ...base,
                    type: "subscription.payment_completed",
                    providerSubscriptionId:
                        event.resource?.billing_agreement_id,
                    // Sale resources use the v1 shape (amount.total / amount.currency);
                    // fall back to the v2 shape (value / currency_code).
                    amount: parseFloat(
                        event.resource?.amount?.total ??
                            event.resource?.amount?.value ??
                            "0"
                    ),
                    currency:
                        event.resource?.amount?.currency ??
                        event.resource?.amount?.currency_code ??
                        "USD",
                    captureId: event.resource?.id,
                };

            case "BILLING.SUBSCRIPTION.EXPIRED":
                return {
                    ...base,
                    type: "subscription.expired",
                    providerSubscriptionId: event.resource?.id,
                };

            // One-time payment capture events
            case "PAYMENT.CAPTURE.COMPLETED": {
                const resource = event.resource;
                let captureId: string;
                let amount: number;
                let currency: string;
                let customId: string;

                if (resource?.id && resource?.status) {
                    captureId = resource.id;
                    amount = parseFloat(resource.amount?.value ?? "0");
                    currency = resource.amount?.currency_code ?? "USD";
                    customId = resource.custom_id ?? "";
                } else {
                    const capture =
                        resource?.purchase_units?.[0]?.payments?.captures?.[0];
                    captureId = capture?.id ?? "";
                    amount = parseFloat(capture?.amount?.value ?? "0");
                    currency = capture?.amount?.currency_code ?? "USD";
                    customId =
                        resource?.purchase_units?.[0]?.custom_id ?? "";
                }

                return {
                    ...base,
                    type: "payment.completed",
                    amount,
                    currency,
                    captureId,
                    // Signed body: custom_id set at order creation ("<tenantId>:<invoiceId>").
                    paymentReference: customId,
                };
            }

            case "PAYMENT.CAPTURE.DECLINED":
            case "PAYMENT.CAPTURE.DENIED": {
                const resource = event.resource;
                const captureId = resource?.id ?? "";
                const amount = parseFloat(resource?.amount?.value ?? "0");
                const currency = resource?.amount?.currency_code ?? "USD";

                return {
                    ...base,
                    type: "payment.failed",
                    amount,
                    currency,
                    captureId,
                    paymentReference:
                        resource?.custom_id ?? resource?.purchase_units?.[0]?.custom_id ?? "",
                };
            }

            case "PAYMENT.CAPTURE.REFUNDED":
            case "PAYMENT.REFUND.COMPLETED": {
                const captureId = this.resolveCaptureId(event);
                return {
                    ...base,
                    type: "payment.refunded",
                    captureId,
                    ...readRefundId(event.resource, captureId),
                    ...readRefundAmounts(event.resource, event.resource?.seller_payable_breakdown?.total_refunded_amount),
                    // Cross-check only: a refund's custom_id is whatever the refund's
                    // creator set (absent for dashboard refunds). The owner comes
                    // from the stored capture transaction.
                    paymentReference: event.resource?.custom_id,
                };
            }

            // Subscription sale refund / reversal: same handling as a capture
            // refund / reversal; the stored recurring transaction id is the sale id.
            case "PAYMENT.SALE.REFUNDED": {
                const captureId = event.resource?.sale_id ?? event.resource?.id;
                return {
                    ...base,
                    type: "payment.refunded",
                    captureId,
                    ...readRefundId(event.resource, captureId),
                    ...readRefundAmounts(event.resource, event.resource?.total_refunded_amount),
                    paymentReference: event.resource?.custom_id,
                };
            }

            case "PAYMENT.SALE.REVERSED":
                return {
                    ...base,
                    type: "payment.reversed",
                    captureId: event.resource?.sale_id ?? event.resource?.id,
                    paymentReference: event.resource?.custom_id,
                };

            case "PAYMENT.CAPTURE.REVERSED":
                return {
                    ...base,
                    type: "payment.reversed",
                    captureId: this.resolveCaptureId(event),
                    paymentReference: event.resource?.custom_id,
                };

            default:
                return { ...base, type: "ignored" };
        }
    }

    // =========================================================================
    // Internal raw-response PayPal helpers (used by the canonical methods above)
    // =========================================================================

    /**
     * Capture a PayPal order and return the RAW, unchecked PayPal response.
     * Used internally by `capturePayment` (which reads and normalizes the result).
     */
    async captureOrder(orderId: string): Promise<unknown> {
        try {
            const request = new paypal.orders.OrdersCaptureRequest(orderId);
            request.requestBody({});
            const response = await this.client.execute(request);
            return response.result;
        } catch (error) {
            console.error("PayPal captureOrder error:", error);
            throw toCaptureError(error);
        }
    }

    /**
     * Fetch a PayPal order and return the RAW, unchecked PayPal response.
     * Used internally by `getPaymentDetails` (which reads and normalizes the result).
     */
    async getOrderDetails(orderId: string): Promise<unknown> {
        try {
            const request = new paypal.orders.OrdersGetRequest(orderId);
            const response = await this.client.execute(request);
            return response.result;
        } catch (error) {
            console.error("PayPal getOrderDetails error:", error);
            throw new Error(`Failed to get PayPal order details: ${error}`);
        }
    }

    // =========================================================================
    // Subscription helpers (used internally + by create-subscription routes)
    // =========================================================================

    /**
     * Get or create a PayPal product for subscriptions.
     * Products are required before creating billing plans.
     */
    async getOrCreateProduct(params: {
        productId?: string;
        name: string;
        description: string;
    }): Promise<string | undefined> {
        try {
            const accessToken = await this.getAccessToken();

            // If product ID provided, verify it exists
            if (params.productId) {
                const verifyResponse = await fetch(
                    `https://api-m.${
                        this.mode === "live" ? "" : "sandbox."
                    }paypal.com/v1/catalogs/products/${params.productId}`,
                    {
                        method: "GET",
                        signal: AbortSignal.timeout(PAYPAL_FETCH_TIMEOUT_MS),
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: accessToken,
                        },
                    }
                );

                if (verifyResponse.ok) {
                    return params.productId;
                }
                console.warn(
                    `Product ${params.productId} not found, creating new product`
                );
            }

            // Create new product
            const productData = {
                name: params.name,
                description: params.description,
                type: "SERVICE",
                category: "SOFTWARE",
            };

            const response = await fetch(
                `https://api-m.${
                    this.mode === "live" ? "" : "sandbox."
                }paypal.com/v1/catalogs/products`,
                {
                    method: "POST",
                    signal: AbortSignal.timeout(PAYPAL_FETCH_TIMEOUT_MS),
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: accessToken,
                    },
                    body: JSON.stringify(productData),
                }
            );

            if (!response.ok) {
                const error = await response.text();
                throw new Error(`PayPal product creation failed: ${error}`);
            }

            return readPayPalId(await response.json());
        } catch (error) {
            console.error("PayPal getOrCreateProduct error:", error);
            throw new Error(`Failed to get/create PayPal product: ${error}`);
        }
    }

    /**
     * Create a billing plan for subscriptions.
     */
    async createBillingPlan(params: {
        productId: string | undefined;
        name: string;
        description: string;
        amount: number;
        currency: string;
        frequency: PayPalFrequency;
    }): Promise<string | undefined> {
        try {
            const accessToken = await this.getAccessToken();

            const billingPlanData = {
                product_id: params.productId,
                name: params.name,
                description: params.description,
                status: "ACTIVE",
                billing_cycles: [
                    {
                        frequency: params.frequency,
                        tenure_type: "REGULAR",
                        sequence: 1,
                        total_cycles: 0, // Infinite
                        pricing_scheme: {
                            fixed_price: {
                                value: params.amount.toFixed(2),
                                currency_code: params.currency.toUpperCase(),
                            },
                        },
                    },
                ],
                payment_preferences: {
                    auto_bill_outstanding: true,
                    setup_fee_failure_action: "CONTINUE",
                    payment_failure_threshold: 3,
                },
            };

            const response = await fetch(
                `https://api-m.${
                    this.mode === "live" ? "" : "sandbox."
                }paypal.com/v1/billing/plans`,
                {
                    method: "POST",
                    signal: AbortSignal.timeout(PAYPAL_FETCH_TIMEOUT_MS),
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: accessToken,
                    },
                    body: JSON.stringify(billingPlanData),
                }
            );

            if (!response.ok) {
                const error = await response.text();
                throw new Error(
                    `PayPal billing plan creation failed: ${error}`
                );
            }

            return readPayPalId(await response.json());
        } catch (error) {
            console.error("PayPal createBillingPlan error:", error);
            throw new Error(`Failed to create PayPal billing plan: ${error}`);
        }
    }

    /**
     * Create a dynamic billing plan with custom billing cycles (for proration).
     * Creates a NEW plan specifically for this subscription with TRIAL + REGULAR cycles.
     */
    async createDynamicBillingPlan(params: {
        productId: string;
        name: string;
        description: string;
        billingCycles: Array<{
            sequence: number;
            tenure_type: "TRIAL" | "REGULAR";
            total_cycles: number;
            frequency: PayPalFrequency;
            pricing_scheme: {
                fixed_price: {
                    value: string;
                    currency_code: string;
                };
            };
        }>;
    }): Promise<string | undefined> {
        try {
            const accessToken = await this.getAccessToken();

            const billingPlanData = {
                product_id: params.productId,
                name: params.name,
                description: params.description,
                status: "ACTIVE",
                billing_cycles: params.billingCycles,
                payment_preferences: {
                    auto_bill_outstanding: true,
                    setup_fee_failure_action: "CONTINUE",
                    payment_failure_threshold: 3,
                },
            };

            const response = await fetch(
                `https://api-m.${
                    this.mode === "live" ? "" : "sandbox."
                }paypal.com/v1/billing/plans`,
                {
                    method: "POST",
                    signal: AbortSignal.timeout(PAYPAL_FETCH_TIMEOUT_MS),
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: accessToken,
                    },
                    body: JSON.stringify(billingPlanData),
                }
            );

            if (!response.ok) {
                const error = await response.text();
                throw new Error(
                    `PayPal dynamic billing plan creation failed: ${error}`
                );
            }

            const result: unknown = await response.json();
            console.log("Created dynamic PayPal billing plan:", readJsonProperty(result, "id"));
            return readPayPalId(result);
        } catch (error) {
            console.error("PayPal createDynamicBillingPlan error:", error);
            throw new Error(
                `Failed to create dynamic PayPal billing plan: ${error}`
            );
        }
    }

    // =========================================================================
    // Helpers
    // =========================================================================

    /**
     * Map PayPal order/payment status to our internal status.
     */
    mapPaymentStatus(paypalStatus: string): PaymentStatus {
        switch (paypalStatus.toUpperCase()) {
            case "COMPLETED":
            case "APPROVED":
                return "paid";
            case "CREATED":
            case "SAVED":
            case "PAYER_ACTION_REQUIRED":
                return "pending";
            case "VOIDED":
                return "void";
            case "DENIED":
            case "DECLINED":
            case "FAILED":
                return "failed";
            case "REFUNDED":
            case "PARTIALLY_REFUNDED":
                return "refunded";
            default:
                return "pending";
        }
    }

    /**
     * Resolve the original capture id from a refund/reversal event.
     * Mirrors the resolveCaptureTransactionId logic from paypalWebhookHandler.ts.
     */
    private resolveCaptureId(event: PayPalWebhookPayload): string | undefined {
        const resource = event?.resource;
        if (resource?.capture_id) return resource.capture_id;
        const upLink = resource?.links?.find?.((l) => l?.rel === "up");
        if (upLink?.href) {
            const match = upLink.href.match(/\/captures\/([^/?]+)/);
            if (match) return match[1];
        }
        return resource?.id ?? undefined;
    }

    /**
     * Get OAuth access token for API calls.
     */
    private async getAccessToken(): Promise<string> {
        const auth = Buffer.from(
            `${this.client.environment.clientId}:${
                this.client.environment.clientSecret
            }`
        ).toString("base64");

        const response = await fetch(
            `https://api-m.${
                this.mode === "live" ? "" : "sandbox."
            }paypal.com/v1/oauth2/token`,
            {
                method: "POST",
                signal: AbortSignal.timeout(PAYPAL_FETCH_TIMEOUT_MS),
                headers: {
                    Authorization: `Basic ${auth}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: "grant_type=client_credentials",
            }
        );

        const data: unknown = await response.json();
        return `Bearer ${readJsonProperty(data, "access_token")}`;
    }
}
