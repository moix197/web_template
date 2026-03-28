import { google } from "googleapis";
import { buildGmailOAuth2Client } from "./client";
import type { OAuthTokens } from "../../config";

export interface SendGmailReplyParams {
    tokens: OAuthTokens;
    to: string;
    subject: string;
    body: string;
    inReplyTo: string;
    references: string;
    threadId: string;
}

export interface SendGmailReplyResult {
    messageId: string;
}

function buildRfc2822Message(params: {
    to: string;
    subject: string;
    body: string;
    inReplyTo: string;
    references: string;
}): string {
    const subject = params.subject.startsWith("Re:") ? params.subject : `Re: ${params.subject}`;
    const lines = [
        `To: ${params.to}`,
        `Subject: ${subject}`,
        `In-Reply-To: ${params.inReplyTo}`,
        `References: ${params.references}`,
        "MIME-Version: 1.0",
        "Content-Type: text/plain; charset=UTF-8",
        "",
        params.body,
    ];
    return lines.join("\r\n");
}

function encodeBase64Url(raw: string): string {
    return Buffer.from(raw).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sendGmailReply(params: SendGmailReplyParams): Promise<SendGmailReplyResult> {
    const { tokens, to, subject, body, inReplyTo, references, threadId } = params;

    const oauth2Client = buildGmailOAuth2Client();
    oauth2Client.setCredentials({
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
    });

    const gmail = google.gmail({ version: "v1", auth: oauth2Client });
    const raw = buildRfc2822Message({ to, subject, body, inReplyTo, references });
    const encodedMessage = encodeBase64Url(raw);

    const response = await gmail.users.messages.send({
        userId: "me",
        requestBody: {
            raw: encodedMessage,
            threadId,
        },
    });

    const messageId = response.data.id;
    if (!messageId) {
        throw new Error("Gmail send returned no message ID");
    }

    return { messageId };
}
