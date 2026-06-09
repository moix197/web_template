import { describe, it, expect } from "vitest";
import { resolveTenantTimezone } from "../dateHelpers";

interface TenantLike {
    tenantId: string;
    timezone?: string;
}

function makeTenant(overrides: Partial<TenantLike> = {}): TenantLike {
    return {
        tenantId: "tenant-123",
        ...overrides,
    };
}

describe("resolveTenantTimezone", () => {
    it("returns the stored value for a valid IANA timezone", () => {
        const tenant = makeTenant({ timezone: "America/New_York" });
        expect(resolveTenantTimezone(tenant)).toBe("America/New_York");
    });

    it("falls back to 'UTC' when the timezone field is absent", () => {
        const tenant = makeTenant();
        expect(resolveTenantTimezone(tenant)).toBe("UTC");
    });

    it("falls back to 'UTC' when the stored value is not a valid IANA zone", () => {
        const tenant = makeTenant({ timezone: "Fake/Zone" });
        expect(resolveTenantTimezone(tenant)).toBe("UTC");
    });

    it("returns 'UTC' when the stored value is the explicit 'UTC' string", () => {
        const tenant = makeTenant({ timezone: "UTC" });
        expect(resolveTenantTimezone(tenant)).toBe("UTC");
    });

    it("falls back to 'UTC' for a null tenant", () => {
        expect(resolveTenantTimezone(null)).toBe("UTC");
    });

    it("falls back to 'UTC' for an undefined tenant", () => {
        expect(resolveTenantTimezone(undefined)).toBe("UTC");
    });

    it("falls back to 'UTC' when the stored value is an empty string", () => {
        const tenant = makeTenant({ timezone: "" });
        expect(resolveTenantTimezone(tenant)).toBe("UTC");
    });

    it("returns 'Etc/GMT+5' as-is (B1 regression — alias zones outside supportedValuesOf)", () => {
        const tenant = makeTenant({ timezone: "Etc/GMT+5" });
        expect(resolveTenantTimezone(tenant)).toBe("Etc/GMT+5");
    });

    it("falls back to 'UTC' when the stored value is not a string", () => {
        const tenant = makeTenant({ timezone: 123 as unknown as string });
        expect(resolveTenantTimezone(tenant)).toBe("UTC");
    });
});
