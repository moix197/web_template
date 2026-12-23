import { describe, it, expect, vi, beforeEach } from "vitest";

// Operator billing routes: the auth gate (system owner + SYSTEM-tenant owner
// membership), thin delegation to the payments service, and the audit list
// pinned to the SYSTEM tenant. Service behavior is covered in
// packages/payments/src/__tests__/billingAdminActions.test.ts.

const SYSTEM = "64b000000000000000000009";
const TENANT = "64b0000000000000000000aa";
const INV_ID = "64b0000000000000000000c1";

const auth = vi.hoisted(() => ({ requireUserWithRole: vi.fn() }));
const db = vi.hoisted(() => ({ checkIfItemExistsOnDb: vi.fn(), getDataFromDb: vi.fn(), addItemsWithTransaction: vi.fn(), updateItemFromDb: vi.fn() }));

vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));

vi.mock("@/lib/customApiHandler", async () => {
    const { apiHandler } = await import("@moix197/next-server/src/api/handlers/handler");
    return { customApiHandler: (handlers: Parameters<typeof apiHandler>[0]) => apiHandler(handlers) };
});
vi.mock("@moix197/web_auth", () => auth);
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/db/server", async () => {
    const audit = await import("@moix197/db/utils/auditLog");
    return { ...db, ...audit };
});
vi.mock("@moix197/payments/server", async () => ({
    ...(await import("@moix197/payments/src/helpers/billingAdminActions")),
    ...(await import("@moix197/payments/src/helpers/billingAdminCore")),
    ...(await import("@moix197/payments/src/helpers/billingAdminReads")),
    initializePaymentProvider: vi.fn(),
}));

import { POST as actionPOST } from "../app/api/admin/billing/actions/[action]/route";
import { GET as auditGET } from "../app/api/admin/billing/audit-log/route";
import { GET as tenantsGET } from "../app/api/admin/billing/tenants/route";
import { requireBillingOperator } from "@/lib/billingAdmin";
import { GET as overviewGET } from "../app/api/admin/billing/tenant-overview/route";

const REASON = "Duplicate invoice, ticket #9";

function makeGuardResult(overrides: { systemRole?: string; role?: string; tenantId?: string } = {}) {
    return {
        userToken: { id: "64b0000000000000000000e1" },
        userTenant: {
            _id: "64b0000000000000000000e2",
            role: overrides.role ?? "owner",
            tenantId: { _id: overrides.tenantId ?? SYSTEM, industry: "system" },
        },
        roles: { systemRole: overrides.systemRole ?? "owner", tenantRole: overrides.role ?? "owner" },
    };
}

const makeInvoice = (overrides: Record<string, unknown> = {}) => ({
    _id: INV_ID,
    tenantId: SYSTEM,
    payerCustomerId: TENANT,
    status: "pending",
    amountDue: 20,
    currency: "USD",
    ...overrides,
});

function postAction(action: string, body: unknown) {
    return actionPOST(
        new Request(`http://localhost/api/admin/billing/actions/${action}`, {
            method: "POST",
            body: JSON.stringify(body),
        }),
    );
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.SYSTEM_TENANT_ID = SYSTEM;
    auth.requireUserWithRole.mockResolvedValue(makeGuardResult());
    db.getDataFromDb.mockResolvedValue([makeInvoice()]);
    db.addItemsWithTransaction.mockResolvedValue([]);
});

describe("requireBillingOperator", () => {
    it("brings its own database lookup: the billing page runs it without any API route setup", async () => {
        auth.requireUserWithRole.mockResolvedValue(makeGuardResult());
        await requireBillingOperator(new Request("http://localhost/dashboard/billing-admin"));
        expect(auth.requireUserWithRole).toHaveBeenCalledWith(
            expect.objectContaining({ checkIfItemExistsOnDb: db.checkIfItemExistsOnDb }),
        );
    });
});

