/**
 * Shapes of the documents the payments package reads and of the injected
 * database functions it calls.
 *
 * Packages must not import app code, so the document interfaces mirror the
 * Mongoose schemas in `apps/base-app/src/data/models/` (Subscription,
 * Invoice, Transactions, Plans, CheckoutSession, WebhookEvent,
 * MerchantAccounts, Tenants, AuditLog) here, limited to the fields this
 * package reads. Keep them in sync when a schema changes.
 *
 * Reads go through `getDataFromDb(...).lean()`, so ids are Mongo ObjectIds
 * (or plain strings in tests / JSON): typed as {@link DbId}.
 *
 * @package @moix197/payments
 */

import type {
    LifecycleStatus,
    PaymentStatus,
    SubscriptionStatus,
} from "@moix197/helpers";
import type { DbModel, Models } from "@moix197/db/server";
import type { MercadoPagoCredentials, PayPalCredentials } from "./types";

// ==================== PRIMITIVES ====================

/** A Mongo ObjectId as returned by a lean read, or its string form. */
export interface DbId {
    toString(): string;
}

/** A date field: `Date` from the DB, ISO string from JSON / fixtures. */
export type DbDate = Date | string;

/** Payment providers with a merchant-account integration. */
export type PaymentProviderName = "paypal" | "mercadopago";

/**
 * Model registry (`basicModels`): only ever forwarded to the db layer, typed
 * as `@moix197/db`'s structural `Models` so the real db functions accept it.
 */
export type ModelRegistry = Models;

/** A Mongo filter / update payload (forwarded verbatim to the db layer). */
export type DbFilter = Record<string, unknown>;

// ==================== INJECTED DB FUNCTIONS ====================

/** Query accepted by `getDataFromDb` (`@moix197/db/server`). */
export interface DbReadQuery {
    category: string;
    data: DbFilter;
    models: ModelRegistry;
    populate?: { path: string; select?: string } | Array<{ path: string; select?: string }>;
    limit?: number;
    /** Mongo sort spec (`{ field: 1 }` ascending), applied before `limit`. */
    sort?: Record<string, 1 | -1>;
    unbounded?: boolean;
}

/**
 * `getDataFromDb`: lean documents of `category` matching `data`. The caller
 * names the document shape it reads (`getDataFromDb<SubscriptionDoc>(...)`);
 * the real implementation throws instead of returning nothing.
 */
export type GetDataFromDb = <TDoc>(query: DbReadQuery) => Promise<TDoc[]>;

/** Arguments of `updateItemFromDb` (`@moix197/db/server`). */
export interface DbUpdateQuery {
    category: string;
    id: string;
    data: DbFilter;
    models: ModelRegistry;
    filterValues?: DbFilter;
    /** Raw update operators (e.g. `$addToSet`) used instead of `$set data`. */
    customUpdateField?: DbFilter;
}

/** `updateItemFromDb`: resolves with the driver's update result. */
export type UpdateItemFromDb = (query: DbUpdateQuery) => Promise<unknown>;

/** Arguments of `addItemToDb` (`@moix197/db/server`). */
export interface DbInsertQuery {
    category: string;
    data: DbFilter;
    models: ModelRegistry;
}

/** `addItemToDb`: resolves with the created (lean) document. */
export type AddItemToDb = <TDoc extends object>(query: DbInsertQuery) => Promise<TDoc>;

/** Arguments of `deleteItemFromDb` (`@moix197/db/server`). */
export interface DbDeleteQuery {
    category: string;
    id: string;
    models: Models<Pick<DbModel, "deleteOne" | "schema">>;
    filterValues?: DbFilter;
}

/** `deleteItemFromDb`: resolves with the driver's delete result. */
export type DeleteItemFromDb = (query: DbDeleteQuery) => Promise<unknown>;

/** One operation of `addItemsWithTransaction` (`@moix197/db/server`). */
export type DbTransactionOperation =
    | { type: "insert"; category: string; data: object }
    | {
          type: "update";
          category: string;
          filter: DbFilter;
          update: DbFilter;
          /** Raw operators instead of `$set` of the flattened `update` (`@moix197/db`). */
          rawUpdate?: DbFilter;
      };

/** `addItemsWithTransaction`: runs every operation in one transaction. */
export type AddItemsWithTransaction = (args: {
    operations: DbTransactionOperation[];
    models: ModelRegistry;
}) => Promise<unknown>;

/** Websocket fan-out of a changed item (`secureBroadcast`, `@moix197/helpers`). */
export type SecureBroadcast = (args: {
    event: "category:itemCreated" | "category:itemUpdated" | "category:itemDeleted";
    category: string;
    itemId: string;
    tenantId: string;
}) => Promise<unknown> | unknown;

