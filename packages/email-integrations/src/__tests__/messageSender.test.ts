import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock googleapis and client before imports
const mockSend = vi.fn();
vi.mock("googleapis", () => ({
    google: {
        gmail: vi.fn(() => ({
            users: {
                messages: {
                    send: mockSend,
                },
            },
        })),
    },
}));

const mockSetCredentials = vi.fn();
vi.mock("../providers/gmail/client", () => ({
    buildGmailOAuth2Client: vi.fn(() => ({
        setCredentials: mockSetCredentials,
    })),
}));

import { sendGmailReply } from "../providers/gmail/messageSender";
import type { SendGmailReplyParams } from "../providers/gmail/messageSender";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeParams(overrides: Partial<SendGmailReplyParams> = {}): SendGmailReplyParams {
    return {
        tokens: { accessToken: "acc_token", refreshToken: "ref_token", tokenExpiry: Date.now() + 3600_000 },
        to: "client@example.com",
        subject: "Wedding inquiry",
        body: "Thank you for your inquiry.",
        inReplyTo: "<msg-001@gmail.com>",
        references: "<msg-001@gmail.com>",
        threadId: "thread_abc",
        ...overrides,
    };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("sendGmailReply", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockSend.mockResolvedValue({ data: { id: "sent_msg_123" } });
    });

    it.each(["me@a.com, third@b.com", "me@a.com;third@b.com", "<me@a.com>", "me@a.com\r\nBcc: x@b.com", "a b@c.com"])(
        "refuses to send to a recipient that is not exactly one address (%j)",
        async (to) => {
            await expect(sendGmailReply(makeParams({ to }))).rejects.toThrow(/not a single valid email address/);
            expect(mockSend).not.toHaveBeenCalled();
        },
    );

    it("sends a reply and returns the message ID on happy path", async () => {
        const result = await sendGmailReply(makeParams());

        expect(result).toEqual({ messageId: "sent_msg_123" });
        expect(mockSend).toHaveBeenCalledOnce();
        expect(mockSend).toHaveBeenCalledWith(
            expect.objectContaining({
                userId: "me",
                requestBody: expect.objectContaining({
                    threadId: "thread_abc",
                    raw: expect.any(String),
                }),
            }),            expect.anything(),
        );
    });

    it("sets OAuth credentials from tokens", async () => {
        const tokens = { accessToken: "my_access", refreshToken: "my_refresh", tokenExpiry: Date.now() };
        await sendGmailReply(makeParams({ tokens }));

        expect(mockSetCredentials).toHaveBeenCalledWith({
            access_token: "my_access",
            refresh_token: "my_refresh",
        });
    });

    // ─── RFC 2822 message format ──────────────────────────────────────────────

    it("produces RFC 2822 message with In-Reply-To and References headers", async () => {
        await sendGmailReply(makeParams());

        const rawEncoded = mockSend.mock.calls[0]![0].requestBody.raw;
        const rawDecoded = Buffer.from(rawEncoded, "base64").toString("utf-8");

        expect(rawDecoded).toContain("In-Reply-To: <msg-001@gmail.com>");
        expect(rawDecoded).toContain("References: <msg-001@gmail.com>");
        expect(rawDecoded).toContain("MIME-Version: 1.0");
        expect(rawDecoded).toContain("Content-Type: text/plain; charset=UTF-8");
    });

    it("includes To header in RFC 2822 message", async () => {
        await sendGmailReply(makeParams({ to: "someone@test.com" }));

        const rawDecoded = Buffer.from(mockSend.mock.calls[0]![0].requestBody.raw, "base64").toString("utf-8");
        expect(rawDecoded).toContain("To: someone@test.com");
    });

    it("includes body in RFC 2822 message", async () => {
        await sendGmailReply(makeParams({ body: "Hello, this is the reply body." }));

        const rawDecoded = Buffer.from(mockSend.mock.calls[0]![0].requestBody.raw, "base64").toString("utf-8");
        expect(rawDecoded).toContain("Hello, this is the reply body.");
    });

    // ─── Re: prefix ──────────────────────────────────────────────────────────

    it("prepends Re: to subject when not already present", async () => {
        await sendGmailReply(makeParams({ subject: "Wedding inquiry" }));

        const rawDecoded = Buffer.from(mockSend.mock.calls[0]![0].requestBody.raw, "base64").toString("utf-8");
        expect(rawDecoded).toContain("Subject: Re: Wedding inquiry");
    });

    it("does NOT double-prepend Re: when subject already starts with Re:", async () => {
        await sendGmailReply(makeParams({ subject: "Re: Wedding inquiry" }));

        const rawDecoded = Buffer.from(mockSend.mock.calls[0]![0].requestBody.raw, "base64").toString("utf-8");
        expect(rawDecoded).toContain("Subject: Re: Wedding inquiry");
        expect(rawDecoded).not.toContain("Subject: Re: Re:");
    });

    // ─── Base64url encoding ──────────────────────────────────────────────────

    it("base64url-encodes the raw message (no +, /, or trailing =)", async () => {
        await sendGmailReply(makeParams());

        const rawEncoded: string = mockSend.mock.calls[0]![0].requestBody.raw;
        expect(rawEncoded).not.toMatch(/[+/=]/);
    });

    // ─── Error handling ──────────────────────────────────────────────────────

    it("throws when Gmail API returns no message ID", async () => {
        mockSend.mockResolvedValue({ data: { id: null } });

        await expect(sendGmailReply(makeParams())).rejects.toThrow("Gmail send returned no message ID");
    });

    it("throws when Gmail API returns empty data", async () => {
        mockSend.mockResolvedValue({ data: {} });

        await expect(sendGmailReply(makeParams())).rejects.toThrow("Gmail send returned no message ID");
    });

    it("propagates Gmail API errors", async () => {
        mockSend.mockRejectedValue(new Error("403 Forbidden"));

        await expect(sendGmailReply(makeParams())).rejects.toThrow("403 Forbidden");
    });

    // ─── Threading ───────────────────────────────────────────────────────────

    it("passes threadId in requestBody for threading", async () => {
        await sendGmailReply(makeParams({ threadId: "thread_xyz" }));

        expect(mockSend).toHaveBeenCalledWith(
            expect.objectContaining({
                requestBody: expect.objectContaining({
                    threadId: "thread_xyz",
                }),
            }),
            expect.anything(),
        );
    });

    // ─── Header injection / timeout ──────────────────────────────────────────

    it("strips CR/LF from inbound-derived header values (no header injection)", async () => {
        await sendGmailReply(
            makeParams({
                subject: "Hi\r\nBcc: attacker@evil.com",
                // A CR/LF `to` is refused outright (see the recipient test above).
                inReplyTo: "<m@x>\r\nBcc: attacker@evil.com",
                references: "<m@x>\nX-Evil: 1",
            }),
        );

        const rawDecoded = Buffer.from(mockSend.mock.calls[0]![0].requestBody.raw, "base64").toString("utf-8");
        const headerLines = rawDecoded.split("\r\n\r\n")[0]!.split("\r\n");
        expect(headerLines.some((l) => /^Bcc:/i.test(l))).toBe(false);
        expect(headerLines.some((l) => /^X-Evil:/i.test(l))).toBe(false);
        expect(headerLines).toContain("Subject: Re: Hi Bcc: attacker@evil.com");
    });

    it("bounds the Gmail send call with a request timeout", async () => {
        await sendGmailReply(makeParams());
        expect(mockSend.mock.calls[0]![1]).toEqual({ timeout: 30_000 });
    });
});
