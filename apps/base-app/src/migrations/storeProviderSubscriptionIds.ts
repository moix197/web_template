import type { Migration } from "@moix197/db/server";
import { readProperty } from "@moix197/helpers/src/propertyAccess";

type Doc = Record<string, unknown>;

/** The slice of a MongoDB collection the migration reads. */
interface ReadCollection {
    find(filter: Doc, options: { projection: Doc; sort?: Record<string, 1 | -1> }): { toArray(): Promise<Doc[]> };
}

/** The slice of the collections the migration needs (injected for tests). */
export interface ProviderIdCollections {
    subscriptions: ReadCollection & {
        updateOne(filter: Doc, update: { $set: { providerSubscription: Doc } }): Promise<{ modifiedCount: number }>;
    };
    checkoutSessions: ReadCollection;
    invoices: ReadCollection;
    transactions: ReadCollection;
    merchantAccounts: ReadCollection;
}

interface Recovered {
    tenantId: unknown;
    subscriptionId: unknown;
    ref: Doc;
}

const ID_MISSING = { "providerSubscription.id": { $exists: false } };
const NON_EMPTY_STRING = { $type: "string", $ne: "" };

/** Checkout sessions the expiry has not removed yet: approved first, then newest. */
async function fromCheckoutSessions({ checkoutSessions }: ProviderIdCollections): Promise<Recovered[]> {
    const sessions = await checkoutSessions.find(
        { targetModel: "Subscription", kind: { $ne: "one_time" }, providerSessionId: NON_EMPTY_STRING },
        {
            projection: { tenantId: 1, targetId: 1, provider: 1, providerSessionId: 1, merchantAccountId: 1, status: 1, updatedAt: 1 },
            sort: { createdAt: -1 },
        },
    ).toArray();
    const approvedFirst = [...sessions].sort((a, b) => Number(b.status === "approved") - Number(a.status === "approved"));
    return approvedFirst.map((session) => ({
        tenantId: session.tenantId,
        subscriptionId: session.targetId,
        ref: {
            provider: session.provider,
            id: session.providerSessionId,
            merchantAccountId: session.merchantAccountId ?? null,
            authorizedAt: session.status === "approved" ? session.updatedAt ?? null : null,
        },
    }));
}

/** Each tenant's PayPal account (one at most: unique index on tenant and provider). */
async function payPalAccountByTenant({ merchantAccounts }: ProviderIdCollections): Promise<Map<string, unknown>> {
    const accounts = await merchantAccounts.find({ provider: "paypal" }, { projection: { tenantId: 1 } }).toArray();
    return new Map(accounts.map(({ tenantId, _id }) => [String(tenantId), _id]));
}

/**
 * A recorded PayPal charge keeps PayPal's own message, which names the
 * subscription it belongs to (`billing_agreement_id`). MercadoPago's messages
 * only name the payment, so nothing can be recovered from them here.
 */
async function fromPayPalCharges(collections: ProviderIdCollections): Promise<Recovered[]> {
    const missing = await collections.subscriptions.find(ID_MISSING, { projection: { _id: 1 } }).toArray();
    if (missing.length === 0) return [];
    const invoices = await collections.invoices.find(
        { kind: "recurring", subscriptionId: { $in: missing.map(({ _id }) => _id) } },
        { projection: { tenantId: 1, subscriptionId: 1 } },
    ).toArray();
    if (invoices.length === 0) return [];
    const invoiceById = new Map(invoices.map((invoice) => [String(invoice._id), invoice]));
    const charges = await collections.transactions.find(
        {
            invoiceId: { $in: invoices.map(({ _id }) => _id) },
            provider: "paypal",
            "meta.resource.billing_agreement_id": NON_EMPTY_STRING,
        },
        { projection: { tenantId: 1, invoiceId: 1, createdAt: 1, "meta.resource.billing_agreement_id": 1 }, sort: { createdAt: -1 } },
    ).toArray();
    const accounts = await payPalAccountByTenant(collections);
    return charges.flatMap((charge) => {
        const invoice = invoiceById.get(String(charge.invoiceId));
        if (!invoice || String(invoice.tenantId) !== String(charge.tenantId)) return [];
        return [{
            tenantId: charge.tenantId,
            subscriptionId: invoice.subscriptionId,
            ref: {
                provider: "paypal",
                id: readProperty(readProperty(charge.meta, "resource"), "billing_agreement_id"),
                merchantAccountId: accounts.get(String(charge.tenantId)) ?? null,
                // PayPal only charges a subscription its payer approved.
                authorizedAt: charge.createdAt ?? null,
            },
        }];
    });
}

/** Adds each id to its row where none is stored; the first candidate of a subscription wins. */
async function store(recovered: Recovered[], { subscriptions }: ProviderIdCollections): Promise<number> {
    const done = new Set<string>();
    let stored = 0;
    for (const { tenantId, subscriptionId, ref } of recovered) {
        if (done.has(String(subscriptionId))) continue;
        done.add(String(subscriptionId));
        const write = await subscriptions.updateOne(
            { _id: subscriptionId, tenantId, ...ID_MISSING },
            { $set: { providerSubscription: ref } },
        );
        stored += write.modifiedCount;
    }
    return stored;
}

/**
 * Stores the provider's subscription id on existing subscriptions, from the
 * checkout sessions that still exist and from recorded PayPal charges. Only
 * adds `providerSubscription` where no id is stored: nothing is removed or
 * replaced, so a re-run is harmless. System migration over all tenants; every
 * write is pinned to the tenant of the record the id came from.
 * Runtime: five reads and one indexed update per recovered subscription.
 */
export function storeProviderSubscriptionIdsMigration(getCollections: () => ProviderIdCollections): Migration {
    return {
        id: "2026-12-23-store-provider-subscription-ids",
        up: async () => {
            const collections = getCollections();
            const fromSessions = await store(await fromCheckoutSessions(collections), collections);
            const fromCharges = await store(await fromPayPalCharges(collections), collections);
            console.info(
                `[Migrations] provider subscription ids stored: ${fromSessions} from checkout sessions, ${fromCharges} from PayPal charges. ` +
                    "List the ones that could not be recovered with: npm run subscriptions:find-missing-provider-id -w web_template",
            );
        },
    };
}
