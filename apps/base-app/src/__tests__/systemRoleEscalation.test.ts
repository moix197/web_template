import { describe, it, expect, vi, beforeEach } from "vitest";

// Security regression (audit finding 1): a workspace owner holding "*" could set
// `users.role = "owner"` on their own user through the generic update routes, and
// the operator routes accepted that system role without a SYSTEM-tenant membership.
// Real guard, role registry, configs and validation; only the DB is faked.

const SYSTEM_TENANT = "64b000000000000000000009";
const TENANT = "64b000000000000000000001";
const USER = "64b0000000000000000000aa";

type RouteConfig = {
    auth: { tenantIdFrom: (ctx: unknown) => unknown; permissionsFrom: unknown };
};

const m = vi.hoisted(() => ({
    routeConfigs: [] as unknown[],
    ctx: {} as Record<string, unknown>,
    updateItemFromDb: vi.fn(async () => ({})),
    checkIfItemExistsOnDb: vi.fn(),
    getDataFromDb: vi.fn(async (): Promise<unknown[]> => []),
    validateMerchantAccountCredentials: vi.fn(),
    session: {
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(),
        abortTransaction: vi.fn(),
        endSession: vi.fn(),
    },
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: Record<string, unknown>, config: unknown) => {
        const handler = (handlers.POST ?? handlers.GET) as object;
        return Object.assign((req: Request) => (handler as (r: Request) => unknown)(req), { config });
    },
}));
vi.mock("@moix197/next-server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/next-server")>()),
    getRequestContext: () => m.ctx,
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/db/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/db/server")>()),
    checkIfItemExistsOnDb: m.checkIfItemExistsOnDb,
    getDataFromDb: m.getDataFromDb,
    updateItemFromDb: m.updateItemFromDb,
    connectToDatabase: async () => ({ client: { startSession: () => m.session } }),
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/payments/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/payments/server")>()),
    validateMerchantAccountCredentials: m.validateMerchantAccountCredentials,
}));
// The package root pulls next-auth (needs the Next runtime): the real guard is enough.
vi.mock("@moix197/web_auth", () => import("@moix197/web_auth/src/server/guard"));
vi.mock("@moix197/web_auth/src/server/sessionUser", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/web_auth/src/server/sessionUser")>()),
    // The escalated user: system role owner, but no membership of the SYSTEM tenant.
    getVerifiedSessionUser: vi.fn(async () => ({ id: USER, role: "owner" })),
}));

import { POST as updatePost } from "../app/api/update/route";
import { POST as bulkUpdatePost } from "../app/api/bulkUpdate/route";
import { POST as createPost } from "../app/api/create/route";
import { GET as getDataGet } from "../app/api/getData/route";
import { fetchCategoryData } from "../app/api/getData/fetchers";
import { GET as queueGet } from "../app/api/admin/queue/route";
import { POST as queueActionPost } from "../app/api/admin/queue/[action]/route";
import { GET as queueHistoryGet } from "../app/api/admin/queue-history/route";
import { GET as userActivityGet } from "../app/api/admin/user-activity/route";
import { GET as connectGet } from "../app/api/payments/merchant-accounts/connect/route";
import users from "@/data/config/users";
import { setAuthConfig } from "@moix197/auth/config";
import { industryRoleRegistry } from "@/data/roles/registry";
import { buildStandardRoles } from "@/data/roles/standardRoles";

type Handler = (req: Request) => Promise<unknown>;
const run = (handler: unknown, url = "http://localhost/api/x", method = "POST") =>
    (handler as Handler)(
        new Request(url, method === "GET" ? { method } : { method, body: JSON.stringify({ confirm: true, queueName: "emails" }) }),
    );
const configOf = (handler: unknown) => (handler as { config: RouteConfig }).config;

/** Membership lookup: the user owns TENANT and nothing else. */
const membershipLookup = vi.fn(async ({ data }: { data: { tenantId?: string } }) =>
    data.tenantId === TENANT ? { _id: "ut1", role: "owner", tenantId: { _id: TENANT, industry: "kiosk" } } : null);

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SYSTEM_TENANT_ID", SYSTEM_TENANT);
    setAuthConfig({
        checkIfItemExistsOnDb: membershipLookup as unknown as Parameters<typeof setAuthConfig>[0]["checkIfItemExistsOnDb"],
        basicModels: {},
        basicConfigs: {},
        industryRoleRegistry: { ...industryRoleRegistry, standardtest: buildStandardRoles([]) },
        secret: "test",
    });
    m.checkIfItemExistsOnDb.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...data, role: "user" }));
});

