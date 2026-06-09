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
});
