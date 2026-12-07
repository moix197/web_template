/**
 * Webhook authority: which merchant account a provider webhook is verified
 * with, and which tenants' records the verified event may touch.
 *
 * A valid signature only proves the event came from the provider for the
 * VERIFYING account. Everything else in the event that names a tenant
 * (MercadoPago `external_reference`, PayPal `custom_id`) was chosen by
 * whoever created the payment on that account, so it is a claim, never
 * authority. The dispatcher checks every claimed/target tenant against
 * {@link WebhookAuthority.canAffectTenant} before writing.
 *
 * Verifying account per provider:
 * - mercadopago: `?account=<merchantAccountId>` on the webhook URL names a
 *   connected MercadoPago account (any tenant); no parameter = the SYSTEM
 *   tenant's account (the URL already registered for platform billing). The
 *   signature is then checked with THAT account's `mp_webhook_secret`, so the
 *   URL parameter cannot be redirected to gain authority: an event signed
 *   with tenant A's secret only verifies as A's account.
 * - paypal: always the SYSTEM tenant's account. Verification uses the global
 *   `PAYPAL_WEBHOOK_ID` (the platform REST app's webhook), so every verified
 *   PayPal event belongs to the platform app.
 *
 * @package @moix197/payments
 */

import { isObjectIdString } from "@moix197/helpers";
import type {
    DbId,
    GetDataFromDb,
    MerchantAccountCredentials,
    MerchantAccountDoc,
    ModelRegistry,
    PaymentProviderName,
} from "../documents";

/** A connected merchant account row (a {@link MerchantAccountDoc} with its ids present). */
export interface WebhookMerchantAccount extends MerchantAccountDoc {
    _id: DbId;
    tenantId: DbId;
    provider: PaymentProviderName;
    mode?: "live" | "sandbox";
    status?: string;
    /** Decrypted by the model hook; keys depend on the provider. */
    credentials?: MerchantAccountCredentials;
}

type ReadDeps = {
    getDataFromDb: GetDataFromDb;
    models: ModelRegistry;
};

export interface WebhookAuthority {
    provider: string;
    /** The merchant account whose credentials verified the event. */
    merchantAccountId: string;
    /** Tenant that owns the verifying account. */
    ownerTenantId: string;
    /** True when the verified event may change records of `tenantId`. */
    canAffectTenant(tenantId: string): Promise<boolean>;
}

/**
 * Connected merchant account by id, across tenants. The ONLY cross-tenant
 * merchant-account read: used to pick the webhook verifying account from the
 * `?account=` URL parameter. `accountId` must already be an ObjectId string.
 */
export async function findConnectedMerchantAccountById(
    params: { accountId: string; provider: string },
    deps: ReadDeps
): Promise<WebhookMerchantAccount | null> {
    if (!isObjectIdString(params.accountId)) return null;
    const rows = await deps.getDataFromDb<WebhookMerchantAccount>({
        category: "merchantAccounts",
        data: { _id: params.accountId, provider: params.provider, status: "connected" },
        models: deps.models,
        limit: 1,
    });
    return rows?.[0] ?? null;
}

type TenantAccountLookup =
    | { account: WebhookMerchantAccount | null; ambiguous: false }
    | { account: null; ambiguous: true };

/**
 * The tenant's connected account for a provider. The platform has no global
 * live/sandbox switch: each account carries its own `mode`, and
 * MerchantAccounts.model allows one account per (tenantId, provider), so the
 * account IS the configured environment. More than one row (missing index,
 * legacy duplicate, e.g. sandbox + live) would make the choice arbitrary, so
 * it fails closed and is logged instead of picking one.
 */
async function findConnectedTenantAccount(
    tenantId: string,
    provider: string,
    deps: ReadDeps
): Promise<TenantAccountLookup> {
    const rows = await deps.getDataFromDb<WebhookMerchantAccount>({
        category: "merchantAccounts",
        data: { tenantId, provider, status: "connected" },
        models: deps.models,
        limit: 2,
    });
    if ((rows?.length ?? 0) > 1) {
        console.error("[payments] More than one connected merchant account for tenant and provider; refusing to pick one", {
            tenantId,
            provider,
            merchantAccounts: rows.map((row) => ({ id: String(row._id), mode: row.mode ?? "sandbox" })),
        });
        return { account: null, ambiguous: true };
    }
    return { account: rows?.[0] ?? null, ambiguous: false };
}

