// Subscription billing plan helpers for all payment providers.
// DRY helper that can be reused for PayPal, MercadoPago, Stripe, etc.
//
// Callers of getOrCreateBillingPlan:
//   - packages/payments/src/helpers.ts (re-export)
// The generic subscription route now drives provider.createSubscriptionPlan
// directly via the registry; getOrCreateBillingPlan remains as a DRY wrapper.

import type { BillablePlan, PaymentProvider } from "../interface";
import type { InitializeProviderParams } from "./provider";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { paypalPlanDescriptions } from "./paypalPlanDescriptions";
import { neverHadProviderSubscription, resolveProviderSubscription } from "./providerSubscriptionRef";
import {
    isRecord,
    readStringField,
    type GetDataFromDb,
    type MerchantAccountDoc,
    type ModelRegistry,
    type SubscriptionDoc,
    type UpdateItemFromDb,
} from "../documents";

/** Pre-`PaymentProvider` billing-plan API, used by the legacy fallback path. */
interface LegacyBillingPlanProvider {
    getOrCreateProduct(params: { name: string; description: string }): Promise<string>;
    createBillingPlan(params: {
        productId: string | undefined;
        name: string;
        description: string;
        amount: number;
        currency: string;
        interval: string;
    }): Promise<string>;
}

type BillingPlanProvider = Pick<PaymentProvider, "createSubscriptionPlan"> | LegacyBillingPlanProvider;

function implementsCreateSubscriptionPlan(
    provider: BillingPlanProvider
): provider is Pick<PaymentProvider, "createSubscriptionPlan"> {
    // Same check as `typeof provider?.createSubscriptionPlan === "function"`.
    return isRecord(provider) && typeof provider.createSubscriptionPlan === "function";
}

/** The provider methods subscription cancellation uses. */
export type SubscriptionCancelProvider = Pick<PaymentProvider, "cancelSubscription" | "getSubscriptionDetails">;

/** Provider factory injected by callers (`initializePaymentProvider`); only cancellation is used. */
export type InitializePaymentProvider = (params: InitializeProviderParams) => SubscriptionCancelProvider;

interface GetOrCreateBillingPlanParams {
    provider: "paypal" | "mercadopago";
    plan: BillablePlan; // Plan from database
    providerInstance: BillingPlanProvider; // PaymentProvider instance resolved from the registry
    tenantId: string;
    models: ModelRegistry;
}

/**
 * Get or create billing plan for a provider.
 * Caches billing plan ID in Plan.meta[`${provider}_billing_plan_id`].
 *
 * Delegates to provider.createSubscriptionPlan when the provider supports the
 * PaymentProvider interface; falls back to the legacy providerInstance API for
 * providers that do not yet implement it.
 *
 * Why this matters:
 * - Each Plan should have ONE billing plan per provider
 * - Avoids creating duplicate billing plans in provider
 * - Works across PayPal, MercadoPago, Stripe, etc.
 */
