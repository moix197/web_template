import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import {
    getDataFromDb,
    addItemToDb,
    updateItemFromDb,
} from "@moix197/db/server";
import {
    PayPalProvider,
    parsePaymentReference,
    processPaypalWebhookEvent,
} from "@moix197/payments/server";
import type {
    PayPalWebhookEvent,
    PaypalWebhookHandlerResponse,
} from "@moix197/payments/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { logger, sanitizeWebhookPayload } from "@moix197/observability/server";

async function handlePayPalWebhook(
    req: Request,
): Promise<PaypalWebhookHandlerResponse> {
    try {
        const body = await req.text();
        const webhookEvent: PayPalWebhookEvent = JSON.parse(body);

        const eventType = webhookEvent.event_type;
        const systemTenantId = process.env.SYSTEM_TENANT_ID!;

        // SECURITY: Verify webhook signature BEFORE processing ANY events
        const webhookId = process.env.PAYPAL_WEBHOOK_ID;
        if (!webhookId) {
            logger.error(
                "SECURITY: PAYPAL_WEBHOOK_ID not configured - rejecting webhook",
            );
            return {
                status: "error",
                message: "Webhook verification not configured",
            };
        }

        // Determine which tenant's merchant account to use for verification
        const isSubscriptionEvent =
            eventType.startsWith("BILLING.SUBSCRIPTION") ||
            eventType === "PAYMENT.SALE.COMPLETED";
        let verificationTenantId = systemTenantId; // Default to SYSTEM tenant for subscriptions

        // For one-time payment events, extract tenant from custom_id
        if (!isSubscriptionEvent) {
            const resource = webhookEvent.resource;
            let customId = "";

            if (resource.custom_id) {
                customId = resource.custom_id;
            } else if (resource.purchase_units?.[0]?.custom_id) {
                customId = resource.purchase_units[0].custom_id;
            }

            if (customId) {
                const referenceData = parsePaymentReference({
                    referenceString: customId,
                    provider: "paypal",
                });
                if (referenceData) {
                    verificationTenantId = referenceData.tenantId;
                }
            }
        }

        // Get merchant account for verification
        const merchantAccounts = await getDataFromDb({
            category: "merchantAccounts",
            data: {
                tenantId: verificationTenantId,
                provider: "paypal",
                status: "connected",
            },
            models: basicModels,
        });

        if (!merchantAccounts || merchantAccounts.length === 0) {
            logger.error(
                "SECURITY: No PayPal merchant account found for tenant",
                { verificationTenantId },
            );
            return {
                status: "error",
                message: "Payment provider not configured",
            };
        }

        const merchantAccount = merchantAccounts[0];

        // Verify signature
        const provider = new PayPalProvider(
            merchantAccount.credentials,
            verificationTenantId,
            merchantAccount.mode || "sandbox",
        );

        // Convert Next.js Headers object to plain object for PayPal verification
        // PayPal provider expects bracket notation access (headers["paypal-auth-algo"])
        const headersObj: Record<string, string> = {};
        req.headers.forEach((value, key) => {
            headersObj[key] = value;
        });

        const isValid = await provider.verifyWebhookSignature(
            webhookId,
            headersObj,
            webhookEvent,
        );

        if (!isValid) {
            logger.error("SECURITY: Invalid webhook signature - rejecting");
            return {
                status: "error",
                message: "Invalid webhook signature",
            };
        }

        logger.info("Webhook signature verified", {
            verificationTenantId,
            payload: sanitizeWebhookPayload(webhookEvent),
        });

        // Delegate all event branching to the pure handler.
        // The handler is fully testable in isolation — see
        // packages/payments/src/__tests__/paypalWebhookHandler.test.ts.
        return await processPaypalWebhookEvent(
            {
                event: webhookEvent,
                systemTenantId,
                models: basicModels,
            },
            {
                getDataFromDb,
                addItemToDb,
                updateItemFromDb,
                secureBroadcast,
                mapPaymentStatus: provider.mapPaymentStatus.bind(provider),
            },
        );
    } catch (error) {
        logger.error("Error processing PayPal webhook", { error: String(error) });
        return {
            status: "error",
            message: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

export const POST = apiHandler({ POST: handlePayPalWebhook }, {
    rateLimit: { strategy: "fixed-window", limit: 300, windowMs: 60_000, keyBy: ["ip"] },
});
