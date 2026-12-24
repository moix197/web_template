// Row types + pure helpers for the billing operator page. Rows are what the
// operator read routes return (whitelisted summaries, see
// packages/payments/src/helpers/billingAdminReads.ts) and what the audit-log
// route returns.
import type {
    PlatformInvoiceSummary,
    PlatformSubscriptionSummary,
    TenantBillingOverview,
    TenantSummary,
} from "@moix197/payments/src/helpers/billingAdminReads";
import { readProperty } from "@moix197/helpers";
import type { BillingActionTarget, BillingTargetRef } from "./billingActionForms";

export type TenantRow = TenantSummary;
export type SubscriptionRow = PlatformSubscriptionSummary;
export type InvoiceRow = PlatformInvoiceSummary;
export type TenantOverview = TenantBillingOverview;

export interface AuditLogRow {
    _id: string;
    action: string;
    targetModel?: string;
    targetId?: string;
    reason?: string;
    createdAt?: string;
}

export const BILLING_TENANT_SEARCH_URL = "/api/admin/billing/tenants";
export const BILLING_TENANT_OVERVIEW_URL = "/api/admin/billing/tenant-overview";
/** Same bounds as the server (TENANT_SEARCH_MIN_LENGTH / _MAX_LENGTH). */
export const TENANT_QUERY_MIN_LENGTH = 2;
export const TENANT_QUERY_MAX_LENGTH = 100;
/** Server cap on search results (TENANT_SEARCH_MAX_RESULTS). */
export const TENANT_SEARCH_MAX_RESULTS = 20;
export const INVOICE_PAGE_SIZE = 20;
export const AUDIT_LOG_LIMIT = 25;

/** Trimmed search text, or null when the server would reject it. */
export function normalizeTenantQuery(value: string): string | null {
    const q = value.trim();
    return q.length >= TENANT_QUERY_MIN_LENGTH && q.length <= TENANT_QUERY_MAX_LENGTH ? q : null;
}

/** `{ result: { value: TenantRow[] } }` of the tenant search route; null on error. */
export function parseTenantSearchResponse(res: unknown): TenantRow[] | null {
    const value = readProperty(readProperty(res, "result"), "value");
    // Rows are the route's whitelisted summaries; only the list itself is checked.
    return res && !readProperty(res, "err") && Array.isArray(value) ? value : null;
}

/** `{ result: TenantOverview }` of the overview route; null on error. */
export function parseOverviewResponse(res: unknown): TenantOverview | null {
    const result = readProperty(res, "result");
    const ok =
        !!res &&
        !readProperty(res, "err") &&
        !!readProperty(result, "tenant") &&
        Array.isArray(readProperty(result, "subscriptions")) &&
        Array.isArray(readProperty(readProperty(result, "invoices"), "value"));
    // Unchecked beyond the three fields above: the route returns its own whitelisted overview.
    return ok ? (result as TenantOverview) : null;
}

/** Reads `{ result: { value, hasMore } }` of the audit-log route; null on error. */
export function parseAuditLogResponse(res: unknown): { rows: AuditLogRow[]; hasMore: boolean } | null {
    const result = readProperty(res, "result");
    const rows = readProperty(result, "value");
    if (!res || readProperty(res, "err") || !Array.isArray(rows)) return null;
    // Rows are the audit-log route's rows; only the list itself is checked.
    return { rows, hasMore: readProperty(result, "hasMore") === true };
}

/** The loaded subscription an invoice is linked to (refund + end subscription). */
export function findLinkedSubscription(
    invoice: InvoiceRow | null,
    subscriptions: SubscriptionRow[],
): SubscriptionRow | null {
    if (!invoice?.subscriptionId) return null;
    return subscriptions.find((s) => s._id === invoice.subscriptionId) ?? null;
}

export interface BillingSelection {
    subscriptionId: string | null;
    invoiceId: string | null;
}

/**
 * Action target built from the LOADED overview, so `expectedStatus` (and the
 * linked subscription's status for refund + end subscription) is pre-filled
 * from current state. The server compare-and-set stays the enforcement.
 */
export function buildTargetRef(
    kind: BillingActionTarget,
    overview: TenantOverview | null,
    selection: BillingSelection,
): BillingTargetRef | null {
    if (!overview) return null;
    if (kind === "tenant") return { id: overview.tenant._id, status: overview.tenant.status };
    if (kind === "subscription") {
        const sub = overview.subscriptions.find((s) => s._id === selection.subscriptionId);
        return sub ? { id: sub._id, status: sub.status } : null;
    }
    const invoice = overview.invoices.value.find((i) => i._id === selection.invoiceId) ?? null;
    if (!invoice) return null;
    const linked = findLinkedSubscription(invoice, overview.subscriptions);
    return {
        id: invoice._id,
        status: invoice.status,
        amountDue: invoice.amountDue ?? undefined,
        currency: invoice.currency ?? undefined,
        linkedSubscription: linked && { id: linked._id, status: linked.status, planName: linked.planName },
    };
}
