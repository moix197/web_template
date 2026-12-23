/**
 * i18n tests for workspace invite emails.
 *
 * Tests the pure buildInviteEmailContent() builder for both locales.
 * Tests that sendWorkspaceInviteEmail receives a plain string subject/body (not a locale object).
 *
 * sendWorkspaceInviteEmail is DI-mocked; no real mailer calls.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { buildInviteEmailContent } from "../helpers/inviteEmailContent";

// ---------------------------------------------------------------------------
// Mock @moix197/i18n/server — resolveTenantLanguage
// ---------------------------------------------------------------------------

vi.mock("@moix197/i18n/server", () => ({
    resolveTenantLanguage: (tenant: { language?: string } | null | undefined) => {
        const lang = tenant?.language;
        if (lang === "es") return "es";
        return "en";
    },
}));

// Mock the mailer to avoid SES/nodemailer side effects
vi.mock("../mailer", () => ({
    sendWorkspaceInviteEmail: vi.fn().mockResolvedValue({ messageId: "mock-id" }),
}));

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------

function makeTenant(overrides?: { language?: string; name?: string }) {
    return {
        _id: "tenant-1",
        tenantId: "tenant-1",
        name: overrides?.name ?? "Acme Weddings",
        language: overrides?.language,
    };
}

const APPROVE_URL = "https://app.example.com/dashboard/acceptinvite?tenantId=t1&token=abc123";
// The body is HTML, so "&" in the URL is entity-escaped.
const APPROVE_URL_HTML = APPROVE_URL.replace(/&/g, "&amp;");

// ---------------------------------------------------------------------------
// Pure builder tests
// ---------------------------------------------------------------------------

describe("buildInviteEmailContent", () => {
    it("returns English subject for tenant with no language set (fallback)", () => {
        const tenant = makeTenant({ language: undefined });
        const content = buildInviteEmailContent(tenant, APPROVE_URL);
        expect(content.subject).toBe("You're invited to join Acme Weddings");
    });

    it("returns English subject for tenant with language='en'", () => {
        const tenant = makeTenant({ language: "en" });
        const content = buildInviteEmailContent(tenant, APPROVE_URL);
        expect(content.subject).toBe("You're invited to join Acme Weddings");
    });

    it("returns Spanish subject for tenant with language='es'", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildInviteEmailContent(tenant, APPROVE_URL);
        expect(content.subject).toBe("Te invitaron a unirte a Acme Weddings");
    });

    it("returns English body containing 'Accept Invitation' for en locale", () => {
        const tenant = makeTenant({ language: "en" });
        const content = buildInviteEmailContent(tenant, APPROVE_URL);
        expect(content.body).toContain("Accept Invitation");
        expect(content.body).toContain(APPROVE_URL_HTML);
    });

    it("returns Spanish body containing 'Aceptar Invitación' for es locale", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildInviteEmailContent(tenant, APPROVE_URL);
        expect(content.body).toContain("Aceptar Invitación");
        expect(content.body).toContain(APPROVE_URL_HTML);
    });

    it("returns plain strings (not objects) for both subject and body", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildInviteEmailContent(tenant, APPROVE_URL);
        expect(typeof content.subject).toBe("string");
        expect(typeof content.body).toBe("string");
    });

    it("falls back to 'Workspace' when tenant name is absent", () => {
        const content = buildInviteEmailContent(null, APPROVE_URL);
        expect(content.subject).toBe("You're invited to join Workspace");
    });

    it("HTML-escapes the workspace name in the body (regression)", () => {
        const tenant = makeTenant({ name: `<img src=x onerror="alert(1)">` });
        const content = buildInviteEmailContent(tenant, APPROVE_URL);
        expect(content.body).not.toContain("<img");
        expect(content.body).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    });

    it("replaces a javascript: approve URL with a harmless href", () => {
        const content = buildInviteEmailContent(makeTenant(), "javascript:alert(1)");
        expect(content.body).not.toContain('href="javascript:');
    });

    it("includes workspaceName in the body", () => {
        const tenant = makeTenant({ language: "es", name: "Bodas Románticas" });
        const content = buildInviteEmailContent(tenant, APPROVE_URL);
        expect(content.body).toContain("Bodas Románticas");
    });
});

// ---------------------------------------------------------------------------
// sendWorkspaceInviteEmail receives plain strings — not locale objects
// ---------------------------------------------------------------------------

describe("sendWorkspaceInviteEmail receives plain-string subject/body", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("ES tenant: mock verifies subject is a plain Spanish string", async () => {
        const { sendWorkspaceInviteEmail } = await import("../mailer");

        const tenant = makeTenant({ language: "es" });
        const content = buildInviteEmailContent(tenant, APPROVE_URL);

        await sendWorkspaceInviteEmail({
            to: "guest@example.com",
            workspaceName: tenant.name,
            approveUrl: APPROVE_URL,
            subject: content.subject,
            body: content.body,
        });

        expect(sendWorkspaceInviteEmail).toHaveBeenCalledOnce();
        const call = (sendWorkspaceInviteEmail as ReturnType<typeof vi.fn>).mock.calls[0]![0];
        expect(call.subject).toBe("Te invitaron a unirte a Acme Weddings");
        expect(typeof call.subject).toBe("string");
        expect(typeof call.body).toBe("string");
    });

    it("EN tenant: mock verifies subject is a plain English string", async () => {
        const { sendWorkspaceInviteEmail } = await import("../mailer");

        const tenant = makeTenant({ language: "en" });
        const content = buildInviteEmailContent(tenant, APPROVE_URL);

        await sendWorkspaceInviteEmail({
            to: "guest@example.com",
            workspaceName: tenant.name,
            approveUrl: APPROVE_URL,
            subject: content.subject,
            body: content.body,
        });

        expect(sendWorkspaceInviteEmail).toHaveBeenCalledOnce();
        const call = (sendWorkspaceInviteEmail as ReturnType<typeof vi.fn>).mock.calls[0]![0];
        expect(call.subject).toBe("You're invited to join Acme Weddings");
        expect(typeof call.subject).toBe("string");
        expect(typeof call.body).toBe("string");
    });
});
