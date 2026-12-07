import type { gmail_v1 } from "googleapis";
import { parseEmailAddress } from "../../helpers/emailAddress";

export interface NormalizedEmail {
    messageId: string;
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
    return { text, html, contentTypes: [...new Set(mimeTypes)] };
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
        // Gmail always returns an id for messages.get; "" fails the model's required check like a missing id would.
        messageId: message.id ?? "",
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
