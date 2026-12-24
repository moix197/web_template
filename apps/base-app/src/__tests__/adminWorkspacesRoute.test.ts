import { beforeEach, describe, expect, it, vi } from "vitest";

// poc-workspaces C02 Invariant: only the system owner can create a workspace in
// a hidden industry; nobody can create one in `system`, a legacy or an unknown
// industry; and a retry never duplicates. Runs the real route, tenants config,
// resolveContext / runCreateLifecycle and hook engine; only the guard, the DB
// functions and the models are faked. `pocA` (internal, billing off) is added
// to the real registry.

const SYSTEM = "64b000000000000000000009";
const DEFAULT_PLAN = "64b0000000000000000000c1";
const OPERATOR = "64b0000000000000000000e1";
const OTHER_USER = "64b0000000000000000000f1";
const EXISTING_TENANT = "64b0000000000000000000a1";

type Doc = Record<string, unknown>;
type InsertOp = { type: string; category: string; data: Doc };

const auth = vi.hoisted(() => ({ requireUserWithRole: vi.fn() }));
const db = vi.hoisted(() => {
    const store: Record<string, Doc[]> = {};
    const matches = (doc: Doc, filter: Doc) =>
        Object.entries(filter).every(([key, value]) => String(doc[key]) === String(value));
    const session = {
        startTransaction: () => undefined,
        commitTransaction: async () => undefined,
        abortTransaction: async () => undefined,
        endSession: () => undefined,
    };
    return {
        store,
        checkIfItemExistsOnDb: vi.fn(async ({ category, data }: { category: string; data: Doc }) =>
            (store[category] ?? []).find((doc) => matches(doc, data)) ?? null),
        getDataFromDb: vi.fn(async () => []),
        addItemToDb: vi.fn(async () => {
            throw new Error("unexpected single insert");
        }),
        addItemsWithTransaction: vi.fn(async ({ operations }: { operations: InsertOp[] }) =>
            operations.map((op) => ({ id: op.data._id ?? `${op.category}-id`, data: op.data }))),
        connectToDatabase: vi.fn(async () => ({ client: { startSession: () => session } })),
    };
});

vi.mock("@/industries/registry", async (importOriginal) => {
    const real = await importOriginal<typeof import("@/industries/registry")>();
    const pocA = {
        key: "pocA",
        label: { en: "Client A", es: "Cliente A" },
        visibility: "internal" as const,
        roles: "standard" as const,
        categories: {},
        features: { billing: false },
    };
    const base = real.industryRegistry;
    const list = [...base.list, pocA];
    return {
        ...real,
        industryRegistry: {
            ...base,
            list,
            keys: list.map((entry) => entry.key),
            byKey: { ...base.byKey, pocA },
            categoriesByIndustry: { ...base.categoriesByIndustry, pocA: {} },
        },
    };
});
const routeConfigs = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/lib/customApiHandler", async () => {
    const { apiHandler } = await import("@moix197/next-server/src/api/handlers/handler");
    return {
        customApiHandler: (handlers: Parameters<typeof apiHandler>[0], routeConfig?: unknown) => {
            const dispatch = apiHandler(handlers);
            routeConfigs.set(Object.values(handlers)[0]?.name ?? "", routeConfig);
            return dispatch;
        },
    };
});
vi.mock("@moix197/web_auth", () => auth);
vi.mock("@/data/models/models", () => {
    const schema = { path: () => undefined };
    const model = { schema };
    return { basicModels: { tenants: model, userTenants: model, subscriptions: model, plans: model } };
});
vi.mock("@moix197/db/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/db/server")>()),
    checkIfItemExistsOnDb: db.checkIfItemExistsOnDb,
    getDataFromDb: db.getDataFromDb,
    addItemToDb: db.addItemToDb,
    addItemsWithTransaction: db.addItemsWithTransaction,
    connectToDatabase: db.connectToDatabase,
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/helpers/src/accessMirroringHooks", () => ({ runAccessMirroringHook: vi.fn(async () => undefined) }));
vi.mock("@moix197/server-helpers", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/server-helpers")>()),
    broadcastItemEvent: vi.fn(async () => undefined),
}));

import { setAuthConfig } from "@moix197/auth/config";
import { resolveContext, runCreateLifecycle, type CreateLifecycleDeps } from "@moix197/server-helpers";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { basicModels } from "@/data/models/models";
import { getConfigByCategory } from "@/data/config/configs";
import tenants from "@/data/config/tenants";
import { industryRoleRegistry } from "@/data/roles/registry";
import { industryRegistry } from "@/industries/registry";
import { GET, POST } from "@/app/api/admin/workspaces/route";
import { GET as publicIndustriesGET } from "@/app/api/workspaceIndustries/route";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry,
    secret: "",
});

/** Every industry a workspace can have, in registration order, and those anyone may choose. */
const WORKSPACE_INDUSTRIES = industryRegistry.list.filter(({ key }) => key !== "system").map(({ key, visibility }) => [key, visibility]);
const PUBLIC_KEYS = WORKSPACE_INDUSTRIES.filter(([, visibility]) => visibility === "public").map(([key]) => key);

