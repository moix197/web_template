import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// /api/subscriptions/cancel-scheduled had no tenantIdFrom, so the auth guard's
// membership lookup ran without a tenant and the route could never succeed.
// Runs the route's real auth config through the real guard, then the handler
// with the context the auth middleware would set.

const TENANT = "64b000000000000000000001";
const OTHER_TENANT = "64b000000000000000000002";
const SYSTEM_TENANT = "64b000000000000000000009";
const SCHEDULED_ID = "64b0000000000000000000e1";
const USER = "64b0000000000000000000aa";

type RouteConfig = { auth: Record<string, unknown> & { tenantIdFrom?: (ctx: unknown) => unknown } };

const m = vi.hoisted(() => ({
    routeConfig: null as unknown,
    handler: null as unknown,
    ctx: {} as Record<string, unknown>,
    getDataFromDb: vi.fn(),
    updateItemFromDb: vi.fn(),
    deleteItemFromDb: vi.fn(),
    addItemsWithTransaction: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: () => unknown }, config: unknown) => {
        m.routeConfig = config;
        m.handler = handlers.POST;
        return handlers.POST;
    },
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@moix197/next-server", () => ({
    getRequestContext: () => m.ctx,
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string; statusCode?: number }) {
            super(params.key);
        }
    },
}));
// The lock itself is tested against MongoDB (integration/planChangeRace.test.ts).
vi.mock("@/lib/planChangeLock", () => ({
    withPlanChangeLock: (_id: string, _systemTenantId: string, change: () => Promise<unknown>) => change(),
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/db/server", () => ({
    getDataFromDb: m.getDataFromDb,
    updateItemFromDb: m.updateItemFromDb,
    deleteItemFromDb: m.deleteItemFromDb,
    addItemsWithTransaction: m.addItemsWithTransaction,
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/web_auth/src/server/sessionUser", () => ({
    getVerifiedSessionUser: vi.fn(async () => ({ id: USER, role: "owner" })),
}));

import "../app/api/subscriptions/cancel-scheduled/route";
import { requireUserWithRole } from "@moix197/web_auth/src/server/guard";
import { setAuthConfig } from "@moix197/auth/config";
// workshop: an owner whose rights are listed one by one; kiosk: the standard one, with "*"
import { exampleRoleRegistry as industryRoleRegistry } from "./exampleApp/roles";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry,
    secret: "",
});

const config = () => m.routeConfig as RouteConfig;

/** What the auth middleware does: resolve the tenant from the route config, then run the guard. */
async function authenticate(body: Record<string, unknown>, memberships: Record<string, unknown>) {
    const tenantId = config().auth.tenantIdFrom?.({ body });
    const lookup = vi.fn(async ({ data }: { data: { tenantId?: string } }) =>
        data.tenantId ? (memberships[data.tenantId] ?? null) : null);
    const result = await requireUserWithRole({
        req: new Request("http://localhost/api/subscriptions/cancel-scheduled", { method: "POST" }),
        allowedSystemRoles: config().auth.systemRoles as string[],
        requiredPermissions: config().auth.requiredPermissions as string[],
        action: "delete",
        configsForCategory: {},
        category: "userTenants",
        data: typeof tenantId === "string" ? { tenantId } : {},
        checkIfItemExistsOnDb: lookup,
    } as Parameters<typeof requireUserWithRole>[0]);
    return { result, lookup };
}