// ==================== DOCUMENTS ====================

interface TenantScopedDoc {
    _id: DbId;
    tenantId: DbId;
    createdAt?: DbDate;
    updatedAt?: DbDate;
}

/** `meta.trial` of a trial subscription. */
export interface SubscriptionTrialMeta {
    isTrial?: boolean;
    startDate?: DbDate;
    endDate?: DbDate;
    expiredAt?: DbDate | null;
    /** Warning intervals (days before expiry) already emailed. */
    warningsSent?: number[];
}

/** `Subscription.meta` (Mixed): the keys this package reads. */
export interface SubscriptionMeta {
    trial?: SubscriptionTrialMeta;
    /** Operator comp marker (`comp-subscription`); cleared by a real payment. */
    compedBy?: {
        until?: DbDate;
        userId?: string;
        userTenantId?: string;
        auditLogId?: string;
        at?: DbDate;
    } | null;
    /** Of a `scheduled` downgrade: how the active plan was to end before it, restored when the downgrade is cancelled. */
    planEndBefore?: { cancelAt: DbDate | null; providerCancelled: boolean };
    /** Prorated first-cycle amount of an upgrade. */
    proratedAmount?: number;
    [key: string]: unknown;
}

/**
 * `Subscription.providerSubscription`: the subscription at the payment
 * provider. Server-only, never sent to the browser.
 */
export interface ProviderSubscriptionRef {
    provider: PaymentProviderName;
    /** PayPal `I-...` / MercadoPago PreApproval id. */
    id: string;
    /** SYSTEM merchant account that bills it; null when it could not be recovered. */
    merchantAccountId?: DbId | null;
    /** When the payer authorized it (provider `activated` event). */
    authorizedAt?: DbDate | null;
}

/** `subscriptions` (Subscription.model.ts). */
export interface SubscriptionDoc extends TenantScopedDoc {
    parentModel: string;
    parent_id: DbId;
    planId?: DbId | null;
    planName?: string;
    price?: number;
    currency?: string;
    /** "day" | "week" | "month" | "year" | "unlimited" in the schema. */
    interval?: string;
    intervalCount?: number;
    meta?: SubscriptionMeta;
    billingAccountCustomerId?: DbId;
    /** Payer display copied at subscribe time (the subscription route always sets name + email). */
    billToDisplay?: { name: string; email: string; phone?: string };
    status: SubscriptionStatus;
    startAt?: DbDate;
    cancelAt?: DbDate | null;
    /** When the provider subscription was cancelled (any provider; legacy name). */
    paypalCancelledAt?: DbDate | null;
    /** Start of the last paid billing period (renewal webhook / manual mark-paid). */
    lastBilledAt?: DbDate | null;
    currentPeriodStart?: DbDate;
    currentPeriodEnd?: DbDate;
    scheduledActivationDate?: DbDate | null;
    /** Absent on free, comped and never-checked-out rows (see providerSubscriptionRef.ts). */
    providerSubscription?: ProviderSubscriptionRef | null;
}

/** `invoices` (Invoice.model.ts). */
export interface InvoiceDoc extends TenantScopedDoc {
    kind: "one_time" | "recurring";
    parentModel: string;
    parent_id: DbId;
    payerCustomerId: DbId;
    billToName?: string;
    billToEmail: string;
    provider?: PaymentProviderName;
    subscriptionId?: DbId | null;
    amountDue: number;
    currency?: string;
    /** The plan a one-time invoice sells, as it was then (`PlanCopy`). */
    planName?: string | null;
    planContents?: Record<string, unknown> | null;
    status: PaymentStatus;
    transactions?: DbId[];
    periodStart?: DbDate | null;
    periodEnd?: DbDate | null;
    /** Recurring invoices: `saleId`, `chargeKind`, `refundReview` (see webhook.ts). */
    meta?: Record<string, unknown> | null;
    /** The capture in progress (or left behind), see captureInvoice.ts. */
    captureClaim?: CaptureClaim | null;
}

/** What a one-time invoice keeps of its plan; the app decides which contents. */
export interface PlanCopy {
    planName: string;
    planContents: Record<string, unknown> & { savedAt: DbDate };
}

/** When the unfinished-payments job looks again (unfinishedPayments.ts). */
export interface Recheck {
    /** Checks so far. */
    count: number;
    nextAt: DbDate;
}

/** Holds an invoice while one order is captured for it. */
export interface CaptureClaim {
    token: string;
    claimedAt: DbDate;
    orderId: string;
    provider: PaymentProviderName;
    merchantAccountId: string;
    /** See `CaptureOrder` (captureLookup.ts). */
    providerApp?: string;
    recheck?: Recheck | null;
}

