import type { gmail_v1 } from "googleapis/build/src/apis/gmail/v1.js";
import { parseEmailAddress } from "../../helpers/emailAddress";

export interface NormalizedEmail {
    /** Gmail message id, passed through as returned (always set for messages.get). */
    messageId: string | null | undefined;
    threadId: string;
    from: { email: string; name: string };
    to: { email: string; name: string }[];
    subject: string;
    bodyText: string;
    bodyHtml: string;
    snippet: string;
    receivedAt: Date;
    historyId: string;
    rawMetadata: {
        labelIds: string[];
        rawHeaders: {
            From: string;
            To: string;
            Subject: string;
            "Message-ID": string;
            Date: string;
        };
        contentTypes: string[];
        listUnsubscribe?: string;
        listId?: string;
    };
}

function getHeader(headers: gmail_v1.Schema$MessagePartHeader[], name: string): string {
    return (
        headers.find(
            (h) => h.name?.toLowerCase() === name.toLowerCase()
        )?.value ?? ""
    );
}

/**
 * Stored bodyText / bodyHtml are cut to this many characters (no truncation
 * flag is stored). Generous: every reader caps further (AI prompts, HTML text
 * extraction), this only bounds what an attacker-sized email puts in Mongo.
 */
export const MAX_STORED_BODY_CHARS = 500_000;

function capStoredBody(body: string): string {
    if (body.length <= MAX_STORED_BODY_CHARS) return body;
    const code = body.charCodeAt(MAX_STORED_BODY_CHARS - 1);
    // Never leave half of a UTF-16 surrogate pair.
    return body.slice(0, code >= 0xd800 && code <= 0xdbff ? MAX_STORED_BODY_CHARS - 1 : MAX_STORED_BODY_CHARS);
}

function decodeBase64Url(data: string): string {
    return Buffer.from(
        data.replace(/-/g, "+").replace(/_/g, "/"),
        "base64"
    ).toString("utf-8");
}

function traversePayload(payload: gmail_v1.Schema$MessagePart | undefined): { text: string; html: string; contentTypes: string[] } {
    let text = "";
    let html = "";
    const mimeTypes: string[] = [];

    function traverse(part: gmail_v1.Schema$MessagePart | undefined): void {
        if (!part) return;
        if (part.mimeType) {
            mimeTypes.push(part.mimeType);
        }
        if (part.mimeType === "text/plain" && part.body?.data) {
            text = text || decodeBase64Url(part.body.data);
        } else if (part.mimeType === "text/html" && part.body?.data) {
            html = html || decodeBase64Url(part.body.data);
        }
        for (const sub of part.parts ?? []) {
            traverse(sub);
        }
    }

    traverse(payload);
    return { text: capStoredBody(text), html: capStoredBody(html), contentTypes: [...new Set(mimeTypes)] };
}

export function normalizeMessage(message: gmail_v1.Schema$Message, historyId: string): NormalizedEmail {
    const headers = message.payload?.headers ?? [];
    const fromRaw = getHeader(headers, "from");
    const toRaw = getHeader(headers, "to");
    const subject = getHeader(headers, "subject");
    const dateRaw = getHeader(headers, "date");
    const messageIdHeader = getHeader(headers, "message-id");

    const listUnsubscribeRaw = getHeader(headers, "list-unsubscribe");
    const listIdRaw = getHeader(headers, "list-id");

    const from = parseEmailAddress(fromRaw);
    const to = toRaw
        .split(",")
        .map((s: string) => parseEmailAddress(s.trim()))
        .filter((p: { email: string; name: string }) => p.email);

    const { text: bodyText, html: bodyHtml, contentTypes } = traversePayload(message.payload);
    const snippet = (message.snippet ?? "").slice(0, 200);
    const receivedAt = dateRaw ? new Date(dateRaw) : new Date();

    return {
        messageId: message.id,
        threadId: message.threadId ?? "",
        from,
        to,
        subject,
        bodyText,
        bodyHtml,
        snippet,
        receivedAt,
        historyId,
        rawMetadata: {
            labelIds: message.labelIds ?? [],
            rawHeaders: {
                From: fromRaw,
                To: toRaw,
                Subject: subject,
                "Message-ID": messageIdHeader,
                Date: dateRaw,
            },
            contentTypes,
            ...(listUnsubscribeRaw ? { listUnsubscribe: listUnsubscribeRaw } : {}),
            ...(listIdRaw ? { listId: listIdRaw } : {}),
        },
    };
}
