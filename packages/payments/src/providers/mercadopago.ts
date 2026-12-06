// MercadoPago provider integration
import MercadoPago, { Preference } from "mercadopago";
import type { PaymentStatus } from "@moix197/helpers";
import type {
    MercadoPagoCredentials,
    CreateCheckoutSessionParams,
    CheckoutSessionResponse,
    MercadoPagoPaymentData,
} from "../types";
import { buildMercadoPagoNotificationUrl } from "../helpers/mercadopagoSignature";
import { getMercadoPagoAccessToken } from "../helpers/mercadopagoCredentials";

export class MercadoPagoProvider {
    private client: MercadoPago;
    private tenantId: string;

    constructor(credentials: MercadoPagoCredentials, tenantId: string) {
        this.tenantId = tenantId;
        this.client = new MercadoPago({
            accessToken: getMercadoPagoAccessToken(credentials) ?? "",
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
                // tenantId lets the webhook pick this account's secret for x-signature verification
                notification_url: buildMercadoPagoNotificationUrl(process.env.MERCADOPAGO_WEBHOOK_URL, params.tenantId),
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
}