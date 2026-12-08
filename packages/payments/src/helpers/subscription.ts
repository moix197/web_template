// Subscription billing plan helpers for all payment providers.
// DRY helper that can be reused for PayPal, MercadoPago, Stripe, etc.
//
// Callers of getOrCreateBillingPlan:
//   - packages/payments/src/helpers.ts (re-export)
// The generic subscription route now drives provider.createSubscriptionPlan
// directly via the registry; getOrCreateBillingPlan remains as a DRY wrapper.

import type { BillablePlan, PaymentProvider } from "../interface";
import type { InitializeProviderParams } from "./provider";
import { paypalPlanDescriptions } from "./paypalPlanDescriptions";
import {
    isRecord,
    readStringField,
    type CheckoutSessionDoc,
    type DbId,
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
 * - `no_provider_subscription`: nothing to cancel (e.g. comped / manually paid);
 * - `not_found` / `merchant_account_not_found` / `provider_error`: failure.
 */
export type ProviderCancelCode =
    | "cancelled"
    | "already_ended"
    | "no_provider_subscription"
    | "not_found"
    | "merchant_account_not_found"
    | "provider_error";

/** Provider statuses meaning the subscription no longer bills (lower-cased). */
const ENDED_PROVIDER_STATUSES = ["cancelled", "canceled", "expired", "finished"];
/** Provider error text meaning the subscription is gone or already ended. */
const ALREADY_ENDED_ERROR = /RESOURCE_NOT_FOUND|INVALID_RESOURCE_ID|SUBSCRIPTION_STATUS_INVALID|not[ _]found|already (cancel|ended)/i;

/**
 * After a failed cancel call: true when the provider says the subscription is
 * already gone (error text) or reports it ended (status re-read).
 */
async function isAlreadyEndedAtProvider(
    provider: Pick<PaymentProvider, "getSubscriptionDetails">,
    providerSubscriptionId: string,
    error: unknown
): Promise<boolean> {
    const message = isRecord(error) ? error.message : undefined;
    if (ALREADY_ENDED_ERROR.test(String(message ?? error))) return true;
    try {
        const details = await provider.getSubscriptionDetails?.(providerSubscriptionId);
        return ENDED_PROVIDER_STATUSES.includes(String(details?.status ?? "").toLowerCase());
    } catch {
        return false;
    }
}

function sessionTime(session: CheckoutSessionDoc): number {
    const time = session.createdAt ? new Date(session.createdAt).getTime() : NaN;
    return Number.isNaN(time) ? 0 : time;
}

/**
 * The SYSTEM recurring checkout session holding a platform subscription's
 * provider subscription id (`providerSessionId`: PayPal `I-...` / MercadoPago
 * PreApproval id; the subscription row stores none). Any session status: the
 * `activate-paid` fallback can activate while the session is still `pending`.
 * An `approved` session wins, else the newest.
 */
export async function findProviderSubscriptionSession(
    subscriptionId: DbId,
    systemTenantId: string,
    getDataFromDb: GetDataFromDb,
    models: ModelRegistry
): Promise<CheckoutSessionDoc | undefined> {
    const sessions = await getDataFromDb<CheckoutSessionDoc>({
        category: "checkoutSessions",
        data: { tenantId: systemTenantId, targetModel: "Subscription", targetId: subscriptionId },
        models,
    });
    const candidates = (sessions ?? []).filter((s) => s.kind !== "one_time" && !!s.providerSessionId);
    const rank = (s: CheckoutSessionDoc) => (s.status === "approved" ? 1 : 0);
    return candidates.sort((a, b) => rank(b) - rank(a) || sessionTime(b) - sessionTime(a))[0];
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

/**
 * Cancel the provider subscription for a given subscription record.
 * Provider is resolved dynamically from the checkoutSession.provider field,
 * so this works for any registered provider (PayPal, MercadoPago, etc.).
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

        if (!subscriptions || subscriptions.length === 0) {
            return { success: false, code: "not_found", message: "Subscription not found" };
        }

        const subscription = subscriptions[0];

        // 2. The CheckoutSession holding the provider subscription ID (any status)
        const checkoutSession = await findProviderSubscriptionSession(subscription._id, systemTenantId, getDataFromDb, models);
        const providerSessionId = checkoutSession?.providerSessionId;
        if (!checkoutSession || !providerSessionId) {
            return {
                success: false,
                code: "no_provider_subscription",
                message: "No provider subscription found for this subscription",
            };
        }

        // 3. Resolve provider from checkoutSession.provider
        const providerName: string = checkoutSession.provider ?? "paypal";

        // 4. Get merchant account
        const merchantAccounts = await getDataFromDb<MerchantAccountDoc>({
            category: "merchantAccounts",
            // Platform subscriptions are billed through the SYSTEM tenant's account.
            data: { _id: checkoutSession.merchantAccountId, tenantId: systemTenantId },
            models,
        });

        if (!merchantAccounts || merchantAccounts.length === 0) {
            return { success: false, code: "merchant_account_not_found", message: "Merchant account not found" };
        }

        // 5. Initialize provider via registry (resolves any registered provider)
        const provider = initializePaymentProvider({
            provider: providerName,
            merchantAccount: merchantAccounts[0],
            tenantId: systemTenantId,
        });

        // 6. Cancel provider subscription ("already cancelled / not found" = done)
        let code: ProviderCancelCode = "cancelled";
        try {
            await provider.cancelSubscription(
                providerSessionId,
                reason || "Subscription cancelled"
            );
        } catch (cancelError) {
            if (!(await isAlreadyEndedAtProvider(provider, providerSessionId, cancelError))) {
                throw cancelError;
            }
            code = "already_ended";
        }

        // 7. Optionally update cancelAt in database. `paypalCancelledAt` (legacy name,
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
