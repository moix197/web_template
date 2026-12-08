/**
 * Gmail OAuth tokens parked on a PWA bridge doc between the callback and the
 * claim: AES-256-GCM (same helper, keys and format as
 * `emailIntegrations.credentials`), key and AAD bound to the tenant AND the
 * bridge (`${tenantId}:${loginSessionId}`), so a ciphertext cannot be moved
 * to another bridge of the same tenant.
 */
import { decryptCredentials, encryptCredentials, isRecord } from "@moix197/helpers";
import type { OAuthTokens } from "@moix197/email-integrations";

/** The bridge a parked ciphertext belongs to. */
export interface GmailBridgeBinding {
    tenantId: string;
    loginSessionId: string;
}

function encryptionKeys(): { masterKey: string; salt: string } {
    const masterKey = process.env.PAYMENT_ENCRYPTION_KEY;
    const salt = process.env.PAYMENT_ENCRYPTION_SALT;
    if (!masterKey || !salt) throw new Error("Missing encryption keys in environment variables");
    // Domain separation from the integration credentials themselves
    return { masterKey, salt: `${salt}_pwa_bridge` };
}

function bindingContext(binding: GmailBridgeBinding): string {
    return `${binding.tenantId}:${binding.loginSessionId}`;
}

export function encryptGmailBridgeTokens(tokens: OAuthTokens, binding: GmailBridgeBinding): string {
    const { masterKey, salt } = encryptionKeys();
    return encryptCredentials(tokens, masterKey, salt, bindingContext(binding));
}

/** The parked tokens, or null when missing / tampered / from another bridge. */
export function decryptGmailBridgeTokens(
    encrypted: string | undefined,
    binding: GmailBridgeBinding,
): OAuthTokens | null {
    if (!encrypted) return null;
    const { masterKey, salt } = encryptionKeys();
    const value = decryptCredentials(encrypted, masterKey, salt, bindingContext(binding));
    if (!isRecord(value)) return null;
    const { accessToken, refreshToken, tokenExpiry } = value;
    if (typeof accessToken !== "string" || typeof refreshToken !== "string" || typeof tokenExpiry !== "number") {
        return null;
    }
    return { accessToken, refreshToken, tokenExpiry };
}

// Loaded on use: importing this module must not pull the Google client in
async function revokeAtGoogle(accessToken: string): Promise<void> {
    const { setupEmailIntegrations } = await import("@/config/setupEmailIntegrations");
    const { revokeToken } = await import("@moix197/email-integrations/server");
    setupEmailIntegrations();
    await revokeToken(accessToken);
}

/** Bridge fields needed to find and revoke its parked tokens. */
export interface ParkedGmailBridge {
    provider: string;
    loginSessionId: string;
    gmailTenantId?: string;
    gmailCredentials?: string;
}

/**
 * Best effort: revoke at Google the grant behind tokens parked on a bridge
 * that is being revoked without ever being claimed. Never throws and never
 * logs token material (only the error name). Not reachable for TTL expiry:
 * MongoDB deletes expired docs without running app code.
 */
export async function revokeParkedGmailTokens(
    bridge: ParkedGmailBridge | null,
    revoke: (accessToken: string) => Promise<void> = revokeAtGoogle,
): Promise<void> {
    if (!bridge || bridge.provider !== "gmail" || !bridge.gmailCredentials || !bridge.gmailTenantId) return;
    try {
        const tokens = decryptGmailBridgeTokens(bridge.gmailCredentials, {
            tenantId: bridge.gmailTenantId,
            loginSessionId: bridge.loginSessionId,
        });
        if (!tokens) return;
        await revoke(tokens.accessToken);
    } catch (error) {
        console.error("[pwa-bridge] could not revoke parked Gmail tokens:", (error as Error)?.name);
    }
}
