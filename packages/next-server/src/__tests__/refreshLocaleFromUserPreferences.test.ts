import { describe, it, expect, vi } from "vitest";
import { refreshLocaleFromUserPreferences } from "../api/handlers/refreshLocaleFromUserPreferences";
import { runWithLocale, getRequestLocale } from "@moix197/i18n/server";

// Minimal stub for models — the helper only passes it through to the injected fn
const stubModels = {} as Record<string, unknown>;

describe("refreshLocaleFromUserPreferences", () => {
    it("returns the stored locale string when preferences contain a locale", async () => {
        const getDataFromDbFn = vi.fn().mockResolvedValue({
            preferences: { locale: "es" },
        });

        const result = await refreshLocaleFromUserPreferences(
            "userTenant-abc",
            "tenant-xyz",
            getDataFromDbFn,
            stubModels,
        );

        expect(result).toBe("es");
        expect(getDataFromDbFn).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "userPreferences",
                data: { userTenantId: "userTenant-abc", tenantId: "tenant-xyz" },
            }),
        );
    });

    it("returns null when getDataFromDbFn resolves to null (no preference record)", async () => {
        const getDataFromDbFn = vi.fn().mockResolvedValue(null);

        const result = await refreshLocaleFromUserPreferences(
            "userTenant-abc",
            "tenant-xyz",
            getDataFromDbFn,
            stubModels,
        );

        expect(result).toBeNull();
    });

    it("returns null when the preference record has no locale field", async () => {
        const getDataFromDbFn = vi.fn().mockResolvedValue({
            preferences: {},
        });

        const result = await refreshLocaleFromUserPreferences(
            "userTenant-abc",
            "tenant-xyz",
            getDataFromDbFn,
            stubModels,
        );

        expect(result).toBeNull();
    });

    it("ALS integration round-trip: helper returns locale without mutating outer ALS context", async () => {
        const getDataFromDbFn = vi.fn().mockResolvedValue({
            preferences: { locale: "es" },
        });

        await runWithLocale("en", async () => {
            // Outer ALS context is "en"
            expect(getRequestLocale()).toBe("en");

            const userLocale = await refreshLocaleFromUserPreferences(
                "userTenant-abc",
                "tenant-xyz",
                getDataFromDbFn,
                stubModels,
            );

            // Helper returns the preference locale
            expect(userLocale).toBe("es");

            // Helper must NOT have mutated the outer ALS context
            expect(getRequestLocale()).toBe("en");

            // Caller applies it by wrapping in runWithLocale
            await runWithLocale(userLocale!, async () => {
                expect(getRequestLocale()).toBe("es");
            });

            // After the inner runWithLocale exits, outer locale is restored
            expect(getRequestLocale()).toBe("en");
        });
    });
});
