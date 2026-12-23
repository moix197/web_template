// Pure definitions + client-side validation for the operator billing actions
// (POST /api/admin/billing/actions/<action>). The validators mirror the server
// (packages/payments/src/helpers/billingAdminActions.ts + billingAdminCore.ts)
// so an operator sees problems before the request; the server stays the real
// enforcement. Errors are returned as keys, resolved to text via
// `uiStrings.billingAdmin.errors`.
import { SubscriptionStatusValues } from "@moix197/helpers";
import { evaluatePaymentSufficiency } from "@moix197/payments/src/helpers/invoiceStatus";

export const BILLING_ACTION_NAMES = [
    "comp-subscription",
    "cancel-subscription",
    "mark-invoice-paid",
    "void-invoice",
    "refund-invoice",
    "reactivate-tenant",
] as const;
export type BillingActionName = (typeof BILLING_ACTION_NAMES)[number];

/** Same limits as the server (AUDIT_REASON_MAX_LENGTH, EXTERNAL_REFERENCE_MAX_LENGTH). */
export const REASON_MAX_LENGTH = 1000;
export const EXTERNAL_REFERENCE_MAX_LENGTH = 200;

const OBJECT_ID = /^[a-f0-9]{24}$/i;

export const ENDED_SUBSCRIPTION_STATUSES: readonly string[] = ["cancelled", "expired"];
export const CANCELLABLE_SUBSCRIPTION_STATUSES: readonly string[] = SubscriptionStatusValues.filter(
    (s) => !ENDED_SUBSCRIPTION_STATUSES.includes(s),
);
/** Invoice statuses each action may start from (invoice status state machine). */
export const MARK_PAID_INVOICE_STATUSES: readonly string[] = ["unpaid", "pending", "failed", "void"];
export const VOID_INVOICE_STATUSES: readonly string[] = ["unpaid", "pending", "failed"];
export const REFUND_INVOICE_STATUSES: readonly string[] = ["paid"];
export const REACTIVATABLE_TENANT_STATUSES: readonly string[] = ["paused", "inactive"];

export type BillingActionTarget = "subscription" | "invoice" | "tenant";

export interface BillingActionDef {
    name: BillingActionName;
    target: BillingActionTarget;
    /** Money-affecting or destructive: needs the confirm step with a full summary. */
    destructive: boolean;
}

const COMP_SUBSCRIPTION_ACTION: BillingActionDef = {
    name: "comp-subscription",
    target: "subscription",
    destructive: true,
};

export const BILLING_ACTIONS: readonly BillingActionDef[] = [
    COMP_SUBSCRIPTION_ACTION,
    { name: "cancel-subscription", target: "subscription", destructive: true },
    { name: "mark-invoice-paid", target: "invoice", destructive: true },
    { name: "void-invoice", target: "invoice", destructive: true },
    { name: "refund-invoice", target: "invoice", destructive: true },
    { name: "reactivate-tenant", target: "tenant", destructive: false },
];

export function getBillingAction(name: BillingActionName): BillingActionDef {
    return BILLING_ACTIONS.find((a) => a.name === name) ?? COMP_SUBSCRIPTION_ACTION;
}

export interface BillingTargetRef {
    id: string;
    status: string;
    /** Invoice amount due, for the mark-paid sufficiency check. */
    amountDue?: number;
    /** Invoice currency, for the mark-paid sufficiency check. */
    currency?: string;
    /** Loaded subscription the invoice is linked to (refund + end subscription). */
    linkedSubscription?: { id: string; status: string; planName?: string | null } | null;
}

export interface BillingFormValues {
    reason: string;
    /** `datetime-local` or ISO string (comp). */
    periodEnd: string;
    amount: string;
    currency: string;
    externalReference: string;
    endSubscription: boolean;
}

export const EMPTY_BILLING_FORM: BillingFormValues = {
    reason: "",
    periodEnd: "",
    amount: "",
    currency: "",
    externalReference: "",
    endSubscription: false,
};

export type BillingErrorKey =
    | "targetRequired"
    | "targetStatusNotAllowed"
    | "reasonRequired"
    | "reasonTooLong"
    | "periodEndInvalid"
    | "amountInvalid"
    | "currencyInvalid"
    | "currencyMismatch"
    | "amountShort"
    | "externalReferenceRequired"
    | "externalReferenceTooLong"
    | "linkedSubscriptionMissing"
    | "linkedSubscriptionEnded";

export type BillingFormErrors = Partial<Record<keyof BillingFormValues | "target", BillingErrorKey>>;

export type BuildRequestResult =
    | { ok: true; body: Record<string, unknown> }
    | { ok: false; errors: BillingFormErrors };

/** Statuses the action may start from for its target kind. */
export function allowedTargetStatuses(action: BillingActionName): readonly string[] {
    switch (action) {
        case "comp-subscription":
            return SubscriptionStatusValues;
        case "cancel-subscription":
            return CANCELLABLE_SUBSCRIPTION_STATUSES;
        case "mark-invoice-paid":
            return MARK_PAID_INVOICE_STATUSES;
        case "void-invoice":
            return VOID_INVOICE_STATUSES;
        case "refund-invoice":
            return REFUND_INVOICE_STATUSES;
        case "reactivate-tenant":
            return REACTIVATABLE_TENANT_STATUSES;
    }
}

