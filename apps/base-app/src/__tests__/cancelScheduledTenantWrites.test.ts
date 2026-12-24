import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// /api/subscriptions/cancel-scheduled: every write on platform subscriptions and
// checkout sessions is pinned to the system tenant they live in.

const TENANT = "64b000000000000000000001";
const SYSTEM_TENANT = "64b000000000000000000009";
const SCHEDULED_ID = "64b0000000000000000000e1";
const ACTIVE_ID = "64b0000000000000000000e2";
const SESSION_ID = "64b0000000000000000000e3";

const ctx = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const db = vi.hoisted(() => ({
    getDataFromDb: vi.fn(),
    updateItemFromDb: vi.fn(),
    deleteItemFromDb: vi.fn(),
    addItemsWithTransaction: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: Record<string, () => unknown>) => handlers.POST,
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@moix197/next-server", () => ({
    getRequestContext: () => ctx.current,
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string }) {
            super(params.key);
        }
    },
}));
// The lock itself is tested against MongoDB (integration/planChangeRace.test.ts).
vi.mock("@/lib/planChangeLock", () => ({
    withPlanChangeLock: (_id: string, _systemTenantId: string, change: () => Promise<unknown>) => change(),
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/db/server", () => db);
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/helpers", async () => ({ ...(await import("@moix197/helpers/src/objectId")) }));

import { POST } from "../app/api/subscriptions/cancel-scheduled/route";

function makeScheduled() {
    return {
        _id: SCHEDULED_ID,
        tenantId: SYSTEM_TENANT,
        parent_id: TENANT,
        status: "scheduled",
        scheduledActivationDate: new Date(Date.now() + 7 * 86400_000),
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SYSTEM_TENANT_ID", SYSTEM_TENANT);
    vi.spyOn(console, "log").mockImplementation(() => {});
    ctx.current = { body: { subscriptionId: SCHEDULED_ID, activeTenant: { _id: TENANT } }, tenantId: TENANT };
    db.getDataFromDb
        .mockResolvedValueOnce([{ _id: ACTIVE_ID, tenantId: SYSTEM_TENANT, status: "active" }])
        .mockResolvedValueOnce([makeScheduled()])
        .mockResolvedValueOnce([{ _id: SESSION_ID, tenantId: SYSTEM_TENANT }])
        .mockResolvedValueOnce([{ _id: ACTIVE_ID, tenantId: SYSTEM_TENANT, status: "active" }]);
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("POST /api/subscriptions/cancel-scheduled", () => {
    it("pins the restore, session cleanup and delete to the system tenant", async () => {
        await (POST as unknown as () => Promise<unknown>)();

        expect(db.addItemsWithTransaction).toHaveBeenCalledWith(expect.objectContaining({
            operations: [
                expect.objectContaining({
                    type: "update",
                    category: "subscriptions",
                    filter: { _id: ACTIVE_ID, tenantId: SYSTEM_TENANT, status: "active", paypalCancelledAt: null },
                }),
                {
                    type: "delete",
                    category: "subscriptions",
                    filter: { _id: SCHEDULED_ID, tenantId: SYSTEM_TENANT, status: "scheduled" },
                    single: true,
                },
            ],
        }));
        expect(db.deleteItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "checkoutSessions", id: SESSION_ID, filterValues: { tenantId: SYSTEM_TENANT } }),
        );
    });
});