function makeGuardResult(overrides: { systemRole?: string; role?: string; tenantId?: string; userId?: string } = {}) {
    return {
        userToken: { id: overrides.userId ?? OPERATOR, role: overrides.systemRole ?? "owner", name: "Op", account: "op@example.com" },
        userTenant: {
            _id: "64b0000000000000000000e2",
            role: overrides.role ?? "owner",
            tenantId: { _id: overrides.tenantId ?? SYSTEM, industry: "system" },
        },
        roles: { systemRole: overrides.systemRole ?? "owner", tenantRole: overrides.role ?? "owner" },
    };
}

function post(data: Doc) {
    return POST(
        new Request("http://localhost/api/admin/workspaces", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ data }),
        }),
    );
}

const get = () => GET(new Request("http://localhost/api/admin/workspaces"));

const insertedOps = (): InsertOp[] => db.addItemsWithTransaction.mock.calls.flatMap(([args]) => args.operations);

function expectNoInserts() {
    expect(db.addItemsWithTransaction).not.toHaveBeenCalled();
    expect(db.addItemToDb).not.toHaveBeenCalled();
}

function seedWorkspace(overrides: Doc = {}, membership: Doc | null = { userId: OPERATOR, role: "owner", status: "active" }) {
    db.store.tenants = [{ _id: EXISTING_TENANT, name: "Acme", slug: "acme", industry: "pocA", ...overrides }];
    db.store.userTenants = membership ? [{ _id: "64b0000000000000000000b1", tenantId: EXISTING_TENANT, ...membership }] : [];
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.unstubAllEnvs();
    process.env.SYSTEM_TENANT_ID = SYSTEM;
    // develop resolves planId per request and fails closed when unset
    process.env.SYSTEM_DEFAULT_PLAN_ID = DEFAULT_PLAN;
    db.store.tenants = [];
    db.store.userTenants = [];
    auth.requireUserWithRole.mockResolvedValue(makeGuardResult());
});

describe("POST /api/admin/workspaces", () => {
    it("requires system owner + owner membership of the SYSTEM tenant", async () => {
        await post({ name: "Acme", industry: "pocA" });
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

    it("creates a hidden-industry workspace with the operator as owner and no subscription (billing off)", async () => {
        const res = await post({ name: "Acme", industry: "pocA" });
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json).toEqual(expect.objectContaining({ err: false, created: true }));
        expect(json.value).toEqual(expect.objectContaining({ slug: "acme", industry: "pocA", status: "active" }));
        const ops = insertedOps();
        expect(ops.map((op) => op.category)).toEqual(["tenants", "userTenants"]);
        expect(ops[1]!.data).toEqual(
            expect.objectContaining({ userId: OPERATOR, role: "owner", status: "active", tenantId: ops[0]!.data._id }),
        );
    });

    it("a retry returns the existing workspace: created:false, same _id, no insert", async () => {
        seedWorkspace();
        const json = await (await post({ name: "Acme", industry: "pocA" })).json();

        expect(json).toEqual(expect.objectContaining({ err: false, created: false }));
        expect(json.value._id).toBe(EXISTING_TENANT);
        expectNoInserts();
    });

    it("scopes the retry's membership read to the tenant, the caller, owner and active", async () => {
        seedWorkspace();
        await post({ name: "Acme", industry: "pocA" });
        expect(db.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "userTenants",
                data: { tenantId: EXISTING_TENANT, userId: OPERATOR, role: "owner", status: "active" },
            }),
        );
    });

    it("a normal user is refused by the guard: no read, no insert", async () => {
        auth.requireUserWithRole.mockRejectedValue(new Error("You don't have the required system permissions."));
        const res = await post({ name: "Acme", industry: "pocA" });

        // Shared admin guard: a plain Error, so 500 (same as admin/billing/*), not 403.
        expect(res.status).toBe(500);
        expect((await res.json()).err).toBe(true);
        expect(db.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expect(db.getDataFromDb).not.toHaveBeenCalled();
        expectNoInserts();
    });

    it.each([
        ["a system 'user' member", { systemRole: "user", role: "user" }],
        ["an owner membership of a normal tenant", { tenantId: EXISTING_TENANT }],
    ])("re-checks the operator: %s is refused without inserts", async (_label, guard) => {
        auth.requireUserWithRole.mockResolvedValue(makeGuardResult(guard));
        const json = await (await post({ name: "Acme", industry: "pocA" })).json();

        expect(json.err).toBe(true);
        expectNoInserts();
    });

    it.each(["system", "lovebooks", "acme", undefined])("industry %s → 400, no insert", async (industry) => {
        const res = await post({ name: "Acme", industry });

        expect(res.status).toBe(400);
        expect((await res.json()).err).toBe(true);
        expect(db.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expectNoInserts();
    });

    it("an industry outside ENABLED_INDUSTRIES → 400, no insert", async () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "workshop");
        const res = await post({ name: "Acme", industry: "pocA" });

        expect(res.status).toBe(400);
        expectNoInserts();
    });

    it("a name with no usable slug → 400, no insert", async () => {
        const res = await post({ name: "!!!", industry: "pocA" });

        expect(res.status).toBe(400);
        expectNoInserts();
    });

    it.each([
        ["another user's workspace", {}, { userId: OTHER_USER, role: "owner", status: "active" }],
        ["the caller's inactive membership", {}, { userId: OPERATOR, role: "owner", status: "paused" }],
        ["the caller's non-owner membership", {}, { userId: OPERATOR, role: "member", status: "active" }],
        ["no membership at all", {}, null],
        ["the caller's workspace in another industry", { industry: "workshop" }, undefined],
    ])("slug taken by %s → 409, no insert", async (_label, tenant, membership) => {
        seedWorkspace(tenant, membership);
        const res = await post({ name: "Acme", industry: "pocA" });

        expect(res.status).toBe(409);
        expectNoInserts();
    });

    it("never mutates the shared tenants config", async () => {
        const snapshot = () => JSON.stringify(getConfigByCategory("system").tenants);
        const publicIndustries = () =>
            tenants.forms.create.values.find((field) => field.name === "industry")?.options;
        const before = snapshot();
        expect((await (await post({ name: "Acme", industry: "pocA" })).json()).created).toBe(true);
        expect(snapshot()).toBe(before);
        expect(publicIndustries()?.map(({ value }) => value)).toEqual(PUBLIC_KEYS);
    });
});