/** Outcome of picking the verifying account; `reason` is safe to log. */
export type WebhookAccountResolution =
    | { account: WebhookMerchantAccount }
    | { account: null; reason: "invalid_account_param" | "account_not_found" | "ambiguous_account" };

/**
 * Pick the merchant account that verifies a webhook. Never reads the body:
 * only the provider and the URL `account` parameter (MercadoPago only).
 */
export async function resolveWebhookMerchantAccount(
    params: { provider: string; accountParam: string | null; systemTenantId: string },
    deps: ReadDeps
): Promise<WebhookAccountResolution> {
    const { provider, accountParam, systemTenantId } = params;
    if (provider === "mercadopago" && accountParam !== null) {
        if (!isObjectIdString(accountParam)) {
            return { account: null, reason: "invalid_account_param" };
        }
        const account = await findConnectedMerchantAccountById({ accountId: accountParam, provider }, deps);
        return account ? { account } : { account: null, reason: "account_not_found" };
    }
    const lookup = await findConnectedTenantAccount(systemTenantId, provider, deps);
    if (lookup.ambiguous) return { account: null, reason: "ambiguous_account" };
    return lookup.account ? { account: lookup.account } : { account: null, reason: "account_not_found" };
}

/**
 * Authority of a verified event. A tenant-owned account may only touch its
 * owner's records; only the system account may touch system-tenant records.
 *
 * PayPal exception, same rule applied to the REST app: verification is bound
 * to the platform app's webhook, so an event naming tenant T can only come
 * from an order created with that app's credentials. T is affected only when
 * T's own connected PayPal account is on that same app (same `pp_client_id`
 * and mode), i.e. T's checkout created it.
 */
export function buildWebhookAuthority(
    params: { provider: string; merchantAccount: WebhookMerchantAccount },
    deps: ReadDeps
): WebhookAuthority {
    const { provider, merchantAccount } = params;
    const ownerTenantId = String(merchantAccount.tenantId);
    return {
        provider,
        merchantAccountId: String(merchantAccount._id),
        ownerTenantId,
        async canAffectTenant(tenantId: string) {
            if (tenantId === ownerTenantId) return true;
            if (provider !== "paypal" || !isObjectIdString(tenantId)) return false;
            const { account: tenantAccount } = await findConnectedTenantAccount(tenantId, provider, deps);
            return isSamePayPalApp(tenantAccount, merchantAccount);
        },
    };
}

function isSamePayPalApp(
    a: WebhookMerchantAccount | null,
    b: WebhookMerchantAccount
): boolean {
    const clientA = a?.credentials?.pp_client_id;
    const clientB = b.credentials?.pp_client_id;
    return (
        typeof clientA === "string" &&
        clientA.length > 0 &&
        clientA === clientB &&
        (a?.mode ?? "sandbox") === (b.mode ?? "sandbox")
    );
}

/**
 * Authority for callers that verify without a merchant account (legacy PayPal
 * shim, tests): only the system tenant's records. Fail-closed for tenants.
 */
export function systemOnlyWebhookAuthority(provider: string, systemTenantId: string): WebhookAuthority {
    return {
        provider,
        merchantAccountId: "system",
        ownerTenantId: systemTenantId,
        async canAffectTenant(tenantId: string) {
            return tenantId === systemTenantId;
        },
    };
}

/**
 * Dedupe key scoped to the verifying account. System-account events keep the
 * bare provider event id (unchanged from before, so records already stored
 * still dedupe); tenant-account events are prefixed with the account id, so
 * one account's event id can never pre-claim or shadow another account's.
 */
export function scopeWebhookEventId(
    providerEventId: string | undefined,
    authority: WebhookAuthority,
    systemTenantId: string
): string | undefined {
    return authority.ownerTenantId === systemTenantId
        ? providerEventId
        : `acct:${authority.merchantAccountId}:${providerEventId}`;
}
