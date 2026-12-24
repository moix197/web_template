import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { activeTenantIdFromBody, requireRouteUserTenant } from "@/lib/routeContext";
import { paymentParents } from "@/lib/productPayments";
import { copyPlanContents } from "@/lib/soldPlanContents";
import { requirePaymentIndexes } from "@/lib/requirePaymentIndexes";
import { getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { addItemToDb, getDataFromDb, isDuplicateKeyError, updateItemFromDb } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import { createFormValues, isObjectIdString, isRecord } from "@moix197/helpers";
import {
    providerRegistry,
    findOrCreatePaymentContact,
    findOrCreatePaymentInvoice,
    invoicePriceOf,
    isInvoicePrice,
    resolveCheckoutParent,
    updateUnpaidInvoice,
    type CheckoutParent,
    type CheckoutSessionDoc,
    type DbDate,
    type DbFilter,
    type DbId,
    type InvoiceDoc,
    type MerchantAccountDoc,
    type PaymentProviderName,
    type PlanDoc,
} from "@moix197/payments/server";

// One-time plan intervals (Plan model enum) plus the legacy aliases.
const ONE_TIME_PLAN_INTERVALS = ["once", "unit", "hour", "one_time", "per_unit", "per_hour"];

/** Optional ids must be absent/empty or a plain ObjectId string. */
const isOptionalObjectId = (v: unknown) => v === undefined || v === "" || isObjectIdString(v);

/** `plans` row as stored (`interval` has a schema default). */
type CheckoutPlanRow = PlanDoc & { interval: string };

/** Connected `merchantAccounts` row (`provider` is required by the schema). */
type CheckoutMerchantAccountRow = MerchantAccountDoc & {
    _id: DbId;
    provider: PaymentProviderName;
};

/** `checkoutSessions` row, including its expiry. */
type CheckoutSessionRow = CheckoutSessionDoc & { expiresAt?: DbDate | null };

interface CheckoutResponse {
    err?: boolean;
    message: string;
    data?: {
        /** A reused session's stored provider id (nullable in the schema). */
        orderId: string | null | undefined;
        approvalUrl: string | null | undefined;
        checkoutSessionId?: string;
    };
}

/**
 * Generic, provider-agnostic one-time checkout route.
 *
 * Resolves the provider from the merchant account (no PayPal hardwiring),
 * then drives the normalized `PaymentProvider.createOneTimePayment` contract.
 */
async function createCheckout(req: Request): Promise<CheckoutResponse> {
    const ctx = getRequestContext();
    // planId, merchantAccountId; optional: invoiceId (reuse it), contactId (B2B admin
    // flow), parentModel (defaults to "Plan"), parentId (defaults to planId).
    const { body } = ctx;
    // Unreachable: the membership above was resolved from body.activeTenant._id.
    if (!isRecord(body)) throw new Error("A request body is required.");
    const userToken = ctx.userToken;
    const userTenant = requireRouteUserTenant(ctx);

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
        valueType: "create",
        validFields: createFormValues(activeTenantConfigs["checkoutSessions"]?.forms?.create),
    });

    // Ids reach DB filters: reject anything that isn't a plain ObjectId string.
    if (
        !isObjectIdString(validatedValues.planId) ||
        !isObjectIdString(validatedValues.merchantAccountId) ||
        !isOptionalObjectId(validatedValues.invoiceId) ||
        !isOptionalObjectId(validatedValues.contactId)
    ) {
        return { err: true, message: "A valid plan and payment provider are required" };
    }

    // SECURITY: the invoice target is allowlisted (never a platform
    // Subscription/Tenant) and must be an ObjectId; client tenant/owner fields
    // are never trusted.
    const parent = resolveCheckoutParent({
        parentModel: validatedValues.parentModel,
        parentId: validatedValues.parentId,
        planId: validatedValues.planId,
        appParents: paymentParents.checkout,
    });
    if (!parent) {
        return { err: true, message: "This item cannot be paid through checkout" };
    }

    // SECURITY: Fetch plan from database to get authoritative pricing
    const plans = await getDataFromDb<CheckoutPlanRow>({
        category: "plans",
        // Only active plans can be purchased.
        data: { _id: validatedValues.planId, tenantId: tenantId, status: "active" },
        models: basicModels,
    });

    const plan = plans?.[0];
    if (!plan) {
        return { err: true, message: "Plan not found or not accessible" };
    }

    // SECURITY: a non-plan parent must be a record of the caller's own tenant.
    if (!(await isParentInTenant(parent, tenantId))) {
        return { err: true, message: "This item cannot be paid through checkout" };
    }

    // Validate plan is for one-time payments
    if (!ONE_TIME_PLAN_INTERVALS.includes(plan.interval)) {
        return {
            err: true,
            message:
                "This plan is for recurring payments. Use the subscription endpoint instead.",
        };
    }

    // SECURITY: Fetch merchant account and validate ownership.
    // Provider is resolved FROM the merchant account, not hardwired.
    const merchantAccounts = await getDataFromDb<CheckoutMerchantAccountRow>({
        category: "merchantAccounts",
        data: {
            _id: validatedValues.merchantAccountId,
            tenantId: tenantId,
            status: "connected",
        },
        models: basicModels,
    });

    const merchantAccount = merchantAccounts?.[0];
    if (!merchantAccount) {
        return {
            err: true,
            message: "Payment provider not found or not connected",
        };
    }

    const providerName = merchantAccount.provider;

    // Before any write or provider order: its charge could not be recorded idempotently.
    await requirePaymentIndexes();

    // HELPER: Find or create Contact for this payment
    const contact = await findOrCreatePaymentContact({
        tenantId,
        userTenant,
        userToken,
        contactId: validatedValues.contactId,
        models: basicModels,
    });

    // An item has one invoice: an unpaid one of this payer is used again.
    const item: InvoiceItem = {
        tenantId,
        payerCustomerId: contact._id.toString(),
        parentModel: parent.parentModel,
        parent_id: parent.parentId,
    };
    const planCopy = { planName: plan.name, planContents: copyPlanContents(plan) };
    const prepareInvoice = (invoiceId?: string) =>
        findOrCreatePaymentInvoice({
            tenantId,
            invoiceId,
            contactId: contact._id.toString(),
            plan,
            planCopy,
            parentModel: parent.parentModel,
            parentId: parent.parentId,
            appParents: paymentParents.checkout,
            provider: providerName,
            models: basicModels,
        });

    let invoiceIdToUse = validatedValues.invoiceId;
    const unpaidInvoice = invoiceIdToUse ? undefined : await findUnpaidInvoice(item);
    if (unpaidInvoice) {
        const update = await updateUnpaidInvoice(
            { tenantId, invoice: unpaidInvoice, price: invoicePriceOf(plan), planCopy, provider: providerName },
            { getDataFromDb, addItemToDb, updateItemFromDb, models: basicModels },
        );
        if (update.state === "busy") {
            return { err: true, message: "A payment for this invoice is already being processed" };
        }
        if (update.state === "settled") {
            return { err: true, message: "This invoice is already settled. You were not charged again." };
        }
        // Reused even without a session (deleted 30 minutes after checkout).
        invoiceIdToUse = update.invoice._id.toString();
        const session = await findOpenSession(update.invoice, merchantAccount);
        if (session) {
            return {
                message: "Using existing order",
                data: {
                    orderId: session.providerSessionId,
                    approvalUrl: session.approvalUrl,
                    checkoutSessionId: session._id?.toString(),
                },
            };
        }
    }

    // HELPER: Find or create Invoice for this payment
    let invoice: InvoiceDoc;
    try {
        invoice = await prepareInvoice(invoiceIdToUse);
    } catch (error) {
        if (invoiceIdToUse || !isDuplicateKeyError(error)) throw error;
        // The payer's other request was first, or the item's invoice is paid or somebody else's.
        const winner = await findUnpaidInvoice(item);
        if (!winner) {
            return { err: true, message: "This item already has an invoice, so it can't be paid here again. Nothing was charged." };
        }
        invoice = await prepareInvoice(winner._id.toString());
    }

    // SECURITY: charge exactly what the server-side invoice says is due.
    const chargeAmount = Number(invoice.amountDue);
    const chargeCurrency = String(invoice.currency || "USD").toUpperCase();
    if (!Number.isFinite(chargeAmount) || chargeAmount <= 0) {
        return { err: true, message: "This invoice has no amount due" };
    }

    // Resolve provider from the registry (provider-agnostic)
    const provider = providerRegistry.resolve(providerName)({
        merchantAccount,
        tenantId,
    });

    // Build base URL from request or environment
    const baseUrl =
        process.env.NEXT_PUBLIC_APP_URL ||
        req.headers.get("origin") ||
        `${req.headers.get("x-forwarded-proto") || "http"}://${req.headers.get(
            "host"
        )}`;

    // Create order using authoritative data from the invoice
    const orderData = await provider.createOneTimePayment({
        tenantId,
        amount: chargeAmount,
        currency: chargeCurrency,
        invoiceId: invoice._id.toString(),
        kind: "one_time",
        successUrl: `${baseUrl}/payments/success`,
        cancelUrl: `${baseUrl}/payments/cancel`,
        description: plan.name,
        customerEmail: contact.email,
    });

    // Create CheckoutSession record in DB (following existing checkout pattern)
    const checkoutSession = await addItemToDb<CheckoutSessionDoc>({
        category: "checkoutSessions",
        data: {
            tenantId: tenantId,
            kind: "one_time",
            targetModel: "Invoice",
            targetId: invoice._id,
            provider: providerName,
            merchantAccountId: merchantAccount._id,
            amount: chargeAmount,
            currency: chargeCurrency,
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
        message: "Order created successfully",
        data: {
            orderId: orderData.sessionId,
            approvalUrl: orderData.approvalUrl,
            checkoutSessionId: checkoutSession._id?.toString(),
        },
    };
}

type InvoiceItem = Pick<DbFilter, "tenantId" | "payerCustomerId" | "parentModel" | "parent_id">;

/** The payer's unpaid invoice for an item, whatever its price or provider. */
async function findUnpaidInvoice(item: InvoiceItem): Promise<InvoiceDoc | undefined> {
    const invoices = await getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: { ...item, status: "pending" },
        models: basicModels,
    });
    return invoices?.[0];
}

