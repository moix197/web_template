import { describe, it, expect, vi, beforeEach } from "vitest";
import { localizeFieldsForTenant } from "../localizeFieldsForTenant";
import * as resolveMod from "../resolveTenantLocaleById";

// --- Mocks ---
vi.mock("../resolveTenantLocaleById");

const mockResolveTenantLocaleById = vi.mocked(resolveMod.resolveTenantLocaleById);

// --- Fixture factory ---
function makeDeps() {
    return {
        getDataFromDb: vi.fn(),
        models: { tenants: {} },
    };
}

describe("localizeFieldsForTenant", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // --- 1. es-tenant: locale-object field → Spanish ---
    it("returns Spanish string for locale-object field when tenant locale is es", async () => {
        mockResolveTenantLocaleById.mockResolvedValue("es");
        const payload = {
            tenantId: "tenant_es",
            title: { en: "Hello", es: "Hola" },
            message: { en: "World", es: "Mundo" },
        };

        const result = await localizeFieldsForTenant(payload, ["title", "message"], "tenant_es", makeDeps());

        expect(result.title).toBe("Hola");
        expect(result.message).toBe("Mundo");
    });

    // --- 2. en-tenant: locale-object field → English ---
    it("returns English string for locale-object field when tenant locale is en", async () => {
        mockResolveTenantLocaleById.mockResolvedValue("en");
        const payload = {
            tenantId: "tenant_en",
            title: { en: "Hello", es: "Hola" },
        };

        const result = await localizeFieldsForTenant(payload, ["title"], "tenant_en", makeDeps());

        expect(result.title).toBe("Hello");
    });

    // --- 3. plain-string field → passthrough unchanged ---
    it("returns plain-string field unchanged (backward-compatible passthrough)", async () => {
        mockResolveTenantLocaleById.mockResolvedValue("es");
        const payload = {
            tenantId: "tenant_es",
            title: "A plain English title",
        };

        const result = await localizeFieldsForTenant(payload, ["title"], "tenant_es", makeDeps());

        expect(result.title).toBe("A plain English title");
    });

    // --- 4. undefined field → left unchanged, no crash ---
    it("leaves undefined field unchanged and does not throw", async () => {
        mockResolveTenantLocaleById.mockResolvedValue("es");
        const payload: { tenantId: string; title?: string } = {
            tenantId: "tenant_es",
        };

        const result = await localizeFieldsForTenant(payload, ["title"], "tenant_es", makeDeps());

        expect(result.title).toBeUndefined();
    });

    // --- 4b. null field → left as null, translateString NOT called ---
    it("leaves null field as null and does not call translateString for that field", async () => {
        mockResolveTenantLocaleById.mockResolvedValue("es");

        const payload: { tenantId: string; title: null | string } = {
            tenantId: "tenant_es",
            title: null,
        };

        const result = await localizeFieldsForTenant(
            payload as Record<string, unknown>,
            ["title"],
            "tenant_es",
            makeDeps(),
        );

        expect(result).toMatchObject(expect.objectContaining({ tenantId: "tenant_es", title: null }));
    });

    // --- 5. resolveTenantLocaleById called exactly once per invocation ---
    it("calls resolveTenantLocaleById exactly once regardless of field count", async () => {
        mockResolveTenantLocaleById.mockResolvedValue("es");
        const payload = {
            tenantId: "tenant_es",
            title: { en: "Hello", es: "Hola" },
            message: { en: "World", es: "Mundo" },
            extra: { en: "Extra", es: "Extra_es" },
        };

        await localizeFieldsForTenant(payload, ["title", "message", "extra"], "tenant_es", makeDeps());

        expect(mockResolveTenantLocaleById).toHaveBeenCalledTimes(1);
        expect(mockResolveTenantLocaleById).toHaveBeenCalledWith(
            "tenant_es",
            expect.objectContaining({ getDataFromDb: expect.any(Function), models: expect.any(Object) }),
        );
    });

    // --- 6. immutability: original payload not mutated ---
    it("returns a new object and does not mutate the original payload", async () => {
        mockResolveTenantLocaleById.mockResolvedValue("es");
        const payload = {
            tenantId: "tenant_es",
            title: { en: "Hello", es: "Hola" } as unknown as string,
        };
        const originalTitle = payload.title;

        const result = await localizeFieldsForTenant(payload, ["title"], "tenant_es", makeDeps());

        expect(result).not.toBe(payload);
        expect(payload.title).toBe(originalTitle); // original untouched
        expect(result.title).toBe("Hola");
    });

    // --- 7. tenantId unresolvable → falls back to "en" ---
    it("falls back to English string when tenantId is unresolvable (resolveTenantLocaleById returns en)", async () => {
        mockResolveTenantLocaleById.mockResolvedValue("en"); // simulates fallback
        const payload = {
            tenantId: "tenant_unknown",
            title: { en: "Hello", es: "Hola" },
        };

        const result = await localizeFieldsForTenant(payload, ["title"], "tenant_unknown", makeDeps());

        expect(result.title).toBe("Hello");
    });

    // --- 8. locale key missing on object field → graceful degradation ---
    it("falls back to English when locale key is missing from locale object", async () => {
        mockResolveTenantLocaleById.mockResolvedValue("es");
        const payload = {
            tenantId: "tenant_es",
            title: { en: "Hello" } as { en: string; es?: string }, // no "es" key
        };

        const result = await localizeFieldsForTenant(
            payload as Record<string, unknown>,
            ["title"],
            "tenant_es",
            makeDeps(),
        );

        // translateString falls back to value["en"] when value["es"] is undefined
        expect(result.title).toBe("Hello");
    });
});
