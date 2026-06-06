import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { providerRegistry } from "@moix197/payments/server";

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
 * drives the normalized `PaymentProvider.capturePayment` contract.
 */
async function captureCheckout(): Promise<CaptureResponse> {
    const ctx = getRequestContext();
    const body = ctx.body as CaptureRequest;
    const { userTenant } = ctx;

    if (!body.orderId) {
        return { err: true, message: "orderId is required" };
    }

    const tenantId = userTenant.tenantId._id.toString();

    // Fetch CheckoutSession by providerSessionId (orderId) and VALIDATE tenant ownership.
    // Provider is resolved FROM the session, not hardwired.
    const checkoutSessions = await getDataFromDb({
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
    const invoices = await getDataFromDb({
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
    const merchantAccounts = await getDataFromDb({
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

    // Resolve provider from the registry (provider-agnostic)
    const provider = providerRegistry.resolve(providerName)({
        merchantAccount,
        tenantId,
    });

    // Capture the order — provider returns a normalized CaptureResponse
    const capture = await provider.capturePayment(body.orderId);

    const captureId = capture.captureId;
    const transactionStatus = capture.status;
    const captureAmount = capture.amount;
    const captureCurrency = capture.currency;

    // Check if transaction already exists (IDEMPOTENT)
    const existingTransactions = await getDataFromDb({
        category: "transactions",
        data: {
            tenantId: tenantId,
            transactionId: captureId,
        },
        models: basicModels,
    });

    let transaction;
    if (existingTransactions && existingTransactions.length > 0) {
        // Transaction already exists - update it
        transaction = existingTransactions[0];
        await updateItemFromDb({
            category: "transactions",
            id: transaction._id.toString(),
            data: {
                status: transactionStatus,
                amount: captureAmount,
                currency: captureCurrency,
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
                transactionId: captureId,
                amount: captureAmount,
                currency: captureCurrency,
                invoiceId: invoice._id,
                provider: providerName,
                payerCustomerId: invoice.payerCustomerId,
                payerEmail: invoice.billToEmail,
            },
            models: basicModels,
        });
    }

    // Determine invoice status based on transaction status
    let newInvoiceStatus: "pending" | "paid" | "void";

    if (transactionStatus === "paid") {
        newInvoiceStatus = "paid";
    } else if (transactionStatus === "failed") {
        // Check if there are other successful transactions
        const otherTransactions = await getDataFromDb({
            category: "transactions",
            data: {
                tenantId: tenantId,
                invoiceId: invoice._id,
                status: { $in: ["paid", "pending"] },
            },
            models: basicModels,
        });

        newInvoiceStatus = otherTransactions.length > 0 ? "pending" : "void";
    } else {
        newInvoiceStatus = "pending";
    }

    // Update Invoice - add transaction to array if not already there
    const transactionIds = invoice.transactions || [];
    if (
        !transactionIds.some(
            (id: any) => id.toString() === transaction._id.toString()
        )
    ) {
        transactionIds.push(transaction._id);
    }

    await updateItemFromDb({
        category: "invoices",
        id: invoice._id.toString(),
        data: {
            status: newInvoiceStatus,
            transactions: transactionIds,
        },
        models: basicModels,
    });

    // Update CheckoutSession status
    if (transactionStatus === "paid") {
        await updateItemFromDb({
            category: "checkoutSessions",
            id: checkoutSession._id.toString(),
            data: { status: "approved" },
            models: basicModels,
        });
    }

    return {
        message: "Payment captured successfully",
        data: {
            transactionId: transaction._id.toString(),
            invoiceStatus: newInvoiceStatus,
            captureId: captureId,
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
            limit: 30,
            windowMs: 0,
            burst: 30,
            rate: 1,
            keyBy: ["userTenantId"],
        },
    },
);
