"use client";

// Data + action wiring for the system-owner billing operator page. Reads go
// through the operator read routes (tenant search, tenant overview) and the
// audit-log route; actions through the operator action route. The routes
// stay the real enforcement.
import { useCallback, useEffect, useState } from "react";
import { getCall, postCall } from "@moix197/base-ui";
import { useNotificationActions } from "@moix197/notifications";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";
import { readProperty, readPropertyStrict } from "@moix197/helpers";
import {
    BILLING_ACTION_URL_BASE,
    BILLING_AUDIT_LOG_URL,
    type BillingActionName,
} from "@/lib/billingActionForms";
import {
    AUDIT_LOG_LIMIT,
    BILLING_TENANT_OVERVIEW_URL,
    BILLING_TENANT_SEARCH_URL,
    INVOICE_PAGE_SIZE,
    parseAuditLogResponse,
    parseOverviewResponse,
    parseTenantSearchResponse,
    type AuditLogRow,
    type TenantOverview,
    type TenantRow,
} from "@/lib/billingAdminData";

interface RouteData<T> {
    /** null = the route answered with an error. */
    value: T | null;
    loading: boolean;
}

/**
 * GETs `url` with `params` whenever they (or `version`) change; `params: null`
 * = idle. State is keyed by the request, so a response for an older request
 * never shows as current (stale = loading).
 */
function useRouteData<T>(
    url: string,
    params: Record<string, string> | null,
    version: number,
    parse: (res: unknown) => T | null,
): RouteData<T> {
    const query = params ? new URLSearchParams(params).toString() : null;
    const key = query === null ? null : `${version}:${query}`;
    const [state, setState] = useState<{ key: string; value: T | null } | null>(null);

    useEffect(() => {
        if (query === null || key === null) return;
        let cancelled = false;
        getCall(url, Object.fromEntries(new URLSearchParams(query))).then((res: unknown) => {
            if (!cancelled) setState({ key, value: parse(res) });
        });
        return () => {
            cancelled = true;
        };
    }, [url, query, key, parse]);

    const current = key !== null && state?.key === key ? state : null;
    return { value: current?.value ?? null, loading: key !== null && !current };
}

export interface UseTenantSearchResult {
    tenants: TenantRow[] | null;
    loading: boolean;
    error: boolean;
}

/** Tenant search for the picker; `query: null` = no search yet. */
export function useTenantSearch(query: string | null): UseTenantSearchResult {
    const { value, loading } = useRouteData(
        BILLING_TENANT_SEARCH_URL,
        query === null ? null : { q: query },
        0,
        parseTenantSearchResponse,
    );
    return { tenants: value, loading, error: query !== null && !loading && value === null };
}

export interface UseBillingAdminResult {
    overview: TenantOverview | null;
    overviewLoading: boolean;
    overviewError: boolean;
    invoiceOffset: number;
    setInvoiceOffset: (offset: number) => void;
    auditRows: AuditLogRow[];
    auditHasMore: boolean;
    auditLoading: boolean;
    auditError: boolean;
    running: boolean;
    refreshAudit: () => void;
    /** Runs an action; resolves true when it was applied. */
    runAction: (action: BillingActionName, body: Record<string, unknown>) => Promise<boolean>;
}

function useActionRunner(onDone: () => void) {
    const { locale } = useLocale();
    const { showNotification } = useNotificationActions();
    const [running, setRunning] = useState(false);
    const runAction = useCallback(
        async (action: BillingActionName, body: Record<string, unknown>): Promise<boolean> => {
            setRunning(true);
            const res: unknown = await postCall(`${BILLING_ACTION_URL_BASE}/${action}`, body);
            setRunning(false);
            const failed = readPropertyStrict(res, "err");
            const result = readProperty(res, "result");
            const message = readProperty(res, "message");
            const applied = !failed && readProperty(result, "applied") === true;
            if (failed) {
                showNotification({ err: true, message: String(message ?? uiStrings.billingAdmin.actionFailed[locale]) });
            } else if (!applied) {
                const status = String(readProperty(result, "status") ?? "");
                showNotification({ err: true, message: interpolate(uiStrings.billingAdmin.resultNotApplied[locale], { status }) });
            } else {
                showNotification({ err: false, message: String(message ?? "") });
            }
            onDone();
            return applied;
        },
        [locale, onDone, showNotification],
    );
    return { running, runAction };
}

/** Selected tenant's platform billing, its audit trail and the action runner. */
export function useBillingAdmin(tenantId: string | null): UseBillingAdminResult {
    const [version, setVersion] = useState(0);
    const [invoicePage, setInvoicePage] = useState<{ tenantId: string | null; offset: number }>({ tenantId, offset: 0 });
    // A tenant change resets paging without an effect: the offset belongs to its tenant.
    const invoiceOffset = invoicePage.tenantId === tenantId ? invoicePage.offset : 0;

    const overview = useRouteData(
        BILLING_TENANT_OVERVIEW_URL,
        tenantId ? { tenantId, _limit: String(INVOICE_PAGE_SIZE), _offset: String(invoiceOffset) } : null,
        version,
        parseOverviewResponse,
    );
    const audit = useRouteData(
        BILLING_AUDIT_LOG_URL,
        tenantId ? { targetTenantId: tenantId, _limit: String(AUDIT_LOG_LIMIT) } : null,
        version,
        parseAuditLogResponse,
    );

    const refresh = useCallback(() => setVersion((v) => v + 1), []);
    const { running, runAction } = useActionRunner(refresh);
    const setInvoiceOffset = useCallback((offset: number) => setInvoicePage({ tenantId, offset }), [tenantId]);

    return {
        overview: overview.value,
        overviewLoading: overview.loading,
        overviewError: !!tenantId && !overview.loading && !overview.value,
        invoiceOffset,
        setInvoiceOffset,
        auditRows: audit.value?.rows ?? [],
        auditHasMore: audit.value?.hasMore ?? false,
        auditLoading: audit.loading,
        auditError: !!tenantId && !audit.loading && !audit.value,
        running,
        refreshAudit: refresh,
        runAction,
    };
}
