import { requireSystemTenantId } from "@/lib/systemTenant";
import { withPlanChangeLock } from "@/lib/planChangeLock";
import { requirePaymentIndexes } from "@/lib/requirePaymentIndexes";
import { activeTenantIdFromBody } from "@/lib/routeContext";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { isObjectIdString } from "@moix197/helpers";
import { basicModels } from "@/data/models/models";
import {
    addItemToDb,
    getDataFromDb,
    updateItemFromDb,
    deleteItemFromDb,
    isDuplicateKeyError,
} from "@moix197/db/server";
import {
    providerRegistry,
    calculateProratedCharge,
    calculatePeriodEnd,
    findOrReturnExistingPaymentSession,
    assertWriteMatched,
    expireAwaitingCheckoutSubscriptions,
    saveProviderSubscription,
} from "@moix197/payments/server";
import type {
    CheckoutSessionDoc,
    DbId,
    MerchantAccountDoc,
    PaymentProviderName,
    PlanDoc,
    ProviderSubscriptionRef,
    SubscriptionDoc,
    SubscriptionMeta,
} from "@moix197/payments/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { isCurrencySupportedByAccount, resolvePaymentBaseUrl } from "@moix197/helpers";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { isPaidPeriodSwitch } from "@moix197/helpers/src/billingPeriod";
import { z } from "zod";

// Ids reach DB filters: plain ObjectId strings only (an object would act as a
// query operator). merchantAccountId may be omitted on downgrades, which never
// charge (null still fails). activeTenant._id is only the tenant fallback below.
const subscriptionBody = z.object({
    newPlanId: z.string().refine(isObjectIdString),
    merchantAccountId: z.string().refine(isObjectIdString).optional(),
    activeTenant: z.object({ _id: z.unknown() }).optional(),
});

interface SubscriptionResponseData {
    subscriptionId: string;
    approvalUrl?: string;
    prorationChargeUrl?: string;
    scheduledDate?: Date;
    proration?: SubscriptionMeta;
    cancelAt?: Date; // When current subscription will be cancelled (for downgrades)
}

interface SubscriptionResponse {
    err?: boolean;
    message: string;
    data?: SubscriptionResponseData;
}

/**
 * `plans` row as stored: `interval` and `currency` have schema defaults;
 * `entitlements` / `limits` are copied onto the subscription verbatim.
 */
type SubscriptionPlanRow = PlanDoc & {
    interval: string;
    currency: string;
    entitlements?: unknown;
    limits?: unknown;
};

/**
 * Active `subscriptions` row (lean, so dates are `Date`): `price` is
 * required and `currentPeriodStart` has a schema default. `currentPeriodEnd`
 * keeps its real optional type: legacy / manually created rows may lack it.
 */
type ActiveSubscriptionRow = SubscriptionDoc & {
    price: number;
    currentPeriodStart: Date;
};

/** A stored date as a valid `Date`, or null when missing / unparsable. */
function toValidDate(value: SubscriptionDoc["currentPeriodEnd"] | null): Date | null {
    if (value === undefined || value === null) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

/** Stores the provider's id on the new row, or throws (the checkout is then rolled back). */
async function storeProviderSubscriptionId(
    subscriptionId: string,
    systemTenantId: string,
    ref: ProviderSubscriptionRef,
): Promise<void> {
    if (!ref.id) throw new Error("The payment provider returned no subscription id.");
    const stored = await saveProviderSubscription(subscriptionId, ref, { systemTenantId, updateItemFromDb, models: basicModels });
    if (!stored) throw new Error("Failed to store the provider subscription id.");
}

interface ScheduledDowngradeWrite {
    existingId: string | undefined;
    scheduledData: Record<string, unknown>;
    systemTenantId: string;
    userTenantId: string;
}

/** Updates the tenant's scheduled row; false when it is no longer `scheduled`. */
async function updateScheduledRow(id: string, args: ScheduledDowngradeWrite): Promise<boolean> {
    const result = await updateItemFromDb({
        category: "subscriptions",
        id,
        data: args.scheduledData,
        models: basicModels,
        filterValues: { tenantId: args.systemTenantId, status: "scheduled" },
    });
    try {
        assertWriteMatched(result, "scheduled subscription");
        return true;
    } catch {
        return false;
    }
}

/** The tenant's current scheduled row id (the winner of a concurrent insert). */
async function findScheduledRowId(args: Pick<ScheduledDowngradeWrite, "systemTenantId" | "userTenantId">): Promise<string | undefined> {
    const rows = await getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: { tenantId: args.systemTenantId, parent_id: args.userTenantId, status: "scheduled" },
        models: basicModels,
    });
    return rows?.[0]?._id.toString();
}

