import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import {
    MercadoPagoProvider,
    parseExternalReference,
    findMercadoPagoAccountBySignature,
    getMercadoPagoWebhookSecret,
    MERCADOPAGO_NOTIFICATION_TENANT_PARAM,
} from "@moix197/payments/server";
import { UserFacingError } from "@moix197/next-ui";
import { Types } from "mongoose";
import type { PaymentWebhookData } from "@moix197/payments";

const REALTIME_URL = process.env.REALTIME_URL;
const WS_SECRET = process.env.WS_SECRET;

interface WebhookResponse {
    status: string;
    transactionId?: string;
    invoiceStatus?: string;
}

// Accounts already warned about in this instance (avoid log spam per notification)
const warnedAccountsWithoutSecret = new Set<string>();

function warnAccountsWithoutWebhookSecret(accounts: any[] | null | undefined): void {
    for (const account of accounts ?? []) {
        const accountId = account?._id?.toString();
        if (!accountId || getMercadoPagoWebhookSecret(account) || warnedAccountsWithoutSecret.has(accountId)) continue;
        warnedAccountsWithoutSecret.add(accountId);
        console.warn(
            `[MercadoPagoWebhook] Merchant account ${accountId} (tenant ${account.tenantId}) has no webhook secret; ` +
                "its notifications are rejected with 401. Set it in the payment provider form (Mercadopago webhook secret)."
        );
    }
}

// Finds the merchant account whose webhook secret validates x-signature.
// The notification URL carries ?tenantId= (set at checkout); without it
// (legacy URLs) every connected account's secret is tried, HMAC only.
async function resolveSignedMerchantAccount(req: Request, dataId: string | null): Promise<any> {
    const url = new URL(req.url);
    const tenantHint = url.searchParams.get(MERCADOPAGO_NOTIFICATION_TENANT_PARAM);
    if (tenantHint && !Types.ObjectId.isValid(tenantHint)) {
        throw new UserFacingError("Invalid webhook signature", 401);
    }

    const merchantAccounts = await getDataFromDb({
        category: "merchantAccounts",
        data: {
            ...(tenantHint ? { tenantId: tenantHint } : {}),
            provider: "mercadopago",
            status: "connected",
        },
        models: basicModels,
    });

    warnAccountsWithoutWebhookSecret(merchantAccounts);

    const account = findMercadoPagoAccountBySignature(merchantAccounts, {
        xSignature: req.headers.get("x-signature"),
        xRequestId: req.headers.get("x-request-id"),
        dataId,
    });
    if (!account) {
        console.warn("[MercadoPagoWebhook] Rejected: invalid, stale or missing x-signature");
        throw new UserFacingError("Invalid webhook signature", 401);
    }
    return account;
}

