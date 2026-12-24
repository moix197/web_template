import { gmail as gmailApi } from "./gmailApi";
import { buildGmailOAuth2Client } from "./client";
import type { OAuthTokens } from "../../config";
import { isSingleEmailAddress } from "../../helpers/emailAddress";

export const INVALID_REPLY_RECIPIENT_MESSAGE =
    "The sender address is not a single valid email address; the reply was not sent";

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

/** Bounded so a hung Gmail call can't hold the send claim / worker slot indefinitely. */
const GMAIL_SEND_TIMEOUT_MS = 30_000;

/**
 * Header values come from the inbound email (sender, subject, Message-ID).
 * Strip CR/LF so a crafted value can't inject extra headers (e.g. Bcc).
 */
function toHeaderValue(value: string): string {
    return value.replace(/[\r\n]+/g, " ").trim();
}

function buildRfc2822Message(params: {
    to: string;
    subject: string;
    body: string;
    inReplyTo: string;
    references: string;
}): string {
    const cleanSubject = toHeaderValue(params.subject);
    const subject = cleanSubject.startsWith("Re:") ? cleanSubject : `Re: ${cleanSubject}`;
    const lines = [
        `To: ${toHeaderValue(params.to)}`,
        `Subject: ${subject}`,
        `In-Reply-To: ${toHeaderValue(params.inReplyTo)}`,
        `References: ${toHeaderValue(params.references)}`,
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
    // `to` comes from the inbound From header: exactly one addr-spec or no send.
    if (!isSingleEmailAddress(to)) {
        throw new Error(INVALID_REPLY_RECIPIENT_MESSAGE);
    }

    const oauth2Client = buildGmailOAuth2Client();
    oauth2Client.setCredentials({
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
    });

    const gmail = gmailApi({ version: "v1", auth: oauth2Client });
    const raw = buildRfc2822Message({ to, subject, body, inReplyTo, references });
    const encodedMessage = encodeBase64Url(raw);

    const response = await gmail.users.messages.send(
        {
            userId: "me",
            requestBody: {
                raw: encodedMessage,
                threadId,
            },
        },
        { timeout: GMAIL_SEND_TIMEOUT_MS },
    );

    const messageId = response.data.id;
    if (!messageId) {
        throw new Error("Gmail send returned no message ID");
    }

    return { messageId };
}
