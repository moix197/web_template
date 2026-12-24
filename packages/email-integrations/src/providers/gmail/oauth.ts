import { gmail as gmailApi } from "./gmailApi";
import type { OAuthTokens, TokenRefreshResult } from "../../config";
import { getEmailIntegrationsConfig } from "../../config";
import { buildGmailOAuth2Client } from "./client";
import { isPermanentOAuthError } from "../../helpers/token";
import { getErrorField } from "../../helpers/errorFields";

/** Google's OAuth error code (`response.data.error`), else the error message (strings in practice). */
function readOAuthErrorMessage(err: unknown): unknown {
    const oauthError = getErrorField(getErrorField(getErrorField(err, "response"), "data"), "error");
    return oauthError ?? getErrorField(err, "message") ?? String(err);
}

/**
 * Same `.includes` lookup the untyped code did: a value without an `includes`
 * method throws the TypeError it always threw.
 */
function toSearchable(value: unknown): { includes(code: string): unknown } {
    if (typeof value === "string") return value;
    const includes: unknown = value == null ? undefined : Reflect.get(Object(value), "includes");
    if (typeof includes !== "function") throw new TypeError("error.includes is not a function");
    return { includes: (code: string) => Reflect.apply(includes, value, [code]) };
}

const GMAIL_SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.modify",
];

export function generateAuthUrl(state: string): string {
    const oauth2Client = buildGmailOAuth2Client();
    return oauth2Client.generateAuthUrl({
        access_type: "offline",
        scope: GMAIL_SCOPES,
        state,
        prompt: "consent",
    });
}

export async function exchangeCodeForTokens(code: string): Promise<OAuthTokens> {
    const oauth2Client = buildGmailOAuth2Client();
    const { tokens } = await oauth2Client.getToken(code);
    if (!tokens.access_token || !tokens.refresh_token) {
        throw new Error("Missing tokens in OAuth exchange response");
    }
    return {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        tokenExpiry: tokens.expiry_date ?? Date.now() + 3600 * 1000,
    };
}

export async function refreshAccessToken(refreshToken: string): Promise<TokenRefreshResult> {
    const oauth2Client = buildGmailOAuth2Client();
    oauth2Client.setCredentials({ refresh_token: refreshToken });
    try {
        const { credentials } = await oauth2Client.refreshAccessToken();
        if (!credentials.access_token) {
            return { ok: false, permanent: false, error: "No access token returned" };
        }
        return {
            ok: true,
            tokens: {
                accessToken: credentials.access_token,
                refreshToken: credentials.refresh_token ?? refreshToken,
                tokenExpiry: credentials.expiry_date ?? Date.now() + 3600 * 1000,
            },
        };
    } catch (err) {
        const message = readOAuthErrorMessage(err);
        const permanent = isPermanentOAuthError(toSearchable(message));
        return { ok: false, permanent, error: message };
    }
}

export async function revokeToken(accessToken: string): Promise<void> {
    const oauth2Client = buildGmailOAuth2Client();
    oauth2Client.setCredentials({ access_token: accessToken });
    await oauth2Client.revokeCredentials();
}

export async function getConnectedEmail(accessToken: string): Promise<string> {
    const oauth2Client = buildGmailOAuth2Client();
    oauth2Client.setCredentials({ access_token: accessToken });
    const gmail = gmailApi({ version: "v1", auth: oauth2Client });
    const profile = await gmail.users.getProfile({ userId: "me" });
    return profile.data.emailAddress ?? "";
}
