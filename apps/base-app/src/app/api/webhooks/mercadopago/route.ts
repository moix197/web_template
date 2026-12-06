import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { MercadoPagoProvider, parseExternalReference } from "@moix197/payments/server";
import type { PaymentWebhookData } from "@moix197/payments";

const REALTIME_URL = process.env.REALTIME_URL;
const WS_SECRET = process.env.WS_SECRET;

interface WebhookResponse {
    status: string;
    transactionId?: string;
    invoiceStatus?: string;
}

async function handleMercadoPagoWebhook(
    req: Request
): Promise<WebhookResponse> {
    const body = await req.text();
    const webhookData: PaymentWebhookData = JSON.parse(body);

    console.log("MercadoPago webhook received:", {
        action: webhookData.action,
        type: webhookData.type,
        paymentId: webhookData.data?.id,
    });

    // Only process payment events
    if (
        webhookData.type !== "payment" ||
        webhookData.action !== "payment.updated"
    ) {
        return { status: "ignored" };
    }

    const paymentId = webhookData.data?.id;
    if (!paymentId) {
        throw new Error("Missing payment ID");
    }

    // Try to find existing transaction first
    let tenantId: string;
    let merchantAccount: any;
    let provider: MercadoPagoProvider;

    const existingTransactions = await getDataFromDb({
        category: "transactions",
        data: { transactionId: paymentId },
        models: basicModels,
        populate: { path: "tenantId" },
    });

    if (existingTransactions && existingTransactions.length > 0) {
        tenantId = existingTransactions[0].tenantId.toString();
    } else {
        // Find which merchant account can access this payment
        const merchantAccounts = await getDataFromDb({
            category: "merchantAccounts",
            data: {
                provider: "mercadopago",
                status: "connected",
            },
            models: basicModels,
        });

        let paymentDetails: any = null;

        for (const account of merchantAccounts) {
            try {
                const tempProvider = new MercadoPagoProvider(
                    account.credentials,
                    account.tenantId.toString()
                );
                paymentDetails = await tempProvider.getPaymentDetails(
                    paymentId
                );
                tenantId = account.tenantId.toString();
                merchantAccount = account;
                provider = tempProvider;
                break;
            } catch (error) {
                continue;
            }
        }

        if (!paymentDetails || !tenantId!) {
            throw new Error("Payment not found in any merchant account");
        }
    }

    // Get merchant account if not found yet
    if (!merchantAccount) {
        const merchantAccounts = await getDataFromDb({
            category: "merchantAccounts",
            data: {
                tenantId: tenantId,
                provider: "mercadopago",
                status: "connected",
            },
            models: basicModels,
        });

        if (!merchantAccounts || merchantAccounts.length === 0) {
            throw new Error("No merchant account found for tenant");
        }

        merchantAccount = merchantAccounts[0];
    }

    // Create provider if not created yet
    if (!provider!) {
        provider = new MercadoPagoProvider(
            merchantAccount.credentials,
            tenantId
        );
    }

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
