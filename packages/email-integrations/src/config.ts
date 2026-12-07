export interface OAuthTokens {
    accessToken: string;
    refreshToken: string;
    tokenExpiry: number; // Unix timestamp ms
}

export interface EmailIntegrationsConfig {
    gmail: {
        clientId: string;
        clientSecret: string;
        redirectUri: string;
        pubsubTopic: string;
        pubsubAudience: string;
        pubsubServiceAccount: string;
    };
    stateSecret: string;
    encryptionKey: string;
    encryptionSalt: string;
    ingestionFilters?: {
        hardExcludeLabels: string[];  // default: ["SPAM", "TRASH"]
        softExcludeLabels: string[];  // default: [] (OFF)
    };
}

export type TokenRefreshResult =
    | { ok: true; tokens: OAuthTokens }
    /** `error` is Google's OAuth error code or the error message; a string in practice, passed through unchecked. */
    | { ok: false; permanent: boolean; error: unknown };

let config: EmailIntegrationsConfig | null = null;

export function setEmailIntegrationsConfig(cfg: EmailIntegrationsConfig): void {
    config = cfg;
}

export function getEmailIntegrationsConfig(): EmailIntegrationsConfig {
    if (!config) throw new Error("EmailIntegrations config not initialized. Call setEmailIntegrationsConfig() first.");
    return config;
}
