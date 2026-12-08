/**
 * `updateTenantStatusFromPlan` only moves a tenant between `active` and
 * `paused` (the billing freeze). Any other status (`inactive`, set by the
 * owner) is never touched by billing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { updateTenantStatusFromPlan } from "../helpers/tenantStatus";
import { createMemoryDb } from "./memoryDb";

const TENANT = "0000000000000000000000aa";
const FREE_PLAN = "0000000000000000000000e0";
const PAID_PLAN = "0000000000000000000000e1";

function setup(status: string) {
    const db = createMemoryDb({ tenants: [{ _id: TENANT, name: "Acme", status }] });
    const deps = { getDataFromDb: db.getDataFromDb, updateItemFromDb: db.updateItemFromDb, secureBroadcast: vi.fn() };
    const sync = (planId: string | null) => updateTenantStatusFromPlan({ planId, tenantId: TENANT, models: {} }, deps);
    return { db, deps, sync, status: () => db.find("tenants", TENANT)!.status };
}

beforeEach(() => {
    vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", FREE_PLAN);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("updateTenantStatusFromPlan", () => {
    it("active -> paused when no paid plan remains", async () => {
        const { sync, status } = setup("active");
        expect(await sync(null)).toEqual(expect.objectContaining({ updated: true, newStatus: "paused", previousStatus: "active" }));
        expect(status()).toBe("paused");
    });

    it("paused -> active on a paid plan", async () => {
        const { sync, status } = setup("paused");
        expect(await sync(PAID_PLAN)).toEqual(expect.objectContaining({ updated: true, newStatus: "active", previousStatus: "paused" }));
        expect(status()).toBe("active");
    });

    it.each([
        ["no plan", null],
        ["the default plan", FREE_PLAN],
        ["a paid plan", PAID_PLAN],
    ])("never touches an inactive tenant (%s)", async (_label, planId) => {
        const { deps, sync, status } = setup("inactive");
        expect(await sync(planId)).toEqual(expect.objectContaining({ updated: false, newStatus: null, previousStatus: "inactive" }));
        expect(status()).toBe("inactive");
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
        expect(deps.secureBroadcast).not.toHaveBeenCalled();
    });

    it("an inactive status written between the read and the write is kept (compare-and-set)", async () => {
        const { db, deps, sync, status } = setup("active");
        const getDataFromDb = vi.fn(async (query: Parameters<typeof db.getDataFromDb>[0]) => {
            const rows = await db.getDataFromDb(query);
            db.find("tenants", TENANT)!.status = "inactive"; // owner deactivates right after the read
            return rows;
        }) as unknown as typeof db.getDataFromDb;
        const result = await updateTenantStatusFromPlan({ planId: null, tenantId: TENANT, models: {} }, { ...deps, getDataFromDb });
        expect(result.updated).toBe(false);
        expect(status()).toBe("inactive");
    });
});
