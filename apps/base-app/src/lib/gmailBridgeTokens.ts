/**
 * Gmail OAuth tokens parked on a PWA bridge doc between the callback and the
 * claim: AES-256-GCM (same helper, keys and format as
 * `emailIntegrations.credentials`), key and AAD bound to the tenant AND the
 * bridge (`${tenantId}:${loginSessionId}`), so a ciphertext cannot be moved
 * to another bridge of the same tenant.
 */
import { decryptCredentials, encryptCredentials, isRecord, readProperty } from "@moix197/helpers";
import { getPaymentEncryptionKeys } from "@moix197/helpers/src/server/appSecrets";
import type { OAuthTokens } from "@moix197/email-integrations";

/** The bridge a parked ciphertext belongs to. */
export interface GmailBridgeBinding {
    tenantId: string;
    loginSessionId: string;
}

function encryptionKeys(): { masterKey: string; salt: string } {
    const keys = getPaymentEncryptionKeys();
    if (!keys) throw new Error("Missing encryption keys in environment variables");
    // Domain separation from the integration credentials themselves
    return { masterKey: keys.key, salt: `${keys.salt}_pwa_bridge` };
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
    gmailEmail?: string;
    gmailCredentials?: string;
}

/**
 * True when any tenant has a connected integration for this mailbox. System
 * level by email (as the Gmail push handler resolves mailboxes). Loaded on use.
 */
async function isGmailMailboxConnected(email: string): Promise<boolean> {
    const { getDataFromDb } = await import("@moix197/db/server");
    const { basicModels } = await import("@/data/models/models");
    const rows = await getDataFromDb({
        category: "emailIntegrations",
        data: { email, status: "connected" },
        models: basicModels,
    });
    return Array.isArray(rows) ? rows.length > 0 : !!rows;
}

/**
 * Google's revoke drops the WHOLE grant for this user + OAuth client, so it
 * would also kill a live integration's refresh token for the same mailbox
 * (e.g. a reconnect whose pairing code was mistyped). Revoke only when no
 * tenant has the mailbox connected; unknown mailbox or failed lookup: skip.
 */
async function mayRevokeGrant(
    email: string | undefined,
    isMailboxConnected: (email: string) => Promise<boolean>,
): Promise<boolean> {
    if (!email) return false;
    return !(await isMailboxConnected(email));
}

/**
 * Best effort: revoke at Google the grant behind tokens parked on a bridge
 * that is being revoked without ever being claimed, unless the mailbox is
 * connected in any tenant (the revoke would kill that live grant too). Never throws and never
 * logs token material (only the error name). Not reachable for TTL expiry:
 * MongoDB deletes expired docs without running app code.
 */
export async function revokeParkedGmailTokens(
    bridge: ParkedGmailBridge | null,
    revoke: (accessToken: string) => Promise<void> = revokeAtGoogle,
    isMailboxConnected: (email: string) => Promise<boolean> = isGmailMailboxConnected,
): Promise<void> {
    if (!bridge || bridge.provider !== "gmail" || !bridge.gmailCredentials || !bridge.gmailTenantId) return;
    try {
        const tokens = decryptGmailBridgeTokens(bridge.gmailCredentials, {
            tenantId: bridge.gmailTenantId,
            loginSessionId: bridge.loginSessionId,
        });
        if (!tokens) return;
        if (!(await mayRevokeGrant(bridge.gmailEmail, isMailboxConnected))) return;
        await revoke(tokens.accessToken);
    } catch (error) {
        console.error("[pwa-bridge] could not revoke parked Gmail tokens:", readProperty(error, "name"));
    }
}