async function handleMercadoPagoWebhook(
    req: Request
): Promise<WebhookResponse> {
    const body = await req.text();
    let webhookData: Partial<PaymentWebhookData> = {};
    try {
        webhookData = JSON.parse(body);
    } catch {
        // IPN-style deliveries may have no JSON body; handled as non-webhook below
    }

    // The signature covers the query `data.id`, so that is the only id we trust
    const dataId = new URL(req.url).searchParams.get("data.id");

    // Unsigned IPN deliveries (?topic=&id=, merchant_order) and non-payment
    // events: acknowledge with 200 (no DB/API work) so MercadoPago stops retrying
    if (!dataId || webhookData.type !== "payment") {
        return { status: "ignored" };
    }

    const merchantAccount = await resolveSignedMerchantAccount(req, dataId);

    console.log("MercadoPago webhook received:", {
        action: webhookData.action,
        type: webhookData.type,
        paymentId: dataId,
    });

    // Only process payment events
    if (
        webhookData.type !== "payment" ||
        webhookData.action !== "payment.updated"
    ) {
        return { status: "ignored" };
    }

    const paymentId = dataId;
    if (!paymentId || String(webhookData.data?.id ?? "") !== paymentId) {
        throw new UserFacingError("Payment ID mismatch", 400);
    }

    const tenantId: string = merchantAccount.tenantId.toString();
    const provider = new MercadoPagoProvider(merchantAccount.credentials, tenantId);

    // Get fresh payment details
    const paymentDetails = await provider.getPaymentDetails(paymentId);

    // Parse external reference to get invoice ID
    const referenceData = parseExternalReference(
        paymentDetails.external_reference || ""
    );
    if (!referenceData) {
        throw new Error("Invalid external reference format");
    }

    // Find the invoice
    const invoices = await getDataFromDb({
        category: "invoices",
        data: {
            _id: referenceData.referenceId,
            tenantId: tenantId,
        },
        models: basicModels,
    });

    if (!invoices || invoices.length === 0) {
        throw new Error("Invoice not found");
    }

    const invoice = invoices[0];

    // Map payment status
    const transactionStatus = provider.mapPaymentStatus(paymentDetails.status);

    // Check if transaction exists, if not create it
    const existingTransactionCheck = await getDataFromDb({
        category: "transactions",
        data: {
            tenantId: tenantId,
            transactionId: paymentId,
        },
        models: basicModels,
    });

    let transaction;
    if (existingTransactionCheck && existingTransactionCheck.length > 0) {
        // Update existing transaction
        transaction = await updateItemFromDb({
            id: existingTransactionCheck[0]._id.toString(),
            category: "transactions",
            data: {
                status: transactionStatus,
                amount: paymentDetails.transaction_amount,
                currency: paymentDetails.currency_id,
                meta: paymentDetails,
            },
            models: basicModels,
        });
    } else {
        // Create new transaction
        transaction = await addItemToDb({
            category: "transactions",
            data: {
                tenantId: tenantId,
                status: transactionStatus,
                transactionId: paymentId,
                amount: paymentDetails.transaction_amount,
                currency: paymentDetails.currency_id,
                invoiceId: invoice._id,
                provider: "mercadopago",
                payerUserId: invoice.payerUserId,
                meta: paymentDetails,
            },
            models: basicModels,
        });
    }

    // Determine invoice status
    let newInvoiceStatus: "pending" | "paid" | "void";

    if (transactionStatus === "paid") {
        newInvoiceStatus = "paid";

        // Update checkout sessions
        const checkoutSessions = await getDataFromDb({
            category: "checkoutSessions",
            data: {
                tenantId: tenantId,
                invoiceId: invoice._id,
                status: "pending",
            },
            models: basicModels,
        });

        for (const session of checkoutSessions) {
            await updateItemFromDb({
                id: session._id.toString(),
                category: "checkoutSessions",
                data: { status: "approved" },
                models: basicModels,
            });
        }
    } else if (transactionStatus === "failed") {
        const otherTransactions = await getDataFromDb({
            category: "transactions",
            data: {
                invoiceId: invoice._id,
                status: { $in: ["paid", "pending"] },
            },
            models: basicModels,
        });

        newInvoiceStatus = otherTransactions.length > 0 ? "pending" : "void";
    } else {
        newInvoiceStatus = "pending";
    }

    // Update invoice
    await updateItemFromDb({
        id: invoice._id.toString(),
        category: "invoices",
        data: {
            status: newInvoiceStatus,
            transactions: [...(invoice.transactions || []), transaction._id],
        },
        models: basicModels,
    });

    // Broadcast payment update via realtime server (skipped when not configured)
    if (REALTIME_URL && WS_SECRET) {
        await broadcastPaymentUpdate({
            tenantId,
            transactionId: transaction._id,
            invoiceId: invoice._id,
            paymentStatus: transactionStatus,
            invoiceStatus: newInvoiceStatus,
        });
    }

    return {
        status: "processed",
        transactionId: transaction._id.toString(),
        invoiceStatus: newInvoiceStatus,
    };
}

async function broadcastPaymentUpdate(update: {
    tenantId: string;
    transactionId: unknown;
    invoiceId: unknown;
    paymentStatus: unknown;
    invoiceStatus: unknown;
}): Promise<void> {
    const { tenantId } = update;
    const resp = await fetch(`${REALTIME_URL}/broadcast`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-ws-secret": WS_SECRET!,
        },
        body: JSON.stringify({
            tenantId,
            event: "payment:statusUpdated",
            payload: { ...update, updatedAt: new Date().toISOString() },
        }),
    });

    if (!resp.ok) {
        console.error("[RT] payment broadcast failed:", resp.status);
    }
}

export const maxDuration = 60;
export const POST = apiHandler({ POST: handleMercadoPagoWebhook });