export function isObjectIdString(value: unknown): value is string {
    return typeof value === "string" && OBJECT_ID.test(value);
}

function validateReason(reason: string): BillingErrorKey | null {
    const text = reason.trim();
    if (!text) return "reasonRequired";
    return text.length > REASON_MAX_LENGTH ? "reasonTooLong" : null;
}

function parseFutureDate(value: string, now: Date): Date | null {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) || date <= now ? null : date;
}

function validateTarget(action: BillingActionName, target: BillingTargetRef | null): BillingErrorKey | null {
    if (!target || !isObjectIdString(target.id)) return "targetRequired";
    return allowedTargetStatuses(action).includes(target.status) ? null : "targetStatusNotAllowed";
}

function validateManualPayment(values: BillingFormValues, target: BillingTargetRef | null): BillingFormErrors {
    const errors: BillingFormErrors = {};
    const amount = Number(values.amount);
    const currency = values.currency.trim().toUpperCase();
    if (!values.amount.trim() || !Number.isFinite(amount) || amount <= 0) errors.amount = "amountInvalid";
    if (!/^[A-Z]{3}$/.test(currency)) errors.currency = "currencyInvalid";
    const reference = values.externalReference.trim();
    if (!reference) errors.externalReference = "externalReferenceRequired";
    else if (reference.length > EXTERNAL_REFERENCE_MAX_LENGTH) errors.externalReference = "externalReferenceTooLong";
    if (!errors.amount && !errors.currency && target?.amountDue !== undefined) {
        const check = evaluatePaymentSufficiency({
            paidAmount: amount,
            paidCurrency: currency,
            amountDue: target.amountDue,
            dueCurrency: target.currency,
        });
        if (check.reason === "currency_mismatch") errors.currency = "currencyMismatch";
        else if (!check.sufficient) errors.amount = "amountShort";
    }
    return errors;
}

/** The linked subscription's loaded status is the compare-and-set expectation. */
function validateRefund(values: BillingFormValues, target: BillingTargetRef | null): BillingFormErrors {
    if (!values.endSubscription) return {};
    const linked = target?.linkedSubscription;
    if (!linked || !isObjectIdString(linked.id)) return { endSubscription: "linkedSubscriptionMissing" };
    return CANCELLABLE_SUBSCRIPTION_STATUSES.includes(linked.status) ? {} : { endSubscription: "linkedSubscriptionEnded" };
}

function actionErrors(
    action: BillingActionName,
    target: BillingTargetRef | null,
    values: BillingFormValues,
    now: Date,
): BillingFormErrors {
    const errors: BillingFormErrors = {};
    const targetError = validateTarget(action, target);
    if (targetError) errors.target = targetError;
    const reasonError = validateReason(values.reason);
    if (reasonError) errors.reason = reasonError;
    if (action === "comp-subscription" && !parseFutureDate(values.periodEnd, now)) {
        errors.periodEnd = "periodEndInvalid";
    }
    if (action === "mark-invoice-paid") Object.assign(errors, validateManualPayment(values, target));
    if (action === "refund-invoice") Object.assign(errors, validateRefund(values, target));
    return errors;
}

function requestBody(
    action: BillingActionName,
    target: BillingTargetRef,
    values: BillingFormValues,
    now: Date,
): Record<string, unknown> {
    const base = { expectedStatus: target.status, reason: values.reason.trim() };
    switch (action) {
        case "comp-subscription": {
            const periodEndDate = parseFutureDate(values.periodEnd, now);
            if (!periodEndDate) {
                throw new TypeError("comp-subscription requires a future periodEnd");
            }
            const periodEnd = periodEndDate.toISOString();
            return { subscriptionId: target.id, periodEnd, ...base };
        }
        case "cancel-subscription":
            return { subscriptionId: target.id, ...base };
        case "mark-invoice-paid":
            return {
                invoiceId: target.id,
                amount: Number(values.amount),
                currency: values.currency.trim().toUpperCase(),
                externalReference: values.externalReference.trim(),
                ...base,
            };
        case "void-invoice":
            return { invoiceId: target.id, ...base };
        case "refund-invoice":
            return {
                invoiceId: target.id,
                ...(values.endSubscription && target.linkedSubscription
                    ? { endSubscription: true, expectedSubscriptionStatus: target.linkedSubscription.status }
                    : {}),
                ...base,
            };
        case "reactivate-tenant":
            return { tenantId: target.id, ...base };
    }
}

/** Validates the form and builds the exact JSON body the route expects. */
export function buildActionRequest(
    action: BillingActionName,
    target: BillingTargetRef | null,
    values: BillingFormValues,
    now: Date = new Date(),
): BuildRequestResult {
    const errors = actionErrors(action, target, values, now);
    if (Object.keys(errors).length > 0 || !target) return { ok: false, errors };
    return { ok: true, body: requestBody(action, target, values, now) };
}

export const BILLING_ACTION_URL_BASE = "/api/admin/billing/actions";
export const BILLING_AUDIT_LOG_URL = "/api/admin/billing/audit-log";

/** Subset of the server response used by the UI. */
export interface BillingActionResponse {
    err?: boolean;
    message?: string;
    result?: { applied: boolean; status: string; auditLogIds: string[] };
}
