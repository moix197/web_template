import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import {
    addItemToDb,
    getDataFromDb,
    updateItemFromDb,
    deleteItemFromDb,
} from "@moix197/db/server";
import {
    PayPalProvider,
    providerRegistry,
    calculateProratedCharge,
    calculatePeriodEnd,
    findOrReturnExistingPaymentSession,
} from "@moix197/payments/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

interface SubscriptionRequest {
    newPlanId: string;
    merchantAccountId: string;
    activeTenant: { _id: string };
}

interface SubscriptionResponse {
    err?: boolean;
    message: string;
    data?: {
        subscriptionId: string;
        approvalUrl?: string;
        scheduledDate?: Date;
        proration?: any;
        cancelAt?: Date; // When current subscription will be cancelled (for downgrades)
    };
}

/**
 * Generic, provider-agnostic subscription route (create / upgrade / downgrade).
 *
 * Resolves the provider from the merchant account and drives the normalized
 * `PaymentProvider` contract (`createSubscriptionPlan` + `createSubscription`).
 * The downgrade path is fully provider-agnostic (it never calls a provider
 * API — it just schedules a future subscription).
 *
 * NOTE: PayPal proration (the two-billing-cycle upgrade path) still uses
 * PayPal-specific helpers (`createDynamicBillingPlan`) until Phase 6
 * generalizes proration onto the `PaymentProvider` interface.
 */
