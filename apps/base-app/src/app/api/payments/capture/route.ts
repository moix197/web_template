import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { activeTenantIdFromBody, requireRouteUserTenant } from "@/lib/routeContext";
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
    type TransactionDoc,
} from "@moix197/payments/server";
import { z } from "zod";

// orderId reaches a DB filter: plain non-empty string only (no query operators).
// activeTenant is read only by tenantIdFrom (raw body); the handler uses the membership tenant.
const captureBody = z.object({
    orderId: z.string().min(1),
});

/** How long an unsettled capture blocks another. PayPal settles within days, but its answer may never reach us. */
const PENDING_CAPTURE_MS = 7 * 24 * 60 * 60 * 1000;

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

    const checkoutSession = checkoutSessions?.[0];
    if (!checkoutSession) {
        return {
            err: true,
            message: "Checkout session not found or not accessible",
        };
    }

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

    const invoice = invoices?.[0];
    if (!invoice) {
        return { err: true, message: "Invoice not found or not accessible" };
    }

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

    const merchantAccount = merchantAccounts?.[0];
    if (!merchantAccount) {
        return {
            err: true,
            message: "Merchant account not found or not connected",
        };
    }

    // A settled invoice is never captured again (no double charge).
    assertInvoiceChargeable(invoice);
    // An earlier capture PayPal has not settled yet may still pay it.
    const pendingCaptures = await getDataFromDb<TransactionDoc>({
        category: "transactions",
        data: { tenantId, invoiceId: invoice._id.toString(), status: "pending", createdAt: { $gte: new Date(Date.now() - PENDING_CAPTURE_MS) } },
        limit: 1,
        models: basicModels,
    });
    if (pendingCaptures?.length) {
        return { err: true, message: "A payment for this invoice is already being processed" };
    }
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

    if (capture.status === "failed") {
        return { err: true, message: "The payment was not completed. You have not paid this invoice." };
    }
    return {
        message:
            result.invoiceStatus === "paid"
                ? "Payment captured successfully"
                : "Payment received, but not confirmed yet. The invoice is updated when it is.",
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
            tenantIdFrom: activeTenantIdFromBody,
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
