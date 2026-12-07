/**
 * i18n tests for subscription lifecycle trial emails.
 *
 * Tests the pure buildTrialExpiredContent() and buildTrialWarningContent()
 * builders for both locales. Both builders are exported and have no DB or
 * mailer dependencies — they call resolveTenantLanguage (mocked) and
 * translateString (mocked) internally.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    buildTrialExpiredContent,
    buildTrialWarningContent,
} from "../helpers/subscriptionLifecycle";

// ---------------------------------------------------------------------------
// Mock @moix197/i18n/server — resolveTenantLanguage
// ---------------------------------------------------------------------------

vi.mock("@moix197/i18n/server", () => ({
    resolveTenantLanguage: (tenant: { language?: string | null } | null | undefined) => {
        const lang = tenant?.language;
        if (lang === "es") return "es";
        return "en";
    },
}));

// ---------------------------------------------------------------------------
// Mock @moix197/server-helpers (dynamic import in createTrialNotification —
// pre-existing code, not in scope for this card; import path fixed from
// subpath to main barrel so Vite can resolve it)
// ---------------------------------------------------------------------------

vi.mock("@moix197/server-helpers", () => ({
    resolveRecipients: vi.fn().mockResolvedValue([]),
    getUserDisplay: vi.fn().mockResolvedValue({ name: "Test", email: "test@test.com" }),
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

const TENANT_NAME = "Acme Weddings";
const TENANT_SLUG = "acme-weddings";
const TENANT_ID = "tenant-1";
const RECIPIENT_NAME = "Jane Doe";
const DAYS_REMAINING = 7;
const EXPIRY_DATE = "2026-07-01";

// ---------------------------------------------------------------------------
// buildTrialExpiredContent tests
// ---------------------------------------------------------------------------

describe("buildTrialExpiredContent", () => {
    it("returns English subject when tenant has no language set (fallback)", () => {
        const tenant = makeTenant({ language: undefined });
        const content = buildTrialExpiredContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, tenant);
        expect(content.subject).toBe("Your free trial has expired");
    });

    it("returns English subject when tenant language is 'en'", () => {
        const tenant = makeTenant({ language: "en" });
        const content = buildTrialExpiredContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, tenant);
        expect(content.subject).toBe("Your free trial has expired");
    });

    it("returns Spanish subject when tenant language is 'es'", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildTrialExpiredContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, tenant);
        expect(content.subject).toBe("Tu período de prueba gratuito ha expirado");
    });

    it("returns English body containing expected English strings for 'en' locale", () => {
        const tenant = makeTenant({ language: "en" });
        const content = buildTrialExpiredContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, tenant);
        expect(content.body).toContain("Your Free Trial Has Expired");
        expect(content.body).toContain(`Hi ${RECIPIENT_NAME}`);
        expect(content.body).toContain(TENANT_NAME);
        expect(content.body).toContain("Upgrade to Restore Full Access");
        expect(content.body).toContain("Your workspace is now in read-only mode");
        expect(content.body).toContain("Need help? Contact our support team.");
    });

    it("returns Spanish body containing expected Spanish strings for 'es' locale", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildTrialExpiredContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, tenant);
        expect(content.body).toContain("Tu Período de Prueba Ha Expirado");
        expect(content.body).toContain(`Hola ${RECIPIENT_NAME}`);
        expect(content.body).toContain(TENANT_NAME);
        expect(content.body).toContain("Actualizar para Restaurar el Acceso Completo");
        expect(content.body).toContain("Tu espacio de trabajo está ahora en modo de solo lectura");
        expect(content.body).toContain("¿Necesitas ayuda? Contacta a nuestro equipo de soporte.");
    });

    it("returns plain strings (not objects) for both subject and body", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildTrialExpiredContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, tenant);
        expect(typeof content.subject).toBe("string");
        expect(typeof content.body).toBe("string");
    });

    it("falls back to English when tenant is null", () => {
        const content = buildTrialExpiredContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, null);
        expect(content.subject).toBe("Your free trial has expired");
    });

    it("EN body does not contain Spanish strings", () => {
        const tenant = makeTenant({ language: "en" });
        const content = buildTrialExpiredContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, tenant);
        expect(content.body).not.toContain("Hola");
        expect(content.body).not.toContain("Ha Expirado");
    });

    it("ES body does not contain English-only strings", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildTrialExpiredContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, tenant);
        expect(content.body).not.toContain("Hi Jane");
        expect(content.body).not.toContain("Has Expired");
    });
});

// ---------------------------------------------------------------------------
// buildTrialWarningContent tests
// ---------------------------------------------------------------------------

describe("buildTrialWarningContent", () => {
    it("returns English subject when tenant has no language set (fallback)", () => {
        const tenant = makeTenant({ language: undefined });
        const content = buildTrialWarningContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, DAYS_REMAINING, EXPIRY_DATE, tenant);
        expect(content.subject).toBe(`Your free trial expires in ${DAYS_REMAINING} days`);
    });

    it("returns English subject when tenant language is 'en'", () => {
        const tenant = makeTenant({ language: "en" });
        const content = buildTrialWarningContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, DAYS_REMAINING, EXPIRY_DATE, tenant);
        expect(content.subject).toBe(`Your free trial expires in ${DAYS_REMAINING} days`);
    });

    it("returns Spanish subject when tenant language is 'es'", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildTrialWarningContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, DAYS_REMAINING, EXPIRY_DATE, tenant);
        expect(content.subject).toBe(`Tu período de prueba gratuito expira en ${DAYS_REMAINING} días`);
    });

    it("returns English body containing expected English strings for 'en' locale", () => {
        const tenant = makeTenant({ language: "en" });
        const content = buildTrialWarningContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, DAYS_REMAINING, EXPIRY_DATE, tenant);
        expect(content.body).toContain("Your Free Trial Expires Soon");
        expect(content.body).toContain(`Hi ${RECIPIENT_NAME}`);
        expect(content.body).toContain(TENANT_NAME);
        expect(content.body).toContain(`${DAYS_REMAINING} days`);
        expect(content.body).toContain(EXPIRY_DATE);
        expect(content.body).toContain("View Plans & Upgrade");
        expect(content.body).toContain("Questions? Contact our support team.");
    });

    it("returns Spanish body containing expected Spanish strings for 'es' locale", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildTrialWarningContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, DAYS_REMAINING, EXPIRY_DATE, tenant);
        expect(content.body).toContain("Tu Período de Prueba Expira Pronto");
        expect(content.body).toContain(`Hola ${RECIPIENT_NAME}`);
        expect(content.body).toContain(TENANT_NAME);
        expect(content.body).toContain(`${DAYS_REMAINING} días`);
        expect(content.body).toContain(EXPIRY_DATE);
        expect(content.body).toContain("Ver Planes y Actualizar");
        expect(content.body).toContain("¿Preguntas? Contacta a nuestro equipo de soporte.");
    });

    it("returns plain strings (not objects) for both subject and body", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildTrialWarningContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, DAYS_REMAINING, EXPIRY_DATE, tenant);
        expect(typeof content.subject).toBe("string");
        expect(typeof content.body).toBe("string");
    });

    it("falls back to English when tenant is null", () => {
        const content = buildTrialWarningContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, DAYS_REMAINING, EXPIRY_DATE, null);
        expect(content.subject).toBe(`Your free trial expires in ${DAYS_REMAINING} days`);
    });

    it("subject contains daysRemaining for ES locale", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildTrialWarningContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, 3, EXPIRY_DATE, tenant);
        expect(content.subject).toContain("3");
        expect(content.subject).toContain("días");
    });

    it("EN body does not contain Spanish strings", () => {
        const tenant = makeTenant({ language: "en" });
        const content = buildTrialWarningContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, DAYS_REMAINING, EXPIRY_DATE, tenant);
        expect(content.body).not.toContain("Hola");
        expect(content.body).not.toContain("Expira Pronto");
    });

    it("ES body does not contain English-only strings", () => {
        const tenant = makeTenant({ language: "es" });
        const content = buildTrialWarningContent(TENANT_NAME, TENANT_SLUG, TENANT_ID, RECIPIENT_NAME, DAYS_REMAINING, EXPIRY_DATE, tenant);
        expect(content.body).not.toContain("Hi Jane");
        expect(content.body).not.toContain("Expires Soon");
    });
});

// ---------------------------------------------------------------------------
// HTML escaping of user-controlled names
// ---------------------------------------------------------------------------

describe("trial emails escape user-controlled values in the HTML body", () => {
    const EVIL_TENANT = `<script>alert(1)</script> "Bob" & Co`;
    const EVIL_BILL_TO = `<img src=x onerror=alert(1)> "Ann" & Sons`;
    const ESCAPED_TENANT = "&lt;script&gt;alert(1)&lt;/script&gt; &quot;Bob&quot; &amp; Co";
    const ESCAPED_BILL_TO = "&lt;img src=x onerror=alert(1)&gt; &quot;Ann&quot; &amp; Sons";

    const builders = {
        expired: (tenant: ReturnType<typeof makeTenant>) =>
            buildTrialExpiredContent(EVIL_TENANT, TENANT_SLUG, TENANT_ID, EVIL_BILL_TO, tenant),
        warning: (tenant: ReturnType<typeof makeTenant>) =>
            buildTrialWarningContent(EVIL_TENANT, TENANT_SLUG, TENANT_ID, EVIL_BILL_TO, DAYS_REMAINING, EXPIRY_DATE, tenant),
    };

    describe.each(Object.entries(builders))("%s", (_name, build) => {
        it.each(["en", "es"])("escapes tenant and bill-to names (%s)", (language) => {
            const content = build(makeTenant({ language }));
            expect(content.body).toContain(ESCAPED_TENANT);
            expect(content.body).toContain(ESCAPED_BILL_TO);
            expect(content.body).not.toContain("<script>");
            expect(content.body).not.toContain("<img");
        });

        it("keeps the subject free of HTML entities and line breaks", () => {
            const { subject } = build(makeTenant({ language: "en" }));
            expect(subject).not.toMatch(/&(amp|lt|gt|quot|#39);/);
            expect(subject).not.toMatch(/[\r\n]/);
        });
    });

    it("escapes the tenant slug inside the upgrade link", () => {
        const content = buildTrialExpiredContent(TENANT_NAME, `a"><b`, TENANT_ID, RECIPIENT_NAME, makeTenant());
        expect(content.body).toContain("/dashboard/a&quot;&gt;&lt;b/tenants/");
        expect(content.body).not.toContain(`a"><b`);
    });
});
