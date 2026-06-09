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
});
