/**
 * Tests for locale-aware sendEmail branch in executeSideEffects.
 *
 * Strategy: vi.mock both @moix197/mailer/server and @moix197/db/server so
 * no real DB or mailer is called.  resolveTenantLocaleById is mocked at the
 * module level via vi.mock("../resolveTenantLocaleById") so that the dynamic
 * import inside executeSideEffects is intercepted.
 *
 * DI-mock pattern consistent with existing tests in this package.
 */
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { makeFakeModel } from "./testFakes";
import { readProperty, type HookEmail } from "@moix197/helpers";
import { executeSideEffects } from "../../addValuesFromConfig";
import type { SendEmailSideEffect } from "../hookEngineTypes";

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

// Intercept the dynamic import("@moix197/mailer/server")
vi.mock("@moix197/mailer/server", () => ({
    handleEmailHook: vi.fn().mockResolvedValue(undefined),
}));

// Intercept the dynamic import("@moix197/db/server")
vi.mock("@moix197/db/server", () => ({
    getDataFromDb: vi.fn(),
    checkIfItemExistsOnDb: vi.fn(),
    addItemToDb: vi.fn(),
    updateItemFromDb: vi.fn(),
}));

// Intercept the dynamic import("../resolveTenantLocaleById")
vi.mock("../resolveTenantLocaleById", () => ({
    resolveTenantLocaleById: vi.fn().mockResolvedValue("en"),
}));

// ---------------------------------------------------------------------------
// Helpers to reach the mocks after they've been set up
// ---------------------------------------------------------------------------
async function getHandleEmailHook() {
    const mod = await import("@moix197/mailer/server");
    return vi.mocked(mod.handleEmailHook);
}

async function getResolveTenantLocaleById() {
    const mod = await import("../resolveTenantLocaleById");
    return vi.mocked(mod.resolveTenantLocaleById);
}

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------
function makeSendEmailSideEffect(
    emailOverrides: Partial<HookEmail> = {},
): SendEmailSideEffect {
    return {
        type: "sendEmail",
        recipients: { type: "self" },
        email: {
            subject: "Hello",
            body: "Welcome",
            ...emailOverrides,
        },
        sendingStrategy: undefined,
        condition: undefined,
        triggerFields: undefined,
    };
}

function makeContext(itemDataOverrides: Record<string, unknown> = {}) {
    return {
        itemData: {
            tenantId: "tenant_abc",
            ...itemDataOverrides,
        },
        changedFields: [],
        user: undefined,
        models: { tenants: makeFakeModel() },
    };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe("executeSideEffects — links in a sendEmail body", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("gives the site's address and the workspace's, which item values cannot replace", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.com/");
        const { getDataFromDb } = await import("@moix197/db/server");
        vi.mocked(getDataFromDb).mockResolvedValue([{ _id: "tenant_abc", slug: "acme" }]);

        await executeSideEffects([makeSendEmailSideEffect()], makeContext({ title: "T", tenantSlug: "rival", BASE_URL: "https://evil.example" }));

        const handleEmailHook = await getHandleEmailHook();
        const { itemData } = handleEmailHook.mock.lastCall![0];
        expect(itemData).toMatchObject({ title: "T", tenantId: "tenant_abc", BASE_URL: "https://app.example.com", tenantSlug: "acme" });
        expect(getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({ category: "tenants", data: { _id: "tenant_abc" } }));
    });

    it("still sends when the workspace cannot be read", async () => {
        const { getDataFromDb } = await import("@moix197/db/server");
        vi.mocked(getDataFromDb).mockRejectedValue(new Error("db down"));
        const handleEmailHook = await getHandleEmailHook();
        handleEmailHook.mockClear();
        await executeSideEffects([makeSendEmailSideEffect()], makeContext());
        expect(handleEmailHook).toHaveBeenCalledTimes(1);
    });
});

