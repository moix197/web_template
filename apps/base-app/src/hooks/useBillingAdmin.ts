"use client";

// Data + action wiring for the system-owner billing operator page. Reads the
// platform subscriptions/invoices through `useDashboardData` (the platform rows
// live in the system workspace, which is the active one on this page), the
// audit trail through the audit-log route, and runs actions through the
// operator route. The routes stay the real enforcement.
import { useCallback, useContext, useEffect, useState } from "react";
import { DashboardDataContext, useDashboardData } from "@moix197/dashboard";
import { getCall, postCall } from "@moix197/base-ui";
import { useNotificationActions } from "@moix197/notifications";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";
import {
    BILLING_ACTION_URL_BASE,
    BILLING_AUDIT_LOG_URL,
    type BillingActionName,
    type BillingActionResponse,
} from "@/lib/billingActionForms";
import {
    AUDIT_LOG_LIMIT,
    RECENT_INVOICES_FILTER,
    parseAuditLogResponse,
    subscriptionsFilter,
    type AuditLogRow,
    type InvoiceRow,
    type SubscriptionRow,
} from "@/lib/billingAdminData";

interface AuditState {
    tenantId: string;
    version: number;
    rows: AuditLogRow[];
    hasMore: boolean;
    error: boolean;
}

export interface UseBillingAdminResult {
    subscriptions: SubscriptionRow[] | null;
    invoices: InvoiceRow[] | null;
    auditRows: AuditLogRow[];
    auditHasMore: boolean;
    auditLoading: boolean;
    auditError: boolean;
    running: boolean;
    refreshAudit: () => void;
    /** Runs an action; resolves true when it was applied. */
    runAction: (action: BillingActionName, body: Record<string, unknown>) => Promise<boolean>;
}

export function useBillingAdmin(tenantId: string | null): UseBillingAdminResult {
    const { locale } = useLocale();
    const { showNotification } = useNotificationActions();
    const dashboard = useContext(DashboardDataContext);
    const [subscriptions, setSubscriptions] = useState<SubscriptionRow[] | null>(null);
    const [invoices, setInvoices] = useState<InvoiceRow[] | null>(null);
    const [audit, setAudit] = useState<AuditState | null>(null);
    const [auditVersion, setAuditVersion] = useState(0);
    const [running, setRunning] = useState(false);

    useDashboardData("subscriptions", setSubscriptions, false, null, subscriptionsFilter(tenantId));
    useDashboardData("invoices", setInvoices, false, null, { ...RECENT_INVOICES_FILTER });

    useEffect(() => {
        if (!tenantId) return;
        let cancelled = false;
        getCall(BILLING_AUDIT_LOG_URL, { targetTenantId: tenantId, _limit: String(AUDIT_LOG_LIMIT) }).then(
            (res: unknown) => {
                if (cancelled) return;
                const parsed = parseAuditLogResponse(res);
                setAudit({ tenantId, version: auditVersion, rows: parsed?.rows ?? [], hasMore: parsed?.hasMore ?? false, error: !parsed });
            },
        );
        return () => {
            cancelled = true;
        };
    }, [tenantId, auditVersion]);

    // Audit state is keyed by tenant + refresh version: anything else is stale (loading).
    const current = tenantId && audit?.tenantId === tenantId && audit.version === auditVersion ? audit : null;

    const refreshAudit = useCallback(() => setAuditVersion((v) => v + 1), []);

    const runAction = useCallback(
        async (action: BillingActionName, body: Record<string, unknown>): Promise<boolean> => {
            setRunning(true);
            const res: BillingActionResponse = await postCall(`${BILLING_ACTION_URL_BASE}/${action}`, body);
            setRunning(false);
            const applied = !res.err && res.result?.applied === true;
            if (res.err) {
                showNotification({ err: true, message: res.message ?? uiStrings.billingAdmin.actionFailed[locale] });
            } else if (!applied) {
                showNotification({
                    err: true,
                    message: interpolate(uiStrings.billingAdmin.resultNotApplied[locale], {
                        status: res.result?.status ?? "",
                    }),
                });
            } else {
                showNotification({ err: false, message: res.message ?? "" });
            }
            dashboard?.clearCategoryCache("subscriptions");
            dashboard?.clearCategoryCache("invoices");
            refreshAudit();
            return applied;
        },
        [dashboard, locale, refreshAudit, showNotification],
    );

    return {
        subscriptions,
        invoices,
        auditRows: current?.rows ?? [],
        auditHasMore: current?.hasMore ?? false,
        auditLoading: !!tenantId && !current,
        auditError: current?.error ?? false,
        running,
        refreshAudit,
        runAction,
    };
}