describe("system role through the generic write routes", () => {
    it("the users update form does not offer the system role", () => {
        expect(users.forms.update.values.map((field) => field.name)).not.toContain("role");
    });

    it.each([
        ["/api/update", "kiosk", updatePost, { id: USER }],
        ["/api/update", "standardtest", updatePost, { id: USER }],
        ["/api/bulkUpdate", "kiosk", bulkUpdatePost, { ids: [USER] }],
        ["/api/bulkUpdate", "standardtest", bulkUpdatePost, { ids: [USER] }],
    ])("%s as a %s owner never writes users.role", async (_route, industry, handler, target) => {
        m.ctx = {
            body: { category: "users", ...target, data: { name: "Eve", role: "owner" }, activeTenant: { _id: TENANT } },
            userToken: { id: USER, role: "user" },
            userTenant: { _id: "64b0000000000000000000bb", role: "owner", tenantId: { _id: TENANT, industry, status: "active" } },
        };

        await run(handler);

        expect(m.updateItemFromDb).toHaveBeenCalledTimes(1);
        const [write] = m.updateItemFromDb.mock.calls[0] as unknown as [{ data: Record<string, unknown> }];
        expect(write.data).toEqual(expect.objectContaining({ name: "Eve" }));
        expect(write.data).not.toHaveProperty("role");
    });
});

describe("operator routes need an owner membership of the SYSTEM tenant", () => {
    it.each([
        ["admin/queue", queueGet, "GET", ""],
        ["admin/queue/drain", queueActionPost, "POST", ""],
        ["admin/queue-history", queueHistoryGet, "GET", ""],
        ["admin/user-activity", userActivityGet, "GET", ""],
        // The caller's own workspace used to satisfy this one.
        ["payments/merchant-accounts/connect", connectGet, "GET", `?id=${USER}&tenantId=${TENANT}`],
    ])("%s refuses a system-role owner who is not one", async (path, handler, method, query) => {
        await expect(run(handler, `http://localhost/api/${path}${query}`, method)).rejects.toMatchObject({ statusCode: 403 });

        expect(membershipLookup).toHaveBeenCalledWith(
            expect.objectContaining({ data: { tenantId: SYSTEM_TENANT, userId: USER, status: "active" } }),
        );
        expect(m.getDataFromDb).not.toHaveBeenCalled();
        expect(m.validateMerchantAccountCredentials).not.toHaveBeenCalled();
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });
});

// Security regression: the guard read the first `activeTenantId`, the handler the
// last, so repeating the parameter read any other workspace.
describe("/api/getData with repeated query parameters", () => {
    const VICTIM = "64b0000000000000000000ff";
    const ownerContext = (query: string) => ({
        searchParams: new URLSearchParams(query),
        userToken: { id: USER, role: "user" },
        userTenant: { _id: "64b0000000000000000000bb", userId: USER, role: "owner", tenantId: { _id: TENANT, industry: "kiosk", status: "active" as const } },
    });

    it("reads the workspace the guard checked, not a later one", async () => {
        m.ctx = ownerContext(`category=invites&filters={}&activeTenantId=${TENANT}&activeTenantId=${VICTIM}`);
        expect(configOf(getDataGet).auth.tenantIdFrom(m.ctx)).toBe(TENANT);

        await run(getDataGet, "http://localhost/api/getData", "GET");

        expect(m.getDataFromDb).toHaveBeenCalledTimes(1);
        expect(m.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "invites", data: expect.objectContaining({ tenantId: TENANT }) }),
        );
    });

    it("reads the category the guard checked, not a later one", async () => {
        m.ctx = ownerContext(`category=invites&category=invoices&filters={}&activeTenantId=${TENANT}`);

        await run(getDataGet, "http://localhost/api/getData", "GET");

        expect(m.getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({ category: "invites" }));
    });

    it("the shared reader refuses a workspace other than the membership's", async () => {
        const { userToken, userTenant } = ownerContext("");

        const result = await fetchCategoryData({ category: "invites", activeTenantId: VICTIM, filters: "{}", userToken, userTenant });

        expect(result).toEqual(expect.objectContaining({ value: [], allowed: false }));
        expect(m.getDataFromDb).not.toHaveBeenCalled();
    });
});

describe("routes that skip the membership check pass no tenant to the guard", () => {
    it("/api/create of a workspace ignores the active tenant", () => {
        const { tenantIdFrom } = configOf(createPost).auth;
        expect(tenantIdFrom({ body: { category: "tenants", activeTenant: { _id: TENANT } } })).toBeUndefined();
        expect(tenantIdFrom({ body: { category: "tasks", activeTenant: { _id: TENANT } } })).toBe(TENANT);
    });

    it("/api/getData of the user's workspaces ignores the active tenant", () => {
        const { tenantIdFrom } = configOf(getDataGet).auth;
        const ctx = (category: string) => ({ searchParams: new URLSearchParams({ category, activeTenantId: TENANT }) });
        expect(tenantIdFrom(ctx("tenants"))).toBeUndefined();
        expect(tenantIdFrom(ctx("tasks"))).toBe(TENANT);
    });
});