/**
 * After a downgrade that could not be saved: without a scheduled plan the current one must not end.
 * A date another request scheduled for stays, as does one the plan had of its own (`hadScheduled` false).
 */
async function undoPlanEnd(args: {
    current: SubscriptionDoc;
    hadScheduled: boolean;
    periodEnd: Date;
    systemTenantId: string;
    userTenantId: string;
}): Promise<void> {
    const { current, hadScheduled, periodEnd, systemTenantId } = args;
    const endsAnyway = Boolean(current.paypalCancelledAt) || (Boolean(current.cancelAt) && periodEnd.getTime() <= Date.now());
    if (endsAnyway || (await findScheduledRowId(args))) return;
    await updateItemFromDb({
        category: "subscriptions",
        id: current._id.toString(),
        data: { cancelAt: hadScheduled ? null : (current.cancelAt ?? null) },
        models: basicModels,
        filterValues: { tenantId: systemTenantId, status: "active", cancelAt: periodEnd, paypalCancelledAt: null },
    });
}

/**
 * Writes the scheduled downgrade: reuses the existing row, else inserts one.
 * A duplicate-key insert (a concurrent request won the partial unique index)
 * falls back to updating the winner. Null when the row to update stopped
 * being `scheduled` (activated or cancelled in between).
 */
async function writeScheduledDowngrade(
    args: ScheduledDowngradeWrite,
): Promise<{ id: string; created: boolean } | null> {
    if (args.existingId) {
        return (await updateScheduledRow(args.existingId, args)) ? { id: args.existingId, created: false } : null;
    }
    try {
        const inserted = await addItemToDb<SubscriptionDoc>({
            category: "subscriptions",
            data: {
                ...args.scheduledData,
                tenantId: args.systemTenantId,
                parentModel: "Tenant",
                parent_id: args.userTenantId,
                billingAccountCustomerId: args.userTenantId,
                status: "scheduled",
                ownerType: "tenant",
            },
            models: basicModels,
        });
        return { id: inserted._id.toString(), created: true };
    } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        const winnerId = await findScheduledRowId(args);
        if (!winnerId) return null;
        return (await updateScheduledRow(winnerId, args)) ? { id: winnerId, created: false } : null;
    }
}

/** The workspace's own subscription in `status` (unique indexes allow one). */
async function findTenantSubscription<T extends SubscriptionDoc = SubscriptionDoc>(
    status: "active" | "scheduled",
    systemTenantId: string,
    userTenantId: string,
): Promise<T | null> {
    const rows = await getDataFromDb<T>({
        category: "subscriptions",
        data: { tenantId: systemTenantId, parent_id: userTenantId, parentModel: "Tenant", status },
        models: basicModels,
    });
    return rows?.[0] ?? null;
}

interface DowngradeRequest {
    plan: SubscriptionPlanRow;
    userToken: NonNullable<ReturnType<typeof getRequestContext>["userToken"]>;
    systemTenantId: string;
    userTenantId: string;
}

