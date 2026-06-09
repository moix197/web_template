import { describe, it, expect } from "vitest";
import { resolveTenantLanguage } from "../server";

interface TenantFixture {
    tenantId: string;
    language?: string;
}

function makeTenant(overrides: Partial<TenantFixture> = {}): TenantFixture {
    return {
        tenantId: "tenant_123",
        ...overrides,
    };
}

describe("resolveTenantLanguage", () => {
    it('returns "es" when the stored language is "es"', () => {
        expect(resolveTenantLanguage(makeTenant({ language: "es" }))).toBe("es");
    });

    it('returns "en" when the stored language is "en"', () => {
        expect(resolveTenantLanguage(makeTenant({ language: "en" }))).toBe("en");
    });

    it('falls back to "en" when the language field is missing', () => {
        expect(resolveTenantLanguage(makeTenant())).toBe("en");
    });

    it('falls back to "en" when the stored value is not a supported locale', () => {
        expect(resolveTenantLanguage(makeTenant({ language: "fr" }))).toBe("en");
    });

    it('falls back to "en" for a null tenant', () => {
        expect(resolveTenantLanguage(null)).toBe("en");
    });

    it('falls back to "en" for an undefined tenant', () => {
        expect(resolveTenantLanguage(undefined)).toBe("en");
    });

    it('falls back to "en" when the stored value is an empty string', () => {
        expect(resolveTenantLanguage(makeTenant({ language: "" }))).toBe("en");
    });

    it('falls back to "en" for uppercase "ES" (stored values are exact codes)', () => {
        expect(resolveTenantLanguage(makeTenant({ language: "ES" }))).toBe("en");
    });

    it('falls back to "en" for a regioned tag "es-MX" (stored values are exact codes)', () => {
        expect(resolveTenantLanguage(makeTenant({ language: "es-MX" }))).toBe("en");
    });

    it('falls back to "en" when the stored value is not a string', () => {
        expect(
            resolveTenantLanguage(makeTenant({ language: 42 as unknown as string })),
        ).toBe("en");
    });
});
