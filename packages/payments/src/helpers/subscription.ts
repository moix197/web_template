// Subscription billing plan helpers for all payment providers
// DRY helper that can be reused for PayPal, MercadoPago, Stripe, etc.

interface GetOrCreateBillingPlanParams {
    provider: "paypal" | "mercadopago";
    plan: any; // Plan from database
    providerInstance: any; // PayPalProvider | MercadoPagoProvider
    tenantId: string;
    models: any;
}

/**
 * Get or create billing plan for a provider
 * Caches billing plan ID in Plan.meta[`${provider}_billing_plan_id`]
 *
 * Why this matters:
 * - Each Plan should have ONE billing plan per provider
 * - Avoids creating duplicate billing plans in provider
 * - Works across PayPal, MercadoPago, Stripe, etc.
 */
export async function getOrCreateBillingPlan(
    params: GetOrCreateBillingPlanParams,
    deps: {
        getDataFromDb: any;
        updateItemFromDb: any;
    }
): Promise<{ billingPlanId: string; productId?: string }> {
    const { provider, plan, providerInstance, tenantId, models } = params;
    const { getDataFromDb, updateItemFromDb } = deps;

    // Check if billing plan already exists for this provider
    const billingPlanIdKey = `${provider}_billing_plan_id`;
    const productIdKey = `${provider}_product_id`;
    const existingBillingPlanId = plan.meta?.[billingPlanIdKey];
    const existingProductId = plan.meta?.[productIdKey];

    if (existingBillingPlanId) {
        console.log(
            `Using existing ${provider} billing plan:`,
            existingBillingPlanId
        );

        // For PayPal, ensure we have product ID (needed for proration)
        if (provider === "paypal" && !existingProductId) {
            console.log(
                `Billing plan exists but product ID missing. Creating product...`
            );
            // Don't return early - fall through to create product
        } else {
            // Both IDs exist or non-PayPal provider
            return {
                billingPlanId: existingBillingPlanId,
                productId: existingProductId,
            };
        }
    }

    // Create missing IDs
    // If existingBillingPlanId is set, we only need to create product
    // Otherwise, create both product and billing plan
    if (!existingBillingPlanId) {
        console.log(`Creating new ${provider} billing plan for plan:`, plan.name);
    }

    // Map interval to provider-specific format
    let intervalMapping: any = {
        month: "MONTH",
        year: "YEAR",
    };

    const interval = intervalMapping[plan.interval] || "MONTH";

    // Create billing plan via provider
    let billingPlanId: string = existingBillingPlanId || "";
    let productId: string | undefined;

    try {
        if (provider === "paypal") {
            // STEP 1: Get or create product (required for billing plan)
            productId = plan.meta?.[productIdKey];

            if (!productId) {
                console.log(
                    `Creating PayPal product for plan: ${plan.name}`
                );
                productId = await providerInstance.getOrCreateProduct({
                    name: `Product: ${plan.name}`,
                    description:
                        plan.description || `Subscription product for ${plan.name}`,
                });

                // Save product ID to Plan.meta
                const updatedMeta = {
                    ...plan.meta,
                    [productIdKey]: productId,
                };

                await updateItemFromDb({
                    category: "plans",
                    id: plan._id.toString(),
                    data: { meta: updatedMeta },
                    models: models,
                });

                console.log(`Saved ${provider} product ID to Plan.meta`);
            } else {
                console.log(
                    `Using existing ${provider} product:`,
                    productId
                );
            }

            // STEP 2: Create billing plan with product ID (only if doesn't exist)
            if (!existingBillingPlanId) {
                billingPlanId = await providerInstance.createBillingPlan({
                    productId: productId,
                    name: plan.name,
                    description: plan.description || `Subscription to ${plan.name}`,
                    amount: plan.price,
                    currency: plan.currency || "USD",
                    interval: interval,
                });
            }
        } else if (provider === "mercadopago") {
            // Future: MercadoPago billing plan creation
            throw new Error("MercadoPago subscriptions not yet implemented");
        } else {
            throw new Error(`Unsupported provider: ${provider}`);
        }
    } catch (error) {
        console.error(`Failed to create ${provider} billing plan:`, error);
        throw error;
    }

    // Save billing plan ID to Plan.meta (only if newly created)
    if (!existingBillingPlanId) {
        const updatedMeta = {
            ...plan.meta,
            [billingPlanIdKey]: billingPlanId,
        };

        await updateItemFromDb({
            category: "plans",
            id: plan._id.toString(),
            data: { meta: updatedMeta },
            models: models,
        });

        console.log(`Saved ${provider} billing plan ID to Plan.meta`);
    }

    return {
        billingPlanId,
        productId,
    };
}

