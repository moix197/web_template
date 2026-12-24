import type { BaseJobData } from "@moix197/queue";

// ============================================================================
// Subscription Job Data — domain type owned by payments package
// ============================================================================

export interface SubscriptionJobData extends BaseJobData {
    jobType:
        | "cancel-expired"
        | "activate-scheduled"
        | "cancel-paypal"
        | "expire-trials"
        | "process-webhook"
        | "activate-paid"
        | "cleanup-duplicate-active"
        | "cancel-superseded"
        | "sweep-unpaid-active"
        | "check-unfinished-payments";
    subscriptionId?: string;
    planId?: string;
}

// Payment types for MercadoPago integration

export interface MercadoPagoCredentials {
    mp_access_token: string;
    mp_public_key?: string;
    /**
     * MercadoPago webhook signing secret used to verify the `x-signature`
     * header via HMAC-SHA256. Stored encrypted at rest inside
     * `merchantAccount.credentials`. When absent/empty, `verifyWebhookSignature`
     * MUST return `false` — never accept an unsigned webhook.
     */
    mp_webhook_secret?: string;
}

// Payment types for PayPal integration

export interface PayPalCredentials {
    pp_client_id: string;
    pp_client_secret: string;
    pp_merchant_id?: string;
}

export interface CreateCheckoutSessionParams {
    tenantId: string;
    amount: number;
    currency: string;
    invoiceId?: string;
    subscriptionId?: string;
    kind: "one_time" | "recurring";
    successUrl: string;
    cancelUrl: string;
    description?: string;
    customerEmail?: string;
}

export interface CheckoutSessionResponse {
    /** Undefined only when PayPal's create-order response carried no id. */
    sessionId: string | undefined;
    approvalUrl: string;
    /** Same id as `sessionId`. */
    providerSessionId: string | undefined;
}

export interface PaymentWebhookData {
    id: string;
    action: string;
    type: string;
    data: {
        id: string;
    };
}

export interface MercadoPagoPaymentData {
    id: number;
    status: string;
    status_detail: string;
    payment_method_id: string;
    payment_type_id: string;
    external_reference?: string;
    transaction_amount: number;
    currency_id: string;
    payer: {
        id: string;
        email: string;
    };
    metadata?: Record<string, unknown>;
}

export interface PayPalOrderResponse {
    id: string;
    status: string;
    purchase_units: Array<{
        amount: {
            currency_code: string;
            value: string;
        };
        custom_id?: string;
    }>;
    payer?: {
        email_address?: string;
        payer_id?: string;
    };
    links: Array<{
        href: string;
        rel: string;
    }>;
}

export interface PayPalCaptureResponse {
    id: string;
    status: string;
    purchase_units: Array<{
        payments: {
            captures: Array<{
                id: string;
                status: string;
                amount: {
                    currency_code: string;
                    value: string;
                };
            }>;
        };
    }>;
}

// PayPal Subscription types
export interface CreateBillingPlanParams {
    name: string;
    description: string;
    amount: number;
    currency: string;
    interval: "MONTH" | "YEAR";
}

export interface PayPalBillingPlanResponse {
    id: string;
    name: string;
    description: string;
    status: string;
}

export interface CreatePayPalSubscriptionParams {
    billingPlanId: string;
    tenantId: string;
    subscriptionId: string;
    successUrl: string;
    cancelUrl: string;
}

export interface PayPalSubscriptionResponse {
    id: string;
    status: string;
    links: Array<{
        href: string;
        rel: string;
        method?: string;
    }>;
}