import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { isObjectIdString } from "@moix197/helpers";
import {
    addItemToDb,
    getDataFromDb,
    updateItemFromDb,
    deleteItemFromDb,
} from "@moix197/db/server";
import {
    PayPalProvider,
    initializePaymentProvider,
    getOrCreateBillingPlan,
    calculateProratedCharge,
    calculatePeriodEnd,
    findOrReturnExistingPaymentSession,
} from "@moix197/payments/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

interface UpgradeSubscriptionRequest {
    newPlanId: string;
    merchantAccountId: string;
    activeTenant: { _id: string };
}

interface UpgradeSubscriptionResponse {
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

async function upgradeSubscription(
    req: Request,
): Promise<UpgradeSubscriptionResponse> {
    const body = (await req.json()) as UpgradeSubscriptionRequest;
    if (
        !isObjectIdString(body?.newPlanId) ||
        // merchantAccountId may be omitted on downgrade paths; when sent it must be an id
        (body?.merchantAccountId != null &&
            !isObjectIdString(body.merchantAccountId))
    ) {
        return {
            err: true,
            message: "A valid newPlanId (and merchantAccountId, if sent) is required",
        };
    }

    // 1. SECURITY: Authenticate user - ONLY owners can upgrade subscriptions
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner"],
        requiredPermissions: ["subscriptions:update"],
        models: basicModels,
        action: "update",
        category: "subscriptions",
        data: { tenantId: body?.activeTenant?._id },
        secret: process.env.NEXTAUTH_SECRET!,
        populate: {
            path: "tenantId",
        },
    });

    // 2. SECURITY: Get tenant ID from request (user's active workspace)
    const userTenantId = body.activeTenant._id;
    const systemTenantId = process.env.SYSTEM_TENANT_ID!;

    // 2a. Validate tenant exists and user has access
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

    // 3. SECURITY: Fetch plan from SYSTEM tenant (authoritative pricing)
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

    // 4. SECURITY: Validate plan is for recurring subscriptions
    if (!["unlimited", "month", "year"].includes(plan.interval)) {
        return {
            err: true,
            message:
                "Selected plan is not for recurring subscriptions. Please choose a valid subscription plan.",
        };
    }

    // 4.5. SCENARIO DETECTION: Fetch current active subscription for this tenant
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
    const isNewSubscription =
        !currentSubscription || currentSubscription.price === 0;
    const isUpgrade =
        currentSubscription &&
        currentSubscription.price > 0 &&
        plan.price > currentSubscription.price;
    const isDowngrade =
        currentSubscription && plan.price < currentSubscription.price;

    // VALIDATION: Check for scheduled subscriptions before upgrade
    // User must manually cancel scheduled changes before upgrading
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

    // SCENARIO 3: Downgrade - Cancel current PayPal subscription and create scheduled subscription
    if (isDowngrade) {
        // VALIDATION: Check for pending subscriptions before downgrade
        // User must wait for or cancel pending payments before scheduling a downgrade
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

        // 1. Find the approved CheckoutSession for the current subscription to get PayPal subscription ID
        const currentCheckoutSessions = await getDataFromDb({
            category: "checkoutSessions",
            data: {
                tenantId: systemTenantId,
                targetModel: "Subscription",
                targetId: currentSubscription._id,
                status: "approved",
            },
            models: basicModels,
        });

        // 2. Set cancelAt on current subscription
        // NOTE: PayPal subscription is NOT cancelled here (48-hour grace period)
        // BullMQ job will cancel it 48 hours before period end (Phase 10)
        // This allows users to cancel scheduled downgrades without PayPal API errors
        await updateItemFromDb({
            category: "subscriptions",
            id: currentSubscription._id.toString(),
            data: {
                cancelAt: currentSubscription.currentPeriodEnd,
            },
            models: basicModels,
        });

        /* DISABLED: PayPal cancellation moved to BullMQ job (48-hour grace period)
        // When implementing Phase 10, use the cancelPayPalSubscription helper:

        const result = await cancelPayPalSubscription(
            {
                subscriptionId: currentSubscription._id.toString(),
                systemTenantId,
                reason: `User downgraded to ${plan.name}`,
                updateCancelAt: false, // Already updated above
                models: basicModels,
            },
            { getDataFromDb, updateItemFromDb, initializePaymentProvider }
        );

        if (!result.success) {
            console.error("Failed to cancel PayPal subscription:", result.message);
            // Continue with scheduling even if cancellation fails
        }
        */

        // 3. Create scheduled subscription for the new plan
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

        // Broadcast once at the end - frontend will refetch ALL subscriptions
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

    // 5. SECURITY: Validate merchant account belongs to SYSTEM tenant BEFORE creating subscription
    // For platform subscriptions, merchant account is the platform's PayPal account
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
    const provider = merchantAccount.provider;

    // 5.5. CHECK: Prevent duplicate active subscriptions for the same plan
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

    // 5.6. DEDUPLICATION: Check for existing pending subscriptions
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
        // Should not reach here anymore - frontend now handles pending sessions
        // before calling this endpoint. But keep as safety fallback.
        return {
            err: true,
            message:
                "A pending subscription already exists. Please refresh the page and use the 'Complete Payment' button.",
        };
    }

    // If session is expired, mark it as such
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

    // 6. CREATE: New subscription in SYSTEM tenant
    // Backend controls ALL data - frontend sends NOTHING except IDs
    // Bill the TENANT (not individual user) - ensures only owner can manage
    // Status: payment_session_pending (will update after successful PayPal session)

    // Calculate period dates based on scenario
    const currentPeriodStart =
        isUpgrade && currentSubscription ? new Date() : new Date();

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
            billingAccountCustomerId: userTenantId, // Bill the TENANT, not the user
            billToDisplay: {
                name: userToken.name, // Current user for audit trail
                email: userToken.email,
            },
            status: "payment_session_pending", // Will update to pending_activation after PayPal session created
            ownerType: "tenant",
            currentPeriodStart: currentPeriodStart,
            currentPeriodEnd: currentPeriodEnd,
        },
        models: basicModels,
    });

    // 7. CREATE: Payment session based on provider
    // IMPORTANT: Wrapped in try-catch for transaction integrity
    // If payment session creation fails, subscription is deleted (rollback)
    let approvalUrl: string;
    let subscriptionData;

    try {
        if (provider === "paypal") {
            // Initialize PayPal provider
            const paypalProvider = initializePaymentProvider({
                provider: "paypal",
                merchantAccount,
                tenantId: userTenantId,
            }) as PayPalProvider;

            // Get or create billing plan
            const { billingPlanId, productId } = await getOrCreateBillingPlan(
                {
                    provider: "paypal",
                    plan: plan,
                    providerInstance: paypalProvider,
                    tenantId: systemTenantId,
                    models: basicModels,
                },
                {
                    getDataFromDb,
                    updateItemFromDb,
                },
            );

            // Build base URL
            const baseUrl =
                process.env.NEXT_PUBLIC_APP_URL ||
                req.headers.get("origin") ||
                `${
                    req.headers.get("x-forwarded-proto") || "http"
                }://${req.headers.get("host")}`;

            let proration: any = null; // Declare outside to use in CheckoutSession

            // SCENARIO 2: Upgrade - Use two billing cycles for proration
            if (
                isUpgrade &&
                currentSubscription &&
                currentSubscription.currentPeriodEnd
            ) {
                // Calculate proration
                proration = calculateProratedCharge({
                    oldPlanPrice: currentSubscription.price,
                    newPlanPrice: plan.price,
                    interval: plan.interval,
                    intervalCount: plan.intervalCount || 1,
                    currentPeriodStart: currentSubscription.currentPeriodStart,
                    currentPeriodEnd: currentSubscription.currentPeriodEnd,
                });

                // Create dynamic billing plan with custom billing cycles for proration
                const dynamicPlanId =
                    await paypalProvider.createDynamicBillingPlan({
                        productId: productId!,
                        name: `${plan.name} (Prorated)`,
                        description: `Prorated upgrade to ${plan.name}`,
                        billingCycles: [
                            {
                                sequence: 1,
                                tenure_type: "TRIAL",
                                total_cycles: 1, // Run once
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
                                total_cycles: 0, // Infinite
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

                // Create subscription using the dynamic plan
                subscriptionData =
                    await paypalProvider.createSubscriptionWithCycles({
                        billingPlanId: dynamicPlanId,
                        tenantId: systemTenantId,
                        subscriptionId: subscription._id.toString(),
                        successUrl: `${baseUrl}/payments/success`,
                        cancelUrl: `${baseUrl}/payments/cancel`,
                    });

                // Update subscription with proration details (for reference)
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
                // SCENARIO 1: New subscription - Standard flow
                subscriptionData = await paypalProvider.createSubscription({
                    billingPlanId: billingPlanId,
                    tenantId: systemTenantId,
                    subscriptionId: subscription._id.toString(),
                    successUrl: `${baseUrl}/payments/success`,
                    cancelUrl: `${baseUrl}/payments/cancel`,
                });
            }

            approvalUrl = subscriptionData.approvalUrl;

            // Determine amount for CheckoutSession (prorated for upgrades, full price otherwise)
            const checkoutAmount =
                isUpgrade && currentSubscription && proration
                    ? proration.proratedAmount
                    : subscription.price;

            // Create CheckoutSession record
            const checkoutSession = await addItemToDb({
                category: "checkoutSessions",
                data: {
                    tenantId: systemTenantId,
                    kind: "recurring",
                    targetModel: "Subscription",
                    targetId: subscription._id,
                    provider: "paypal",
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

            // Broadcast checkoutSession creation to tenant owner
            await secureBroadcast({
                event: "category:itemCreated",
                category: "checkoutSessions",
                itemId: checkoutSession._id.toString(),
                tenantId: userTenantId,
            });
        } else if (provider === "mercadopago") {
            // TODO: Implement MercadoPago subscription flow
            // Clean up subscription before returning error
            await deleteItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                models: basicModels,
            });
            return {
                err: true,
                message: "MercadoPago subscriptions not yet implemented",
            };
        } else {
            // Clean up subscription before returning error
            await deleteItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                models: basicModels,
            });
            return {
                err: true,
                message: `Unsupported payment provider: ${provider}`,
            };
        }
    } catch (error) {
        console.error("Error creating payment session:", error);

        // ROLLBACK: Delete the subscription record on error
        try {
            await deleteItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                models: basicModels,
            });
            console.log(
                "Rolled back subscription creation due to payment session error",
            );
        } catch (deleteError) {
            console.error("Failed to rollback subscription:", deleteError);
        }

        return {
            err: true,
            message: `Failed to create payment session: ${
                error instanceof Error ? error.message : "Unknown error"
            }`,
        };
    }

    // Build response message
    let message =
        "Subscription upgrade initiated. Please complete payment to activate your new plan.";
    const responseData: any = {
        subscriptionId: subscriptionData.subscriptionId, // PayPal subscription ID (not our MongoDB ID!)
        approvalUrl: approvalUrl,
    };

    // Add proration details for upgrades
    if (isUpgrade && currentSubscription && subscription.meta?.proratedAmount) {
        message = `Upgrade initiated. Prorated amount: ${
            plan.currency
        } ${subscription.meta.proratedAmount.toFixed(2)} for ${
            subscription.meta.daysRemaining
        } days remaining.`;
        responseData.proration = subscription.meta;
    }

    // Broadcast once at the end - frontend will refetch ALL subscriptions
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

export const POST = apiHandler({ POST: upgradeSubscription });
