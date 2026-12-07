"use client";

// Billing operator dashboard (system owner only). Composes the tenant picker,
// the tenant's billing state, the action form with its confirm step and the
// audit trail. Validation lives in `@/lib/billingActionForms`, I/O in
// `useBillingAdmin`. The routes under /api/admin/billing are the enforcement.
import { useMemo, useState } from "react";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";
import { useBillingAdmin } from "@/hooks/useBillingAdmin";
import { QueueConfirmDialog } from "@/components/queue/QueueConfirmDialog";
import {
    EMPTY_BILLING_FORM,
    buildActionRequest,
    getBillingAction,
    type BillingActionName,
    type BillingFormErrors,
    type BillingFormValues,
    type BillingTargetRef,
} from "@/lib/billingActionForms";
import type { InvoiceRow, SubscriptionRow } from "@/lib/billingAdminData";
import { AuditLogList } from "./AuditLogList";
import { BillingActionForm } from "./BillingActionForm";
import { InvoiceList, SubscriptionList } from "./BillingStateLists";
import { TenantPicker } from "./TenantPicker";

type Locale = "en" | "es";

function describeRequest(
    action: BillingActionName,
    target: BillingTargetRef,
    values: BillingFormValues,
    body: Record<string, unknown>,
    locale: Locale,
): string {
    const t = uiStrings.billingAdmin;
    const kind = getBillingAction(action).target;
    const targetKind = kind === "subscription" ? t.targetSubscription : kind === "invoice" ? t.targetInvoice : t.targetTenant;
    let text = interpolate(t.confirmSummary[locale], {
        action: t[`action.${action}`][locale],
        target: `${targetKind[locale]} ${target.id}`,
        status: target.status,
        reason: values.reason.trim(),
    });
    if (action === "comp-subscription") {
        text += interpolate(t.confirmComp[locale], { date: new Date(String(body.periodEnd)).toLocaleString(locale) });
    }
    if (action === "mark-invoice-paid") {
        text += interpolate(t.confirmPaid[locale], {
            amount: String(body.amount),
            currency: String(body.currency),
            reference: String(body.externalReference),
        });
    }
    if (action === "cancel-subscription") text += t.confirmCancel[locale];
    if (action === "refund-invoice" && body.endSubscription) text += t.confirmRefundEnds[locale];
    return text + t.confirmAudited[locale];
}

export function BillingAdminDashboard() {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    const [tenantId, setTenantId] = useState<string | null>(null);
    const [action, setAction] = useState<BillingActionName>("comp-subscription");
    const [subscription, setSubscription] = useState<SubscriptionRow | null>(null);
    const [invoice, setInvoice] = useState<InvoiceRow | null>(null);
    const [tenantStatus, setTenantStatus] = useState("paused");
    const [values, setValues] = useState<BillingFormValues>(EMPTY_BILLING_FORM);
    const [errors, setErrors] = useState<BillingFormErrors>({});
    const [pending, setPending] = useState<{ body: Record<string, unknown>; message: string } | null>(null);
    const billing = useBillingAdmin(tenantId);
    // The shared list can briefly hold the previous (unfiltered) fetch: keep only the tenant's rows.
    const tenantSubscriptions = billing.subscriptions?.filter((s) => s.parent_id === tenantId) ?? null;

    const target = useMemo<BillingTargetRef | null>(() => {
        const kind = getBillingAction(action).target;
        if (kind === "subscription") return subscription && { id: subscription._id, status: subscription.status };
        if (kind === "invoice") {
            return invoice && { id: invoice._id, status: invoice.status, amountDue: invoice.amountDue, currency: invoice.currency };
        }
        return tenantId ? { id: tenantId, status: tenantStatus } : null;
    }, [action, subscription, invoice, tenantId, tenantStatus]);

    const patchValues = (patch: Partial<BillingFormValues>) => setValues((v) => ({ ...v, ...patch }));
    const resetForm = () => {
        setValues(EMPTY_BILLING_FORM);
        setErrors({});
    };

    const selectTenant = (id: string) => {
        setTenantId(id);
        setSubscription(null);
        setInvoice(null);
        resetForm();
    };
    const clearTenant = () => {
        setTenantId(null);
        setSubscription(null);
        setInvoice(null);
        resetForm();
    };
    const changeAction = (next: BillingActionName) => {
        setAction(next);
        resetForm();
    };

    const review = () => {
        const result = buildActionRequest(action, target, values);
        if (!result.ok) return setErrors(result.errors);
        setErrors({});
        if (!target) return;
        setPending({ body: result.body, message: describeRequest(action, target, values, result.body, locale) });
    };

    const confirm = async () => {
        if (!pending) return;
        const { body } = pending;
        setPending(null);
        const applied = await billing.runAction(action, body);
        if (applied) resetForm();
    };

    return (
        <div className="mx-auto max-w-6xl space-y-8 p-4 sm:p-6">
            <header className="space-y-1">
                <h1 className="text-2xl font-semibold">{t.title[locale]}</h1>
                <p className="text-sm text-muted-foreground">{t.subtitle[locale]}</p>
            </header>

            <TenantPicker
                tenantId={tenantId}
                recentSubscriptions={tenantId ? null : billing.subscriptions}
                onSelectTenant={selectTenant}
                onClear={clearTenant}
            />

            {tenantId && (
                <>
                    <SubscriptionList
                        rows={tenantSubscriptions}
                        selectedId={subscription?._id ?? null}
                        onSelect={setSubscription}
                    />
                    <InvoiceList rows={billing.invoices} selectedId={invoice?._id ?? null} onSelect={setInvoice} />
                    <section aria-label={t.actionsTitle[locale]} className="space-y-3">
                        <h3 className="text-lg font-medium">{t.actionsTitle[locale]}</h3>
                        <BillingActionForm
                            action={action}
                            target={target}
                            values={values}
                            errors={errors}
                            tenantStatus={tenantStatus}
                            submitting={billing.running}
                            onActionChange={changeAction}
                            onChange={patchValues}
                            onTenantStatusChange={setTenantStatus}
                            onSubmit={review}
                        />
                    </section>
                </>
            )}

            <AuditLogList
                hasTenant={!!tenantId}
                rows={billing.auditRows}
                hasMore={billing.auditHasMore}
                loading={billing.auditLoading}
                error={billing.auditError}
                onRefresh={billing.refreshAudit}
            />

            <QueueConfirmDialog
                open={pending !== null}
                title={t.confirmTitle[locale]}
                message={pending?.message ?? ""}
                onConfirm={confirm}
                onCancel={() => setPending(null)}
            />
        </div>
    );
}
