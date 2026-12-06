/// <reference path="../types/paypal-checkout-server-sdk.d.ts" />
// PayPal provider integration
import paypal from "@paypal/checkout-server-sdk";
import type { PaymentStatus } from "@moix197/helpers";
import type {
    PayPalCredentials,
    CreateCheckoutSessionParams,
    CheckoutSessionResponse,
    PayPalOrderResponse,
    PayPalCaptureResponse,
} from "../types";

export class PayPalProvider {
    private client: paypal.core.PayPalHttpClient;
    private tenantId: string;
    private mode: "sandbox" | "live";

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

    /**
     * Create a one-time payment order
     */
    async createOneTimeOrder(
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
            const order = response.result as PayPalOrderResponse;

            // Find approval URL
            const approvalUrl =
                order.links.find((link) => link.rel === "approve")?.href || "";

            return {
                sessionId: order.id,
                approvalUrl,
                providerSessionId: order.id,
            };
        } catch (error) {
            console.error("PayPal createOneTimeOrder error:", error);
            throw new Error(`Failed to create PayPal order: ${error}`);
        }
    }

    /**
     * Get order details from PayPal
     */
    async getOrderDetails(orderId: string): Promise<PayPalOrderResponse> {
        try {
            const request = new paypal.orders.OrdersGetRequest(orderId);
            const response = await this.client.execute(request);
            return response.result as PayPalOrderResponse;
        } catch (error) {
            console.error("PayPal getOrderDetails error:", error);
            throw new Error(`Failed to get PayPal order details: ${error}`);
        }
    }

    /**
     * Capture an approved order
     */
    async captureOrder(orderId: string): Promise<PayPalCaptureResponse> {
        try {
            const request = new paypal.orders.OrdersCaptureRequest(orderId);
            request.requestBody({});
            const response = await this.client.execute(request);
            return response.result as PayPalCaptureResponse;
        } catch (error) {
            console.error("PayPal captureOrder error:", error);
            throw new Error(`Failed to capture PayPal order: ${error}`);
        }
    }

    /**
     * Map PayPal order/payment status to our internal status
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
     * Verify webhook signature
     * @see https://developer.paypal.com/api/rest/webhooks/rest/#verify-webhook-signature
     */
    async verifyWebhookSignature(
        webhookId: string,
        headers: any,
        body: any
    ): Promise<boolean> {
        try {
            // Build verification request
            const verifyRequest = {
                auth_algo: headers["paypal-auth-algo"],
                cert_url: headers["paypal-cert-url"],
                transmission_id: headers["paypal-transmission-id"],
                transmission_sig: headers["paypal-transmission-sig"],
                transmission_time: headers["paypal-transmission-time"],
                webhook_id: webhookId,
                webhook_event: body,
            };

            // Make verification request to PayPal
            const response = await fetch(
                `https://api-m.${
                    this.mode === "live" ? "" : "sandbox."
                }paypal.com/v1/notifications/verify-webhook-signature`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: await this.getAccessToken(),
                    },
                    body: JSON.stringify(verifyRequest),
                }
            );

            const result = await response.json();
            return result.verification_status === "SUCCESS";
        } catch (error) {
            console.error("PayPal webhook verification error:", error);
            return false;
        }
    }

    /**
     * Get or create a PayPal product for subscriptions
     * Products are required before creating billing plans
     */
    async getOrCreateProduct(params: {
        productId?: string;
        name: string;
        description: string;
    }): Promise<string> {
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
                        headers: {
                            "Content-Type": "application/json",
                            Authorization: accessToken,
                        },
                    }
                );

                if (verifyResponse.ok) {
                    return params.productId;
                }
                // If not found, create new product below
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

            const result = await response.json();
            return result.id;
        } catch (error) {
            console.error("PayPal getOrCreateProduct error:", error);
            throw new Error(`Failed to get/create PayPal product: ${error}`);
        }
    }

    /**
     * Create a billing plan for subscriptions
     */
    async createBillingPlan(params: {
        productId: string;
        name: string;
        description: string;
        amount: number;
        currency: string;
        interval: "MONTH" | "YEAR";
    }): Promise<string> {
        try {
            const accessToken = await this.getAccessToken();

            const billingPlanData = {
                product_id: params.productId,
                name: params.name,
                description: params.description,
                status: "ACTIVE",
                billing_cycles: [
                    {
                        frequency: {
                            interval_unit: params.interval,
                            interval_count: 1,
                        },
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

            const result = await response.json();
            return result.id;
        } catch (error) {
            console.error("PayPal createBillingPlan error:", error);
            throw new Error(`Failed to create PayPal billing plan: ${error}`);
        }
    }

    /**
     * Create a dynamic billing plan with custom billing cycles (for proration)
     * Creates a NEW plan specifically for this subscription with TRIAL + REGULAR cycles
     */
    async createDynamicBillingPlan(params: {
        productId: string;
        name: string;
        description: string;
        billingCycles: Array<{
            sequence: number;
            tenure_type: "TRIAL" | "REGULAR";
            total_cycles: number;
            frequency?: {
                interval_unit: string;
                interval_count: number;
            };
            pricing_scheme: {
                fixed_price: {
                    value: string;
                    currency_code: string;
                };
            };
        }>;
    }): Promise<string> {
        try {
            const accessToken = await this.getAccessToken();

            // Map billing cycles to include required frequency fields
            const mappedCycles = params.billingCycles.map((cycle) => ({
                ...cycle,
                // Use provided frequency or default to MONTH for REGULAR cycles
                frequency: cycle.frequency || {
                    interval_unit: "MONTH",
                    interval_count: 1,
                },
            }));

            const billingPlanData = {
                product_id: params.productId,
                name: params.name,
                description: params.description,
                status: "ACTIVE",
                billing_cycles: mappedCycles,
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

            const result = await response.json();
            console.log("Created dynamic PayPal billing plan:", result.id);
            return result.id;
        } catch (error) {
            console.error("PayPal createDynamicBillingPlan error:", error);
            throw new Error(
                `Failed to create dynamic PayPal billing plan: ${error}`
            );
        }
    }

    /**
     * Create a subscription
     */
    async createSubscription(params: {
        billingPlanId: string;
        tenantId: string;
        subscriptionId: string;
        successUrl: string;
        cancelUrl: string;
    }): Promise<{ subscriptionId: string; approvalUrl: string }> {
        try {
            const accessToken = await this.getAccessToken();

            const subscriptionData = {
                plan_id: params.billingPlanId,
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

            const result = await response.json();

            // Find approval URL
            const approvalUrl =
                result.links.find((link: any) => link.rel === "approve")
                    ?.href || "";

            return {
                subscriptionId: result.id,
                approvalUrl,
            };
        } catch (error) {
            console.error("PayPal createSubscription error:", error);
            throw new Error(`Failed to create PayPal subscription: ${error}`);
        }
    }

    /**
     * Get subscription details
     */
    async getSubscriptionDetails(subscriptionId: string): Promise<any> {
        try {
            const accessToken = await this.getAccessToken();

            const response = await fetch(
                `https://api-m.${
                    this.mode === "live" ? "" : "sandbox."
                }paypal.com/v1/billing/subscriptions/${subscriptionId}`,
                {
                    method: "GET",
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

            return await response.json();
        } catch (error) {
            console.error("PayPal getSubscriptionDetails error:", error);
            throw new Error(
                `Failed to get PayPal subscription details: ${error}`
            );
        }
    }

    /**
     * Cancel a subscription
     * The subscription will remain active until the end of the current billing cycle
     * @param subscriptionId - PayPal subscription ID
     * @param reason - Optional reason for cancellation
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
     * Create a subscription (works with both standard and dynamic billing plans)
     * @param params - Subscription parameters
     * @returns Subscription ID and approval URL
     */
    async createSubscriptionWithCycles(params: {
        billingPlanId: string;
        tenantId: string;
        subscriptionId: string;
        successUrl: string;
        cancelUrl: string;
    }): Promise<{ subscriptionId: string; approvalUrl: string }> {
        try {
            const accessToken = await this.getAccessToken();

            const subscriptionData: any = {
                plan_id: params.billingPlanId,
                custom_id: `${params.tenantId}:${params.subscriptionId}`,
                application_context: {
                    brand_name: "Your Brand",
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

            const result = await response.json();

            // Find approval URL
            const approvalUrl =
                result.links.find((link: any) => link.rel === "approve")
                    ?.href || "";

            return {
                subscriptionId: result.id,
                approvalUrl,
            };
        } catch (error) {
            console.error("PayPal createSubscriptionWithCycles error:", error);
            throw new Error(
                `Failed to create PayPal subscription with cycles: ${error}`
            );
        }
    }

    /**
     * Get OAuth access token for API calls
     */
    private async getAccessToken(): Promise<string> {
        const auth = Buffer.from(
            `${(this.client as any).environment.clientId}:${
                (this.client as any).environment.clientSecret
            }`
        ).toString("base64");

        const response = await fetch(
            `https://api-m.${
                this.mode === "live" ? "" : "sandbox."
            }paypal.com/v1/oauth2/token`,
            {
                method: "POST",
                headers: {
                    Authorization: `Basic ${auth}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: "grant_type=client_credentials",
            }
        );

        const data = await response.json();
        return `Bearer ${data.access_token}`;
    }
}
