/**
 * Read side of the operator billing page (SYSTEM owner only): tenant search
 * and one tenant's PLATFORM billing overview. Deliberate cross-tenant reads,
 * each scoped explicitly:
 *  - tenants: the `tenants` collection itself (no tenantId), one tenant by id
 *    or a capped, escaped search;
 *  - subscriptions: `{ tenantId: SYSTEM, parentModel: "Tenant", parent_id }`,
 *    the same rows the action routes can target;
 *  - invoices: `{ tenantId: SYSTEM, payerCustomerId }`, the platform invoices
 *    billed to that tenant (never the tenant's own customer invoices, which
 *    live under the tenant's own tenantId).
 * Every row is mapped through a field whitelist: no payment methods, raw
 * provider payloads, credentials or free-form `meta`.
 *
 * @package @moix197/payments
 */

import { escapeRegex, idToString, isObjectIdString } from "@moix197/helpers";
import { assertBillingOperator, type BillingOperator } from "./billingAdminCore";
import { BILLING_AUDIT_ACTIONS } from "./billingAuditActions";
import { isRecord, type ModelRegistry } from "../documents";

export const TENANT_SEARCH_MIN_LENGTH = 2;
export const TENANT_SEARCH_MAX_LENGTH = 100;
export const TENANT_SEARCH_MAX_RESULTS = 20;
/** Shortest hex string treated as an id prefix. */
export const TENANT_ID_PREFIX_MIN_LENGTH = 4;
export const OVERVIEW_SUBSCRIPTIONS_MAX = 50;
export const OVERVIEW_INVOICES_DEFAULT_LIMIT = 20;
export const OVERVIEW_INVOICES_MAX_LIMIT = 50;
export const OVERVIEW_INVOICES_MAX_OFFSET = 5000;

type Row = Record<string, unknown>;

export interface BillingReadDeps {
    getDataFromDb: (args: {
        category: string;
        data: Row;
        models: ModelRegistry;
        select?: string;
        sort?: Record<string, 1 | -1>;
        limit?: number;
        skip?: number;
    }) => Promise<unknown>;
    models: ModelRegistry;
    systemTenantId: string;
}

export interface TenantSummary {
    _id: string;
    name: string;
    slug: string;
    status: string;
    industry: string;
    createdAt: string | null;
}

export interface PlatformSubscriptionSummary {
    _id: string;
    planName: string | null;
    status: string;
    price: number | null;
    currency: string | null;
    interval: string | null;
    intervalCount: number | null;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    cancelAt: string | null;
    /** Set while the period was granted by the comp-subscription action. */
    comp: { at: string | null; until: string | null } | null;
    trialEndsAt: string | null;
    provider: string | null;
    providerSubscriptionId: string | null;
    createdAt: string | null;
}

export interface PlatformInvoiceSummary {
    _id: string;
    seqId: number | null;
    status: string;
    kind: string | null;
    amountDue: number | null;
    currency: string | null;
    periodStart: string | null;
    periodEnd: string | null;
    subscriptionId: string | null;
    provider: string | null;
    createdAt: string | null;
    paidAt: string | null;
    refundedAt: string | null;
}

export interface TenantBillingOverview {
    tenant: TenantSummary;
    subscriptions: PlatformSubscriptionSummary[];
    invoices: { value: PlatformInvoiceSummary[]; hasMore: boolean; limit: number; offset: number };
}

const TENANT_SELECT = "_id name slug status industry createdAt";
const SUBSCRIPTION_SELECT =
    "_id planName status price currency interval intervalCount currentPeriodStart currentPeriodEnd cancelAt meta.compedBy meta.trial createdAt";
const INVOICE_SELECT =
    "_id seqId status kind amountDue currency periodStart periodEnd subscriptionId parentModel parent_id provider createdAt updatedAt";
/** Transactions read per invoice (oldest first): the first paid one is always among them. */
const TRANSACTIONS_PER_INVOICE = 10;

// ==================== SMALL CONVERTERS ====================

function str(value: unknown): string | null {
    return typeof value === "string" ? value : null;
}