/** SCENARIO 3: schedules the downgrade (no provider call). Runs under the plan change lock. */
async function scheduleDowngrade({ plan, userToken, systemTenantId, userTenantId }: DowngradeRequest): Promise<SubscriptionResponse> {
    // Read under the lock: another change may have finished since the request began.
    const currentSubscription = await findTenantSubscription<ActiveSubscriptionRow>("active", systemTenantId, userTenantId);
    if (!currentSubscription) throw new UserFacingError({ key: "errors.planChangeInProgress", statusCode: 409 });
    const scheduledSubscription = await findTenantSubscription("scheduled", systemTenantId, userTenantId);

    // VALIDATE before any write: the downgrade activates when the current
    // period ends, so without that date nothing can be scheduled.
    const periodEnd = toValidDate(currentSubscription.currentPeriodEnd);
    if (!periodEnd) {
        return {
            err: true,
            message:
                "Your current subscription has no billing period end date, so a downgrade cannot be scheduled. Please contact support.",
        };
    }

    // VALIDATION: Check for pending subscriptions before downgrade
    const pendingSubscriptions = await getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: {
            tenantId: systemTenantId,
            parent_id: userTenantId,
            parentModel: "Tenant",
            status: {
                $in: ["pending_activation", "payment_session_pending"],
            },
        },
        models: basicModels,
    });

    // A checkout for the other billing period can never activate: it must not block this.
    if (pendingSubscriptions?.some((pending) => !isPaidPeriodSwitch(currentSubscription, pending))) {
        return {
            err: true,
            message:
                "You have a pending payment. Please wait for it to complete or cancel it before scheduling a downgrade.",
        };
    }

    // Set cancelAt on current subscription.
    // NOTE: The provider subscription is NOT cancelled here (grace period);
    // a BullMQ job cancels it before period end via cancelProviderSubscription.
    await updateItemFromDb({
        category: "subscriptions",
        id: currentSubscription._id.toString(),
        data: {
            cancelAt: periodEnd,
        },
        models: basicModels,
        filterValues: { tenantId: systemTenantId },
    });

    const scheduledData = {
        planId: plan._id,
        planName: plan.name,
        price: plan.price,
        currency: plan.currency || "USD",
        interval: plan.interval,
        intervalCount: plan.intervalCount || 1,
        appliedEntitlements: plan.entitlements || [],
        appliedLimits: plan.limits || {},
        billToDisplay: {
            name: userToken.name,
            email: userToken.email,
        },
        scheduledActivationDate: periodEnd,
    };

    // IDEMPOTENCY: a retry (or a changed choice) reuses the tenant's
    // existing scheduled downgrade instead of inserting a second one. The
    // partial unique index (tenantId, parent_id | status "scheduled")
    // makes a concurrent second insert fail; it then reuses the winner.
    const keepCurrentPlan = () =>
        undoPlanEnd({ current: currentSubscription, hadScheduled: Boolean(scheduledSubscription), periodEnd, systemTenantId, userTenantId });
    let write: Awaited<ReturnType<typeof writeScheduledDowngrade>>;
    try {
        write = await writeScheduledDowngrade({
            existingId: scheduledSubscription?._id.toString(),
            scheduledData,
            systemTenantId,
            userTenantId,
        });
    } catch (error) {
        await keepCurrentPlan();
        throw error;
    }
    if (!write) {
        await keepCurrentPlan();
        return {
            err: true,
            message:
                "Your scheduled plan change was modified or activated in the meantime. Please refresh the page and try again.",
        };
    }
    const scheduledId = write.id;

    await secureBroadcast({
        event: write.created ? "category:itemCreated" : "category:itemUpdated",
        category: "subscriptions",
        itemId: scheduledId,
        tenantId: userTenantId,
    });

    const switchNote =
        plan.price > 0
            ? `then complete payment for ${plan.name} to switch to it (your workspace is read-only until it is paid).`
            : `then you'll be switched to ${plan.name}.`;
    return {
        message: `Downgrade scheduled. Your current plan will remain active until ${periodEnd.toLocaleDateString()}, ${switchNote}`,
        data: {
            subscriptionId: scheduledId,
            scheduledDate: periodEnd,
            cancelAt: periodEnd,
        },
    };
}

/** Connected `merchantAccounts` row (`provider` is required by the schema). */
type MerchantAccountRow = MerchantAccountDoc & { _id: DbId; provider: PaymentProviderName };

/** Most specific message of a non-Error provider SDK rejection. */
function readProviderErrorMessage(error: unknown): unknown {
    return (
        readProperty(error, "message") ||
        readProperty(readProperty(error, "cause"), "message") ||
        readProperty(error, "error") ||
        (typeof error === "string" ? error : JSON.stringify(error))
    );
}

