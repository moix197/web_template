import { describe, it, expect, vi, beforeEach } from "vitest";
import { notifyDisconnected } from "../providers/gmail/notifyDisconnected";

/**
 * C05 — Localize Gmail disconnect notification email.
 *
 * Tests that notifyDisconnected resolves the tenant locale via
 * resolveTenantLocaleById (injected as a dep) and passes a plain-string
 * subject and body in the correct language to sendEmails.
 *
 * DI-mock pattern: no real DB calls. resolveTenantLocaleById is injected
 * so callers can override it in tests without importing the real server-side
 * function.
 */

function makeDeps(overrides: {
    owners?: Array<{ _id: { toString(): string } }>;
    locale?: string;
    resolveLocaleImpl?: () => Promise<string>;
    sendEmailsImpl?: () => Promise<unknown>;
} = {}) {
    const owners = overrides.owners ?? [{ _id: { toString: () => "ut1" } }];
    const locale = overrides.locale ?? "en";

    return {
        tenantId: "tenant_abc123",
        getDataFromDb: vi.fn().mockResolvedValue(owners),
        sendEmails:
            overrides.sendEmailsImpl != null
                ? vi.fn().mockImplementation(overrides.sendEmailsImpl)
                : vi.fn().mockResolvedValue(undefined),
        models: { tenants: {}, userTenants: {} },
        resolveTenantLocaleById:
            overrides.resolveLocaleImpl != null
                ? vi.fn().mockImplementation(overrides.resolveLocaleImpl)
                : vi.fn().mockResolvedValue(locale),
    };
}

describe("notifyDisconnected — locale resolution (C05)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("calls resolveTenantLocaleById with the correct tenantId", async () => {
        const deps = makeDeps({ locale: "en" });

        await notifyDisconnected("tenant_abc123", "test@gmail.com", deps);

        expect(deps.resolveTenantLocaleById).toHaveBeenCalledWith(
            "tenant_abc123",
            expect.objectContaining({ models: deps.models })
        );
    });

    it("sends English subject and body when tenant locale is 'en'", async () => {
        const deps = makeDeps({ locale: "en" });

        await notifyDisconnected("tenant_abc123", "user@gmail.com", deps);

        expect(deps.sendEmails).toHaveBeenCalledWith(
            expect.objectContaining({
                subject: "Gmail connection disconnected",
                body: expect.stringContaining("Your Gmail account"),
            })
        );
        const call = deps.sendEmails.mock.calls[0][0];
        expect(call.body).toContain("<strong>user@gmail.com</strong>");
        expect(call.body).toContain("Please reconnect it from your dashboard");
    });

    it("sends Spanish subject and body when tenant locale is 'es'", async () => {
        const deps = makeDeps({ locale: "es" });

        await notifyDisconnected("tenant_abc123", "usuario@gmail.com", deps);

        expect(deps.sendEmails).toHaveBeenCalledWith(
            expect.objectContaining({
                subject: "Conexión de Gmail desconectada",
                body: expect.stringContaining("Tu cuenta de Gmail"),
            })
        );
        const call = deps.sendEmails.mock.calls[0][0];
        expect(call.body).toContain("<strong>usuario@gmail.com</strong>");
        expect(call.body).toContain("vuelve a conectarla desde tu panel de control");
    });

    it("Spanish strings contain no TODO placeholders", async () => {
        const deps = makeDeps({ locale: "es" });

        await notifyDisconnected("tenant_abc123", "x@gmail.com", deps);

        const call = deps.sendEmails.mock.calls[0][0];
        expect(call.subject).not.toMatch(/TODO/i);
        expect(call.body).not.toMatch(/TODO/i);
    });

    it("falls back to English when resolveTenantLocaleById throws (best-effort)", async () => {
        const deps = makeDeps({
            resolveLocaleImpl: async () => {
                throw new Error("DB unreachable");
            },
        });

        await notifyDisconnected("tenant_abc123", "err@gmail.com", deps);

        // Should still send, not propagate
        expect(deps.sendEmails).toHaveBeenCalledWith(
            expect.objectContaining({
                subject: "Gmail connection disconnected",
                body: expect.stringContaining("Your Gmail account"),
            })
        );
    });

    it("falls back to English for an unknown locale", async () => {
        const deps = makeDeps({ locale: "fr" });

        await notifyDisconnected("tenant_abc123", "fr@gmail.com", deps);

        const call = deps.sendEmails.mock.calls[0][0];
        expect(call.subject).toBe("Gmail connection disconnected");
        expect(call.body).toContain("Your Gmail account");
    });

    it("sends plain strings (not {en,es} objects) to sendEmails", async () => {
        const deps = makeDeps({ locale: "es" });

        await notifyDisconnected("tenant_abc123", "test@gmail.com", deps);

        const call = deps.sendEmails.mock.calls[0][0];
        expect(typeof call.subject).toBe("string");
        expect(typeof call.body).toBe("string");
    });

    it("does not send email when no owner exists", async () => {
        const deps = makeDeps({ owners: [] });

        await notifyDisconnected("tenant_abc123", "test@gmail.com", deps);

        expect(deps.sendEmails).not.toHaveBeenCalled();
        // locale resolution should not be called either since we return early
        expect(deps.resolveTenantLocaleById).not.toHaveBeenCalled();
    });

    it("does not propagate when sendEmails throws", async () => {
        const deps = makeDeps({
            locale: "en",
            sendEmailsImpl: async () => {
                throw new Error("SMTP failure");
            },
        });

        await expect(
            notifyDisconnected("tenant_abc123", "test@gmail.com", deps)
        ).resolves.toBeUndefined();
    });

    it("resolveTenantLocaleById is called exactly once per invocation", async () => {
        const deps = makeDeps({ locale: "es" });

        await notifyDisconnected("tenant_abc123", "once@gmail.com", deps);

        expect(deps.resolveTenantLocaleById).toHaveBeenCalledTimes(1);
    });
});
