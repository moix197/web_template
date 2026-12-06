import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import {
    getDataFromDb,
    addItemToDb,
    updateItemFromDb,
} from "@moix197/db/server";
import {
    PayPalProvider,
    processPaymentWebhook,
    parsePaymentReference,
    updateSubscriptionFromWebhook,
    createRecurringInvoiceAndTransaction,
    updateTenantStatusFromPlan,
    isWebhookEventStale,
    claimWebhookEvent,
    releaseWebhookEvent,
} from "@moix197/payments/server";
import { UserFacingError } from "@moix197/next-ui";
import ProcessedWebhookEvent from "@/data/models/ProcessedWebhookEvent.model";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

interface WebhookResponse {
    status: string;
    transactionId?: string;
    invoiceStatus?: string;
    message?: string;
}

interface PayPalWebhookEvent {
    id: string;
    create_time?: string;
    event_type: string;
    resource: {
        id?: string;
        status?: string;
        amount?: {
            currency_code: string;
            value: string;
        };
        custom_id?: string;
        billing_agreement_id?: string; // For subscription-related webhooks
        purchase_units?: Array<{
            payments?: {
                captures?: Array<{
                    id: string;
                    status: string;
                    amount: {
                        currency_code: string;
                        value: string;
                    };
                }>;
            };
            custom_id?: string;
        }>;
    };
}

