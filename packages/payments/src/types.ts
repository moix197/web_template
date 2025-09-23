// Payment types for MercadoPago integration

export interface MercadoPagoCredentials {
    access_token: string;
    public_key?: string;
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
    sessionId: string;
    approvalUrl: string;
    providerSessionId: string;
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
    metadata?: any;
}