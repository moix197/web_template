/**
 * Gmail OAuth tokens parked on a PWA bridge doc between the callback and the
 * claim: AES-256-GCM (same helper, keys and format as
 * `emailIntegrations.credentials`), key bound to the tenant and to this use.
 */
import { decryptCredentials, encryptCredentials, isRecord } from "@moix197/helpers";
import type { OAuthTokens } from "@moix197/email-integrations";

function encryptionKeys(): { masterKey: string; salt: string } {
    const masterKey = process.env.PAYMENT_ENCRYPTION_KEY;
    const salt = process.env.PAYMENT_ENCRYPTION_SALT;
    if (!masterKey || !salt) throw new Error("Missing encryption keys in environment variables");
    // Domain separation from the integration credentials themselves
    return { masterKey, salt: `${salt}_pwa_bridge` };
}

export function encryptGmailBridgeTokens(tokens: OAuthTokens, tenantId: string): string {
    const { masterKey, salt } = encryptionKeys();
    return encryptCredentials(tokens, masterKey, salt, tenantId);
}

/** The parked tokens, or null when missing / tampered / not decryptable. */
export function decryptGmailBridgeTokens(encrypted: string | undefined, tenantId: string): OAuthTokens | null {
    if (!encrypted) return null;
    const { masterKey, salt } = encryptionKeys();
    const value = decryptCredentials(encrypted, masterKey, salt, tenantId);
    if (!isRecord(value)) return null;
    const { accessToken, refreshToken, tokenExpiry } = value;
    if (typeof accessToken !== "string" || typeof refreshToken !== "string" || typeof tokenExpiry !== "number") {
        return null;
    }
    return { accessToken, refreshToken, tokenExpiry };
}
