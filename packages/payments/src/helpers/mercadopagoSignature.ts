import crypto from "crypto";

// MercadoPago webhook `x-signature` verification.
// Header: `ts=<unix ts>,v1=<hex HMAC-SHA256>`; signed manifest:
// `id:<data.id from query, lowercased>;request-id:<x-request-id>;ts:<ts>;`
// keyed with the application's webhook secret (Your integrations > Webhooks).

// Wide on purpose: MercadoPago retries may reuse the original `ts`, and a short
// window would drop real payment updates. Replaying a signed notification is
// harmless because the handler re-fetches the payment from MercadoPago with the
// tenant's token and only applies its current state.
export const MERCADOPAGO_SIGNATURE_MAX_AGE_MS = 72 * 60 * 60 * 1000;

// Query param appended to the notification URL so the webhook can find the account without scanning all
export const MERCADOPAGO_NOTIFICATION_TENANT_PARAM = "tenantId";

export interface MercadoPagoSignatureParams {
    xSignature: string | null;
    xRequestId: string | null;
    dataId: string | null;
}

interface VerifyOptions {
    now?: number;
    maxAgeMs?: number;
}

export function parseMercadoPagoSignatureHeader(header: string | null): { ts: string; v1: string } | null {
    if (!header) return null;
    const parts: Record<string, string> = {};
    for (const part of header.split(",")) {
        const [key, ...rest] = part.split("=");
        if (key && rest.length) parts[key.trim()] = rest.join("=").trim();
    }
    if (!parts.ts || !parts.v1 || !/^\d+$/.test(parts.ts) || !/^[0-9a-f]{64}$/i.test(parts.v1)) return null;
    return { ts: parts.ts, v1: parts.v1.toLowerCase() };
}

export function buildMercadoPagoSignatureManifest(dataId: string, requestId: string, ts: string): string {
    return `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
}

// MercadoPago documents `ts` in seconds; some deliveries carry milliseconds
function tsToMs(ts: string): number {
    const value = Number(ts);
    return value < 1e12 ? value * 1000 : value;
}

export function isMercadoPagoTimestampFresh(ts: string, { now = Date.now(), maxAgeMs = MERCADOPAGO_SIGNATURE_MAX_AGE_MS }: VerifyOptions = {}): boolean {
    return Math.abs(now - tsToMs(ts)) <= maxAgeMs;
}

/**
 * True only when every manifest part is present, `ts` is within `maxAgeMs`
 * and `v1` equals HMAC-SHA256(secret, manifest) (constant-time compare).
 */
export function verifyMercadoPagoSignature(
    params: MercadoPagoSignatureParams & { secret: string | null | undefined },
    options: VerifyOptions = {}
): boolean {
    const { xSignature, xRequestId, dataId, secret } = params;
    const parsed = parseMercadoPagoSignatureHeader(xSignature);
    if (!parsed || !xRequestId || !dataId || !secret) return false;
    if (!isMercadoPagoTimestampFresh(parsed.ts, options)) return false;

    const expected = crypto
        .createHmac("sha256", secret)
        .update(buildMercadoPagoSignatureManifest(dataId, xRequestId, parsed.ts))
        .digest();
    const actual = Buffer.from(parsed.v1, "hex");
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function getMercadoPagoWebhookSecret(account: any): string | null {
    return account?.credentials?.mp_webhook_secret || account?.webhookSecret || null;
}

/**
 * Returns the first merchant account whose webhook secret validates the
 * signature (pure HMAC checks, no MercadoPago API calls), or null.
 */
export function findMercadoPagoAccountBySignature<T>(
    accounts: T[] | null | undefined,
    params: MercadoPagoSignatureParams,
    options: VerifyOptions = {}
): T | null {
    for (const account of accounts ?? []) {
        const secret = getMercadoPagoWebhookSecret(account);
        if (verifyMercadoPagoSignature({ ...params, secret }, options)) return account;
    }
    return null;
}

export function buildMercadoPagoNotificationUrl(baseUrl: string | undefined, tenantId: string): string | undefined {
    if (!baseUrl) return undefined;
    const url = new URL(baseUrl);
    url.searchParams.set(MERCADOPAGO_NOTIFICATION_TENANT_PARAM, tenantId);
    // Webhook format only (signed, carries data.id); no legacy unsigned IPN deliveries
    url.searchParams.set("source_news", "webhooks");
    return url.toString();
}
