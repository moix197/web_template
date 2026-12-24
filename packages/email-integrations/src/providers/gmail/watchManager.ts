import { gmail as gmailApi } from "./gmailApi";
import { buildGmailOAuth2Client } from "./client";
import { getEmailIntegrationsConfig } from "../../config";
import type { OAuthTokens } from "../../config";

export interface WatchResult {
    historyId: string;
    watchExpiry: Date;
}

export async function registerWatch(tokens: OAuthTokens): Promise<WatchResult> {
    const cfg = getEmailIntegrationsConfig();
    const oauth2Client = buildGmailOAuth2Client();
    oauth2Client.setCredentials({
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
    });
    const gmail = gmailApi({ version: "v1", auth: oauth2Client });
    const res = await gmail.users.watch({
        userId: "me",
        requestBody: {
            topicName: cfg.gmail.pubsubTopic,
            labelIds: ["INBOX"],
        },
    });
    if (!res.data.historyId || !res.data.expiration) {
        throw new Error("Invalid watch response from Gmail API");
    }
    return {
        historyId: res.data.historyId,
        watchExpiry: new Date(Number(res.data.expiration)),
    };
}

export async function renewWatch(tokens: OAuthTokens): Promise<WatchResult> {
    return registerWatch(tokens);
}
