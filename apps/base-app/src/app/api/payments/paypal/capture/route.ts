import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { PayPalProvider, initializePaymentProvider } from "@moix197/payments/server";

interface CaptureOrderRequest {
    orderId: string;
    activeTenant?: { _id?: string };
}

interface CaptureOrderResponse {
    err?: boolean;
    message: string;
    data?: {
        transactionId: string;
        invoiceStatus: string;
        captureId: string;
    };
}

async function capturePayPalOrder(
    req: Request
): Promise<CaptureOrderResponse> {
    const body = (await req.json()) as CaptureOrderRequest;

    if (!body.orderId) {
        return { err: true, message: "orderId is required" };
    }

    // Extract tenantId following /api/create pattern
    const tenantIdObj: { tenantId?: string } = {};
    const activeTenantId = body?.activeTenant?._id;

    if (activeTenantId) {
        tenantIdObj.tenantId = activeTenantId as string;
    }

    // 1. Authenticate user
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: ["checkoutSessions:read"],
        models: basicModels,
        action: "read",
        category: "checkoutSessions",
        data: { ...tenantIdObj },
        secret: process.env.NEXTAUTH_SECRET!,
        populate: {
            path: "tenantId",
        },
    });

    const tenantId = userTenant.tenantId._id.toString();

    // 2. Fetch CheckoutSession by providerSessionId (orderId) and VALIDATE tenant ownership
    const checkoutSessions = await getDataFromDb({
        category: "checkoutSessions",
        data: {
            providerSessionId: body.orderId,
            tenantId: tenantId,
            provider: "paypal",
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

    // 3. Fetch Invoice to get contact info and validate tenant ownership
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

    // 4. Get merchant account and validate ownership
    const merchantAccounts = await getDataFromDb({
        category: "merchantAccounts",
        data: {
            _id: checkoutSession.merchantAccountId,
            tenantId: tenantId,
            provider: "paypal",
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

    // 5. Initialize PayPal provider
    const provider = initializePaymentProvider({
        provider: "paypal",
        merchantAccount,
        tenantId,
    }) as PayPalProvider;

    try {
        // 6. Capture the order - PayPal validates everything
        const captureResponse = await provider.captureOrder(body.orderId);

        // Extract capture details
        const capture =
            captureResponse.purchase_units[0]?.payments?.captures?.[0];
        if (!capture) {
            return {
                err: true,
                message: "No capture data in PayPal response",
            };
        }

        const captureId = capture.id;
        const captureStatus = capture.status;
        const captureAmount = parseFloat(capture.amount.value);
        const captureCurrency = capture.amount.currency_code;

        // Map PayPal capture status to our internal status
        const transactionStatus = provider.mapPaymentStatus(captureStatus);

        // 7. Check if transaction already exists (IDEMPOTENT)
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
                    meta: captureResponse,
                },
                models: basicModels,
            });
        } else {
            // 8. Create new transaction
            transaction = await addItemToDb({
                category: "transactions",
                data: {
                    tenantId: tenantId,
                    status: transactionStatus,
                    transactionId: captureId,
                    amount: captureAmount,
                    currency: captureCurrency,
                    invoiceId: invoice._id,
                    provider: "paypal",
                    payerCustomerId: invoice.payerCustomerId,
                    payerEmail: invoice.billToEmail,
                    meta: captureResponse,
                },
                models: basicModels,
            });
        }

        // 9. Determine invoice status based on transaction status
        let newInvoiceStatus: "pending" | "paid" | "void";

        if (transactionStatus === "completed") {
            newInvoiceStatus = "paid";
        } else if (transactionStatus === "failed") {
            // Check if there are other successful transactions
            const otherTransactions = await getDataFromDb({
                category: "transactions",
                data: {
                    invoiceId: invoice._id,
                    status: { $in: ["completed", "pending"] },
                },
                models: basicModels,
            });

            newInvoiceStatus =
                otherTransactions.length > 0 ? "pending" : "void";
        } else {
            newInvoiceStatus = "pending";
        }

        // 10. Update Invoice - add transaction to array if not already there
        const transactionIds = invoice.transactions || [];
        if (!transactionIds.some((id: any) => id.toString() === transaction._id.toString())) {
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

        // 11. Update CheckoutSession status
        if (transactionStatus === "completed") {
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
    } catch (error) {
        console.error("Error capturing PayPal order:", error);
        return {
            err: true,
            message: `Failed to capture payment: ${
                error instanceof Error ? error.message : "Unknown error"
            }`,
        };
    }
}

export const POST = apiHandler({ POST: capturePayPalOrder });