/** An order of the invoice that can still be approved: not expired, of this account and at today's price. */
async function findOpenSession(invoice: InvoiceDoc, account: CheckoutMerchantAccountRow): Promise<CheckoutSessionRow | undefined> {
    const tenantId = invoice.tenantId.toString();
    const sessions = await getDataFromDb<CheckoutSessionRow>({
        category: "checkoutSessions",
        data: { tenantId, targetId: invoice._id, targetModel: "Invoice", provider: account.provider, status: "pending" },
        models: basicModels,
    });
    for (const session of sessions ?? []) {
        const isExpired = !session.expiresAt || new Date(session.expiresAt) <= new Date();
        const isUsable = isInvoicePrice(invoice, session) && String(session.merchantAccountId) === String(account._id);
        if (!isExpired && isUsable) return session;
        await updateItemFromDb({
            category: "checkoutSessions",
            id: session._id.toString(),
            data: { status: "expired" },
            models: basicModels,
            filterValues: { tenantId },
        });
    }
    return undefined;
}

/** Tenant-scoped existence check for the checkout parent (plans are checked above). */
async function isParentInTenant(parent: CheckoutParent, tenantId: string): Promise<boolean> {
    if (parent.category === "plans") return true;
    const items = await getDataFromDb({
        category: parent.category,
        data: { _id: parent.parentId, tenantId },
        models: basicModels,
    });
    return Array.isArray(items) && items.length > 0;
}

export const POST = apiHandler(
    { POST: createCheckout },
    {
        auth: {
            action: "create",
            systemRoles: ["owner", "user"],
            requiredPermissions: ["checkoutSessions:create"],
            tenantIdFrom: activeTenantIdFromBody,
        },
        rateLimit: {
            strategy: "fixed-window",
            prefix: "payments-checkout",
            limit: 20,
            windowMs: 60_000,
            keyBy: ["userTenantId"],
        },
    },
);