/** `transactions` (Transactions.model.ts). `provider: "manual"` = audited operator payment. */
export interface TransactionDoc extends TenantScopedDoc {
    status: PaymentStatus;
    transactionId: string;
    amount: number;
    currency: string;
    invoiceId: DbId;
    provider: PaymentProviderName | "manual";
    payerCustomerId: DbId;
    payerEmail: string;
    /** Raw gateway payload, or the manual-payment audit binding. */
    meta?: { auditLogId?: unknown; [key: string]: unknown };
    recheck?: Recheck | null;
}

/** `plans` (Plans.model.ts). */
export interface PlanDoc {
    _id: DbId;
    tenantId?: DbId | null;
    name: string;
    /** Plan description. NOTE: the schema field is `desc`, not `description`. */
    desc?: string;
    price: number;
    totalPrice?: number;
    discount?: number;
    currency?: string;
    /** "once" | "unit" | "hour" | "month" | "year" | "unlimited" in the schema. */
    interval?: string;
    intervalCount?: number;
    status?: LifecycleStatus;
    meta?: Record<string, unknown>;
}

/** `checkoutSessions` (CheckoutSession.model.ts). */
export interface CheckoutSessionDoc extends TenantScopedDoc {
    kind: "one_time" | "recurring";
    targetModel: "Invoice" | "Subscription";
    targetId: DbId;
    provider: PaymentProviderName;
    merchantAccountId: DbId;
    /** What the order charges; may be missing for recurring ones. */
    amount?: number | null;
    currency?: string | null;
    providerSessionId?: string | null;
    approvalUrl?: string | null;
    status: "pending" | "approved" | "canceled" | "expired";
}

/** `webhookEvents` (WebhookEvent.model.ts): the dedup claim of one provider event. */
export interface WebhookEventDoc extends TenantScopedDoc {
    provider: string;
    providerEventId: string;
    eventType: string;
    processedAt?: DbDate;
    resultStatus?: "processing" | "success" | "failed" | "already_processed";
}

/** Decrypted `merchantAccounts.credentials` (keys depend on the provider). */
export type MerchantAccountCredentials = Partial<MercadoPagoCredentials> &
    Partial<PayPalCredentials>;

/** `merchantAccounts` (MerchantAccounts.model.ts), credentials decrypted by the model hook. */
export interface MerchantAccountDoc {
    _id?: DbId;
    tenantId?: DbId;
    provider?: PaymentProviderName;
    mode?: "live" | "sandbox";
    credentials?: MerchantAccountCredentials | null;
    supportedCurrencies?: string[];
    defaultCurrency?: string | null;
    status?: string;
}

/** `tenants` (Tenants.model.ts): the fields billing reads. */
export interface TenantDoc {
    _id: DbId;
    name?: string;
    slug?: string;
    language?: string | null;
    status: LifecycleStatus;
}

/** `contacts` (Contact.model.ts): the payer of a checkout. */
export interface ContactDoc {
    _id: DbId;
    tenantId: DbId;
    userTenantId?: DbId | null;
    displayName: string;
    email: string;
}

/** `auditLogs` (AuditLog.model.ts): the fields payment verification reads. */
export interface AuditLogDoc {
    _id: DbId;
    tenantId: DbId;
    action: string;
    targetModel: string;
    targetId: DbId;
    after?: { transactionId?: unknown; [key: string]: unknown } | null;
}

// ==================== GUARDS ====================

/** Narrows an untrusted value to a plain object record. */
export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/**
 * `value[key]` with plain JavaScript property-read semantics, for untrusted
 * JSON read exactly as untyped code read it: throws the engine's TypeError for
 * null / undefined, and yields undefined for other primitives (none of the keys
 * read through it exist on primitive prototypes).
 */
export function readJsonProperty(value: unknown, key: string): unknown {
    if (value === null || value === undefined) {
        throw new TypeError(`Cannot read properties of ${value} (reading '${key}')`);
    }
    return isRecord(value) ? value[key] : undefined;
}

/**
 * `new Date(value)` for a possibly-absent date, with the JavaScript results:
 * undefined → Invalid Date, null → the epoch.
 */
export function toDate(value: DbDate | null | undefined): Date {
    if (value === undefined) return new Date(Number.NaN);
    if (value === null) return new Date(0);
    return new Date(value);
}

/** `record[key]` when it is a string (e.g. a provider id cached in `Plan.meta`). */
export function readStringField(
    record: Record<string, unknown> | null | undefined,
    key: string
): string | undefined {
    const value = record?.[key];
    return typeof value === "string" ? value : undefined;
}
