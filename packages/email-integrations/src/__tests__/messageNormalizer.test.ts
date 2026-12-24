import { describe, it, expect } from "vitest";
import type { gmail_v1 } from "googleapis/build/src/apis/gmail/v1.js";
import { normalizeMessage, MAX_STORED_BODY_CHARS } from "../providers/gmail/messageNormalizer";
import { parseEmailAddress } from "../helpers/emailAddress";

// Helper: build a base64url-encoded body part
function b64url(text: string): string {
    return Buffer.from(text, "utf-8")
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=/g, "");
}

// Helper: build a minimal Gmail message object
function makeMessage(overrides: {
    id?: string;
    threadId?: string;
    snippet?: string;
    labelIds?: string[];
    headers?: { name: string; value: string }[];
    payload?: gmail_v1.Schema$MessagePart;
} = {}): gmail_v1.Schema$Message {
    return {
        id: overrides.id ?? "msg1",
        threadId: overrides.threadId ?? "thread1",
        snippet: overrides.snippet ?? "Hello world",
        labelIds: overrides.labelIds ?? ["INBOX"],
        payload: overrides.payload ?? {
            headers: overrides.headers ?? [
                { name: "From", value: "Alice <alice@example.com>" },
                { name: "To", value: "Bob <bob@example.com>" },
                { name: "Subject", value: "Test Subject" },
                { name: "Date", value: "Mon, 1 Jan 2024 12:00:00 +0000" },
                { name: "Message-ID", value: "<msg1@example.com>" },
            ],
            mimeType: "text/plain",
            body: { data: b64url("Hello, this is the body.") },
        },
    };
}

describe("normalizeMessage", () => {
    it("normalizes a full message correctly", () => {
        const msg = makeMessage();
        const result = normalizeMessage(msg, "99999");

        expect(result.messageId).toBe("msg1");
        expect(result.threadId).toBe("thread1");
        expect(result.historyId).toBe("99999");
        expect(result.from).toEqual({ name: "Alice", email: "alice@example.com" });
        expect(result.to).toEqual([{ name: "Bob", email: "bob@example.com" }]);
        expect(result.subject).toBe("Test Subject");
        expect(result.snippet).toBe("Hello world");
        expect(result.bodyText).toBe("Hello, this is the body.");
        expect(result.rawMetadata.labelIds).toEqual(["INBOX"]);
        expect(result.rawMetadata.rawHeaders.From).toBe("Alice <alice@example.com>");
        expect(result.rawMetadata.rawHeaders["Message-ID"]).toBe("<msg1@example.com>");
    });

    it("returns empty bodyText and bodyHtml when payload has no body data", () => {
        const msg = makeMessage({
            payload: {
                headers: [
                    { name: "From", value: "a@a.com" },
                    { name: "To", value: "b@b.com" },
                    { name: "Subject", value: "No body" },
                    { name: "Date", value: "Mon, 1 Jan 2024 12:00:00 +0000" },
                    { name: "Message-ID", value: "<x@x>" },
                ],
                mimeType: "text/plain",
                body: {},
            },
        });

        const result = normalizeMessage(msg, "1");
        expect(result.bodyText).toBe("");
        expect(result.bodyHtml).toBe("");
    });

    it("handles multipart messages with both text and html parts", () => {
        const msg = makeMessage({
            payload: {
                headers: [
                    { name: "From", value: "sender@example.com" },
                    { name: "To", value: "recipient@example.com" },
                    { name: "Subject", value: "Multipart" },
                    { name: "Date", value: "Mon, 1 Jan 2024 12:00:00 +0000" },
                    { name: "Message-ID", value: "<mp@x>" },
                ],
                mimeType: "multipart/alternative",
                body: {},
                parts: [
                    {
                        mimeType: "text/plain",
                        body: { data: b64url("Plain text body") },
                    },
                    {
                        mimeType: "text/html",
                        body: { data: b64url("<p>HTML body</p>") },
                    },
                ],
            },
        });

        const result = normalizeMessage(msg, "1");
        expect(result.bodyText).toBe("Plain text body");
        expect(result.bodyHtml).toBe("<p>HTML body</p>");
    });

    it("handles multiple recipients in To header", () => {
        const msg = makeMessage({
            headers: [
                { name: "From", value: "sender@example.com" },
                {
                    name: "To",
                    value: "Alice <alice@example.com>, Bob <bob@example.com>, charlie@example.com",
                },
                { name: "Subject", value: "Multi-to" },
                { name: "Date", value: "Mon, 1 Jan 2024 12:00:00 +0000" },
                { name: "Message-ID", value: "<m@x>" },
            ],
        });

        const result = normalizeMessage(msg, "1");
        expect(result.to).toHaveLength(3);
        expect(result.to[0]).toEqual({ name: "Alice", email: "alice@example.com" });
        expect(result.to[1]).toEqual({ name: "Bob", email: "bob@example.com" });
        expect(result.to[2]).toEqual({ name: "", email: "charlie@example.com" });
    });

    it("parses date header into a Date object", () => {
        const dateStr = "Tue, 15 Mar 2022 09:30:00 +0000";
        const msg = makeMessage({
            headers: [
                { name: "From", value: "a@a.com" },
                { name: "To", value: "b@b.com" },
                { name: "Subject", value: "Date test" },
                { name: "Date", value: dateStr },
                { name: "Message-ID", value: "<d@x>" },
            ],
        });

        const result = normalizeMessage(msg, "1");
        expect(result.receivedAt).toBeInstanceOf(Date);
        expect(result.receivedAt.getFullYear()).toBe(2022);
    });

    it("falls back to current date when Date header is missing", () => {
        const before = Date.now();
        const msg = makeMessage({
            headers: [
                { name: "From", value: "a@a.com" },
                { name: "To", value: "b@b.com" },
                { name: "Subject", value: "No date" },
                { name: "Message-ID", value: "<nd@x>" },
            ],
        });

        const result = normalizeMessage(msg, "1");
        expect(result.receivedAt).toBeInstanceOf(Date);
        expect(result.receivedAt.getTime()).toBeGreaterThanOrEqual(before);
    });

    it("truncates snippet to 200 characters", () => {
        const longSnippet = "A".repeat(300);
        const msg = makeMessage({ snippet: longSnippet });

        const result = normalizeMessage(msg, "1");
        expect(result.snippet).toHaveLength(200);
    });

    it("preserves snippet shorter than 200 characters", () => {
        const msg = makeMessage({ snippet: "Short" });
        const result = normalizeMessage(msg, "1");
        expect(result.snippet).toBe("Short");
    });

    it("handles quoted display name with angle brackets", () => {
        const msg = makeMessage({
            headers: [
                { name: "From", value: '"John Doe" <john@example.com>' },
                { name: "To", value: "b@b.com" },
                { name: "Subject", value: "Quoted name" },
                { name: "Date", value: "Mon, 1 Jan 2024 12:00:00 +0000" },
                { name: "Message-ID", value: "<q@x>" },
            ],
        });

        const result = normalizeMessage(msg, "1");
        expect(result.from.name).toBe("John Doe");
        expect(result.from.email).toBe("john@example.com");
    });

    it("handles bare email address with no display name", () => {
        const msg = makeMessage({
            headers: [
                { name: "From", value: "noreply@service.com" },
                { name: "To", value: "me@me.com" },
                { name: "Subject", value: "Bare" },
                { name: "Date", value: "Mon, 1 Jan 2024 12:00:00 +0000" },
                { name: "Message-ID", value: "<b@x>" },
            ],
        });

        const result = normalizeMessage(msg, "1");
        expect(result.from.name).toBe("");
        expect(result.from.email).toBe("noreply@service.com");
    });

    it("sets labelIds in rawMetadata from message", () => {
        const msg = makeMessage({ labelIds: ["INBOX", "UNREAD", "CATEGORY_PERSONAL"] });
        const result = normalizeMessage(msg, "1");
        expect(result.rawMetadata.labelIds).toEqual(["INBOX", "UNREAD", "CATEGORY_PERSONAL"]);
    });

    it("defaults to empty labelIds when message has none", () => {
        const msg = makeMessage();
        delete msg.labelIds;
        const result = normalizeMessage(msg, "1");
        expect(result.rawMetadata.labelIds).toEqual([]);
    });

    it("passes historyId through to result", () => {
        const msg = makeMessage();
        const result = normalizeMessage(msg, "555111");
        expect(result.historyId).toBe("555111");
    });
});

