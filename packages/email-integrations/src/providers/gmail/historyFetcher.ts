import { gmail as gmailApi } from "./gmailApi";
import { buildGmailOAuth2Client } from "./client";
import { registerWatch } from "./watchManager";
import type { OAuthTokens } from "../../config";
import { getErrorField } from "../../helpers/errorFields";

function shouldIngestMessage(labelIds: string[], excludedLabels: string[]): boolean {
    return (
        labelIds.includes("INBOX") &&
        !labelIds.includes("SENT") &&
        !labelIds.includes("DRAFT") &&
        !labelIds.some(l => excludedLabels.includes(l))
    );
}

export interface FetchHistoryResult {
    messageIds: string[];
    watchUpdate?: {
        historyId: string;
        watchExpiry: Date;
        syncStatus: "needsResync" | "syncError";
    };
}

export async function fetchHistorySince(
    tokens: OAuthTokens,
    startHistoryId: string,
    excludedLabels: string[] = ["SPAM", "TRASH"]
): Promise<FetchHistoryResult> {
    const oauth2Client = buildGmailOAuth2Client();
    oauth2Client.setCredentials({
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
    });
    const gmail = gmailApi({ version: "v1", auth: oauth2Client });

    const messageIds: string[] = [];
    let pageToken: string | undefined;

    try {
        do {
            const res = await gmail.users.history.list({
                userId: "me",
                startHistoryId,
                historyTypes: ["messageAdded"],
                ...(pageToken ? { pageToken } : {}),
            });

            for (const record of res.data.history ?? []) {
                for (const added of record.messagesAdded ?? []) {
                    const labelIds = added.message?.labelIds ?? [];
                    if (shouldIngestMessage(labelIds, excludedLabels)) {
                        const messageId = added.message?.id;
                        if (!messageId) throw new Error("Gmail history entry has no message id");
                        messageIds.push(messageId);
                    }
                }
            }

            pageToken = res.data.nextPageToken ?? undefined;
        } while (pageToken);

        return { messageIds };
    } catch (err) {
        const statusCode = getErrorField(getErrorField(err, "response"), "status") ?? getErrorField(err, "code");
        if (statusCode === 404) {
            try {
                const watchResult = await registerWatch(tokens);
                return {
                    messageIds: [],
                    watchUpdate: {
                        historyId: watchResult.historyId,
                        watchExpiry: watchResult.watchExpiry,
                        syncStatus: "needsResync",
                    },
                };
            } catch {
                return {
                    messageIds: [],
                    watchUpdate: {
                        historyId: startHistoryId,
                        watchExpiry: new Date(0),
                        syncStatus: "syncError",
                    },
                };
            }
        }
        throw err;
    }
}
