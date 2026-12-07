"use client";

// Form for one operator billing action. Shows only the fields that action
// needs, with the client-side validation errors computed by the parent.
// Callbacks only: the parent owns values, validation and submission.
import { SolidButton } from "@moix197/base-ui";
import { Input } from "@moix197/base-ui/src/components/ui/input";
import { Label } from "@moix197/base-ui/src/components/ui/label";
import { Textarea } from "@moix197/base-ui/src/components/ui/textarea";
import { uiStrings, useLocale } from "@moix197/i18n";
import {
    BILLING_ACTIONS,
    CANCELLABLE_SUBSCRIPTION_STATUSES,
    REACTIVATABLE_TENANT_STATUSES,
    REASON_MAX_LENGTH,
    type BillingActionName,
    type BillingErrorKey,
    type BillingFormErrors,
    type BillingFormValues,
    type BillingTargetRef,
} from "@/lib/billingActionForms";

interface BillingActionFormProps {
    action: BillingActionName;
    target: BillingTargetRef | null;
    values: BillingFormValues;
    errors: BillingFormErrors;
    tenantStatus: string;
    submitting: boolean;
    onActionChange: (action: BillingActionName) => void;
    onChange: (patch: Partial<BillingFormValues>) => void;
    onTenantStatusChange: (status: string) => void;
    onSubmit: () => void;
}

function FieldError({ id, error }: { id: string; error?: BillingErrorKey }) {
    const { locale } = useLocale();
    if (!error) return null;
    return (
        <p id={id} role="alert" className="text-sm text-red-600">
            {uiStrings.billingAdmin[`error.${error}`][locale]}
        </p>
    );
}

const SELECT_CLASS = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

export function BillingActionForm(props: BillingActionFormProps) {
    const { action, target, values, errors, tenantStatus, submitting } = props;
    const { onActionChange, onChange, onTenantStatusChange, onSubmit } = props;
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;

    return (
        <form
            className="space-y-4"
            onSubmit={(e) => {
                e.preventDefault();
                onSubmit();
            }}
        >
            <div className="space-y-1">
                <Label htmlFor="billing-action">{t.actionLabel[locale]}</Label>
                <select
                    id="billing-action"
                    className={SELECT_CLASS}
                    value={action}
                    onChange={(e) => onActionChange(e.target.value as BillingActionName)}
                >
                    {BILLING_ACTIONS.map((def) => (
                        <option key={def.name} value={def.name}>
                            {t[`action.${def.name}`][locale]}
                        </option>
                    ))}
                </select>
                <p className="text-sm text-muted-foreground">{t[`help.${action}`][locale]}</p>
            </div>

            {action === "reactivate-tenant" ? (
                <div className="space-y-1">
                    <Label htmlFor="billing-tenant-status">{t.tenantStatusLabel[locale]}</Label>
                    <select
                        id="billing-tenant-status"
                        className={SELECT_CLASS}
                        value={tenantStatus}
                        onChange={(e) => onTenantStatusChange(e.target.value)}
                    >
                        {REACTIVATABLE_TENANT_STATUSES.map((s) => (
                            <option key={s} value={s}>
                                {s}
                            </option>
                        ))}
                    </select>
                </div>
            ) : (
                <div className="text-sm">
                    <span className="text-muted-foreground">{t.targetLabel[locale]}: </span>
                    {target ? (
                        <>
                            <code>{target.id}</code> ({t.expectedStatus[locale]}: {target.status})
                        </>
                    ) : (
                        t.noTargetSelected[locale]
                    )}
                </div>
            )}
            <FieldError id="billing-target-error" error={errors.target} />

            {action === "comp-subscription" && (
                <div className="space-y-1">
                    <Label htmlFor="billing-period-end">{t.periodEndLabel[locale]}</Label>
                    <Input
                        id="billing-period-end"
                        type="datetime-local"
                        value={values.periodEnd}
                        aria-invalid={!!errors.periodEnd}
                        onChange={(e) => onChange({ periodEnd: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">{t.periodEndHint[locale]}</p>
                    <FieldError id="billing-period-end-error" error={errors.periodEnd} />
                </div>
            )}

            {action === "mark-invoice-paid" && (
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                        <Label htmlFor="billing-amount">{t.amountLabel[locale]}</Label>
                        <Input
                            id="billing-amount"
                            inputMode="decimal"
                            value={values.amount}
                            aria-invalid={!!errors.amount}
                            onChange={(e) => onChange({ amount: e.target.value })}
                        />
                        <FieldError id="billing-amount-error" error={errors.amount} />
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="billing-currency">{t.currencyLabel[locale]}</Label>
                        <Input
                            id="billing-currency"
                            maxLength={3}
                            value={values.currency}
                            aria-invalid={!!errors.currency}
                            onChange={(e) => onChange({ currency: e.target.value.toUpperCase() })}
                        />
                        <FieldError id="billing-currency-error" error={errors.currency} />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                        <Label htmlFor="billing-reference">{t.externalReferenceLabel[locale]}</Label>
                        <Input
                            id="billing-reference"
                            value={values.externalReference}
                            aria-invalid={!!errors.externalReference}
                            onChange={(e) => onChange({ externalReference: e.target.value })}
                        />
                        <FieldError id="billing-reference-error" error={errors.externalReference} />
                    </div>
                </div>
            )}

            {action === "refund-invoice" && (
                <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm">
                        <input
                            type="checkbox"
                            checked={values.endSubscription}
                            onChange={(e) => onChange({ endSubscription: e.target.checked })}
                        />
                        {t.endSubscriptionLabel[locale]}
                    </label>
                    {values.endSubscription && (
                        <div className="space-y-1">
                            <Label htmlFor="billing-sub-status">{t.expectedSubscriptionStatusLabel[locale]}</Label>
                            <select
                                id="billing-sub-status"
                                className={SELECT_CLASS}
                                value={values.expectedSubscriptionStatus}
                                onChange={(e) => onChange({ expectedSubscriptionStatus: e.target.value })}
                            >
                                <option value="" />
                                {CANCELLABLE_SUBSCRIPTION_STATUSES.map((s) => (
                                    <option key={s} value={s}>
                                        {s}
                                    </option>
                                ))}
                            </select>
                            <FieldError id="billing-sub-status-error" error={errors.expectedSubscriptionStatus} />
                        </div>
                    )}
                </div>
            )}

            <div className="space-y-1">
                <Label htmlFor="billing-reason">{t.reasonLabel[locale]}</Label>
                <Textarea
                    id="billing-reason"
                    value={values.reason}
                    aria-invalid={!!errors.reason}
                    onChange={(e) => onChange({ reason: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                    {values.reason.trim().length} / {REASON_MAX_LENGTH}
                </p>
                <FieldError id="billing-reason-error" error={errors.reason} />
            </div>

            <SolidButton type="submit" isLoading={submitting} disabled={submitting}>
                {t.reviewAction[locale]}
            </SolidButton>
        </form>
    );
}