describe("POST /api/admin/billing/actions/[action]", () => {
    it("requires system owner + owner membership of the SYSTEM tenant", async () => {
        await postAction("void-invoice", { invoiceId: INV_ID, expectedStatus: "pending", reason: REASON });
        expect(auth.requireUserWithRole).toHaveBeenCalledWith(
            expect.objectContaining({
                allowedSystemRoles: ["owner"],
                allowedTenantRoles: ["owner"],
                category: "userTenants",
                data: { tenantId: SYSTEM },
                populate: { path: "tenantId" },
            }),
        );
    });

    it("voids the invoice and writes the audit in one transaction", async () => {
        const res = await postAction("void-invoice", { invoiceId: INV_ID, expectedStatus: "pending", reason: REASON });
        const json = await res.json();
        expect(json).toEqual(
            expect.objectContaining({ err: false, result: expect.objectContaining({ applied: true, status: "void" }) }),
        );
        const { operations } = db.addItemsWithTransaction.mock.calls[0]![0];
        expect(operations.map((o: { type: string; category: string }) => `${o.type}:${o.category}`)).toEqual(["update:invoices", "insert:auditLogs"]);
        expect(operations[1].data).toEqual(
            expect.objectContaining({ tenantId: SYSTEM, reason: REASON, actorUserId: "64b0000000000000000000e1" }),
        );
    });

    it("rejected by the guard (e.g. a tenant owner): no read, no write, no audit", async () => {
        auth.requireUserWithRole.mockRejectedValue(new Error("You don't have the required system permissions."));
        const res = await postAction("void-invoice", { invoiceId: INV_ID, expectedStatus: "pending", reason: REASON });
        expect((await res.json()).err).toBe(true);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
        expect(db.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it.each([
        ["a system 'user' member", { systemRole: "user", role: "user" }],
        ["an owner membership of a normal tenant", { tenantId: TENANT }],
    ])("the service re-checks the operator: %s is rejected without writes", async (_label, guard) => {
        auth.requireUserWithRole.mockResolvedValue(makeGuardResult(guard));
        const res = await postAction("void-invoice", { invoiceId: INV_ID, expectedStatus: "pending", reason: REASON });
        expect((await res.json()).err).toBe(true);
        expect(db.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it("rejects a missing reason without writing", async () => {
        const res = await postAction("void-invoice", { invoiceId: INV_ID, expectedStatus: "pending" });
        expect((await res.json()).err).toBe(true);
        expect(db.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it("returns applied:false (200) on a stale expected status", async () => {
        db.getDataFromDb.mockResolvedValue([makeInvoice({ status: "void" })]);
        const res = await postAction("void-invoice", { invoiceId: INV_ID, expectedStatus: "pending", reason: REASON });
        expect(res.status).toBe(200);
        expect((await res.json()).result).toEqual(expect.objectContaining({ applied: false, status: "void" }));
        expect(db.addItemsWithTransaction).not.toHaveBeenCalled();
    });

    it("rejects an unknown action", async () => {
        const res = await postAction("delete-everything", { reason: REASON });
        expect((await res.json()).err).toBe(true);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });
});

describe("GET /api/admin/billing/audit-log", () => {
    const get = (qs: string) => auditGET(new Request(`http://localhost/api/admin/billing/audit-log?${qs}`));

    it("lists SYSTEM audit records newest first with a capped page", async () => {
        db.getDataFromDb.mockResolvedValue([{ _id: "a" }, { _id: "b" }, { _id: "c" }]);
        const res = await get(`targetTenantId=${TENANT}&_limit=2&tenantId=${TENANT}`);
        const json = await res.json();
        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "auditLogs",
                data: { tenantId: SYSTEM, targetTenantId: TENANT },
                sort: { createdAt: -1 },
                limit: 3,
                skip: 0,
            }),
        );
        expect(json.result).toEqual(expect.objectContaining({ value: [{ _id: "a" }, { _id: "b" }], hasMore: true }));
    });

    it("rejects non-owners before reading", async () => {
        auth.requireUserWithRole.mockRejectedValue(new Error("nope"));
        expect((await (await get("")).json()).err).toBe(true);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects an invalid filter id", async () => {
        expect((await (await get("targetId=%7B%22%24ne%22%3Anull%7D")).json()).err).toBe(true);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });
});

describe("GET /api/admin/billing/tenants", () => {
    const get = (qs: string) => tenantsGET(new Request(`http://localhost/api/admin/billing/tenants?${qs}`));

    it("searches tenants behind the operator guard and returns whitelisted rows", async () => {
        db.getDataFromDb.mockResolvedValue([
            { _id: TENANT, name: "Studio Azul", slug: "studio-azul", status: "paused", industry: "weddings", plan: "pro" },
        ]);
        const json = await (await get("q=azul")).json();
        expect(auth.requireUserWithRole).toHaveBeenCalledWith(
            expect.objectContaining({ category: "userTenants", data: { tenantId: SYSTEM }, populate: { path: "tenantId" } }),
        );
        expect(db.getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({ category: "tenants", limit: 20 }));
        expect(json.result.value).toEqual([
            { _id: TENANT, name: "Studio Azul", slug: "studio-azul", status: "paused", industry: "weddings", createdAt: null },
        ]);
    });

    it("rejects non-owners before reading", async () => {
        auth.requireUserWithRole.mockRejectedValue(new Error("nope"));
        expect((await (await get("q=azul")).json()).err).toBe(true);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects a too-short query before reading", async () => {
        expect((await (await get("q=a")).json()).err).toBe(true);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });
});

describe("GET /api/admin/billing/tenant-overview", () => {
    const get = (qs: string) => overviewGET(new Request(`http://localhost/api/admin/billing/tenant-overview?${qs}`));

    it("returns the tenant's platform billing scoped to SYSTEM + tenant", async () => {
        db.getDataFromDb.mockImplementation(async ({ category }: { category: string }) =>
            category === "tenants" ? [{ _id: TENANT, name: "T", slug: "t", status: "paused", industry: "weddings" }] : [],
        );
        const json = await (await get(`tenantId=${TENANT}&_limit=10`)).json();
        expect(json.err).toBe(false);
        expect(json.result.tenant).toEqual(expect.objectContaining({ _id: TENANT, status: "paused" }));
        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "invoices", data: { tenantId: SYSTEM, payerCustomerId: TENANT }, limit: 11 }),
        );
        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                data: { tenantId: SYSTEM, parentModel: "Tenant", parent_id: TENANT },
            }),
        );
    });

    it("rejects non-owners before reading", async () => {
        auth.requireUserWithRole.mockRejectedValue(new Error("nope"));
        expect((await (await get(`tenantId=${TENANT}`)).json()).err).toBe(true);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects an invalid tenant id before reading", async () => {
        expect((await (await get("tenantId=%7B%22%24ne%22%3Anull%7D")).json()).err).toBe(true);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });

    it("errors when the tenant does not exist, without reading its billing rows", async () => {
        db.getDataFromDb.mockResolvedValue([]);
        expect((await (await get(`tenantId=${TENANT}`)).json()).err).toBe(true);
        expect(db.getDataFromDb).toHaveBeenCalledTimes(1);
    });
});
