import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { requireRouteUserTenant } from "@/lib/routeContext";
import { getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import {
    providerRegistry,
    processPaymentWebhook,
    assertInvoiceChargeable,
    type CheckoutSessionDoc,
    type InvoiceDoc,
    type MerchantAccountDoc,
} from "@moix197/payments/server";

interface CaptureRequest {
    orderId: string;
    activeTenant?: { _id?: string };
}

interface CaptureResponse {
    err?: boolean;
    message: string;
    data?: {
        transactionId: string;
        invoiceStatus: string;
        captureId: string;
    };
}

/**
 * Generic, provider-agnostic capture route.
 *
 * Resolves the provider from the CheckoutSession (no PayPal hardwiring), then
 * drives the normalized `PaymentProvider.capturePayment` contract. Invoice and
 * transaction bookkeeping is delegated to `processPaymentWebhook`.
 */
async function captureCheckout(): Promise<CaptureResponse> {
    const ctx = getRequestContext();
    const body = ctx.body as CaptureRequest;
    const userTenant = requireRouteUserTenant(ctx);

    // orderId reaches a DB filter: plain string only (no query operators).
    if (typeof body.orderId !== "string" || !body.orderId) {
        return { err: true, message: "orderId is required" };
    }

    const tenantId = userTenant.tenantId._id.toString();

    // Fetch CheckoutSession by providerSessionId (orderId) and VALIDATE tenant ownership.
    // Provider is resolved FROM the session, not hardwired.
    const checkoutSessions = await getDataFromDb<CheckoutSessionDoc>({
        category: "checkoutSessions",
        data: {
            providerSessionId: body.orderId,
            tenantId: tenantId,
        },
        models: basicModels,
    });

    if (!checkoutSessions || checkoutSessions.length === 0) {
        return {
            err: true,
            message: "Checkout session not found or not accessible",
        };
    }

    const checkoutSession = checkoutSessions[0];
    const providerName = checkoutSession.provider;

    // Fetch Invoice to get contact info and validate tenant ownership
    const invoices = await getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: {
            _id: checkoutSession.targetId,
            tenantId: tenantId,
        },
        models: basicModels,
    });

    if (!invoices || invoices.length === 0) {
        return { err: true, message: "Invoice not found or not accessible" };
    }

    const invoice = invoices[0];

    // Get merchant account and validate ownership
    const merchantAccounts = await getDataFromDb<MerchantAccountDoc>({
        category: "merchantAccounts",
        data: {
            _id: checkoutSession.merchantAccountId,
            tenantId: tenantId,
            status: "connected",
        },
        models: basicModels,
    });

    if (!merchantAccounts || merchantAccounts.length === 0) {
        return {
            err: true,
            message: "Merchant account not found or not connected",
        };
    }

    const merchantAccount = merchantAccounts[0];

    // A settled invoice is never captured again (no double charge).
    assertInvoiceChargeable(invoice);

    // Resolve provider from the registry (provider-agnostic)
    const provider = providerRegistry.resolve(providerName)({
        merchantAccount,
        tenantId,
    });

    // Capture the order — provider returns a normalized CaptureResponse
    const capture = await provider.capturePayment(body.orderId);

    // Shared with the webhook path: idempotent transaction, amount/currency
    // sufficiency gate, sticky `paid`, CheckoutSession approval.
    const result = await processPaymentWebhook(
        {
            tenantId,
            invoiceId: invoice._id.toString(),
            captureId: capture.captureId,
            amount: capture.amount,
            currency: capture.currency,
            status: capture.status,
            provider: providerName,
            payerCustomerId: invoice.payerCustomerId?.toString(),
            payerEmail: invoice.billToEmail,
            meta: { source: "capture", orderId: body.orderId },
            models: basicModels,
        },
        { getDataFromDb, addItemToDb, updateItemFromDb },
    );

    return {
        message: "Payment captured successfully",
        data: {
            transactionId: result.transaction._id.toString(),
            invoiceStatus: result.invoiceStatus,
            captureId: capture.captureId,
        },
    };
}

export const POST = apiHandler(
    { POST: captureCheckout },
    {
        auth: {
            action: "read",
            systemRoles: ["owner", "user"],
            requiredPermissions: ["checkoutSessions:read"],
            tenantIdFrom: (ctx) =>
                (ctx.body as CaptureRequest | null)?.activeTenant?._id,
        },
        rateLimit: {
            strategy: "token-bucket",
            prefix: "payments-capture",
            limit: 30,
            windowMs: 0,
            burst: 30,
            rate: 1,
            keyBy: ["userTenantId"],
        },
    },
);