export async function getOrCreateBillingPlan(
    params: GetOrCreateBillingPlanParams,
    deps: {
        getDataFromDb: GetDataFromDb;
        updateItemFromDb: UpdateItemFromDb;
    }
): Promise<{ billingPlanId: string | undefined; productId?: string }> {
    const { provider, plan, providerInstance, tenantId, models } = params;
    const { getDataFromDb, updateItemFromDb } = deps;

    // Delegate to the provider interface method if it is available.
    // PayPalProvider implements this as of Phase 2.
    if (implementsCreateSubscriptionPlan(providerInstance)) {
        return providerInstance.createSubscriptionPlan(plan, {
            getDataFromDb,
            updateItemFromDb,
            models,
        });
    }

    // -------------------------------------------------------------------------
    // Legacy fallback path — for providers that do NOT yet implement
    // PaymentProvider.createSubscriptionPlan (e.g. future MercadoPago).
    // -------------------------------------------------------------------------

    // Check if billing plan already exists for this provider
    const billingPlanIdKey = `${provider}_billing_plan_id`;
    const productIdKey = `${provider}_product_id`;
    const existingBillingPlanId = readStringField(plan.meta, billingPlanIdKey);
    const existingProductId = readStringField(plan.meta, productIdKey);

    if (existingBillingPlanId) {
        console.log(
            `Using existing ${provider} billing plan:`,
            existingBillingPlanId
        );

        // For PayPal, ensure we have product ID (needed for proration)
        if (provider === "paypal" && !existingProductId) {
            console.log(
                `Billing plan exists but product ID missing. Creating product...`
            );
            // Don't return early - fall through to create product
        } else {
            // Both IDs exist or non-PayPal provider
            return {
                billingPlanId: existingBillingPlanId,
                productId: existingProductId,
            };
        }
    }

    // Create missing IDs
    if (!existingBillingPlanId) {
        console.log(`Creating new ${provider} billing plan for plan:`, plan.name);
    }

    // Map interval to provider-specific format
    const intervalMapping: Record<string, string> = { month: "MONTH", year: "YEAR" };
    const interval = intervalMapping[plan.interval ?? ""] || "MONTH";

    let billingPlanId: string = existingBillingPlanId || "";
    let productId: string | undefined;

    try {
        if (provider === "paypal") {
            // STEP 1: Get or create product (required for billing plan)
            productId = readStringField(plan.meta, productIdKey);

            if (!productId) {
                console.log(`Creating PayPal product for plan: ${plan.name}`);
                productId = await providerInstance.getOrCreateProduct({
                    name: `Product: ${plan.name}`,
                    description: paypalPlanDescriptions(plan).product,
                });

                const updatedMeta = {
                    ...plan.meta,
                    [productIdKey]: productId,
                };

                await updateItemFromDb({
                    category: "plans",
                    id: plan._id.toString(),
                    data: { meta: updatedMeta },
                    models: models,
                    filterValues: { tenantId: plan.tenantId },
                });

                console.log(`Saved ${provider} product ID to Plan.meta`);
            } else {
                console.log(
                    `Using existing ${provider} product:`,
                    productId
                );
            }

            // STEP 2: Create billing plan with product ID (only if doesn't exist)
            if (!existingBillingPlanId) {
                billingPlanId = await providerInstance.createBillingPlan({
                    productId: productId,
                    name: plan.name,
                    description: paypalPlanDescriptions(plan).billingPlan,
                    amount: plan.price,
                    currency: plan.currency || "USD",
                    interval: interval,
                });
            }
        } else if (provider === "mercadopago") {
            // This branch is DEAD CODE (Phase 6): MercadoPagoProvider implements
            // createSubscriptionPlan, so the `typeof providerInstance.createSubscriptionPlan
            // === "function"` check at the top of this function always takes the
            // delegate path and never reaches here. The legacy fallback is kept for
            // structural completeness but will never execute for MercadoPago.
            throw new Error("MercadoPago subscriptions not yet implemented");
        } else {
            throw new Error(`Unsupported provider: ${provider}`);
        }
    } catch (error) {
        console.error(`Failed to create ${provider} billing plan:`, error);
        throw error;
    }

    // Save billing plan ID to Plan.meta (only if newly created)
    if (!existingBillingPlanId) {
        const updatedMeta = {
            ...plan.meta,
            [billingPlanIdKey]: billingPlanId,
        };

        await updateItemFromDb({
            category: "plans",
            id: plan._id.toString(),
            data: { meta: updatedMeta },
            models: models,
            filterValues: { tenantId: plan.tenantId },
        });

        console.log(`Saved ${provider} billing plan ID to Plan.meta`);
    }

    return { billingPlanId, productId };
}

/**
 * Map plan interval to provider-specific interval format.
 */
export function mapIntervalToProvider(
    interval: string,
    provider: "paypal" | "mercadopago"
): string {
    const mapping: Record<string, Record<string, string>> = {
        paypal: { month: "MONTH", year: "YEAR" },
        mercadopago: { month: "monthly", year: "yearly" },
    };
    return mapping[provider]?.[interval] || interval.toUpperCase();
}

// ============================================================================
// cancelProviderSubscription (renamed from cancelPayPalSubscription)
// ============================================================================

