/**
 * Lapse of a platform subscription that has no payment: the tenant gets the
 * same billing freeze an expired trial gets (`updateTenantStatusFromPlan`
 * with no plan → `paused`, read-only) and the bill-to contact gets an email in
 * the same format as the trial-expired one, through the same injected
 * `sendEmails`. Used by the scheduled-downgrade activation (a paid plan that
 * needs checkout) and the unpaid-active sweep.
 *
 * @package @moix197/payments
 */
import { escapeHtml } from "@moix197/helpers";
import { getMailConfig } from "@moix197/mailer/config";
import { resolveTenantLanguage } from "@moix197/i18n/server";
import { translateString } from "@moix197/i18n";
import { updateTenantStatusFromPlan, type UpdateTenantStatusDeps } from "./tenantStatus";
import type { GetDataFromDb, ModelRegistry, SecureBroadcast, SubscriptionDoc, TenantDoc, UpdateItemFromDb } from "../documents";
import type { SendLifecycleEmails } from "./subscriptionLifecycle";

/** Why the subscription needs a payment. */
export type PaymentRequiredReason = "scheduled_downgrade" | "unpaid_renewal";

interface PaymentRequiredContentParams {
    tenantName: string;
    tenantSlug: string;
    tenantId: string;
    recipientName: string;
    planName: string;
    reason: PaymentRequiredReason;
    tenant: { language?: string | null } | null | undefined;
}

const COPY = {
    scheduled_downgrade: {
        subject: { en: "Complete payment to start your new plan", es: "Completa el pago para iniciar tu nuevo plan" },
        lead: {
            en: (plan: string, tenant: string) => `Your plan change to <strong>${plan}</strong> for <strong>${tenant}</strong> is due, but the new plan has not been paid yet.`,
            es: (plan: string, tenant: string) => `El cambio a tu plan <strong>${plan}</strong> para <strong>${tenant}</strong> ya corresponde, pero el nuevo plan aún no está pagado.`,
        },
    },
    unpaid_renewal: {
        subject: { en: "We could not confirm your subscription payment", es: "No pudimos confirmar el pago de tu suscripción" },
        lead: {
            en: (plan: string, tenant: string) => `We have not received the payment for your <strong>${plan}</strong> plan for <strong>${tenant}</strong>.`,
            es: (plan: string, tenant: string) => `No recibimos el pago de tu plan <strong>${plan}</strong> para <strong>${tenant}</strong>.`,
        },
    },
} as const;

/** The user-controlled names of the email, HTML-escaped. */
type EscapedNames = Record<"tenantName" | "tenantSlug" | "tenantId" | "recipientName" | "planName", string>;

function paymentRequiredBody(lang: "en" | "es", p: PaymentRequiredContentParams, h: EscapedNames): string {
    const t = lang === "en"
        ? { hi: "Hi", banner: "Your workspace is now in read-only mode", detail: "You can <strong>view existing data</strong> but cannot create, edit, or delete anything until the plan is paid.", cta: "Complete Payment" }
        : { hi: "Hola", banner: "Tu espacio de trabajo está ahora en modo de solo lectura", detail: "Puedes <strong>ver los datos existentes</strong> pero no puedes crear, editar ni eliminar nada hasta que el plan esté pagado.", cta: "Completar el Pago" };
    return `
        <div style="font-family: sans-serif; padding: 20px;">
            <h2>${translateString(COPY[p.reason].subject, lang)}</h2>
            <p>${t.hi} ${h.recipientName},</p>
            <p>${COPY[p.reason].lead[lang](h.planName, h.tenantName)}</p>
            <div style="background: #fef3c7; border-left: 4px solid #f59e0b; padding: 16px; margin: 20px 0; border-radius: 4px;">
                <p style="margin: 0; color: #92400e; font-weight: 600;">⚠️ ${t.banner}</p>
                <p style="margin: 8px 0 0 0; color: #92400e; font-size: 14px;">${t.detail}</p>
            </div>
            <a href="${process.env.NEXT_PUBLIC_APP_URL}/dashboard/${h.tenantSlug}/tenants/${h.tenantId}"
               style="background:${getMailConfig().accentColor};color:white;padding:12px 24px;text-decoration:none;border-radius:8px;display:inline-block;margin-top:16px;">
                ${t.cta}
            </a>
        </div>
    `;
}

