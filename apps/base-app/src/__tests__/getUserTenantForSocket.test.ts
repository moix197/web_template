import { describe, it, expect, vi, beforeEach } from "vitest";

const TENANT = "64b000000000000000000001";
const MEMBER = "64b0000000000000000000b1";
const USER = "64b0000000000000000000a1";

const m = vi.hoisted(() => ({ ctx: {} as Record<string, unknown> }));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: Record<string, () => unknown>) => handlers.GET,
}));
vi.mock("@moix197/next-server", () => ({
    getRequestContext: () => m.ctx,
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string; statusCode?: number }) {
            super(params.key);
        }
    },
}));

import { GET } from "../app/api/getUserTenantForSocket/route";

const run = () => (GET as unknown as () => Promise<unknown>)();

function setContext(tenantId: unknown) {
    m.ctx = {
        userToken: { id: USER },
        userTenant: { _id: MEMBER, tenantId, status: "active" },
        searchParams: new URLSearchParams({ tenantId: TENANT }),
    };
}

describe("/api/getUserTenantForSocket", () => {
    beforeEach(() => setContext({ _id: TENANT, industry: "weddings" }));

    it("returns the socket identity for an active membership", async () => {
        await expect(run()).resolves.toEqual({ result: { userTenantId: MEMBER, userId: USER, tenantId: TENANT } });
    });

    // Regression: a deleted tenant's member could re-handshake and rejoin tenant:<id>.
    it("rejects a membership whose tenant was deleted", async () => {
        setContext(null);
        await expect(run()).rejects.toThrow("errors.tenantNotFound");
    });
});