/**
 * Outcome code of `cancelProviderSubscription`:
 * - `cancelled` / `already_ended`: success (the provider no longer bills it);
 * - `no_provider_subscription`: nothing to cancel, the row never had one (free,
 *   trial, or a scheduled plan that never went through checkout);
 * - `provider_id_missing`: failure: a paid row without a stored id, so the
 *   provider may still bill it and an operator has to check;
 * - `not_found_at_provider`: failure: the provider doesn't know an id the
 *   payer did authorize, so we asked with the wrong account;
 * - `not_found` / `merchant_account_not_found` / `provider_error`: failure.
 */
export type ProviderCancelCode =
    | "cancelled"
    | "already_ended"
    | "no_provider_subscription"
    | "provider_id_missing"
    | "not_found"
    | "not_found_at_provider"
    | "merchant_account_not_found"
    | "provider_error";

/**
 * Provider statuses (lower-cased) with nothing left to cancel: ended, or never
 * approved by the payer (an approval after this queues a new cancellation, see
 * `cancelActivatedAfterEnd`).
 */
const NOTHING_TO_CANCEL_STATUSES = ["cancelled", "canceled", "expired", "finished", "approval_pending"];
const ALREADY_ENDED_ERROR = /already (cancel|ended)/i;
const NOT_FOUND_ERROR = /RESOURCE_NOT_FOUND|INVALID_RESOURCE_ID|not[ _]found/i;

function errorText(error: unknown): string {
    return String((isRecord(error) ? error.message : undefined) ?? error);
}

/**
 * After a failed cancel call: true when the provider says the subscription has
 * already ended (error text, else the status re-read). "Not found" counts only
 * for one the payer never authorized: a provider keeps ended subscriptions, so
 * for an authorized one it means we asked with the wrong account.
 */
async function isAlreadyEndedAtProvider(
    provider: Pick<PaymentProvider, "getSubscriptionDetails">,
    providerSubscriptionId: string,
    wasAuthorized: boolean,
    error: unknown
): Promise<boolean> {
    if (ALREADY_ENDED_ERROR.test(errorText(error))) return true;
    if (NOT_FOUND_ERROR.test(errorText(error))) return !wasAuthorized;
    try {
        const details = await provider.getSubscriptionDetails?.(providerSubscriptionId);
        return NOTHING_TO_CANCEL_STATUSES.includes(String(details?.status ?? "").toLowerCase());
    } catch {
        return false;
    }
}

interface CancelProviderSubscriptionParams {
    subscriptionId: string;
    systemTenantId: string;
    reason?: string;
    updateCancelAt?: boolean; // If true, sets cancelAt on subscription
    models: ModelRegistry;
}

/** Dependencies of `cancelProviderSubscription`. */
export interface CancelProviderSubscriptionDeps {
    getDataFromDb: GetDataFromDb;
    updateItemFromDb: UpdateItemFromDb;
    initializePaymentProvider: InitializePaymentProvider;
}

/** Result of `cancelProviderSubscription`. */
export interface CancelProviderSubscriptionResult {
    success: boolean;
    code?: ProviderCancelCode;
    message?: string;
    /** The thrown provider / db error on `provider_error`. */
    error?: unknown;
}

/** Shown to the operator (billing page, audit log) when the id is missing. */
export const PROVIDER_ID_MISSING_MESSAGE =
    "The provider subscription id is not stored, so the provider may still bill this subscription. Cancel it at the provider by hand, then run \"Confirm cancelled at provider\"";

/** Outcome for a row without a provider subscription id: only a proven "never had one" or a confirmed end is no failure. */
function withoutProviderId(subscription: SubscriptionDoc): CancelProviderSubscriptionResult {
    if (subscription.paypalCancelledAt) {
        return { success: true, code: "already_ended", message: "Provider subscription was already cancelled" };
    }
    if (neverHadProviderSubscription(subscription)) {
        return {
            success: false,
            code: "no_provider_subscription",
            message: "No provider subscription found for this subscription",
        };
    }
    return { success: false, code: "provider_id_missing", message: PROVIDER_ID_MISSING_MESSAGE };
}

