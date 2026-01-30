// MercadoPago provider integration
import MercadoPago, { Preference } from "mercadopago";
import type { PaymentStatus } from "@moix197/helpers";
import type {
    MercadoPagoCredentials,
    CreateCheckoutSessionParams,
    CheckoutSessionResponse,
    MercadoPagoPaymentData,
} from "../types";

export class MercadoPagoProvider {
    private client: MercadoPago;
    private tenantId: string;

    constructor(credentials: MercadoPagoCredentials, tenantId: string) {
        this.tenantId = tenantId;
        this.client = new MercadoPago({
            accessToken: credentials.access_token,
        });
    }

    /**
     * Create a checkout session (preference) in MercadoPago
     */
    async createCheckoutSession(
        params: CreateCheckoutSessionParams
    ): Promise<CheckoutSessionResponse> {
        try {
            const preference = new Preference(this.client);

            // Create preference data
            const preferenceData = {
                items: [
                    {
                        id: params.invoiceId || params.subscriptionId || "item-1",
                        title: params.description || "Payment",
                        quantity: 1,
                        unit_price: params.amount,
                        currency_id: params.currency.toUpperCase(),
                    },
                ],
                payer: {
                    email: params.customerEmail,
                },
                back_urls: {
                    success: params.successUrl,
                    failure: params.cancelUrl,
                    pending: params.cancelUrl,
                },
                auto_return: "approved" as const,
                external_reference: `${params.tenantId}:${params.invoiceId || params.subscriptionId}`,
                notification_url: process.env.MERCADOPAGO_WEBHOOK_URL,
                metadata: {
                    tenant_id: params.tenantId,
                    invoice_id: params.invoiceId,
                    subscription_id: params.subscriptionId,
                    kind: params.kind,
                },
            };

            const response = await preference.create({ body: preferenceData });

            return {
                sessionId: response.id!,
                approvalUrl: response.init_point!,
                providerSessionId: response.id!,
            };
        } catch (error) {
            console.error("MercadoPago createCheckoutSession error:", error);
            throw new Error(`Failed to create MercadoPago preference: ${error}`);
        }
    }

    /**
     * Get payment details from MercadoPago
     */
    async getPaymentDetails(paymentId: string): Promise<MercadoPagoPaymentData> {
        try {
            const payment = await (this.client as any).payment.get({
                id: paymentId,
            });

            return {
                id: payment.id!,
                status: payment.status!,
                status_detail: payment.status_detail!,
                payment_method_id: payment.payment_method_id!,
                payment_type_id: payment.payment_type_id!,
                external_reference: payment.external_reference!,
                transaction_amount: payment.transaction_amount!,
                currency_id: payment.currency_id!,
                payer: {
                    id: payment.payer?.id || "",
                    email: payment.payer?.email || "",
                },
                metadata: payment.metadata,
            };
        } catch (error) {
            console.error("MercadoPago getPaymentDetails error:", error);
            throw new Error(`Failed to get MercadoPago payment details: ${error}`);
        }
    }

    /**
     * Map MercadoPago status to our internal status
     */
    mapPaymentStatus(mpStatus: string): PaymentStatus {
        switch (mpStatus) {
            case "approved":
                return "paid";
            case "pending":
            case "in_process":
            case "in_mediation":
                return "pending";
            case "rejected":
            case "cancelled":
                return "failed";
            case "refunded":
                return "refunded";
            case "charged_back":
                return "failed";
            default:
                return "pending";
        }
    }

    /**
     * Validate webhook signature (TODO: implement x-signature validation)
     */
    validateWebhookSignature(payload: string, signature: string): boolean {
        // TODO: Implement MercadoPago x-signature validation
        // For now, we'll return true but this should be implemented for security
        console.warn("MercadoPago webhook signature validation not implemented yet");
        return true;
    }
}