function makeMembership(tenantId: string) {
    return { _id: "64b0000000000000000000bb", role: "owner", status: "active", tenantId: { _id: tenantId, industry: "workshop" } };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SYSTEM_TENANT_ID", SYSTEM_TENANT);
    vi.spyOn(console, "log").mockImplementation(() => {});
    m.getDataFromDb
        .mockResolvedValueOnce([]) // the active plan to lock
        .mockResolvedValueOnce([{
            _id: SCHEDULED_ID,
            tenantId: SYSTEM_TENANT,
            parent_id: TENANT,
            status: "scheduled",
            scheduledActivationDate: new Date(Date.now() + 7 * 86400_000),
        }])
        .mockResolvedValue([]);
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("POST /api/subscriptions/cancel-scheduled", () => {
    it("checks the membership of body.activeTenant and cancels the scheduled subscription", async () => {
        const body = { subscriptionId: SCHEDULED_ID, activeTenant: { _id: TENANT } };
        const { result, lookup } = await authenticate(body, { [TENANT]: makeMembership(TENANT) });

        expect(lookup).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ tenantId: TENANT, status: "active" }) }),
        );

        m.ctx = { body, userTenant: result.userTenant, tenantId: String(result.userTenant?.tenantId?._id) };
        await expect((m.handler as () => Promise<{ message: string }>)()).resolves.toEqual(
            expect.objectContaining({ message: "success.scheduledSubscriptionCanceled" }),
        );
        expect(m.addItemsWithTransaction).toHaveBeenCalledWith(expect.objectContaining({
            operations: [expect.objectContaining({
                type: "delete",
                category: "subscriptions",
                filter: { _id: SCHEDULED_ID, tenantId: SYSTEM_TENANT, status: "scheduled" },
            })],
        }));
    });

    it("keeping the plan drops the retry flag of a failed provider cancellation", async () => {
        const ACTIVE_ID = "64b0000000000000000000e2";
        m.getDataFromDb.mockResolvedValueOnce([]).mockResolvedValueOnce([{
            _id: ACTIVE_ID,
            tenantId: SYSTEM_TENANT,
            status: "active",
            cancelAt: new Date(),
            meta: { pendingProviderCancel: { since: new Date() } },
        }]);
        m.ctx = { body: { subscriptionId: SCHEDULED_ID }, tenantId: TENANT };

        await (m.handler as () => Promise<unknown>)();

        expect(m.addItemsWithTransaction).toHaveBeenCalledWith(expect.objectContaining({
            operations: [
                expect.objectContaining({
                    filter: { _id: ACTIVE_ID, tenantId: SYSTEM_TENANT, status: "active", paypalCancelledAt: null },
                    rawUpdate: { $set: { cancelAt: null }, $unset: { "meta.pendingProviderCancel": "" } },
                }),
                expect.objectContaining({ type: "delete" }),
            ],
        }));
    });

    // Characterization (zod-validation Phase 8): a malformed subscriptionId
    // answers 400 errors.invalidId before any DB access, as before the schema.
    it.each([
        ["operator object", { subscriptionId: { $ne: null }, activeTenant: { _id: TENANT } }],
        ["malformed id", { subscriptionId: "zz", activeTenant: { _id: TENANT } }],
        ["numeric id", { subscriptionId: 5, activeTenant: { _id: TENANT } }],
        ["missing id", { activeTenant: { _id: TENANT } }],
        ["null body", null],
        ["string body", SCHEDULED_ID],
    ])("characterization: %s -> 400 errors.invalidId, no DB read", async (_label, body) => {
        m.ctx = { body, tenantId: TENANT };
        const err = await (m.handler as () => Promise<unknown>)().then(
            () => { throw new Error("expected a rejection"); },
            (e: unknown) => e,
        );
        expect(err).toHaveProperty("params", { key: "errors.invalidId", statusCode: 400 });
        expect(m.getDataFromDb).not.toHaveBeenCalled();
        expect(m.deleteItemFromDb).not.toHaveBeenCalled();
    });

    it("characterization: the subscription lookup is pinned to the verified tenant, not body values", async () => {
        m.ctx = {
            body: { subscriptionId: SCHEDULED_ID, activeTenant: { _id: OTHER_TENANT }, tenantId: OTHER_TENANT },
            tenantId: TENANT,
        };
        await (m.handler as () => Promise<unknown>)();

        expect(m.getDataFromDb).toHaveBeenNthCalledWith(1, expect.objectContaining({
            data: { tenantId: SYSTEM_TENANT, parent_id: TENANT, status: "active" },
        }));
        expect(m.getDataFromDb).toHaveBeenNthCalledWith(2, expect.objectContaining({
            data: { _id: SCHEDULED_ID, tenantId: SYSTEM_TENANT, parent_id: TENANT },
        }));
    });

    it("rejects a caller who is not a member of the requested workspace", async () => {
        const body = { subscriptionId: SCHEDULED_ID, activeTenant: { _id: OTHER_TENANT } };

        await expect(authenticate(body, { [TENANT]: makeMembership(TENANT) })).rejects.toThrow();
        expect(m.deleteItemFromDb).not.toHaveBeenCalled();
    });
});