describe("normalizeMessage stored body cap", () => {
    function multipart(text: string, html: string): gmail_v1.Schema$MessagePart {
        return {
            headers: [{ name: "From", value: "Alice <alice@example.com>" }],
            mimeType: "multipart/alternative",
            parts: [
                { mimeType: "text/plain", body: { data: b64url(text) } },
                { mimeType: "text/html", body: { data: b64url(html) } },
            ],
        };
    }

    it("cuts attacker-sized bodyText and bodyHtml to MAX_STORED_BODY_CHARS", () => {
        const huge = "a".repeat(MAX_STORED_BODY_CHARS + 1000);
        const result = normalizeMessage(makeMessage({ payload: multipart(huge, `<p>${huge}</p>`) }), "1");
        expect(result.bodyText.length).toBe(MAX_STORED_BODY_CHARS);
        expect(result.bodyHtml.length).toBe(MAX_STORED_BODY_CHARS);
    });

    it("does not split a surrogate pair at the cut", () => {
        const text = "a".repeat(MAX_STORED_BODY_CHARS - 1) + "😀tail";
        const result = normalizeMessage(makeMessage({ payload: multipart(text, "") }), "1");
        expect(result.bodyText).toBe("a".repeat(MAX_STORED_BODY_CHARS - 1));
    });

    it("keeps normal bodies unchanged", () => {
        const result = normalizeMessage(makeMessage({ payload: multipart("hi", "<p>hi</p>") }), "1");
        expect(result.bodyText).toBe("hi");
        expect(result.bodyHtml).toBe("<p>hi</p>");
    });
});

describe("parseEmailAddress", () => {
    const legacy = (raw: string) => {
        const match = raw.match(/^(.*?)\s*<([^>]+)>$/);
        return match
            ? { name: match[1]!.trim().replace(/^"|"$/g, ""), email: match[2]!.trim() }
            : { name: "", email: raw.trim() };
    };

    it.each([
        "Alice <alice@example.com>",
        '"Smith, Bob" <bob@example.com>',
        "bare@example.com",
        "  spaced@example.com  ",
        "<only@example.com>",
        "A <b> <c@d.com>",
        "A <x<y@z.com>",
        "Name <>",
        "<>",
        ">",
        "",
        "Name\n <a@b.com>",
        "Name \n<a@b.com>",
        "\nName <a@b.com>",
        "Name <a@b.com> trailing",
        "Name <a\nb@c.com>",
    ])("matches the previous regex parser for %j", (raw) => {
        expect(parseEmailAddress(raw)).toEqual(legacy(raw));
    });

    it.each([
        ["< run", "<".repeat(200_000)],
        ["space run then <", " ".repeat(200_000) + "<"],
        ["space run then x", " ".repeat(200_000) + "x"],
        ["<a run", "<a".repeat(100_000) + ">"],
    ])("is linear on adversarial headers (%s)", (_name, raw) => {
        const started = performance.now();
        parseEmailAddress(raw);
        expect(performance.now() - started).toBeLessThan(200);
    });
});