describe("GET /api/admin/workspaces", () => {
    it("returns the operator options to the system owner", async () => {
        const json = await (await get()).json();
        expect(json.err).toBe(false);
        expect(json.industries.map((option: { value: string; visibility: string }) => [option.value, option.visibility])).toEqual(WORKSPACE_INDUSTRIES);
        expect(WORKSPACE_INDUSTRIES).toEqual(expect.arrayContaining([["workshop", "public"], ["pocA", "internal"]]));
    });

    it("refuses a normal user", async () => {
        auth.requireUserWithRole.mockRejectedValue(new Error("You don't have the required system permissions."));
        const res = await get();
        expect(res.status).toBe(500);
        const json = await res.json();
        expect(json.err).toBe(true);
        expect(json.industries).toBeUndefined();
        expect(db.checkIfItemExistsOnDb).not.toHaveBeenCalled();
        expectNoInserts();
    });
});

describe("public path (/api/create lifecycle)", () => {
    // The same deps the /api/create route injects.
    const deps: CreateLifecycleDeps = {
        getConfigByCategory,
        basicModels: basicModels as CreateLifecycleDeps["basicModels"],
        connectToDatabase: db.connectToDatabase as unknown as CreateLifecycleDeps["connectToDatabase"],
        validateValues: validateValuesFromDataModelAndReturnOnlyValidOnes,
        allowedFieldsForAction,
    };
    const userToken = { id: OTHER_USER, role: "user" };

    async function publicCreate(industry: string) {
        const body = { category: "tenants", data: { name: "Acme", industry } };
        const ctx = await resolveContext(body, userToken, null, deps);
        return runCreateLifecycle({
            body,
            userToken,
            userTenant: null,
            cfgForCat: ctx.cfgForCat,
            validatedValues: ctx.validatedValues,
            tenantId: ctx.tenantId,
            broadcastCallback: vi.fn(),
            deps,
        });
    }

    it.each(["pocA", "system"])("a normal user creating in %s is refused with 0 inserts", async (industry) => {
        await expect(publicCreate(industry)).rejects.toThrow("Invalid option selected");
        expectNoInserts();
    });

    it("a public industry still passes the select (control)", async () => {
        await publicCreate("workshop").catch(() => undefined);
        expect(insertedOps()[0]).toEqual(expect.objectContaining({ category: "tenants" }));
    });
});

describe("GET /api/workspaceIndustries (public select, server-side ENABLED_INDUSTRIES)", () => {
    const list = async () => {
        const json = await (await publicIndustriesGET(new Request("http://localhost/api/workspaceIndustries"))).json();
        return json.industries.map((option: { value: string }) => option.value);
    };

    it("lists the public industries when ENABLED_INDUSTRIES is unset (same as the client config)", async () => {
        expect(PUBLIC_KEYS).toEqual(expect.arrayContaining(["workshop", "kiosk"]));
        expect(PUBLIC_KEYS).not.toContain("pocA");
        expect(await list()).toEqual(PUBLIC_KEYS);
    });

    it("narrows to the deployment subset the client cannot see", async () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "kiosk,pocA");
        expect(await list()).toEqual(["kiosk"]);
    });

    it("requires a signed-in user (any system role), no tenant", () => {
        expect(routeConfigs.get("listPublicIndustries")).toEqual({
            auth: { action: "read", systemRoles: ["owner", "user", "viewer"] },
        });
    });
});
