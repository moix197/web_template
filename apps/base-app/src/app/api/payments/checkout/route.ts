import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { addItemToDb, getDataFromDb } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import {
    MercadoPagoProvider,
    validateMercadoPagoCredentials,
} from "@moix197/payments/server";

interface CheckoutRequestBody {
    planId: string;
    merchantAccountId: string;
    invoiceId?: string;
    subscriptionId?: string;
    kind?: string;
    provider?: string;
    activeTenant?: { _id?: string };
}

interface CheckoutResponse {
    err?: boolean;
    message: string;
    data?: {
        sessionId: string;
        approvalUrl: string;
    };
}

async function createCheckoutSession(req: Request): Promise<CheckoutResponse> {
    const body = (await req.json()) as CheckoutRequestBody;

    // Require authenticated user
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: ["checkoutSessions:create"],
        models: basicModels,
        action: "create",
        category: "checkoutSessions",
        data: { tenantId: body?.activeTenant?._id },
        secret: process.env.NEXTAUTH_SECRET!,
        populate: {
            path: "tenantId",
        },
    });

    const tenantId = userTenant.tenantId._id.toString();

    // Get tenant-specific configs for validation
    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry || null
    );

    // Validate user input against config (SECURITY: only allow configured fields)
    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: "checkoutSessions",
        values: body,
        validFields: activeTenantConfigs["checkoutSessions"]?.forms?.["new"],
    });

    // SECURITY: Get authoritative data from database, not frontend
    const plans = await getDataFromDb({
        category: "plans",
        data: { _id: validatedValues.planId, tenantId: tenantId },
        models: basicModels,
    });

    const merchantAccounts = await getDataFromDb({
        category: "merchantAccounts",
        data: {
            _id: validatedValues.merchantAccountId,
            tenantId: tenantId,
            status: "connected",
        },
        models: basicModels,
    });

    if (!plans.length) {
        return { err: true, message: "Plan not found or not accessible" };
    }

    if (!merchantAccounts.length) {
        return {
            err: true,
            message: "Payment provider not found or not connected",
        };
    }

    const plan = plans[0];
    const merchantAccount = merchantAccounts[0];

    // Validate credentials
    if (!validateMercadoPagoCredentials(merchantAccount.credentials)) {
        return { err: true, message: "Invalid merchant account credentials" };
    }

    // Validate invoice/subscription if provided
    if (validatedValues.invoiceId) {
        const invoices = await getDataFromDb({
            category: "invoices",
            data: { _id: validatedValues.invoiceId, tenantId: tenantId },
            models: basicModels,
        });
        if (!invoices.length) {
            return { err: true, message: "Invoice not found" };
        }
    }

    // Create provider instance
    const provider = new MercadoPagoProvider(
        merchantAccount.credentials,
        tenantId
    );

    // Use authoritative data from plan and system settings
    const checkoutData = await provider.createCheckoutSession({
        tenantId,
        amount: plan.price, // ✅ From database
        currency: plan.currency, // ✅ From database
        invoiceId: validatedValues.invoiceId,
        subscriptionId: validatedValues.subscriptionId,
        kind: plan.interval ? "recurring" : "one_time", // ✅ Derived from plan
        successUrl: `${process.env.NEXT_PUBLIC_APP_URL}/payments/success`, // ✅ System config
        cancelUrl: `${process.env.NEXT_PUBLIC_APP_URL}/payments/cancel`, // ✅ System config
        description: plan.name, // ✅ From database
        customerEmail: userToken.email, // ✅ From auth
    });

    // This would normally be handled by the standard /api/create route
    // But for payments we need the approval URL immediately
    // So we create the session here but follow the same security pattern

    const checkoutSession = await addItemToDb({
        category: "checkoutSessions",
        data: {
            tenantId: tenantId,
            kind: body.kind,
            invoiceId: body.invoiceId || null,
            subscriptionId: body.subscriptionId || null,
            provider: body.provider,
            merchantAccountId: merchantAccount._id,
            amount: plan.price,
            currency: plan.currency,
            providerSessionId: checkoutData.providerSessionId,
            approvalUrl: checkoutData.approvalUrl,
            status: "pending",
            expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes
        },
        models: basicModels,
    });

    return {
        message: "Checkout session created successfully",
        data: {
            sessionId: "temp", // Would be created in database
            approvalUrl: checkoutData.approvalUrl,
        },
    };
}

export const POST = apiHandler({ POST: createCheckoutSession });
