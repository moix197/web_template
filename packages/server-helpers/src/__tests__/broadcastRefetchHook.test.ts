import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ broadcastRealtimeEvent: vi.fn(async () => undefined) }));

vi.mock("@moix197/helpers", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/helpers")>()),
    broadcastRealtimeEvent: m.broadcastRealtimeEvent,
}));

import { executeSideEffects } from "../../addValuesFromConfig";

const TENANT_ID = "64b000000000000000000001";
const MEMBER_ID = "64b0000000000000000000b1";
const USER_ID = "64b0000000000000000000a1";
const SCOPE_ID = "64b0000000000000000000d1";

function makeMembership(overrides: Record<string, unknown> = {}) {
    return { _id: "64b0000000000000000000e1", tenantId: TENANT_ID, scope: "weddings", scopeId: SCOPE_ID, userTenantId: MEMBER_ID, role: "editor", ...overrides };
}

describe("broadcastRefetch side effect", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    // Regression: memberships carry userTenantId (not userId), so the refetch was skipped with a warning.
    it("refetches the scope for the affected member only", async () => {
        await executeSideEffects([{ type: "broadcastRefetch" }], { itemData: makeMembership(), models: {} });

        expect(m.broadcastRealtimeEvent).toHaveBeenCalledTimes(1);
        expect(m.broadcastRealtimeEvent).toHaveBeenCalledWith({
            event: "scope:refetch",
            category: "weddings",
            tenantId: TENANT_ID,
            targetUserTenantId: MEMBER_ID,
        });
    });

    it("never falls back to a tenant-wide broadcast for a membership without a valid member id", async () => {
        await executeSideEffects([{ type: "broadcastRefetch" }], {
            itemData: makeMembership({ userTenantId: { $ne: null }, userId: USER_ID }),
            models: {},
        });

        expect(m.broadcastRealtimeEvent).not.toHaveBeenCalled();
        expect(console.warn).toHaveBeenCalled();
    });

    it("keeps the tenant-wide category refetch for configs that name a category", async () => {
        await executeSideEffects([{ type: "broadcastRefetch", category: "weddings" }], {
            itemData: { _id: SCOPE_ID, tenantId: TENANT_ID, visibility: "all" },
            models: {},
        });

        expect(m.broadcastRealtimeEvent).toHaveBeenCalledWith({
            event: "scope:refetch",
            category: "weddings",
            tenantId: TENANT_ID,
        });
    });
});
