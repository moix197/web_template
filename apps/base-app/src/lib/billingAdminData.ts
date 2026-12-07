// Row types + pure list helpers for the billing operator page. Rows are what
// the generic read route (`getData`) returns for the `subscriptions` /
// `invoices` configs (only their `forms.read` fields) and what the audit-log
// route returns.
import { isObjectIdString } from "./billingActionForms";

export interface SubscriptionRow {
    _id: string;
    parent_id?: string;
    planName?: string;
    status: string;
    price?: number;
    currency?: string;
    interval?: string;
    cancelAt?: string | null;
}

export interface InvoiceRow {
    _id: string;
    seqId?: number | string;
    billToName?: string;
    billToEmail?: string;
    amountDue?: number;
    currency?: string;
    status: string;
    provider?: string;
    createdAt?: string;
}

export interface AuditLogRow {
    _id: string;
    action: string;
    targetModel?: string;
    targetId?: string;
    reason?: string;
    createdAt?: string;
}

/** Filter sent to `getData` for the selected tenant's platform subscriptions. */
export const RECENT_SUBSCRIPTIONS_FILTER = { _limit: "100" } as const;
export const RECENT_INVOICES_FILTER = { _sort: "createdAt", _order: "desc", _limit: "100" } as const;
export const AUDIT_LOG_LIMIT = 25;

export function subscriptionsFilter(tenantId: string | null) {
    return tenantId ? { parent_id: tenantId } : { ...RECENT_SUBSCRIPTIONS_FILTER };
}

function matches(query: string, haystack: Array<string | number | undefined>): boolean {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return haystack.some((value) => value !== undefined && String(value).toLowerCase().includes(q));
}

export function filterSubscriptions(rows: SubscriptionRow[], query: string): SubscriptionRow[] {
    return rows.filter((r) => matches(query, [r.planName, r.status, r.parent_id, r.interval]));
}

export function filterInvoices(rows: InvoiceRow[], query: string): InvoiceRow[] {
    return rows.filter((r) => matches(query, [r.seqId, r.billToName, r.billToEmail, r.status, r.provider]));
}

/** A typed tenant id is usable only when it is a 24-hex string. */
export function parseTenantId(value: string): string | null {
    const trimmed = value.trim();
    return isObjectIdString(trimmed) ? trimmed : null;
}

/** Reads `{ result: { value, hasMore } }` of the audit-log route; null on error. */
export function parseAuditLogResponse(res: unknown): { rows: AuditLogRow[]; hasMore: boolean } | null {
    const body = res as { err?: boolean; result?: { value?: unknown; hasMore?: unknown } } | null;
    if (!body || body.err || !Array.isArray(body.result?.value)) return null;
    return { rows: body.result.value as AuditLogRow[], hasMore: body.result.hasMore === true };
}
