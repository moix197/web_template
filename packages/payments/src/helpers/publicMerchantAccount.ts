/**
 * Projection for merchant accounts exposed to unauthenticated clients
 * (e.g. /api/global/data). Only fields the checkout UI needs are kept;
 * secrets (client secrets, access tokens, webhookSecret, meta) never leave the server.
 */

import { isRecord } from "../documents";

// Credential keys that are public by design (PayPal JS SDK needs the client id).
const PUBLIC_CREDENTIAL_KEYS = ["pp_client_id"] as const;

const PUBLIC_MERCHANT_ACCOUNT_FIELDS = [
    "_id",
    "tenantId",
    "provider",
    "mode",
    "status",
    "supportedCurrencies",
    "defaultCurrency",
] as const;

function pickPublicCredentials(credentials: unknown): Record<string, unknown> {
    if (!credentials || typeof credentials !== "object") return {};
    const out: Record<string, unknown> = {};
    for (const key of PUBLIC_CREDENTIAL_KEYS) {
        const value = (credentials as Record<string, unknown>)[key];
        if (typeof value === "string") out[key] = value;
    }
    return out;
}

export function toPublicMerchantAccount(account: unknown): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const source = isRecord(account) ? account : undefined;
    for (const field of PUBLIC_MERCHANT_ACCOUNT_FIELDS) {
        if (source?.[field] !== undefined) out[field] = source[field];
    }
    out.credentials = pickPublicCredentials(source?.credentials);
    return out;
}
