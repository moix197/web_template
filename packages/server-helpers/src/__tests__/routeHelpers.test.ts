import { describe, it, expect, vi, beforeEach } from "vitest";
import { resolveTenantId, buildUserContext, broadcastItemEvent } from "../routeHelpers";

// --- Mock broadcast dependencies ---
vi.mock("@moix197/helpers", () => ({
    broadcastRealtimeEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@moix197/helpers/src/secureBroadcast", () => ({
    secureBroadcast: vi.fn().mockResolvedValue(undefined),
}));

import { broadcastRealtimeEvent } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

// --- Fixture factories ---
function makeItemEvent(overrides?: Partial<Parameters<typeof broadcastItemEvent>[0]>): Parameters<typeof broadcastItemEvent>[0] {
    return {
        event: "category:itemCreated",
        category: "tasks",
        itemId: "item-001",
        tenantId: "tenant-001",
        cfgForCat: {},
        item: { _id: "item-001", tenantId: "tenant-001" },
        ...overrides,
    };
}

// -----------------------------------------------------------------------
// resolveTenantId
// -----------------------------------------------------------------------
describe("resolveTenantId", () => {
    it("uses activeTenant._id when present", () => {
        const result = resolveTenantId(
            { _id: "active-tenant-id" },
            { tenantId: { _id: "user-tenant-id" } },
        );
        expect(result).toBe("active-tenant-id");
    });

    it("falls back to userTenant.tenantId._id when activeTenant is undefined", () => {
        const result = resolveTenantId(
            undefined,
            { tenantId: { _id: "user-tenant-id" } },
        );
        expect(result).toBe("user-tenant-id");
    });

    it("falls back to userTenant.tenantId string when populated object has no _id", () => {
        const stringTenantId = "string-tenant-id";
        // Simulate mongoose ObjectId with toString()
        const tenantIdLike = {
            toString: () => stringTenantId,
        };
        const result = resolveTenantId(
            undefined,
            { tenantId: tenantIdLike as any },
        );
        expect(result).toBe(stringTenantId);
    });

    it("uses fallback param when all primary sources are undefined", () => {
        const result = resolveTenantId(undefined, null, "fallback-tenant-id");
        expect(result).toBe("fallback-tenant-id");
    });

    it("throws when all sources are undefined and no fallback", () => {
        expect(() => resolveTenantId(undefined, null)).toThrow(
            "Could not resolve tenantId from any source",
        );
    });
});

// -----------------------------------------------------------------------
// buildUserContext
// -----------------------------------------------------------------------
describe("buildUserContext", () => {
    it("merges token and tenant into expected shape", () => {
        const token = { role: "user", sub: "user-123" };
        const tenant = { _id: "ut-001", role: "member" };
        const result = buildUserContext(token, tenant);
        expect(result).toEqual({
            role: "user",
            sub: "user-123",
            userTenant: { _id: "ut-001", role: "member" },
        });
    });

    it("produces empty userTenant object when userTenant is null", () => {
        const token = { role: "owner", sub: "user-456" };
        const result = buildUserContext(token, null);
        expect(result).toEqual({
            role: "owner",
            sub: "user-456",
            userTenant: {},
        });
    });

    it("does not mutate the original userToken", () => {
        const token = { role: "user", sub: "user-789" };
        const original = { ...token };
        buildUserContext(token, { _id: "ut-002" });
        expect(token).toEqual(original);
    });
});

// -----------------------------------------------------------------------
// broadcastItemEvent
// -----------------------------------------------------------------------
describe("broadcastItemEvent", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("calls broadcastRealtimeEvent when cfgForCat.scopeField is defined and item has that field", async () => {
        const opts = makeItemEvent({
            cfgForCat: { data: { scopeField: "assignedTo" } },
            item: { _id: "item-001", assignedTo: "ut-owner-001" },
        });

        await broadcastItemEvent(opts);

        expect(broadcastRealtimeEvent).toHaveBeenCalledTimes(1);
        expect(secureBroadcast).not.toHaveBeenCalled();
    });

    it("calls secureBroadcast when cfgForCat.scopeField is undefined", async () => {
        const opts = makeItemEvent({
            cfgForCat: { data: {} },
        });

        await broadcastItemEvent(opts);

        expect(secureBroadcast).toHaveBeenCalledTimes(1);
        expect(broadcastRealtimeEvent).not.toHaveBeenCalled();
    });

    it("does NOT call both functions for the same event", async () => {
        await broadcastItemEvent(makeItemEvent({ cfgForCat: { data: { scopeField: "assignedTo" }, }, item: { _id: "item-001", assignedTo: "ut-001" } }));

        const totalCalls =
            (broadcastRealtimeEvent as ReturnType<typeof vi.fn>).mock.calls.length +
            (secureBroadcast as ReturnType<typeof vi.fn>).mock.calls.length;

        expect(totalCalls).toBe(1);
    });

    it("passes correct event name, itemId, and tenantId to the broadcaster", async () => {
        const opts = makeItemEvent({
            event: "category:itemDeleted",
            category: "projects",
            itemId: "proj-999",
            tenantId: "tenant-abc",
            cfgForCat: { data: {} },
        });

        await broadcastItemEvent(opts);

        expect(secureBroadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "category:itemDeleted",
                category: "projects",
                itemId: "proj-999",
                tenantId: "tenant-abc",
            }),
        );
    });

    it("forwards patch to broadcastRealtimeEvent for itemUpdated event", async () => {
        const opts = makeItemEvent({
            event: "category:itemUpdated",
            cfgForCat: { data: { scopeField: "assignedTo" } },
            item: { _id: "item-001", assignedTo: "ut-owner-001" },
            patch: { status: "done" },
        });

        await broadcastItemEvent(opts);

        expect(broadcastRealtimeEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "category:itemUpdated",
                patch: { status: "done" },
                targetUserTenantId: "ut-owner-001",
            }),
        );
    });
});
