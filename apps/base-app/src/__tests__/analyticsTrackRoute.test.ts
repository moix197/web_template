import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";
import type { RequestContext, RouteConfig } from "@moix197/next-server";

// /api/analytics/track stores each event with the caller's membership in the
// active workspace (userActivity.tenantId is required) and is rate limited.

const TENANT = "64b000000000000000000001";
const MEMBER = "64b0000000000000000000aa";
const USER = "64b0000000000000000000ff";

const m = vi.hoisted(() => ({
    ctx: {} as Record<string, unknown>,
    routeConfig: undefined as RouteConfig | undefined,
    writeUserActivity: vi.fn(async () => undefined),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: () => unknown }, routeConfig: RouteConfig) => {
        m.routeConfig = routeConfig;
        return handlers.POST;
    },
}));
vi.mock("@moix197/next-server", () => ({
    getRequestContext: () => m.ctx,
    UserFacingError: class UserFacingError extends Error {},
}));
vi.mock("@/data/models/models", () => ({ basicModels: { userActivity: {} } }));
vi.mock("@/data/config/configs", () => ({ basicConfigs: {} }));
vi.mock("@moix197/db/server", () => ({ addItemToDb: vi.fn(), getDataFromDb: vi.fn() }));
vi.mock("@moix197/validation", () => ({ validateValuesFromDataModelAndReturnOnlyValidOnes: vi.fn() }));
vi.mock("@moix197/observability/server", () => ({
    writeUserActivity: m.writeUserActivity,
    circuitBreaker: { execute: vi.fn() },
}));

import { POST } from "../app/api/analytics/track/route";

/** The mocked customApiHandler returns the bare handler (no middleware). */
const callHandler = (handler: unknown) => (handler as () => Promise<{ received: number }>)();
const run = () => callHandler(POST);

function makeMember(): AuthenticatedUserTenant {
    return { _id: MEMBER, userId: USER, role: "user", tenantId: { _id: TENANT, industry: "workshop", status: "active" } };
}

beforeEach(() => {
    vi.clearAllMocks();
    m.writeUserActivity.mockImplementation(async () => undefined);
});

describe("/api/analytics/track", () => {
    it("stores every event with the verified membership's tenantId / userTenantId / userId", async () => {
        m.ctx = {
            requestId: "r1",
            body: { activeTenant: { _id: TENANT }, events: [{ name: "click", tenantId: "64b000000000000000000999" }] },
            userTenant: makeMember(),
        };

        await expect(run()).resolves.toEqual({ received: 1 });
        expect(m.writeUserActivity).toHaveBeenCalledWith(
            expect.objectContaining({ tenantId: TENANT, userTenantId: MEMBER, userId: USER, source: "client" }),
            expect.anything(),
        );
    });

    // Regression: writes were fire-and-forget (`void`), so on Vercel the function
    // could end before they finished and events were lost.
    it("waits for every activity write before answering", async () => {
        let finished = 0;
        m.writeUserActivity.mockImplementation(async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            finished++;
        });
        m.ctx = {
            body: { activeTenant: { _id: TENANT }, events: [{ name: "a" }, { name: "b" }] },
            userTenant: makeMember(),
        };

        await expect(run()).resolves.toEqual({ received: 2 });
        expect(finished).toBe(2);
    });

    it("logs a failed write and still answers success", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        m.writeUserActivity
            .mockRejectedValueOnce(new Error("db down"))
            .mockResolvedValueOnce(undefined);
        m.ctx = {
            body: { activeTenant: { _id: TENANT }, events: [{ name: "a" }, { name: "b" }] },
            userTenant: makeMember(),
        };

        await expect(run()).resolves.toEqual({ received: 2 });
        expect(error).toHaveBeenCalledWith(expect.stringContaining("1 of 2 activity writes failed"));
    });

    // The name becomes a query filter value: an object would act as an operator.
    it("skips events whose name is not text", async () => {
        const names = [{ $ne: null }, ["a"], 7, "", "click"];
        m.ctx = {
            body: { activeTenant: { _id: TENANT }, events: names.map((name) => ({ name })) },
            userTenant: makeMember(),
        };

        await expect(run()).resolves.toEqual({ received: 1 });
        expect(m.writeUserActivity).toHaveBeenCalledTimes(1);
        expect(m.writeUserActivity).toHaveBeenCalledWith(expect.objectContaining({ category: "click" }), expect.anything());
    });

    it("skips entries that are not objects and keeps the rest of the batch", async () => {
        m.ctx = {
            body: { activeTenant: { _id: TENANT }, events: [null, "x", { name: "click" }] },
            userTenant: makeMember(),
        };

        await expect(run()).resolves.toEqual({ received: 1 });
    });

    it("rejects a caller without a membership in the active tenant, writing nothing", async () => {
        m.ctx = { body: { activeTenant: { _id: TENANT }, events: [{ name: "click" }] }, userTenant: null };

        await expect(run()).rejects.toThrow("No workspace membership resolved");
        expect(m.writeUserActivity).not.toHaveBeenCalled();
    });

    it("pins the membership lookup to body.activeTenant._id (string ids only)", () => {
        const auth = m.routeConfig?.auth;
        const tenantIdFrom = auth?.tenantIdFrom;
        if (typeof tenantIdFrom !== "function") throw new Error("expected a tenantIdFrom resolver");
        const ctxWith = (body: unknown): RequestContext => ({
            requestId: "r",
            method: "POST",
            req: new Request("http://localhost/api/analytics/track", { method: "POST" }),
            body,
            searchParams: new URLSearchParams(),
            startedAt: 0,
            state: new Map(),
        });

        expect(auth?.tenantRoles).toEqual(["*"]);
        expect(tenantIdFrom(ctxWith({ activeTenant: { _id: TENANT } }))).toBe(TENANT);
        expect(tenantIdFrom(ctxWith({ activeTenant: { _id: { $ne: null } } }))).toBeUndefined();
    });

    it("declares its own per-membership rate limit", () => {
        expect(m.routeConfig?.rateLimit).toEqual(
            expect.objectContaining({ prefix: "analytics-track", keyBy: ["userTenantId"] }),
        );
    });
});