async function manageSubscription(req: Request): Promise<SubscriptionResponse> {
    const ctx = getRequestContext();
    const body = ctx.body as SubscriptionRequest;
    const userToken = ctx.userToken as any;

    // SECURITY: Get tenant ID from request (user's active workspace)
    const userTenantId = body.activeTenant._id;
    const systemTenantId = process.env.SYSTEM_TENANT_ID!;

    // Validate tenant exists and user has access
    const tenants = await getDataFromDb({
        category: "tenants",
        data: {
            _id: userTenantId,
        },
        models: basicModels,
    });

    if (!tenants || tenants.length === 0) {
        return {
            err: true,
            message: "Tenant not found or you don't have access to it",
        };
    }

    // SECURITY: Fetch plan from SYSTEM tenant (authoritative pricing)
    const plans = await getDataFromDb({
        category: "plans",
        data: {
            _id: body.newPlanId,
            tenantId: systemTenantId,
        },
        models: basicModels,
    });

    if (!plans || plans.length === 0) {
        return { err: true, message: "Plan not found in system" };
    }

    const plan = plans[0];

    // SECURITY: Validate plan is for recurring subscriptions
    if (!["unlimited", "month", "year"].includes(plan.interval)) {
        return {
            err: true,
            message:
                "Selected plan is not for recurring subscriptions. Please choose a valid subscription plan.",
        };
    }

    // SCENARIO DETECTION: Fetch current active subscription for this tenant
    const currentSubscriptions = await getDataFromDb({
        category: "subscriptions",
        data: {
            tenantId: systemTenantId,
            parent_id: userTenantId,
            parentModel: "Tenant",
            status: "active",
        },
        models: basicModels,
    });

    const currentSubscription = currentSubscriptions?.[0] || null;

    // Detect scenario
    const isUpgrade =
        currentSubscription &&
        currentSubscription.price > 0 &&
        plan.price > currentSubscription.price;
    const isDowngrade =
        currentSubscription && plan.price < currentSubscription.price;

    // VALIDATION: Check for scheduled subscriptions before upgrade
    const scheduledSubscriptions = await getDataFromDb({
        category: "subscriptions",
        data: {
            tenantId: systemTenantId,
            parent_id: userTenantId,
            parentModel: "Tenant",
            status: "scheduled",
        },
        models: basicModels,
    });

    if (
        isUpgrade &&
        scheduledSubscriptions &&
        scheduledSubscriptions.length > 0
    ) {
        const scheduledPlanName =
            scheduledSubscriptions[0].planName || "another plan";
        return {
            err: true,
            message: `You have a scheduled subscription change to ${scheduledPlanName}. Please cancel it before upgrading your plan.`,
        };
    }

    // SCENARIO 3: Downgrade — schedule a future subscription (provider-agnostic)
    if (isDowngrade) {
        // VALIDATION: Check for pending subscriptions before downgrade
        const pendingSubscriptions = await getDataFromDb({
            category: "subscriptions",
            data: {
                tenantId: systemTenantId,
                parent_id: userTenantId,
                parentModel: "Tenant",
                status: {
                    $in: ["pending_activation", "payment_session_pending"],
                },
            },
            models: basicModels,
        });

        if (pendingSubscriptions && pendingSubscriptions.length > 0) {
            return {
                err: true,
                message:
                    "You have a pending payment. Please wait for it to complete or cancel it before scheduling a downgrade.",
            };
        }

        // Set cancelAt on current subscription.
        // NOTE: The provider subscription is NOT cancelled here (grace period);
        // a BullMQ job cancels it before period end via cancelProviderSubscription.
        await updateItemFromDb({
            category: "subscriptions",
            id: currentSubscription._id.toString(),
            data: {
                cancelAt: currentSubscription.currentPeriodEnd,
            },
            models: basicModels,
        });

        // Create scheduled subscription for the new plan
        const scheduledSubscription = await addItemToDb({
            category: "subscriptions",
            data: {
                tenantId: systemTenantId,
                parentModel: "Tenant",
                parent_id: userTenantId,
                planId: plan._id,
                planName: plan.name,
                price: plan.price,
                currency: plan.currency || "USD",
                interval: plan.interval,
                intervalCount: plan.intervalCount || 1,
                appliedEntitlements: plan.entitlements || [],
                appliedLimits: plan.limits || {},
                billingAccountCustomerId: userTenantId,
                billToDisplay: {
                    name: userToken.name,
                    email: userToken.email,
                },
                status: "scheduled",
                scheduledActivationDate: currentSubscription.currentPeriodEnd,
                ownerType: "tenant",
            },
            models: basicModels,
        });

        await secureBroadcast({
            event: "category:itemCreated",
            category: "subscriptions",
            itemId: scheduledSubscription._id.toString(),
            tenantId: userTenantId,
        });

        return {
            message: `Downgrade scheduled. Your current plan will remain active until ${currentSubscription.currentPeriodEnd.toLocaleDateString()}, then you'll be switched to ${
                plan.name
            }.`,
            data: {
                subscriptionId: scheduledSubscription._id.toString(),
                scheduledDate: currentSubscription.currentPeriodEnd,
                cancelAt: currentSubscription.currentPeriodEnd,
            },
        };
    }

    // SECURITY: Validate merchant account belongs to SYSTEM tenant.
    // For platform subscriptions, the merchant account is the platform's account.
    const merchantAccounts = await getDataFromDb({
        category: "merchantAccounts",
        data: {
            _id: body.merchantAccountId,
            tenantId: systemTenantId,
            status: "connected",
        },
        models: basicModels,
    });

    if (!merchantAccounts || merchantAccounts.length === 0) {
        return {
            err: true,
            message:
                "Payment provider not found or not connected. Please configure a payment provider in the SYSTEM tenant first.",
        };
    }

    const merchantAccount = merchantAccounts[0];
    const providerName = merchantAccount.provider;

    // CHECK: Prevent duplicate active subscriptions for the same plan
    const existingActiveForPlan = await getDataFromDb({
        category: "subscriptions",
        data: {
            tenantId: systemTenantId,
            parent_id: userTenantId,
            planId: plan._id,
            status: "active",
        },
        models: basicModels,
    });

    if (existingActiveForPlan && existingActiveForPlan.length > 0) {
        return {
            err: true,
            message: "You already have an active subscription for this plan.",
        };
    }

    // DEDUPLICATION: Check for existing pending subscriptions
    const existingSession = await findOrReturnExistingPaymentSession(
        {
            type: "subscription",
            filters: {
                tenantId: systemTenantId,
                planId: plan._id,
                parent_id: userTenantId,
            },
            models: basicModels,
        },
        {
            updateItemFromDb,
        },
    );

    if (existingSession && !existingSession.shouldCreateNew) {
        return {
            err: true,
            message:
                "A pending subscription already exists. Please refresh the page and use the 'Complete Payment' button.",
        };
    }

    if (
        existingSession &&
        existingSession.existingSession?.status === "expired"
    ) {
        await updateItemFromDb({
            category: "checkoutSessions",
            id: existingSession.existingSession.id,
            data: { status: "expired" },
            models: basicModels,
        });
    }

    // CREATE: New subscription record in SYSTEM tenant.
    // Status: payment_session_pending (updated after a successful provider session).
    const currentPeriodEnd =
        isUpgrade && currentSubscription
            ? currentSubscription.currentPeriodEnd // Keep same billing date for upgrades
            : calculatePeriodEnd(plan.interval, plan.intervalCount || 1);

    const subscription = await addItemToDb({
        category: "subscriptions",
        data: {
            tenantId: systemTenantId,
            parentModel: "Tenant",
            parent_id: userTenantId,
            planId: plan._id,
            planName: plan.name,
            price: plan.price,
            currency: plan.currency || "USD",
            interval: plan.interval,
            intervalCount: plan.intervalCount || 1,
            appliedEntitlements: plan.entitlements || [],
            appliedLimits: plan.limits || {},
            billingAccountCustomerId: userTenantId,
            billToDisplay: {
                name: userToken.name,
                email: userToken.email,
            },
            status: "payment_session_pending",
            ownerType: "tenant",
            currentPeriodStart: new Date(),
            currentPeriodEnd: currentPeriodEnd,
        },
        models: basicModels,
    });

    // CREATE: Payment session via the resolved provider.
    // On failure, roll back the subscription record.
    let approvalUrl: string;
    let subscriptionData: { subscriptionId: string; approvalUrl: string };

    try {
        const provider = providerRegistry.resolve(providerName)({
            merchantAccount,
            tenantId: userTenantId,
        });

        // Idempotently create/retrieve the provider-side billing plan
        const { billingPlanId, productId } = await provider.createSubscriptionPlan(
            plan,
            {
                getDataFromDb,
                updateItemFromDb,
                models: basicModels,
            },
        );

        const baseUrl =
            process.env.NEXT_PUBLIC_APP_URL ||
            req.headers.get("origin") ||
            `${
                req.headers.get("x-forwarded-proto") || "http"
            }://${req.headers.get("host")}`;

        let proration: any = null;

        // SCENARIO 2: Upgrade — prorated two-billing-cycle plan.
        // PayPal-specific until Phase 6 generalizes proration onto the interface.
        if (
            isUpgrade &&
            currentSubscription &&
            currentSubscription.currentPeriodEnd
        ) {
            proration = calculateProratedCharge({
                oldPlanPrice: currentSubscription.price,
                newPlanPrice: plan.price,
                interval: plan.interval,
                intervalCount: plan.intervalCount || 1,
                currentPeriodStart: currentSubscription.currentPeriodStart,
                currentPeriodEnd: currentSubscription.currentPeriodEnd,
            });

            if (providerName === "paypal") {
                const paypalProvider = provider as unknown as PayPalProvider;

                const dynamicPlanId =
                    await paypalProvider.createDynamicBillingPlan({
                        productId: productId!,
                        name: `${plan.name} (Prorated)`,
                        description: `Prorated upgrade to ${plan.name}`,
                        billingCycles: [
                            {
                                sequence: 1,
                                tenure_type: "TRIAL",
                                total_cycles: 1,
                                frequency: {
                                    interval_unit: "DAY",
                                    interval_count: proration.daysRemaining,
                                },
                                pricing_scheme: {
                                    fixed_price: {
                                        value: proration.proratedAmount.toFixed(
                                            2,
                                        ),
                                        currency_code: (
                                            plan.currency || "USD"
                                        ).toUpperCase(),
                                    },
                                },
                            },
                            {
                                sequence: 2,
                                tenure_type: "REGULAR",
                                total_cycles: 0,
                                pricing_scheme: {
                                    fixed_price: {
                                        value: plan.price.toFixed(2),
                                        currency_code: (
                                            plan.currency || "USD"
                                        ).toUpperCase(),
                                    },
                                },
                            },
                        ],
                    });

                subscriptionData = await paypalProvider.createSubscription({
                    billingPlanId: dynamicPlanId,
                    tenantId: systemTenantId,
                    subscriptionId: subscription._id.toString(),
                    successUrl: `${baseUrl}/payments/success`,
                    cancelUrl: `${baseUrl}/payments/cancel`,
                });
            } else {
                // Other providers: proration generalized in Phase 6.
                throw new Error(
                    `Prorated upgrades not yet supported for provider: ${providerName}`,
                );
            }

            // Persist proration details for reference
            await updateItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                data: {
                    meta: {
                        proratedAmount: proration.proratedAmount,
                        daysRemaining: proration.daysRemaining,
                        totalDays: proration.totalDays,
                    },
                },
                models: basicModels,
            });
        } else {
            // SCENARIO 1: New subscription — standard flow
            subscriptionData = await provider.createSubscription({
                billingPlanId: billingPlanId,
                tenantId: systemTenantId,
                subscriptionId: subscription._id.toString(),
                successUrl: `${baseUrl}/payments/success`,
                cancelUrl: `${baseUrl}/payments/cancel`,
            });
        }

        approvalUrl = subscriptionData.approvalUrl;

        const checkoutAmount =
            isUpgrade && currentSubscription && proration
                ? proration.proratedAmount
                : subscription.price;

        const checkoutSession = await addItemToDb({
            category: "checkoutSessions",
            data: {
                tenantId: systemTenantId,
                kind: "recurring",
                targetModel: "Subscription",
                targetId: subscription._id,
                provider: providerName,
                merchantAccountId: merchantAccount._id,
                amount: checkoutAmount,
                currency: subscription.currency,
                providerSessionId: subscriptionData.subscriptionId,
                approvalUrl: subscriptionData.approvalUrl,
                status: "pending",
                expiresAt: new Date(Date.now() + 30 * 60 * 1000),
                billToModel: "tenants",
                billToId: userTenantId,
            },
            models: basicModels,
        });

        await secureBroadcast({
            event: "category:itemCreated",
            category: "checkoutSessions",
            itemId: checkoutSession._id.toString(),
            tenantId: userTenantId,
        });
    } catch (error) {
        // ROLLBACK: Delete the subscription record on error
        try {
            await deleteItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                models: basicModels,
            });
        } catch (deleteError) {
            console.error("Failed to rollback subscription:", deleteError);
        }

        // Re-throw so apiHandler returns { err: true, message }
        throw error instanceof Error
            ? error
            : new Error("Failed to create payment session");
    }

    // Build response message
    let message =
        "Subscription initiated. Please complete payment to activate your new plan.";
    const responseData: any = {
        subscriptionId: subscriptionData.subscriptionId, // Provider subscription ID
        approvalUrl: approvalUrl,
    };

    if (isUpgrade && currentSubscription && subscription.meta?.proratedAmount) {
        message = `Upgrade initiated. Prorated amount: ${
            plan.currency
        } ${subscription.meta.proratedAmount.toFixed(2)} for ${
            subscription.meta.daysRemaining
        } days remaining.`;
        responseData.proration = subscription.meta;
    }

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: subscription._id.toString(),
        tenantId: userTenantId,
    });

    return {
        message,
        data: responseData,
    };
}

export const POST = apiHandler(
    { POST: manageSubscription },
    {
        auth: {
            action: "update",
            systemRoles: ["owner"],
            requiredPermissions: ["subscriptions:update"],
        },
    },
);