/** Pure content builder (subject + HTML body) — exported for unit testing. */
export function buildPaymentRequiredContent(p: PaymentRequiredContentParams): { subject: string; body: string } {
    const locale = resolveTenantLanguage(p.tenant);
    // Tenant, plan and bill-to names are user-controlled: escape for the HTML body only.
    const h = {
        tenantName: escapeHtml(p.tenantName),
        tenantSlug: escapeHtml(p.tenantSlug),
        tenantId: escapeHtml(p.tenantId),
        recipientName: escapeHtml(p.recipientName),
        planName: escapeHtml(p.planName),
    };
    return {
        subject: translateString(COPY[p.reason].subject, locale),
        body: translateString({ en: paymentRequiredBody("en", p, h), es: paymentRequiredBody("es", p, h) }, locale),
    };
}

/**
 * A new checkout for the tenant supersedes a scheduled plan that is still
 * awaiting checkout (`meta.awaitingCheckout`, no checkout session): mark it
 * `expired` so it doesn't linger as a second pending subscription. Only rows
 * carrying the marker are touched (compare-and-set on the pending status), so
 * an in-flight checkout row is never expired.
 */
export async function expireAwaitingCheckoutSubscriptions(
    params: { systemTenantId: string; parentId: string; models: ModelRegistry },
    deps: { getDataFromDb: GetDataFromDb; updateItemFromDb: UpdateItemFromDb }
): Promise<number> {
    const rows = await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: {
            tenantId: params.systemTenantId,
            parent_id: params.parentId,
            status: "payment_session_pending",
            "meta.awaitingCheckout.reason": "scheduled_downgrade",
        },
        models: params.models,
    });
    let expired = 0;
    for (const row of rows ?? []) {
        const write = await deps.updateItemFromDb({
            category: "subscriptions",
            id: row._id.toString(),
            data: { status: "expired" },
            models: params.models,
            filterValues: { tenantId: params.systemTenantId, status: "payment_session_pending" },
        });
        if ((write as { matchedCount?: unknown } | null)?.matchedCount !== 0) expired++;
    }
    return expired;
}

export interface PaymentRequiredLapseDeps {
    getDataFromDb: GetDataFromDb;
    updateItemFromDb: UpdateItemFromDb;
    secureBroadcast: SecureBroadcast;
    sendEmails: SendLifecycleEmails;
    models: ModelRegistry;
    /** Billing off for the tenant's industry: no freeze and no email (`UpdateTenantStatusDeps`). */
    isBillingEnabledForIndustry?: UpdateTenantStatusDeps["isBillingEnabledForIndustry"];
}

/**
 * Freezes the subscription's tenant (`paused`, like an expired trial) and
 * emails the bill-to contact. The email is best-effort: a failure is logged
 * and never undoes the freeze. False (nothing frozen, no email) when the
 * tenant's industry has billing off.
 */
export async function lapseTenantForNonPayment(
    subscription: Pick<SubscriptionDoc, "_id" | "parent_id" | "planName" | "billToDisplay">,
    reason: PaymentRequiredReason,
    deps: PaymentRequiredLapseDeps
): Promise<boolean> {
    const result = await updateTenantStatusFromPlan({ planId: null, tenantId: subscription.parent_id.toString(), models: deps.models }, deps);
    if (result.billingOff) return false;
    await sendPaymentRequiredEmail(subscription, reason, deps);
    return true;
}

/**
 * The payment-required (workspace read-only) email to the subscription's
 * bill-to contact. Best-effort: a failure is logged, never thrown.
 */
export async function sendPaymentRequiredEmail(
    subscription: Pick<SubscriptionDoc, "_id" | "parent_id" | "planName" | "billToDisplay">,
    reason: PaymentRequiredReason,
    deps: Pick<PaymentRequiredLapseDeps, "getDataFromDb" | "sendEmails" | "models">
): Promise<void> {
    const tenantId = subscription.parent_id.toString();
    try {
        const email = subscription.billToDisplay?.email;
        if (!email) throw new Error("subscription has no bill-to email");
        const tenants = await deps.getDataFromDb<TenantDoc>({
            category: "tenants",
            data: { _id: tenantId },
            models: deps.models,
        });
        const tenant = tenants?.[0];
        const content = buildPaymentRequiredContent({
            tenantName: tenant?.name ?? "",
            tenantSlug: tenant?.slug ?? "",
            tenantId,
            recipientName: subscription.billToDisplay?.name ?? "",
            planName: subscription.planName ?? "",
            reason,
            tenant,
        });
        await deps.sendEmails({ recipients: [email], subject: content.subject, body: content.body, template: "custom", strategy: "sequential", models: deps.models });
    } catch (error) {
        console.error(`[paymentRequiredLapse] Failed to send the payment-required email for subscription ${subscription._id}:`, error);
    }
}
