import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { activeTenantIdFromBody, requireRouteUserTenant } from "@/lib/routeContext";
import { requirePaymentIndexes } from "@/lib/requirePaymentIndexes";
import { getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import {
    providerRegistry,
    captureInvoicePayment,
    assertInvoiceChargeable,
    type CaptureOutcome,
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
    } | PaymentRetry;
}

/** After a decline: approve the same order again with another way to pay, or start a new checkout. */
interface PaymentRetry {
    retry: "same_order" | "new_order";
}

const declined = (retry: PaymentRetry["retry"]): CaptureResponse => ({
    err: true,
    message: "The payment was not completed. You have not paid this invoice. You can try again or choose another way to pay.",
    data: { retry },
});

/** Client of a merchant account of the tenant (also one disconnected since: its captures can still be looked up). */
async function resolveTenantProvider(tenantId: string, provider: CheckoutSessionDoc["provider"], merchantAccountId: string) {
    const accounts = await getDataFromDb<MerchantAccountDoc>({
        category: "merchantAccounts",
        data: { _id: merchantAccountId, tenantId },
        models: basicModels,
    });
    const merchantAccount = accounts?.[0];
    if (!merchantAccount) throw new Error("Merchant account not found");
    return providerRegistry.resolve(provider)({ merchantAccount, tenantId });
}

function toResponse(outcome: CaptureOutcome): CaptureResponse {
    switch (outcome.state) {
        case "busy":
            return { err: true, message: "A payment for this invoice is already being processed" };
        case "settled":
            return { err: true, message: "This invoice is already settled. You were not charged again." };
        case "rejected":
            return declined(outcome.sameOrderCanRetry ? "same_order" : "new_order");
        case "unconfirmed":
            return {
                err: true,
                message: "We could not confirm this payment yet. If it went through, it is recorded when you try again in a few minutes; you are not charged twice.",
            };
        case "recorded": {
            const { capture, result } = outcome;
            if (capture.status === "failed") return declined("new_order");
            if (capture.status === "refunded") {
                return { err: true, message: "This payment was refunded. You can pay again.", data: { retry: "new_order" } };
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
    }
}

/**
 * Generic, provider-agnostic capture route.
 *
 * Resolves the provider from the CheckoutSession (no PayPal hardwiring), then
 * hands the order to `captureInvoicePayment`: one capture at a time per invoice,
 * recorded like a webhook payment.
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
    // Never charge while the transaction could not be recorded idempotently.
    await requirePaymentIndexes();

    const outcome = await captureInvoicePayment({
        tenantId,
        invoice,
        order: { orderId, provider: providerName, merchantAccountId: String(checkoutSession.merchantAccountId) },
        deps: {
            getDataFromDb,
            addItemToDb,
            updateItemFromDb,
            models: basicModels,
            resolveProvider: (account) => resolveTenantProvider(tenantId, account.provider, String(account.merchantAccountId)),
        },
    });
    // An order used up without a payment must not be handed out again by the checkout route.
    const orderUsedUp =
        (outcome.state === "rejected" && !outcome.sameOrderCanRetry) ||
        (outcome.state === "recorded" && outcome.capture.status === "refunded");
    if (orderUsedUp) {
        await updateItemFromDb({
            category: "checkoutSessions",
            id: checkoutSession._id.toString(),
            data: { status: "canceled" },
            filterValues: { tenantId, status: "pending" },
            models: basicModels,
        });
    }
    return toResponse(outcome);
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