/**
 * Map plan interval to provider-specific interval format
 */
export function mapIntervalToProvider(
    interval: string,
    provider: "paypal" | "mercadopago"
): string {
    const mapping: Record<string, Record<string, string>> = {
        paypal: {
            month: "MONTH",
            year: "YEAR",
        },
        mercadopago: {
            month: "monthly",
            year: "yearly",
        },
    };

    return mapping[provider]?.[interval] || interval.toUpperCase();
}

interface CancelPayPalSubscriptionParams {
    subscriptionId: string;
    systemTenantId: string;
    reason?: string;
    updateCancelAt?: boolean; // If true, sets cancelAt on subscription
    models: any;
}

/**
 * Cancel PayPal subscription for a given subscription record
 *
 * Reusable helper for:
 * - Scheduled downgrades (upgrade-subscription route)
 * - BullMQ job (Phase 10 - 48 hours before period end)
 *
 * @returns Success/failure status with optional error message
 */
export async function cancelPayPalSubscription(
    params: CancelPayPalSubscriptionParams,
    deps: {
        getDataFromDb: any;
        updateItemFromDb: any;
        initializePaymentProvider: any;
    }
): Promise<{ success: boolean; message?: string; error?: any }> {
    const { subscriptionId, systemTenantId, reason, updateCancelAt, models } =
        params;
    const { getDataFromDb, updateItemFromDb, initializePaymentProvider } =
        deps;

    try {
        // 1. Get subscription from DB
        const subscriptions = await getDataFromDb({
            category: "subscriptions",
            data: { _id: subscriptionId, tenantId: systemTenantId },
            models,
        });

        if (!subscriptions || subscriptions.length === 0) {
            return { success: false, message: "Subscription not found" };
        }

        const subscription = subscriptions[0];

        // 2. Find approved CheckoutSession to get PayPal subscription ID
        const checkoutSessions = await getDataFromDb({
            category: "checkoutSessions",
            data: {
                tenantId: systemTenantId,
                targetModel: "Subscription",
                targetId: subscription._id,
                status: "approved",
            },
            models,
        });

        if (
            !checkoutSessions ||
            checkoutSessions.length === 0 ||
            !checkoutSessions[0].providerSessionId
        ) {
            return {
                success: false,
                message: "No PayPal subscription found for this subscription",
            };
        }

        const checkoutSession = checkoutSessions[0];

        // 3. Only proceed if it's a PayPal subscription
        if (checkoutSession.provider !== "paypal") {
            return { success: false, message: "Not a PayPal subscription" };
        }

        // 4. Get merchant account
        const merchantAccounts = await getDataFromDb({
            category: "merchantAccounts",
            data: { _id: checkoutSession.merchantAccountId },
            models,
        });

        if (!merchantAccounts || merchantAccounts.length === 0) {
            return { success: false, message: "Merchant account not found" };
        }

        // 5. Initialize PayPal provider
        const paypalProvider = initializePaymentProvider({
            provider: "paypal",
            merchantAccount: merchantAccounts[0],
            tenantId: systemTenantId,
        });

        // 6. Cancel PayPal subscription
        await paypalProvider.cancelSubscription(
            checkoutSession.providerSessionId,
            reason || "Subscription cancelled"
        );

        // 7. Optionally update cancelAt in database
        if (updateCancelAt && subscription.currentPeriodEnd) {
            await updateItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                data: {
                    cancelAt: subscription.currentPeriodEnd,
                    paypalCancelledAt: new Date(), // Track when PayPal was cancelled
                },
                models,
            });
        } else if (updateCancelAt) {
            // Just mark as cancelled in PayPal
            await updateItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                data: { paypalCancelledAt: new Date() },
                models,
            });
        }

        return {
            success: true,
            message: "PayPal subscription cancelled successfully",
        };
    } catch (error) {
        console.error("Failed to cancel PayPal subscription:", error);
        return {
            success: false,
            error,
            message:
                error instanceof Error ? error.message : "Unknown error",
        };
    }
}