async function handlePayPalWebhook(req: Request): Promise<WebhookResponse> {
    // Set once this delivery owns the event id; on a processing error it is released and a 5xx returned so PayPal retries
    let eventClaim: Parameters<typeof releaseWebhookEvent>[0] | null = null;
    try {
        const body = await req.text();
        const webhookEvent: PayPalWebhookEvent = JSON.parse(body);

        const eventType = webhookEvent.event_type;
        const systemTenantId = process.env.SYSTEM_TENANT_ID!;

        // SECURITY: Verify webhook signature BEFORE processing ANY events
        const webhookId = process.env.PAYPAL_WEBHOOK_ID;
        if (!webhookId) {
            console.error(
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
            console.error(
                "SECURITY: No PayPal merchant account found for tenant:",
                verificationTenantId,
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
            console.error("SECURITY: Invalid webhook signature - rejecting");
            return {
                status: "error",
                message: "Invalid webhook signature",
            };
        }

        console.log(
            "✓ Webhook signature verified for tenant:",
            verificationTenantId,
        );

        // Replay protection: drop old events and process each event id once
        if (isWebhookEventStale(webhookEvent.create_time)) {
            console.warn("SECURITY: Rejecting stale PayPal webhook event:", webhookEvent.id);
            return { status: "ignored", message: "Stale webhook event" };
        }

        const claimKey = {
            eventModel: ProcessedWebhookEvent,
            tenantId: systemTenantId,
            provider: "paypal",
            eventId: webhookEvent.id,
        };
        if (!(await claimWebhookEvent(claimKey))) {
            console.log("Duplicate PayPal webhook event ignored:", webhookEvent.id);
            return { status: "duplicate", message: "Event already processed" };
        }
        eventClaim = claimKey;

        // Handle subscription events
        if (eventType === "BILLING.SUBSCRIPTION.ACTIVATED") {
            const result = await updateSubscriptionFromWebhook(
                {
                    providerSubscriptionId: webhookEvent.resource.id,
                    subscriptionData: { status: "active" },
                    updateCheckoutSession: true,
                    tenantId: systemTenantId,
                    models: basicModels,
                },
                { getDataFromDb, updateItemFromDb },
            );

            // Handle mid-trial upgrade: clear trial flag and unfreeze tenant
            if (result.subscription?.meta?.trial?.isTrial) {
                console.log(
                    `[Webhook] Subscription ${result.subscription._id} was upgraded from trial`,
                );

                // Clear trial flag (keep dates for analytics)
                await updateItemFromDb({
                    category: "subscriptions",
                    id: result.subscription._id.toString(),
                    data: {
                        "meta.trial.isTrial": false,
                        // Keep meta.trial.startDate and meta.trial.endDate for historical records
                    },
                    models: basicModels,
                });

                console.log(
                    `[Webhook] Cleared trial flag for subscription ${result.subscription._id}`,
                );

                // Update tenant status based on plan (activates if paid plan, pauses if free)
                await updateTenantStatusFromPlan(
                    {
                        planId: result.subscription.planId?.toString(),
                        tenantId: result.subscription.parent_id.toString(),
                        models: basicModels,
                    },
                    { getDataFromDb, updateItemFromDb, secureBroadcast },
                );
            } else {
                // Non-trial subscription activation - also update tenant status
                // The function has built-in no-op if status is already correct
                await updateTenantStatusFromPlan(
                    {
                        planId: result.subscription.planId?.toString(),
                        tenantId: result.subscription.parent_id.toString(),
                        models: basicModels,
                    },
                    { getDataFromDb, updateItemFromDb, secureBroadcast },
                );
            }

            // Cancel old active subscriptions for this tenant
            // Mirrors the afterNew hook logic from subscriptions.ts
            const oldSubscriptions = await getDataFromDb({
                category: "subscriptions",
                data: {
                    tenantId: systemTenantId,
                    parent_id: result.subscription.parent_id,
                    parentModel: "Tenant",
                    status: "active",
                    _id: { $ne: result.subscription._id },
                },
                models: basicModels,
            });

            // Cancel each old subscription
            for (const oldSub of oldSubscriptions) {
                await updateItemFromDb({
                    category: "subscriptions",
                    id: oldSub._id.toString(),
                    data: { status: "cancelled", cancelAt: new Date() },
                    models: basicModels,
                });

                // Broadcast old subscription cancellation to tenant owner
                await secureBroadcast({
                    event: "category:itemUpdated",
                    category: "subscriptions",
                    itemId: oldSub._id.toString(),
                    tenantId: oldSub.parent_id.toString(),
                });
            }

            // Broadcast new subscription activation to tenant owner
            await secureBroadcast({
                event: "category:itemUpdated",
                category: "subscriptions",
                itemId: result.subscription._id.toString(),
                tenantId: result.subscription.parent_id.toString(),
            });

            // Broadcast checkoutSession update to tenant owner
            if (result.checkoutSession) {
                await secureBroadcast({
                    event: "category:itemUpdated",
                    category: "checkoutSessions",
                    itemId: result.checkoutSession._id.toString(),
                    tenantId: result.subscription.parent_id.toString(),
                });
            }

            return {
                status: "processed",
                message: "Subscription activated",
                invoiceStatus: result.subscription.status,
            };
        }

        if (eventType === "BILLING.SUBSCRIPTION.CANCELLED") {
            // PayPal sends this webhook when subscription is cancelled
            // This happens immediately after user downgrades (we call PayPal cancel API)
            // BUT user should keep access until currentPeriodEnd (no reimbursements)

            // Get the subscription to find its currentPeriodEnd
            const result = await updateSubscriptionFromWebhook(
                {
                    providerSubscriptionId: webhookEvent.resource.id,
                    subscriptionData: {}, // Don't update status yet - just fetch it
                    tenantId: systemTenantId,
                    models: basicModels,
                },
                { getDataFromDb, updateItemFromDb },
            );

            // Update cancelAt if not already set (safety check)
            // Keep status as "active" so user retains access until period ends
            // Phase 10 (BullMQ) will set status to "cancelled" when cancelAt arrives
            const updateData: any = {};
            if (
                !result.subscription.cancelAt &&
                result.subscription.currentPeriodEnd
            ) {
                updateData.cancelAt = result.subscription.currentPeriodEnd;
            }

            if (Object.keys(updateData).length > 0) {
                await updateItemFromDb({
                    category: "subscriptions",
                    id: result.subscription._id.toString(),
                    data: updateData,
                    models: basicModels,
                });
                console.log(
                    `Set cancelAt to ${updateData.cancelAt} for subscription ${result.subscription._id} - user keeps access until then`,
                );

                // Broadcast subscription cancellation to tenant owner
                await secureBroadcast({
                    event: "category:itemUpdated",
                    category: "subscriptions",
                    itemId: result.subscription._id.toString(),
                    tenantId: result.subscription.parent_id.toString(),
                });
            }

            // DON'T activate scheduled subscriptions here
            // Phase 10 (BullMQ) will activate when scheduledActivationDate arrives

            return {
                status: "processed",
                message:
                    "Subscription will remain active until end of billing period",
                invoiceStatus: result.subscription.status,
            };
        }

        if (eventType === "BILLING.SUBSCRIPTION.SUSPENDED") {
            const result = await updateSubscriptionFromWebhook(
                {
                    providerSubscriptionId: webhookEvent.resource.id,
                    subscriptionData: { status: "suspended" },
                    tenantId: systemTenantId,
                    models: basicModels,
                },
                { getDataFromDb, updateItemFromDb },
            );

            // Broadcast subscription suspension to tenant owner
            await secureBroadcast({
                event: "category:itemUpdated",
                category: "subscriptions",
                itemId: result.subscription._id.toString(),
                tenantId: result.subscription.parent_id.toString(),
            });

            return {
                status: "processed",
                message: "Subscription suspended",
                invoiceStatus: result.subscription.status,
            };
        }

        if (eventType === "PAYMENT.SALE.COMPLETED") {
            // Get subscription first
            const { subscription } = await updateSubscriptionFromWebhook(
                {
                    providerSubscriptionId:
                        webhookEvent.resource.billing_agreement_id,
                    subscriptionData: {}, // Will update lastBilledAt in createRecurringInvoiceAndTransaction
                    tenantId: systemTenantId,
                    models: basicModels,
                },
                { getDataFromDb, updateItemFromDb },
            );

            // GUARD: Update status to pending_activation on first payment only
            if (subscription.status === "payment_session_pending") {
                await updateItemFromDb({
                    category: "subscriptions",
                    id: subscription._id.toString(),
                    data: { status: "pending_activation" },
                    models: basicModels,
                });

                // Broadcast status change to tenant owner
                await secureBroadcast({
                    event: "category:itemUpdated",
                    category: "subscriptions",
                    itemId: subscription._id.toString(),
                    tenantId: subscription.parent_id.toString(),
                });

                console.log(
                    `✓ First payment completed - subscription ${subscription._id} moved to pending_activation`,
                );
            }

            // Create invoice and transaction for recurring payment
            const { invoice, transaction } =
                await createRecurringInvoiceAndTransaction(
                    {
                        subscription,
                        saleId: webhookEvent.resource.id,
                        amount: parseFloat(
                            webhookEvent.resource.amount?.value || "0",
                        ),
                        currency:
                            webhookEvent.resource.amount?.currency_code ||
                            "USD",
                        tenantId: systemTenantId,
                        provider: "paypal",
                        meta: webhookEvent,
                        models: basicModels,
                    },
                    { addItemToDb, updateItemFromDb, getDataFromDb },
                );

            return {
                status: "processed",
                transactionId: transaction._id.toString(),
                invoiceStatus: invoice.status,
                message: "Recurring payment processed",
            };
        }

        // Only process payment capture events (one-time payments)
        if (
            eventType !== "PAYMENT.CAPTURE.COMPLETED" &&
            eventType !== "PAYMENT.CAPTURE.DENIED"
        ) {
            return {
                status: "ignored",
                message: `Event ${eventType} not processed`,
            };
        }

        // Extract capture details
        const resource = webhookEvent.resource;
        let captureId: string;
        let captureStatus: string;
        let captureAmount: number;
        let captureCurrency: string;
        let customId: string;

        // PayPal webhook structure varies by event type
        if (resource.id && resource.status) {
            // Direct capture resource
            captureId = resource.id;
            captureStatus = resource.status;
            captureAmount = parseFloat(resource.amount?.value || "0");
            captureCurrency = resource.amount?.currency_code || "USD";
            customId = resource.custom_id || "";
        } else if (resource.purchase_units && resource.purchase_units[0]) {
            // Capture within purchase_units
            const capture = resource.purchase_units[0].payments?.captures?.[0];
            if (!capture) {
                return {
                    status: "error",
                    message: "No capture data found in webhook",
                };
            }
            captureId = capture.id;
            captureStatus = capture.status;
            captureAmount = parseFloat(capture.amount.value);
            captureCurrency = capture.amount.currency_code;
            customId = resource.purchase_units[0].custom_id || "";
        } else {
            return {
                status: "error",
                message: "Invalid webhook structure",
            };
        }

        // Parse custom_id to get tenantId and invoiceId
        const referenceData = parsePaymentReference({
            referenceString: customId,
            provider: "paypal",
        });

        if (!referenceData) {
            return {
                status: "error",
                message: "Invalid custom_id format",
            };
        }

        const { tenantId, invoiceId } = referenceData;

        // Signature already verified at top of handler with tenant-specific merchant account
        // merchantAccount is available from top-level verification

        // Get Invoice to extract payer information
        const invoices = await getDataFromDb({
            category: "invoices",
            data: {
                _id: invoiceId,
                tenantId: tenantId,
            },
            models: basicModels,
        });

        if (!invoices || invoices.length === 0) {
            return {
                status: "error",
                message: "Invoice not found",
            };
        }

        const invoice = invoices[0];

        // Map PayPal status to our internal status (reuse provider from verification)
        const transactionStatus = provider.mapPaymentStatus(captureStatus);

        // Process webhook using shared helper
        const result = await processPaymentWebhook(
            {
                tenantId: tenantId,
                invoiceId: invoiceId,
                captureId: captureId,
                amount: captureAmount,
                currency: captureCurrency,
                status: transactionStatus,
                provider: "paypal",
                payerCustomerId: invoice.payerCustomerId.toString(),
                payerEmail: invoice.billToEmail,
                meta: webhookEvent,
                models: basicModels,
            },
            {
                getDataFromDb,
                addItemToDb,
                updateItemFromDb,
            },
        );

        console.log("PayPal webhook processed:", {
            transactionId: result.transaction._id,
            invoiceStatus: result.invoiceStatus,
            isNew: result.isNewTransaction,
        });

        return {
            status: "processed",
            transactionId: result.transaction._id.toString(),
            invoiceStatus: result.invoiceStatus,
        };
    } catch (error) {
        console.error("Error processing PayPal webhook:", error);
        if (eventClaim) {
            await releaseWebhookEvent(eventClaim).catch((releaseError) =>
                console.error("Failed to release PayPal webhook event claim:", releaseError),
            );
            // Non-2xx makes PayPal redeliver; the released claim lets the retry process it
            throw new UserFacingError("Webhook processing failed", 500);
        }
        return {
            status: "error",
            message: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

export const POST = apiHandler({ POST: handlePayPalWebhook });