function num(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function iso(value: unknown): string | null {
    if (!(value instanceof Date) && typeof value !== "string") return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function obj(value: unknown): Row | null {
    return isRecord(value) && !Array.isArray(value) ? value : null;
}

async function readRows(deps: BillingReadDeps, args: Omit<Parameters<BillingReadDeps["getDataFromDb"]>[0], "models">) {
    const rows = await deps.getDataFromDb({ ...args, models: deps.models });
    return Array.isArray(rows) ? rows.map((r: unknown) => obj(r)).filter((r): r is Row => r !== null) : [];
}

function parseIntParam(raw: string | null, fallback: number, min: number, max: number, field: string): number {
    if (raw === null || raw === "") return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new Error(`${field} must be an integer between ${min} and ${max}.`);
    }
    return value;
}

// ==================== TENANT SEARCH ====================

/** Validated, trimmed search text. */
export function parseTenantSearchQuery(params: URLSearchParams): string {
    const q = (params.get("q") ?? "").trim();
    if (q.length < TENANT_SEARCH_MIN_LENGTH || q.length > TENANT_SEARCH_MAX_LENGTH) {
        throw new Error(
            `q must be ${TENANT_SEARCH_MIN_LENGTH}-${TENANT_SEARCH_MAX_LENGTH} characters.`
        );
    }
    return q;
}

/** `_id` range covering every ObjectId starting with the hex `prefix`. */
function idPrefixRange(prefix: string): Row {
    const lower = prefix.toLowerCase();
    return { _id: { $gte: lower.padEnd(24, "0"), $lte: lower.padEnd(24, "f") } };
}

/**
 * Name (case-insensitive, escaped substring), slug (escaped prefix) or id
 * (exact, or a hex prefix of at least TENANT_ID_PREFIX_MIN_LENGTH). RegExp
 * objects, not `$regex` strings, so a 24-hex query is never cast to an id.
 */
export function buildTenantSearchFilter(q: string): Row {
    const escaped = escapeRegex(q);
    const clauses: Row[] = [
        { name: new RegExp(escaped, "i") },
        { slug: new RegExp(`^${escapeRegex(q.toLowerCase())}`) },
    ];
    const hex = /^[a-f0-9]+$/i.test(q);
    if (hex && q.length === 24) clauses.push({ _id: q.toLowerCase() });
    else if (hex && q.length >= TENANT_ID_PREFIX_MIN_LENGTH && q.length < 24) clauses.push(idPrefixRange(q));
    return { $or: clauses };
}

function toTenantSummary(row: Row): TenantSummary {
    return {
        _id: idToString(row._id) ?? "",
        name: str(row.name) ?? "",
        slug: str(row.slug) ?? "",
        status: str(row.status) ?? "",
        industry: str(row.industry) ?? "",
        createdAt: iso(row.createdAt),
    };
}

export async function searchTenantsForOperator(
    params: URLSearchParams,
    operator: BillingOperator,
    deps: BillingReadDeps
): Promise<TenantSummary[]> {
    assertBillingOperator(operator, deps.systemTenantId);
    const q = parseTenantSearchQuery(params);
    const rows = await readRows(deps, {
        category: "tenants",
        data: buildTenantSearchFilter(q),
        select: TENANT_SELECT,
        sort: { name: 1 },
        limit: TENANT_SEARCH_MAX_RESULTS,
    });
    return rows.slice(0, TENANT_SEARCH_MAX_RESULTS).map(toTenantSummary);
}

// ==================== OVERVIEW: SUBSCRIPTIONS ====================

function toCompMarker(meta: Row | null): PlatformSubscriptionSummary["comp"] {
    const comped = obj(meta?.compedBy);
    return comped ? { at: iso(comped.at), until: iso(comped.until) } : null;
}

function toTrialEnd(meta: Row | null): string | null {
    const trial = obj(meta?.trial);
    return trial?.isTrial === true ? iso(trial.endDate) : null;
}

function toSubscriptionSummary(row: Row, session: Row | undefined): PlatformSubscriptionSummary {
    const meta = obj(row.meta);
    return {
        _id: idToString(row._id) ?? "",
        planName: str(row.planName),
        status: str(row.status) ?? "",
        price: num(row.price),
        currency: str(row.currency),
        interval: str(row.interval),
        intervalCount: num(row.intervalCount),
        currentPeriodStart: iso(row.currentPeriodStart),
        currentPeriodEnd: iso(row.currentPeriodEnd),
        cancelAt: iso(row.cancelAt),
        comp: toCompMarker(meta),
        trialEndsAt: toTrialEnd(meta),
        provider: str(session?.provider),
        providerSubscriptionId: str(session?.providerSessionId),
        createdAt: iso(row.createdAt),
    };
}

/**
 * Newest approved checkout session per subscription: where
 * `cancelProviderSubscription` finds the provider + provider subscription id.
 * One `limit: 1` query per subscription (the page holds at most
 * OVERVIEW_SUBSCRIPTIONS_MAX), so one subscription with many sessions can't
 * crowd the others out of a shared limit.
 */
async function providerSessionsBySubscription(ids: string[], deps: BillingReadDeps): Promise<Map<string, Row>> {
    const latest = await Promise.all(
        ids.map((id) =>
            readRows(deps, {
                category: "checkoutSessions",
                data: { tenantId: deps.systemTenantId, targetModel: "Subscription", targetId: id, status: "approved" },
                select: "targetId provider providerSessionId createdAt",
                sort: { createdAt: -1 },
                limit: 1,
            }),
        ),
    );
    const byId = new Map<string, Row>();
    ids.forEach((id, index) => {
        const session = latest[index]?.[0];
        if (session) byId.set(id, session);
    });
    return byId;
}

async function listPlatformSubscriptions(tenantId: string, deps: BillingReadDeps) {
    const rows = await readRows(deps, {
        category: "subscriptions",
        data: { tenantId: deps.systemTenantId, parentModel: "Tenant", parent_id: tenantId },
        select: SUBSCRIPTION_SELECT,
        sort: { createdAt: -1 },
        limit: OVERVIEW_SUBSCRIPTIONS_MAX,
    });
    const capped = rows.slice(0, OVERVIEW_SUBSCRIPTIONS_MAX);
    const sessions = await providerSessionsBySubscription(capped.map((r) => idToString(r._id) ?? ""), deps);
    return capped.map((row) => toSubscriptionSummary(row, sessions.get(idToString(row._id) ?? "")));
}

// ==================== OVERVIEW: INVOICES ====================

/** Same link the refund action follows (`invoiceSubscriptionId`). */
function linkedSubscriptionId(row: Row): string | null {
    if (row.subscriptionId) return idToString(row.subscriptionId) ?? null;
    return row.parentModel === "Subscription" ? idToString(row.parent_id) ?? null : null;
}

function toInvoiceSummary(row: Row, paidAt: Map<string, string>, refundedAt: Map<string, string>): PlatformInvoiceSummary {
    const id = idToString(row._id) ?? "";
    return {
        _id: id,
        seqId: num(row.seqId),
        status: str(row.status) ?? "",
        kind: str(row.kind),
        amountDue: num(row.amountDue),
        currency: str(row.currency),
        periodStart: iso(row.periodStart),
        periodEnd: iso(row.periodEnd),
        subscriptionId: linkedSubscriptionId(row),
        provider: str(row.provider),
        createdAt: iso(row.createdAt),
        paidAt: paidAt.get(id) ?? null,
        refundedAt: refundedAt.get(id) ?? null,
    };
}

/** First `createdAt` per `keyField` value (rows must be sorted oldest first). */
function firstTimestampBy(rows: Row[], keyField: string): Map<string, string> {
    const out = new Map<string, string>();
    for (const row of rows) {
        const key = idToString(row[keyField]);
        const at = iso(row.createdAt);
        if (key && at && !out.has(key)) out.set(key, at);
    }
    return out;
}

interface InvoiceTransactionTimes {
    /** createdAt of the first paid (or since refunded) transaction. */
    paidAt: string | null;
    /** updatedAt of a transaction a provider refund webhook marked refunded. */
    refundedAt: string | null;
}

/**
 * Per-invoice transaction lookup, bounded per invoice (at most
 * OVERVIEW_INVOICES_MAX_LIMIT invoices per page). A refunded transaction
 * still counts as paid: the refund webhook flips the paid row in place.
 */
async function transactionTimes(id: string, deps: BillingReadDeps): Promise<InvoiceTransactionTimes> {
    const rows = await readRows(deps, {
        category: "transactions",
        data: { tenantId: deps.systemTenantId, invoiceId: id, status: { $in: ["paid", "refunded"] } },
        select: "invoiceId status createdAt updatedAt",
        sort: { createdAt: 1 },
        limit: TRANSACTIONS_PER_INVOICE,
    });
    const refunded = rows.find((row) => row.status === "refunded");
    return { paidAt: iso(rows[0]?.createdAt), refundedAt: refunded ? iso(refunded.updatedAt) : null };
}

/**
 * Paid = first paid transaction. Refunded = the operator refund action's
 * audit record; else (provider refund webhook: no audit record) the refunded
 * transaction's updatedAt; else the refunded invoice's own updatedAt.
 */
async function invoiceTimestamps(invoices: Row[], deps: BillingReadDeps) {
    const rows = invoices.map((invoice) => ({ invoice, id: idToString(invoice._id) ?? "" }));
    const ids = rows.map(({ id }) => id);
    const paidAt = new Map<string, string>();
    const refundedAt = new Map<string, string>();
    if (ids.length === 0) return { paidAt, refundedAt };
    const [perInvoice, refunds] = await Promise.all([
        Promise.all(rows.map(async (row) => ({ ...row, times: await transactionTimes(row.id, deps) }))),
        readRows(deps, {
            category: "auditLogs",
            data: { tenantId: deps.systemTenantId, action: BILLING_AUDIT_ACTIONS.refundInvoice, targetId: { $in: ids } },
            select: "targetId createdAt",
            sort: { createdAt: 1 },
            // paid -> refunded is final, so at most one refund record per invoice
            limit: ids.length,
        }),
    ]);
    const audited = firstTimestampBy(refunds, "targetId");
    perInvoice.forEach(({ invoice, id, times }) => {
        if (times.paidAt) paidAt.set(id, times.paidAt);
        const invoiceRefundedAt = invoice.status === "refunded" ? iso(invoice.updatedAt) : null;
        const refunded = audited.get(id) ?? times.refundedAt ?? invoiceRefundedAt;
        if (refunded) refundedAt.set(id, refunded);
    });
    return { paidAt, refundedAt };
}

async function listPlatformInvoices(tenantId: string, limit: number, skip: number, deps: BillingReadDeps) {
    const rows = await readRows(deps, {
        category: "invoices",
        data: { tenantId: deps.systemTenantId, payerCustomerId: tenantId },
        select: INVOICE_SELECT,
        sort: { createdAt: -1 },
        limit: limit + 1,
        skip,
    });
    const page = rows.slice(0, limit);
    const { paidAt, refundedAt } = await invoiceTimestamps(page, deps);
    return {
        value: page.map((row) => toInvoiceSummary(row, paidAt, refundedAt)),
        hasMore: rows.length > limit,
        limit,
        offset: skip,
    };
}

// ==================== OVERVIEW ====================

export function parseOverviewQuery(params: URLSearchParams) {
    const tenantId = params.get("tenantId");
    if (!isObjectIdString(tenantId)) throw new Error("tenantId must be a valid id.");
    const limit = parseIntParam(params.get("_limit"), OVERVIEW_INVOICES_DEFAULT_LIMIT, 1, OVERVIEW_INVOICES_MAX_LIMIT, "_limit");
    const skip = parseIntParam(params.get("_offset"), 0, 0, OVERVIEW_INVOICES_MAX_OFFSET, "_offset");
    return { tenantId, limit, skip };
}

export async function getTenantBillingOverview(
    params: URLSearchParams,
    operator: BillingOperator,
    deps: BillingReadDeps
): Promise<TenantBillingOverview> {
    assertBillingOperator(operator, deps.systemTenantId);
    const { tenantId, limit, skip } = parseOverviewQuery(params);
    const tenants = await readRows(deps, { category: "tenants", data: { _id: tenantId }, select: TENANT_SELECT, limit: 1 });
    if (!tenants[0]) throw new Error("Tenant not found.");
    const [subscriptions, invoices] = await Promise.all([
        listPlatformSubscriptions(tenantId, deps),
        listPlatformInvoices(tenantId, limit, skip, deps),
    ]);
    return { tenant: toTenantSummary(tenants[0]), subscriptions, invoices };
}
