/**
 * Payment Invoice Helper - designed to be hook-compatible
 *
 * Current: Called directly from payment routes
 * Future: Can be wrapped in custom hook for config-driven payments:
 *   { type: "payment:findOrCreateInvoice", params: {...} }
 *
 * @package @moix197/payments
 */

import { getDataFromDb, addItemToDb } from "@moix197/db/server";
import { assertInvoiceChargeable } from "./invoiceStatus";
import { isCheckoutParentModel, type CheckoutParents } from "./checkoutParent";
import { invoicePriceOf } from "./unpaidInvoice";
import type { ContactDoc, InvoiceDoc, ModelRegistry, PlanCopy, PlanDoc } from "../documents";

export interface FindOrCreateInvoiceParams {
    tenantId: string;
    invoiceId?: string; // Optional: use existing invoice
    contactId: string; // Required: from Contact helper
    /** Plan object from DB (the fields the invoice copies). */
    plan: Pick<PlanDoc, "_id" | "price"> & Partial<Pick<PlanDoc, "totalPrice" | "discount" | "currency">>;
    /** Kept on a new invoice, so a later change of the plan does not change what was sold. */
    planCopy?: PlanCopy;
    parentModel?: string; // Defaults to "Plan"
    parentId?: string; // Defaults to plan._id
    /** The app's own checkout parents, next to `Plan`. */
    appParents?: CheckoutParents;
    provider: "paypal" | "mercadopago";
    models: ModelRegistry;
}

/**
 * Find or create an Invoice record for payment processing
 *
 * Flow:
 * 1. If invoiceId provided → fetch and validate (throws when the invoice is
 *    paid / void / refunded / failed: settled invoices are never re-charged)
 * 2. Else → create new Invoice with dynamic parent
 * 3. Return Invoice object
 */
export async function findOrCreatePaymentInvoice(
    params: FindOrCreateInvoiceParams
): Promise<InvoiceDoc> {
    const {
        tenantId,
        invoiceId,
        contactId,
        plan,
        planCopy,
        parentModel,
        parentId,
        appParents,
        provider,
        models,
    } = params;

    // Use existing invoice if provided
    if (invoiceId) {
        const existingInvoices: InvoiceDoc[] = await getDataFromDb({
            category: "invoices",
            data: {
                _id: invoiceId,
                tenantId: tenantId,
            },
            models,
        });

        const existingInvoice = existingInvoices?.[0];
        if (!existingInvoice) {
            throw new Error("Specified invoice not found or not accessible");
        }

        assertInvoiceChargeable(existingInvoice);
        assertCheckoutInvoiceTarget(existingInvoice, appParents);
        return existingInvoice;
    }

    // Platform billing (Subscription/Tenant) is never a checkout parent.
    const invoiceParentModel = parentModel || "Plan";
    if (!isCheckoutParentModel(invoiceParentModel, appParents)) {
        throw new Error("This item cannot be paid through checkout");
    }

    // Get Contact for billing info
    const contacts: ContactDoc[] = await getDataFromDb({
        category: "contacts",
        data: {
            _id: contactId,
            tenantId: tenantId,
        },
        models,
    });

    const contact = contacts?.[0];
    if (!contact) {
        throw new Error("Contact not found for invoice creation");
    }

    // Create new invoice
    const newInvoice: InvoiceDoc = await addItemToDb({
        category: "invoices",
        data: {
            tenantId: tenantId,
            kind: "one_time",
            parentModel: invoiceParentModel,
            parent_id: parentId || plan._id,
            payerCustomerId: contactId,
            billToName: contact.displayName,
            billToEmail: contact.email,
            ...invoicePriceOf(plan),
            ...planCopy,
            status: "pending",
            provider: provider,
            transactions: [],
        },
        models,
    });

    return newInvoice;
}

/**
 * Only one-time invoices for an allowlisted checkout parent can be charged
 * through checkout; recurring/platform (subscription) invoices never can.
 */
function assertCheckoutInvoiceTarget(
    invoice: Pick<InvoiceDoc, "kind" | "subscriptionId" | "parentModel"> | undefined,
    appParents: CheckoutParents | undefined
): void {
    if (
        invoice?.kind === "recurring" ||
        invoice?.subscriptionId ||
        !isCheckoutParentModel(invoice?.parentModel, appParents)
    ) {
        throw new Error("This invoice cannot be paid through checkout");
    }
}
