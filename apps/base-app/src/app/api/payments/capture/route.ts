import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { requireRouteUserTenant } from "@/lib/routeContext";
import { requirePaymentIndexes } from "@/lib/requirePaymentIndexes";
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
import { z } from "zod";

// orderId reaches a DB filter: plain non-empty string only (no query operators).
// activeTenant is read only by tenantIdFrom (raw body); the handler uses the membership tenant.
const captureBody = z.object({
    orderId: z.string().min(1),
});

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
    const userTenant = requireRouteUserTenant(ctx);

    const parsed = captureBody.safeParse(ctx.body);
    if (!parsed.success) {
        return { err: true, message: "orderId is required" };
    }
    const { orderId } = parsed.data;

    const tenantId = userTenant.tenantId._id.toString();

    // Fetch CheckoutSession by providerSessionId (orderId) and VALIDATE tenant ownership.
    // Provider is resolved FROM the session, not hardwired.
    const checkoutSessions = await getDataFromDb<CheckoutSessionDoc>({
        category: "checkoutSessions",
        data: {
            providerSessionId: orderId,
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
    // Never charge while the transaction could not be recorded idempotently.
    await requirePaymentIndexes();

    // Resolve provider from the registry (provider-agnostic)
    const provider = providerRegistry.resolve(providerName)({
        merchantAccount,
        tenantId,
    });

    // Capture the order — provider returns a normalized CaptureResponse
    const capture = await provider.capturePayment(orderId);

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
            meta: { source: "capture", orderId },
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
                (ctx.body as { activeTenant?: { _id?: string } } | null)?.activeTenant?._id,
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