describe("executeSideEffects — sendEmail locale resolution", () => {
    beforeEach(async () => {
        vi.clearAllMocks();
        // Reset resolveTenantLocaleById default to "en"
        const resolve = await getResolveTenantLocaleById();
        resolve.mockResolvedValue("en");
    });

    it("calls handleEmailHook with a plain string subject when subject is already a string", async () => {
        const sideEffect = makeSendEmailSideEffect({ subject: "Plain subject" });
        const context = makeContext();

        await executeSideEffects([sideEffect], context);

        const handleEmailHook = await getHandleEmailHook();
        expect(handleEmailHook).toHaveBeenCalledTimes(1);
        expect(handleEmailHook).toHaveBeenCalledWith(
            expect.objectContaining({
                email: expect.objectContaining({
                    subject: "Plain subject",
                }),
            }),
        );
    });

    it("resolves {en,es} subject to Spanish string when tenant locale is 'es'", async () => {
        const resolve = await getResolveTenantLocaleById();
        resolve.mockResolvedValue("es");

        const sideEffect = makeSendEmailSideEffect({
            subject: { en: "Hello", es: "Hola" },
            body: { en: "Welcome", es: "Bienvenido" },
        });
        const context = makeContext();

        await executeSideEffects([sideEffect], context);

        const handleEmailHook = await getHandleEmailHook();
        expect(handleEmailHook).toHaveBeenCalledWith(
            expect.objectContaining({
                email: expect.objectContaining({
                    subject: "Hola",
                    body: "Bienvenido",
                }),
            }),
        );
    });

    it("resolves {en,es} subject to English string when tenant locale is 'en'", async () => {
        const resolve = await getResolveTenantLocaleById();
        resolve.mockResolvedValue("en");

        const sideEffect = makeSendEmailSideEffect({
            subject: { en: "Hello", es: "Hola" },
            body: { en: "Welcome", es: "Bienvenido" },
        });
        const context = makeContext();

        await executeSideEffects([sideEffect], context);

        const handleEmailHook = await getHandleEmailHook();
        expect(handleEmailHook).toHaveBeenCalledWith(
            expect.objectContaining({
                email: expect.objectContaining({
                    subject: "Hello",
                    body: "Welcome",
                }),
            }),
        );
    });

    it("handleEmailHook receives plain string subject — never an {en,es} object", async () => {
        const resolve = await getResolveTenantLocaleById();
        resolve.mockResolvedValue("es");

        const sideEffect = makeSendEmailSideEffect({
            subject: { en: "Hello", es: "Hola" },
        });
        const context = makeContext();

        await executeSideEffects([sideEffect], context);

        const handleEmailHook = await getHandleEmailHook();
        const [callArg] = handleEmailHook.mock.calls[0]!;
        expect(typeof readProperty(readProperty(callArg, "email"), "subject")).toBe("string");
    });

    it("falls back to English subject/body when locale resolution returns 'en' fallback — email is NOT suppressed", async () => {
        // resolveTenantLocaleById never throws (internal try/catch guarantees "en" fallback).
        // Simulate a DB-error scenario by having getDataFromDb fail — the function still resolves to "en".
        const resolve = await getResolveTenantLocaleById();
        resolve.mockResolvedValue("en"); // fallback from DB error scenario

        const sideEffect = makeSendEmailSideEffect({
            subject: { en: "Hello", es: "Hola" },
            body: { en: "Welcome", es: "Bienvenido" },
        });
        const context = makeContext();

        await executeSideEffects([sideEffect], context);

        const handleEmailHook = await getHandleEmailHook();
        // email was still sent (not suppressed)
        expect(handleEmailHook).toHaveBeenCalledTimes(1);
        // subject resolved to English fallback
        expect(handleEmailHook).toHaveBeenCalledWith(
            expect.objectContaining({
                email: expect.objectContaining({
                    subject: "Hello",
                    body: "Welcome",
                }),
            }),
        );
    });

    it("plain string subject passes through translateString unchanged (backward compat)", async () => {
        const sideEffect = makeSendEmailSideEffect({
            subject: "Your invite",
            body: "You have been invited",
        });
        const context = makeContext();

        await executeSideEffects([sideEffect], context);

        const handleEmailHook = await getHandleEmailHook();
        expect(handleEmailHook).toHaveBeenCalledWith(
            expect.objectContaining({
                email: expect.objectContaining({
                    subject: "Your invite",
                    body: "You have been invited",
                }),
            }),
        );
    });

    it("resolves tenantId from user.userTenant.tenantId._id when itemData.tenantId is absent", async () => {
        const resolve = await getResolveTenantLocaleById();
        resolve.mockResolvedValue("es");

        const sideEffect = makeSendEmailSideEffect({
            subject: { en: "Hello", es: "Hola" },
        });
        const context = {
            itemData: {}, // no tenantId on itemData
            changedFields: [],
            user: {
                userTenant: {
                    tenantId: {
                        _id: { toString: () => "tenant_xyz" },
                    },
                },
            },
            models: { tenants: makeFakeModel() },
        };

        await executeSideEffects([sideEffect], context);

        expect(resolve).toHaveBeenCalledWith(
            "tenant_xyz",
            expect.objectContaining({ models: context.models }),
        );
        const handleEmailHook = await getHandleEmailHook();
        expect(handleEmailHook).toHaveBeenCalledWith(
            expect.objectContaining({
                email: expect.objectContaining({ subject: "Hola" }),
            }),
        );
    });

    it("defaults to 'en' when no tenantId is resolvable — localizeFieldsForTenant called with empty string", async () => {
        // When no tenantId is available, tenantId resolves to "".
        // resolveTenantLocaleById is still called with "" and falls back to "en" (never throws).
        const resolve = await getResolveTenantLocaleById();
        resolve.mockResolvedValue("en"); // fallback: empty tenantId → "en"

        const sideEffect = makeSendEmailSideEffect({
            subject: { en: "Hello", es: "Hola" },
        });
        const context = {
            itemData: {}, // no tenantId
            changedFields: [],
            user: undefined,
            models: { tenants: makeFakeModel() },
        };

        await executeSideEffects([sideEffect], context);

        // resolveTenantLocaleById IS called with "" (never skipped — always delegates to helper)
        expect(resolve).toHaveBeenCalledWith(
            "",
            expect.objectContaining({ models: context.models }),
        );

        const handleEmailHook = await getHandleEmailHook();
        expect(handleEmailHook).toHaveBeenCalledWith(
            expect.objectContaining({
                email: expect.objectContaining({ subject: "Hello" }),
            }),
        );
    });
});