/**
 * Generic, provider-agnostic subscription route (create / upgrade / downgrade).
 *
 * Resolves the provider from the merchant account and drives the normalized
 * `PaymentProvider` contract (`createSubscriptionPlan` + `createSubscription`).
 *
 * UPGRADE (Phase 6): proration is calculated ONCE via `calculateProratedCharge`
 * and passed to `provider.createSubscription(params, proration)` for ALL providers.
 * Each provider's `createSubscription` is responsible for creating its two-cycle
 * plan (PayPal: dynamic billing plan; MercadoPago: dynamic PreApprovalPlan with
 * free_trial cycle). No provider branching remains in this route for proration.
 *
 * PERIOD SWITCH: a paid plan can't change between monthly and yearly yet (409).
 *
 * DOWNGRADE: fully provider-agnostic — sets `cancelAt` on the current subscription
 * and creates a `scheduled` subscription. No provider API is called. At its
 * date a FREE scheduled plan activates; a PAID one becomes
 * `payment_session_pending` and the owner must complete checkout for it here
 * (`activateScheduledSubscriptions`, @moix197/payments).
 */
async function manageSubscription(req: Request): Promise<SubscriptionResponse> {
    const ctx = getRequestContext();
    const userToken = ctx.userToken;
    // Unreachable: routeConfig.auth (requiredPermissions) makes authMiddleware
    // set the verified token or reject the request before the handler runs.
    if (!userToken) throw new Error("No verified session for this request.");

    const parsed = subscriptionBody.safeParse(ctx.body);
    // SECURITY: the workspace whose membership the auth middleware verified
    // (tenantIdFrom reads body.activeTenant._id).
    const userTenantId = String(ctx.tenantId ?? parsed.data?.activeTenant?._id);
    const systemTenantId = requireSystemTenantId();

    if (!parsed.success) {
        return { err: true, message: "A valid plan and merchant account id are required" };
    }
    const body = parsed.data;

    // Validate tenant exists and user has access
    const tenants = await getDataFromDb({
        category: "tenants",
        data: {
            _id: userTenantId,
        },
        models: basicModels,
    });

    if (!tenants || tenants.length === 0) {
        return {
            err: true,
            message: "Tenant not found or you don't have access to it",
        };
    }

    // SECURITY: Fetch plan from SYSTEM tenant (authoritative pricing).
    // Only active, platform-owned (system) plans can be subscribed to.
    const plans = await getDataFromDb<SubscriptionPlanRow>({
        category: "plans",
        data: {
            _id: body.newPlanId,
            tenantId: systemTenantId,
            ownerType: "system",
            status: "active",
        },
        models: basicModels,
    });

    const plan = plans?.[0];
    if (!plan) {
        return { err: true, message: "Plan not found in system" };
    }

    // SECURITY: Validate plan is for recurring subscriptions
    if (!["unlimited", "month", "year"].includes(plan.interval)) {
        return {
            err: true,
            message:
                "Selected plan is not for recurring subscriptions. Please choose a valid subscription plan.",
        };
    }

    // SCENARIO DETECTION: Fetch current active subscription for this tenant
    const currentSubscription = await findTenantSubscription<ActiveSubscriptionRow>("active", systemTenantId, userTenantId);

    // Monthly <-> yearly has no billing yet: refused before any write, for every
    // provider and whichever way the price moves. `checkActivation` refuses a
    // checkout that was already open.
    if (isPaidPeriodSwitch(currentSubscription, plan)) {
        throw new UserFacingError({ key: "errors.planPeriodSwitchUnavailable", statusCode: 409 });
    }

    // Detect scenario
    const isUpgrade =
        currentSubscription &&
        currentSubscription.price > 0 &&
        plan.price > currentSubscription.price;
    const isDowngrade =
        currentSubscription && plan.price < currentSubscription.price;

    // VALIDATION: Check for scheduled subscriptions before an upgrade (or a plan of the same price)
    const replacedSubscription = isDowngrade ? null : currentSubscription;
    const scheduledSubscription = replacedSubscription ? await findTenantSubscription("scheduled", systemTenantId, userTenantId) : null;
    if (scheduledSubscription) {
        const scheduledPlanName =
            scheduledSubscription.planName || "another plan";
        return {
            err: true,
            message: `You have a scheduled subscription change to ${scheduledPlanName}. Please cancel it before upgrading your plan.`,
        };
    }

    // SCENARIO 3: Downgrade — schedule a future subscription (provider-agnostic)
    if (isDowngrade) {
        return withPlanChangeLock(currentSubscription._id.toString(), systemTenantId, () =>
            scheduleDowngrade({ plan, userToken, systemTenantId, userTenantId }),
        );
    }

    // SECURITY: Validate merchant account belongs to SYSTEM tenant.
    // For platform subscriptions, the merchant account is the platform's account.
    const merchantAccounts = await getDataFromDb<MerchantAccountRow>({
        category: "merchantAccounts",
        data: {
            _id: body.merchantAccountId,
            tenantId: systemTenantId,
            status: "connected",
        },
        models: basicModels,
    });

    const merchantAccount = merchantAccounts?.[0];
    if (!merchantAccount) {
        return {
            err: true,
            message:
                "Payment provider not found or not connected. Please configure a payment provider in the SYSTEM tenant first.",
        };
    }

    const providerName = merchantAccount.provider;

    // EARLY GUARD: Reject currency mismatches before any DB write.
    // isCurrencySupportedByAccount uses account.supportedCurrencies when set,
    // otherwise falls back to PROVIDER_CURRENCY_DEFAULTS (MP→ARS, PayPal→USD/EUR/…).
    if (!isCurrencySupportedByAccount(merchantAccount, plan.currency)) {
        throw new Error(
            `The selected payment provider "${merchantAccount.provider}" does not support the plan's currency "${plan.currency}". Please select a compatible payment provider.`,
        );
    }

    // CHECK: Prevent duplicate active subscriptions for the same plan
    const existingActiveForPlan = await getDataFromDb({
        category: "subscriptions",
        data: {
            tenantId: systemTenantId,
            parent_id: userTenantId,
            planId: plan._id,
            status: "active",
        },
        models: basicModels,
    });

    if (existingActiveForPlan && existingActiveForPlan.length > 0) {
        return {
            err: true,
            message: "You already have an active subscription for this plan.",
        };
    }

    // Providers require a payer email (PayPal subscriber, MercadoPago
    // payer_email): reject before any write when the session has none.
    const payerEmail = userToken.email;
    if (typeof payerEmail !== "string" || !payerEmail.trim()) {
        return {
            err: true,
            message: "Your account has no email address. Add one before subscribing to a plan.",
        };
    }

    // Before any write or provider call: its charges could not be recorded idempotently.
    await requirePaymentIndexes();

    // DEDUPLICATION: Check for existing pending subscriptions
    const existingSession = await findOrReturnExistingPaymentSession(
        {
            type: "subscription",
            filters: {
                tenantId: systemTenantId,
                // The helper types planId as a string; getDataFromDb turns the
                // 24-hex string back into the same ObjectId filter.
                planId: String(plan._id),
                parent_id: userTenantId,
            },
            models: basicModels,
        },
        {
            updateItemFromDb,
        },
    );

    if (existingSession && !existingSession.shouldCreateNew) {
        return {
            err: true,
            message:
                "A pending subscription already exists. Please refresh the page and use the 'Complete Payment' button.",
        };
    }

    if (
        existingSession &&
        existingSession.existingSession?.status === "expired"
    ) {
        await updateItemFromDb({
            category: "checkoutSessions",
            id: existingSession.existingSession.id.toString(),
            data: { status: "expired" },
            models: basicModels,
            filterValues: { tenantId: systemTenantId },
        });
    }

    // A scheduled paid plan that reached its date without checkout
    // (`meta.awaitingCheckout`) is replaced by this checkout.
    await expireAwaitingCheckoutSubscriptions(
        { systemTenantId, parentId: userTenantId, models: basicModels },
        { getDataFromDb, updateItemFromDb },
    );

    // CREATE: New subscription record in SYSTEM tenant.
    // Status: payment_session_pending (updated after a successful provider session).
    const currentPeriodEnd =
        isUpgrade && currentSubscription
            ? currentSubscription.currentPeriodEnd // Keep same billing date for upgrades
            : calculatePeriodEnd(plan.interval, plan.intervalCount || 1);

    const createSubscriptionRow = () => addItemToDb<SubscriptionDoc>({
        category: "subscriptions",
        data: {
            tenantId: systemTenantId,
            parentModel: "Tenant",
            parent_id: userTenantId,
            planId: plan._id,
            planName: plan.name,
            price: plan.price,
            currency: plan.currency || "USD",
            interval: plan.interval,
            intervalCount: plan.intervalCount || 1,
            appliedEntitlements: plan.entitlements || [],
            appliedLimits: plan.limits || {},
            billingAccountCustomerId: userTenantId,
            billToDisplay: {
                name: userToken.name,
                email: userToken.email,
            },
            status: "payment_session_pending",
            ownerType: "tenant",
            currentPeriodStart: new Date(),
            currentPeriodEnd: currentPeriodEnd,
        },
        models: basicModels,
    });
    // A new plan and a scheduled downgrade exclude each other: checked again
    // under the lock, where the downgrade looks for this row.
    const subscription = replacedSubscription
        ? await withPlanChangeLock(replacedSubscription._id.toString(), systemTenantId, async () =>
              (await findTenantSubscription("scheduled", systemTenantId, userTenantId)) ? null : createSubscriptionRow(),
          )
        : await createSubscriptionRow();
    if (!subscription) throw new UserFacingError({ key: "errors.planChangeInProgress", statusCode: 409 });

    // CREATE: Payment session via the resolved provider.
    // On failure, roll back the subscription record.
    let approvalUrl: string;
    let subscriptionData: { subscriptionId: string; approvalUrl: string; prorationChargeUrl?: string };
    let proration: ReturnType<typeof calculateProratedCharge> | null = null;

    try {
        const provider = providerRegistry.resolve(providerName)({
            merchantAccount,
            tenantId: userTenantId,
        });

        const baseUrl = resolvePaymentBaseUrl({
            override: process.env.PAYMENTS_PUBLIC_BASE_URL ?? undefined,
            envUrl: process.env.NEXT_PUBLIC_APP_URL ?? undefined,
            origin: req.headers.get("origin") ?? undefined,
            forwardedProto: req.headers.get("x-forwarded-proto") ?? undefined,
            host: req.headers.get("host") ?? undefined,
        });

        // Idempotently create/retrieve the provider-side billing plan
        const { billingPlanId, productId } = await provider.createSubscriptionPlan(
            plan,
            {
                getDataFromDb,
                updateItemFromDb,
                models: basicModels,
                backUrl: `${baseUrl}/payments/success`,
            },
        );

        // SCENARIO 2: Upgrade — compute proration ONCE, then pass to provider.
        // The provider's createSubscription is responsible for creating its two-cycle
        // plan (PayPal: dynamic billing plan; MercadoPago: dynamic PreApprovalPlan).
        // No provider branching here — this call is uniform for all providers.
        const upgradePeriodEnd =
            isUpgrade && currentSubscription
                ? toValidDate(currentSubscription.currentPeriodEnd)
                : null;

        if (isUpgrade && currentSubscription && upgradePeriodEnd) {
            // Single shared proration calculation — same formula for ALL providers.
            proration = calculateProratedCharge({
                oldPlanPrice: currentSubscription.price,
                newPlanPrice: plan.price,
                interval: plan.interval,
                intervalCount: plan.intervalCount || 1,
                currentPeriodStart: currentSubscription.currentPeriodStart,
                currentPeriodEnd: upgradePeriodEnd,
            });

            // Persist proration details BEFORE the provider call: the first-cycle
            // webhook validates the charge against meta.proratedAmount, so it
            // must never find the row without it. A provider failure rolls the
            // whole row back below.
            await updateItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                data: {
                    meta: {
                        proratedAmount: proration.proratedAmount,
                        daysRemaining: proration.daysRemaining,
                        totalDays: proration.totalDays,
                    },
                },
                models: basicModels,
                filterValues: { tenantId: systemTenantId },
            });

            // SCENARIO 2: Upgrade — prorated two-cycle subscription via provider interface.
            // provider.createSubscription handles the two-cycle plan creation internally.
            subscriptionData = await provider.createSubscription({
                billingPlanId,
                productId,
                tenantId: systemTenantId,
                subscriptionId: subscription._id.toString(),
                successUrl: `${baseUrl}/payments/success`,
                cancelUrl: `${baseUrl}/payments/cancel`,
                payerEmail,
                plan,
                proration,
            });
        } else {
            // SCENARIO 1: New subscription — standard flow (no proration)
            subscriptionData = await provider.createSubscription({
                billingPlanId,
                tenantId: systemTenantId,
                subscriptionId: subscription._id.toString(),
                successUrl: `${baseUrl}/payments/success`,
                cancelUrl: `${baseUrl}/payments/cancel`,
                payerEmail,
                // MP builds inline auto_recurring from plan fields (no-plan hosted
                // flow); PayPal ignores `plan` on the non-proration path.
                plan,
            });
        }

        approvalUrl = subscriptionData.approvalUrl;

        // Stored on the row before anything else: the checkout session expires,
        // and without this id the subscription can't be cancelled at the provider.
        await storeProviderSubscriptionId(subscription._id.toString(), systemTenantId, {
            provider: providerName,
            id: subscriptionData.subscriptionId,
            merchantAccountId: merchantAccount._id,
        });

        const checkoutAmount =
            isUpgrade && currentSubscription && proration
                ? proration.proratedAmount
                : subscription.price;

        const checkoutSession = await addItemToDb<CheckoutSessionDoc>({
            category: "checkoutSessions",
            data: {
                tenantId: systemTenantId,
                kind: "recurring",
                targetModel: "Subscription",
                targetId: subscription._id,
                provider: providerName,
                merchantAccountId: merchantAccount._id,
                amount: checkoutAmount,
                currency: subscription.currency,
                providerSessionId: subscriptionData.subscriptionId,
                approvalUrl: subscriptionData.approvalUrl,
                status: "pending",
                expiresAt: new Date(Date.now() + 30 * 60 * 1000),
                billToModel: "tenants",
                billToId: userTenantId,
            },
            models: basicModels,
        });

        await secureBroadcast({
            event: "category:itemCreated",
            category: "checkoutSessions",
            itemId: checkoutSession._id.toString(),
            tenantId: userTenantId,
        });
    } catch (error) {
        // ROLLBACK: Delete the subscription record on error
        try {
            await deleteItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                models: basicModels,
                filterValues: { tenantId: systemTenantId },
            });
        } catch (deleteError) {
            console.error("Failed to rollback subscription:", deleteError);
        }

        // Surface the REAL cause. MercadoPago/PayPal SDKs frequently reject with a
        // plain object (not an Error instance), so the previous `instanceof Error`
        // guard masked the real message as a generic string. Log the raw error and
        // extract the most specific message available before re-throwing so
        // apiHandler returns { err: true, message } with actionable detail.
        console.error("Subscription payment session creation failed (raw error):", error);
        if (error instanceof Error) throw error;
        const providerMessage = readProviderErrorMessage(error);
        throw new Error(`Failed to create payment session: ${providerMessage}`);
    }

    // Build response message
    let message =
        "Subscription initiated. Please complete payment to activate your new plan.";
    const responseData: SubscriptionResponseData = {
        subscriptionId: subscription._id.toString(), // our row; the provider's id stays on the server
        approvalUrl: approvalUrl,
        // prorationChargeUrl is set for MercadoPago upgrades only (Option B).
        // The frontend must redirect the customer to prorationChargeUrl FIRST
        // (immediate prorated charge via Checkout Pro), then to approvalUrl
        // (recurring PreApproval authorisation).
        // undefined for PayPal (proration handled natively in one approval flow)
        // and for new subscriptions or downgrades.
        ...(subscriptionData.prorationChargeUrl !== undefined
            ? { prorationChargeUrl: subscriptionData.prorationChargeUrl }
            : {}),
    };

    // The inserted row never carries `meta` (it is written afterwards): use
    // the proration computed above.
    if (isUpgrade && currentSubscription && proration) {
        message = `Upgrade initiated. Prorated amount: ${
            plan.currency
        } ${proration.proratedAmount.toFixed(2)} for ${
            proration.daysRemaining
        } days remaining.`;
        responseData.proration = {
            proratedAmount: proration.proratedAmount,
            daysRemaining: proration.daysRemaining,
            totalDays: proration.totalDays,
        };
    }

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: subscription._id.toString(),
        tenantId: userTenantId,
    });

    return {
        message,
        data: responseData,
    };
}

export const POST = apiHandler(
    { POST: manageSubscription },
    {
        auth: {
            action: "update",
            // A workspace owner is an ordinary system user: the workspace
            // permission below decides who may do this.
            systemRoles: ["owner", "user"],
            requiredPermissions: ["subscriptions:update"],
            // Membership (and its permissions) must be checked against the
            // workspace the request acts on, not the user's first membership.
            tenantIdFrom: activeTenantIdFromBody,
        },
    },
);