/**
 * Cancel the provider subscription for a given subscription record.
 * Provider, id and merchant account come from the row's `providerSubscription`
 * (`resolveProviderSubscription`), so this works for any registered provider.
 *
 * Reusable helper for:
 * - Scheduled downgrades (upgrade-subscription route)
 * - BullMQ job (Phase 10 - 48 hours before period end)
 *
 * @returns Success/failure status with optional error message
 */
export async function cancelProviderSubscription(
    params: CancelProviderSubscriptionParams,
    deps: CancelProviderSubscriptionDeps
): Promise<CancelProviderSubscriptionResult> {
    const { subscriptionId, systemTenantId, reason, updateCancelAt, models } =
        params;
    const { getDataFromDb, updateItemFromDb, initializePaymentProvider } =
        deps;

    try {
        // 1. Get subscription from DB
        const subscriptions = await getDataFromDb<SubscriptionDoc>({
            category: "subscriptions",
            data: { _id: subscriptionId, tenantId: systemTenantId },
            models,
        });

        const subscription = subscriptions?.[0];
        if (!subscription) {
            return { success: false, code: "not_found", message: "Subscription not found" };
        }

        if (subscription.paypalCancelledAt && readProperty(subscription.meta?.providerCancel, "code") === "operator_confirmed") {
            return { success: true, code: "already_ended", message: "Cancelled at the provider by the operator" };
        }

        // 2. Provider, id and account stored on the row
        const ref = await resolveProviderSubscription(subscription, { systemTenantId, getDataFromDb, models });
        if (!ref) return withoutProviderId(subscription);

        // 3. Get merchant account
        const merchantAccounts = ref.merchantAccountId
            ? await getDataFromDb<MerchantAccountDoc>({
                  category: "merchantAccounts",
                  // Platform subscriptions are billed through the SYSTEM tenant's account.
                  data: { _id: ref.merchantAccountId, tenantId: systemTenantId },
                  models,
              })
            : [];

        const merchantAccount = merchantAccounts?.[0];
        if (!merchantAccount) {
            return { success: false, code: "merchant_account_not_found", message: "Merchant account not found" };
        }

        // 4. Initialize provider via registry (resolves any registered provider)
        const provider = initializePaymentProvider({
            provider: ref.provider,
            merchantAccount,
            tenantId: systemTenantId,
        });

        // 5. Cancel provider subscription (already ended = done)
        let code: ProviderCancelCode = "cancelled";
        try {
            await provider.cancelSubscription(ref.id, reason || "Subscription cancelled");
        } catch (cancelError) {
            const wasAuthorized = !!ref.authorizedAt || !!subscription.lastBilledAt;
            if (!(await isAlreadyEndedAtProvider(provider, ref.id, wasAuthorized, cancelError))) {
                if (!NOT_FOUND_ERROR.test(errorText(cancelError))) throw cancelError;
                return { success: false, code: "not_found_at_provider", error: cancelError, message: errorText(cancelError) };
            }
            code = "already_ended";
        }

        // 6. Optionally update cancelAt in database. `paypalCancelledAt` (legacy name,
        // any provider) marks the provider subscription as cancelled.
        if (updateCancelAt && subscription.currentPeriodEnd) {
            await updateItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                data: {
                    cancelAt: subscription.currentPeriodEnd,
                    paypalCancelledAt: new Date(),
                },
                models,
                filterValues: { tenantId: systemTenantId },
            });
        } else if (updateCancelAt) {
            await updateItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                data: { paypalCancelledAt: new Date() },
                models,
                filterValues: { tenantId: systemTenantId },
            });
        }

        return {
            success: true,
            code,
            message: "Provider subscription cancelled successfully",
        };
    } catch (error) {
        console.error("Failed to cancel provider subscription:", error);
        return {
            success: false,
            code: "provider_error",
            error,
            message:
                error instanceof Error ? error.message : "Unknown error",
        };
    }
}

/**
 * @deprecated Renamed to cancelProviderSubscription. Kept for backward compat
 * until all call sites are updated to the generic form.
 * TODO(Phase 3): remove legacy alias once old routes are deleted.
 */
export async function cancelPayPalSubscription(
    params: CancelProviderSubscriptionParams,
    deps: CancelProviderSubscriptionDeps
): Promise<CancelProviderSubscriptionResult> {
    return cancelProviderSubscription(params, deps);
}
