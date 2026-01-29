import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import {
    PayPalProvider,
    initializePaymentProvider,
    getOrCreateBillingPlan,
} from "@moix197/payments/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

interface CreateSubscriptionRequest {
    subscriptionId: string;
    merchantAccountId: string;
    activeTenant?: { _id?: string };
}

interface CreateSubscriptionResponse {
    err?: boolean;
    message: string;
    data?: {
        subscriptionId: string;
        approvalUrl: string;
        checkoutSessionId?: string;
    };
}

async function createPayPalSubscription(
    req: Request
): Promise<CreateSubscriptionResponse> {
    const body = (await req.json()) as CreateSubscriptionRequest;

    // Extract tenantId following /api/create pattern
    const tenantIdObj: { tenantId?: string } = {};
    const activeTenantId = body?.activeTenant?._id;

    if (activeTenantId) {
        tenantIdObj.tenantId = activeTenantId as string;
    }

    // Authenticate user following /api/create pattern
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: ["checkoutSessions:create"],
        models: basicModels,
        action: "create",
        category: "checkoutSessions",
        data: { ...tenantIdObj },
        secret: process.env.NEXTAUTH_SECRET!,
        populate: {
            path: "tenantId",
        },
    });

    const tenantId = userTenant.tenantId._id.toString();

    // Get tenant-specific configs
    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry || null
    );

    // Validate input using config system
    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: "checkoutSessions",
        values: body,
        validFields: activeTenantConfigs["checkoutSessions"]?.forms?.["new"],
    });

    // SECURITY: Fetch subscription from database to validate ownership and get plan
    const subscriptions = await getDataFromDb({
        category: "subscriptions",
        data: { _id: validatedValues.subscriptionId, tenantId: tenantId },
        models: basicModels,
        populate: { path: "planId" },
    });

    if (!subscriptions || subscriptions.length === 0) {
        return {
            err: true,
            message: "Subscription not found or not accessible",
        };
    }

    const subscription = subscriptions[0];
    const plan = subscription.planId;

    // Validate subscription status
    if (subscription.status !== "pending") {
        return {
            err: true,
            message: `Subscription already ${subscription.status}. Can only activate pending subscriptions.`,
        };
    }

    // Validate plan is for recurring payments
    if (plan.interval !== "month" && plan.interval !== "year") {
        return {
            err: true,
            message:
                "This plan is not for recurring payments. Use create-order endpoint for one-time payments.",
        };
    }

    // SECURITY: Fetch merchant account and validate ownership
    const merchantAccounts = await getDataFromDb({
        category: "merchantAccounts",
        data: {
            _id: validatedValues.merchantAccountId,
            tenantId: tenantId,
            provider: "paypal",
            status: "connected",
        },
        models: basicModels,
    });

    if (!merchantAccounts || merchantAccounts.length === 0) {
        return {
            err: true,
            message: "PayPal merchant account not found or not connected",
        };
    }

    const merchantAccount = merchantAccounts[0];

    // HELPER: Initialize PayPal provider
    const provider = initializePaymentProvider({
        provider: "paypal",
        merchantAccount,
        tenantId,
    }) as PayPalProvider;

    // Build base URL from request or environment
    const baseUrl =
        process.env.NEXT_PUBLIC_APP_URL ||
        req.headers.get("origin") ||
        `${req.headers.get("x-forwarded-proto") || "http"}://${req.headers.get(
            "host"
        )}`;

    try {
        // HELPER: Get or create billing plan (cached in Plan.meta)
        const { billingPlanId, productId } = await getOrCreateBillingPlan(
            {
                provider: "paypal",
                plan: plan,
                providerInstance: provider,
                tenantId: tenantId,
                models: basicModels,
            },
            {
                getDataFromDb,
                updateItemFromDb,
            }
        );

        // Create PayPal subscription
        const subscriptionData = await provider.createSubscription({
            billingPlanId: billingPlanId!,
            tenantId: tenantId,
            subscriptionId: subscription._id.toString(),
            successUrl: `${baseUrl}/payments/success`,
            cancelUrl: `${baseUrl}/payments/cancel`,
        });

        // Create CheckoutSession record in DB (following existing checkout pattern)
        const checkoutSession = await addItemToDb({
            category: "checkoutSessions",
            data: {
                tenantId: tenantId,
                kind: "recurring",
                targetModel: "Subscription",
                targetId: subscription._id,
                provider: "paypal",
                merchantAccountId: merchantAccount._id,
                amount: subscription.price,
                currency: subscription.currency || "USD",
                providerSessionId: subscriptionData.subscriptionId,
                approvalUrl: subscriptionData.approvalUrl,
                status: "pending",
                expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes
            },
            models: basicModels,
        });

        // Broadcast checkoutSession creation to tenant owner
        await secureBroadcast({
            event: "category:itemCreated",
            category: "checkoutSessions",
            itemId: checkoutSession._id.toString(),
            tenantId: tenantId,
        });

        return {
            message: "PayPal subscription created successfully",
            data: {
                subscriptionId: subscriptionData.subscriptionId,
                approvalUrl: subscriptionData.approvalUrl,
                checkoutSessionId: checkoutSession._id?.toString(),
            },
        };
    } catch (error) {
        console.error("Error creating PayPal subscription:", error);
        return {
            err: true,
            message: `Failed to create PayPal subscription: ${
                error instanceof Error ? error.message : "Unknown error"
            }`,
        };
    }
}

export const POST = apiHandler({ POST: createPayPalSubscription });
