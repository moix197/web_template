"use client";

// Billing operator dashboard (system owner only). Composes the tenant search
// picker, the tenant's platform billing (status, subscriptions, invoices),
// the action form with its confirm step and the audit trail. Targets and their
// expected statuses come from the loaded overview (`buildTargetRef`);
// validation lives in `@/lib/billingActionForms`, I/O in `useBillingAdmin`.
// The routes under /api/admin/billing are the enforcement.
import { useState } from "react";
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
import { INVOICE_PAGE_SIZE, buildTargetRef, type BillingSelection, type TenantRow } from "@/lib/billingAdminData";
import { AuditLogList } from "./AuditLogList";
import { BillingActionForm } from "./BillingActionForm";
import { InvoiceList, SubscriptionList } from "./BillingStateLists";
import { TenantPicker } from "./TenantPicker";

type Locale = "en" | "es";

const NO_SELECTION: BillingSelection = { subscriptionId: null, invoiceId: null };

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

function TenantStatusLine({ status }: { status: string }) {
    const { locale } = useLocale();
    return (
        <p className="text-sm">
            <span className="text-muted-foreground">{uiStrings.billingAdmin.tenantStatusCurrent[locale]}: </span>
            <span className="font-medium">{status}</span>
        </p>
    );
}

export function BillingAdminDashboard() {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    const [tenant, setTenant] = useState<TenantRow | null>(null);
    const [action, setAction] = useState<BillingActionName>("comp-subscription");
    const [selection, setSelection] = useState<BillingSelection>(NO_SELECTION);
    const [values, setValues] = useState<BillingFormValues>(EMPTY_BILLING_FORM);
    const [errors, setErrors] = useState<BillingFormErrors>({});
    const [pending, setPending] = useState<{ body: Record<string, unknown>; message: string } | null>(null);
    const billing = useBillingAdmin(tenant?._id ?? null);
    const overview = billing.overview;
    const target = buildTargetRef(getBillingAction(action).target, overview, selection);

    const patchValues = (patch: Partial<BillingFormValues>) => setValues((v) => ({ ...v, ...patch }));
    const resetForm = () => {
        setValues(EMPTY_BILLING_FORM);
        setErrors({});
    };
    const selectTenant = (next: TenantRow | null) => {
        setTenant(next);
        setSelection(NO_SELECTION);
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

            <TenantPicker tenant={tenant} onSelectTenant={selectTenant} onClear={() => selectTenant(null)} />

            {tenant && billing.overviewError && <p className="text-sm text-red-600">{t.overviewError[locale]}</p>}

            {tenant && !billing.overviewError && (
                <>
                    {overview && <TenantStatusLine status={overview.tenant.status} />}
                    <SubscriptionList
                        rows={overview?.subscriptions ?? null}
                        selectedId={selection.subscriptionId}
                        onSelect={(row) => setSelection((s) => ({ ...s, subscriptionId: row._id }))}
                    />
                    <InvoiceList
                        rows={overview?.invoices.value ?? null}
                        selectedId={selection.invoiceId}
                        offset={billing.invoiceOffset}
                        pageSize={INVOICE_PAGE_SIZE}
                        hasMore={overview?.invoices.hasMore ?? false}
                        onSelect={(row) => setSelection((s) => ({ ...s, invoiceId: row._id }))}
                        onPage={billing.setInvoiceOffset}
                    />
                    <section aria-label={t.actionsTitle[locale]} className="space-y-3">
                        <h3 className="text-lg font-medium">{t.actionsTitle[locale]}</h3>
                        <BillingActionForm
                            action={action}
                            target={target}
                            values={values}
                            errors={errors}
                            submitting={billing.running}
                            onActionChange={changeAction}
                            onChange={patchValues}
                            onSubmit={review}
                        />
                    </section>
                </>
            )}

            <AuditLogList
                hasTenant={!!tenant}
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
