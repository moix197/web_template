import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import {
    PayPalProvider,
    findOrCreatePaymentContact,
    findOrCreatePaymentInvoice,
    initializePaymentProvider,
} from "@moix197/payments/server";

interface CreateOrderRequest {
    planId: string;
    merchantAccountId: string;
    invoiceId?: string; // Optional: use existing invoice
    contactId?: string; // Optional: for B2B admin flow
    parentModel?: string; // Optional: defaults to "Plan"
    parentId?: string; // Optional: defaults to planId
    activeTenant?: { _id?: string };
}

interface CreateOrderResponse {
    err?: boolean;
    message: string;
    data?: {
        orderId: string;
        approvalUrl: string;
        checkoutSessionId?: string;
    };
}

async function createPayPalOrder(req: Request): Promise<CreateOrderResponse> {
    const body = (await req.json()) as CreateOrderRequest;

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
        category: "userTenants",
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

    // SECURITY: Fetch plan from database to get authoritative pricing
    const plans = await getDataFromDb({
        category: "plans",
        data: { _id: validatedValues.planId, tenantId: tenantId },
        models: basicModels,
    });

    if (!plans || plans.length === 0) {
        return { err: true, message: "Plan not found or not accessible" };
    }

    const plan = plans[0];

    // Validate plan is for one-time payments
    if (
        plan.interval !== "one_time" &&
        plan.interval !== "per_unit" &&
        plan.interval !== "per_hour"
    ) {
        return {
            err: true,
            message:
                "This plan is for recurring payments. Use create-subscription endpoint instead.",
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

    // HELPER: Find or create Contact for this payment
    const contact = await findOrCreatePaymentContact({
        tenantId,
        userTenant,
        userToken,
        contactId: validatedValues.contactId,
        models: basicModels,
    });

    // DEDUPLICATION: Check for existing pending Invoice to prevent duplicate orders
    let invoiceIdToUse = validatedValues.invoiceId;
    const parentModelToCheck = validatedValues.parentModel || "Plan";
    const parentIdToCheck = validatedValues.parentId || plan._id; // Keep as ObjectId to match DB
    const amountToCheck = plan.totalPrice || plan.price;

    if (!invoiceIdToUse) {
        // Only check for duplicates if not explicitly providing an invoiceId
        const existingInvoices = await getDataFromDb({
            category: "invoices",
            data: {
                tenantId: tenantId,
                payerCustomerId: contact._id.toString(), // Convert to string to match DB storage
                parentModel: parentModelToCheck,
                parent_id: parentIdToCheck,
                amountDue: amountToCheck,
                provider: "paypal",
                status: "pending",
            },
            models: basicModels,
        });

        if (existingInvoices && existingInvoices.length > 0) {
            const existingInvoice = existingInvoices[0];

            // Check for valid CheckoutSession linked to this invoice
            const existingCheckoutSessions = await getDataFromDb({
                category: "checkoutSessions",
                data: {
                    tenantId: tenantId,
                    targetId: existingInvoice._id,
                    targetModel: "Invoice",
                    provider: "paypal",
                    status: "pending",
                },
                models: basicModels,
            });

            if (
                existingCheckoutSessions &&
                existingCheckoutSessions.length > 0
            ) {
                // Loop through all sessions to find valid one or clean up expired ones
                for (const session of existingCheckoutSessions) {
                    const isExpired =
                        !session.expiresAt ||
                        new Date(session.expiresAt) <= new Date();

                    if (isExpired && session.status === "pending") {
                        // Mark expired session as "expired" status for cleanup
                        await updateItemFromDb({
                            category: "checkoutSessions",
                            id: session._id.toString(),
                            data: { status: "expired" },
                            models: basicModels,
                        });
                    } else if (!isExpired && session.status === "pending") {
                        // Found valid non-expired session - reuse it!
                        return {
                            message: "Using existing PayPal order",
                            data: {
                                orderId: session.providerSessionId,
                                approvalUrl: session.approvalUrl,
                                checkoutSessionId: session._id?.toString(),
                            },
                        };
                    }
                }

                // All sessions were expired/invalid - reuse invoice for new order
                invoiceIdToUse = existingInvoice._id.toString();
            }
        }
    }

    // HELPER: Find or create Invoice for this payment
    const invoice = await findOrCreatePaymentInvoice({
        tenantId,
        invoiceId: invoiceIdToUse, // Use existing invoice if found, otherwise create new
        contactId: contact._id.toString(),
        plan,
        parentModel: validatedValues.parentModel,
        parentId: validatedValues.parentId,
        provider: "paypal",
        models: basicModels,
    });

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
        // Create order using authoritative data from database
        const orderData = await provider.createOneTimeOrder({
            tenantId,
            amount: plan.totalPrice || plan.price, // Use calculated total or base price
            currency: plan.currency || "USD",
            invoiceId: invoice._id.toString(),
            kind: "one_time",
            successUrl: `${baseUrl}/payments/success`,
            cancelUrl: `${baseUrl}/payments/cancel`,
            description: plan.name,
            customerEmail: contact.email,
        });

        // Create CheckoutSession record in DB (following existing checkout pattern)
        const checkoutSession = await addItemToDb({
            category: "checkoutSessions",
            data: {
                tenantId: tenantId,
                kind: "one_time",
                targetModel: "Invoice",
                targetId: invoice._id,
                provider: "paypal",
                merchantAccountId: merchantAccount._id,
                amount: plan.totalPrice || plan.price,
                currency: plan.currency || "USD",
                providerSessionId: orderData.providerSessionId,
                approvalUrl: orderData.approvalUrl,
                status: "pending",
                expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes
                billToModel: "contacts",
                billToId: contact._id,
            },
            models: basicModels,
        });

        return {
            message: "PayPal order created successfully",
            data: {
                orderId: orderData.sessionId,
                approvalUrl: orderData.approvalUrl,
                checkoutSessionId: checkoutSession._id?.toString(),
            },
        };
    } catch (error) {
        console.error("Error creating PayPal order:", error);
        return {
            err: true,
            message: `Failed to create PayPal order: ${
                error instanceof Error ? error.message : "Unknown error"
            }`,
        };
    }
}

export const POST = apiHandler({ POST: createPayPalOrder });
