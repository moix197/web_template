/**
 * HTML-injection regression tests for custom-template emails, EmailBlocks and
 * QuickEmails. Queue/mailer side effects are mocked.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const queueCustomEmail = vi.fn().mockResolvedValue({ success: true, mode: "queue" });
const queueEmail = vi.fn().mockResolvedValue({ success: true, mode: "queue" });

vi.mock("../queueAdapter", () => ({
    queueEmail: (...args: unknown[]) => queueEmail(...args),
    queueCustomEmail: (...args: unknown[]) => queueCustomEmail(...args),
    queueWorkspaceInviteEmail: vi.fn(),
    queueVerificationEmail: vi.fn(),
}));

vi.mock("@moix197/observability/server", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

vi.mock("@moix197/server-helpers", () => ({
    getUserEmail: vi.fn(),
}));

import { sendEmails } from "../sendEmails";
import { sendEmailFromHook } from "../emailHelpers";
import { EmailBlocks, QuickEmails, buildBrandedEmail } from "../emailTemplates";

const XSS = `<img src=x onerror="alert(1)">`;
const XSS_ESCAPED = "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;";

function makeItemData(overrides: Record<string, unknown> = {}) {
    return { tenantId: "t1", title: XSS, userDisplay: { name: "Ann" }, ...overrides };
}

beforeEach(() => {
    queueCustomEmail.mockClear();
    queueEmail.mockClear();
});

describe("sendEmails custom template", () => {
    it("escapes item values in the HTML body but not in the subject", async () => {
        const result = await sendEmails({
            recipients: ["a@example.com"],
            subject: "New: {title}",
            body: "<h3>{title}</h3><p>Hi {userDisplay.name}</p>",
            template: "custom",
            strategy: "queue",
            itemData: makeItemData(),
            useBrandedTemplate: false,
        });

        expect(result.failed).toBe(0);
        const job = queueEmail.mock.calls[0]![0];
        expect(job.html).toBe(`<h3>${XSS_ESCAPED}</h3><p>Hi Ann</p>`);
        expect(job.html).not.toContain("<img");
        // Subjects are plain text headers: no HTML escaping (no double-escape).
        expect(job.subject).toBe(`New: ${XSS}`);
    });
});

describe("sendEmailFromHook custom template", () => {
    it("escapes item values in the HTML body", async () => {
        await sendEmailFromHook(
            "a@example.com",
            { template: "custom", subject: "S {title}", body: "<p>{title}</p>" },
            makeItemData(),
        );
        const args = queueCustomEmail.mock.calls[0]![0];
        expect(args.html).toBe(`<p>${XSS_ESCAPED}</p>`);
        expect(args.subject).toBe(`S ${XSS}`);
    });

    it("does not queue when the custom body is missing", async () => {
        const res = await sendEmailFromHook("a@example.com", { template: "custom", subject: "S" }, makeItemData());
        expect(res.success).toBe(false);
        expect(queueCustomEmail).not.toHaveBeenCalled();
    });
});

describe("EmailBlocks", () => {
    it("escapes text arguments", () => {
        const html = [
            EmailBlocks.heading(XSS, XSS),
            EmailBlocks.paragraph(XSS),
            EmailBlocks.infoBox(XSS),
            EmailBlocks.detailList([{ label: XSS, value: XSS }]),
            EmailBlocks.button(XSS, "https://ok.example.com"),
        ].join("");
        expect(html).not.toContain("<img");
        expect(html).toContain(XSS_ESCAPED);
    });

    it("blocks javascript: URLs in buttons", () => {
        expect(EmailBlocks.button("Go", "javascript:alert(1)")).toContain('href="#"');
    });

    it("html() keeps allow-listed rich text and strips scripts", () => {
        const html = EmailBlocks.html(`<strong>ok</strong><script>x()</script>`);
        expect(html).toContain("<strong>ok</strong>");
        expect(html).not.toContain("<script");
    });
});

describe("QuickEmails / buildBrandedEmail", () => {
    it("escapes task fields", () => {
        const html = QuickEmails.taskNotification({
            title: XSS,
            description: XSS,
            projectTitle: XSS,
            actionUrl: "https://app.example.com/t/1",
        });
        expect(html).not.toContain("<img");
        // Title goes through EmailBlocks.html → sanitizer re-serializes the escaped text.
        expect(html).toContain("<strong>&lt;img src=x onerror=");
    });

    it("escapes application item titles", () => {
        const html = QuickEmails.applicationStatus({ status: "accepted", itemTitle: XSS, itemType: "job" });
        expect(html).not.toContain("<img");
    });

    it("escapes branding options and rejects non-hex brand colors", () => {
        const html = buildBrandedEmail("<p>c</p>", {
            appName: XSS,
            brandColor: `red;}</style><script>`,
        });
        expect(html).not.toContain("<img");
        expect(html).not.toContain("<script");
        expect(html).toContain("#3b82f6");
    });
});
