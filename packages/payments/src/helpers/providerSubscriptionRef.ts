/**
 * The provider subscription (PayPal `I-...`, MercadoPago PreApproval id) behind
 * a platform subscription. It is stored on the subscription row itself
 * (`providerSubscription`), because the checkout session that first held it is
 * removed 30 minutes after checkout opens. Server-only: it is in no category
 * config, so the generic data API neither returns nor accepts it.
 *
 * @package @moix197/payments
 */
import { isObjectIdString } from "@moix197/helpers";
import {
    isRecord,
    type CheckoutSessionDoc,
    type DbId,
    type GetDataFromDb,
    type ModelRegistry,
    type ProviderSubscriptionRef,
    type SubscriptionDoc,
    type UpdateItemFromDb,
} from "../documents";

interface ReadContext {
    systemTenantId: string;
    getDataFromDb: GetDataFromDb;
    models: ModelRegistry;
}

interface WriteContext {
    systemTenantId: string;
    updateItemFromDb: UpdateItemFromDb;
    models: ModelRegistry;
}

function sessionTime(session: CheckoutSessionDoc): number {
    const time = session.createdAt ? new Date(session.createdAt).getTime() : NaN;
    return Number.isNaN(time) ? 0 : time;
}

/**
 * The recurring checkout session of a platform subscription, while it exists.
 * Any session status: the `activate-paid` fallback can activate while the
 * session is still `pending`. An `approved` session wins, else the newest.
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

/** The provider subscription stored on the row, or null. */
export function storedProviderSubscription(
    subscription: Pick<SubscriptionDoc, "providerSubscription">
): ProviderSubscriptionRef | null {
    return subscription.providerSubscription?.id ? subscription.providerSubscription : null;
}

function refFromSession(session: CheckoutSessionDoc | null | undefined): ProviderSubscriptionRef | null {
    if (!session?.providerSessionId) return null;
    return {
        provider: session.provider ?? "paypal",
        id: session.providerSessionId,
        merchantAccountId: session.merchantAccountId,
    };
}

/** The stored provider subscription, else the one a still-existing checkout session holds. */
export async function resolveProviderSubscription(
    subscription: Pick<SubscriptionDoc, "_id" | "providerSubscription">,
    { systemTenantId, getDataFromDb, models }: ReadContext
): Promise<ProviderSubscriptionRef | null> {
    const stored = storedProviderSubscription(subscription);
    if (stored) return stored;
    return refFromSession(await findProviderSubscriptionSession(subscription._id, systemTenantId, getDataFromDb, models));
}

/** Stores `ref` on a row that has none yet; an id already stored is never replaced. False when nothing was written. */
export async function saveProviderSubscription(
    subscriptionId: string,
    ref: ProviderSubscriptionRef,
    { systemTenantId, updateItemFromDb, models }: WriteContext
): Promise<boolean> {
    const write = await updateItemFromDb({
        category: "subscriptions",
        id: subscriptionId,
        data: {},
        customUpdateField: { $set: { providerSubscription: ref } },
        filterValues: { tenantId: systemTenantId, "providerSubscription.id": null },
        models,
    });
    return !(isRecord(write) && write.matchedCount === 0);
}

/** The platform subscription a provider subscription id is stored on. */
export async function findSubscriptionByProviderId(
    providerSubscriptionId: string,
    { systemTenantId, getDataFromDb, models }: ReadContext
): Promise<SubscriptionDoc | undefined> {
    const rows = await getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: { tenantId: systemTenantId, "providerSubscription.id": providerSubscriptionId },
        models,
    });
    return rows?.[0];
}

interface EventProviderSubscription {
    /** From the verified provider event. */
    providerSubscriptionId: string | undefined;
    /** Our row id, when the provider echoes the reference set at checkout (MercadoPago). */
    subscriptionId: string | undefined;
    provider: string;
    /** The account that verified the event. */
    merchantAccountId: string | undefined;
}

/**
 * Rows written before the id was stored on them: a verified provider event
 * names the provider subscription, so the id is stored now, from the checkout
 * session while it exists, else from our own reference in the event.
 */
export async function backfillProviderSubscription(
    event: EventProviderSubscription,
    context: ReadContext & WriteContext
): Promise<void> {
    const { providerSubscriptionId: id, subscriptionId, provider } = event;
    if (!id || (provider !== "paypal" && provider !== "mercadopago")) return;
    if (await findSubscriptionByProviderId(id, context)) return;
    const sessions = await context.getDataFromDb<CheckoutSessionDoc>({
        category: "checkoutSessions",
        data: { tenantId: context.systemTenantId, targetModel: "Subscription", providerSessionId: id },
        models: context.models,
    });
    const session = sessions?.[0];
    const fromSession = refFromSession(session);
    if (session && fromSession) {
        await saveProviderSubscription(String(session.targetId), fromSession, context);
    } else if (isObjectIdString(subscriptionId)) {
        const merchantAccountId = isObjectIdString(event.merchantAccountId) ? event.merchantAccountId : null;
        await saveProviderSubscription(subscriptionId, { provider, id, merchantAccountId }, context);
    }
}

/**
 * Records that the payer authorized the provider subscription
 * (`providerSubscription.authorizedAt`); returns the row as written.
 */
export async function markProviderSubscriptionAuthorized(
    subscription: SubscriptionDoc,
    session: CheckoutSessionDoc | null | undefined,
    context: WriteContext
): Promise<SubscriptionDoc> {
    const stored = storedProviderSubscription(subscription);
    if (stored?.authorizedAt) return subscription;
    const ref = stored ?? refFromSession(session);
    if (!ref) return subscription;
    const authorized = { ...ref, authorizedAt: new Date() };
    if (stored) {
        await context.updateItemFromDb({
            category: "subscriptions",
            id: subscription._id.toString(),
            data: {},
            customUpdateField: { $set: { "providerSubscription.authorizedAt": authorized.authorizedAt } },
            filterValues: { tenantId: context.systemTenantId, "providerSubscription.id": stored.id },
            models: context.models,
        });
    } else {
        await saveProviderSubscription(subscription._id.toString(), authorized, context);
    }
    return { ...subscription, providerSubscription: authorized };
}

/**
 * True when the row certainly never had a provider subscription: a free plan,
 * a trial, or a scheduled plan that never went through checkout. A comp is no
 * proof (a paid subscription can be comped).
 */
export function neverHadProviderSubscription(subscription: Pick<SubscriptionDoc, "price" | "status" | "meta">): boolean {
    return (
        !(typeof subscription.price === "number" && subscription.price > 0) ||
        subscription.status === "scheduled" ||
        !!subscription.meta?.awaitingCheckout ||
        subscription.meta?.trial?.isTrial === true
    );
}

/** What an operator may see about the id, without the id itself. */
export type ProviderSubscriptionState = "stored" | "missing" | "none";

/** `missing`: a paid row without an id whose provider subscription nobody confirmed as ended. */
export function providerSubscriptionState(
    subscription: Pick<SubscriptionDoc, "providerSubscription" | "price" | "status" | "meta" | "paypalCancelledAt">
): ProviderSubscriptionState {
    if (storedProviderSubscription(subscription)) return "stored";
    return neverHadProviderSubscription(subscription) || subscription.paypalCancelledAt ? "none" : "missing";
}
