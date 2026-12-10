import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";
import type { RequestContext } from "@moix197/next-server";
import type { IndustryFeature } from "@/industries/_core/features";

// The per-industry feature gate run by the REAL customApiHandler + composeMiddleware:
// a workspace reaches a feature route only if its industry has the feature
// (403 otherwise), independent of permissions (every caller here is an owner
// holding "*"). A feature no enabled industry has is 404 for everyone.

const TENANT = "64b000000000000000000001";

const m = vi.hoisted(() => ({
    entries: [] as unknown[],
    userTenant: null as unknown,
    uploadFile: vi.fn(async () => ({ _id: "64b0000000000000000000f3", name: "a.txt" })),
}));

vi.mock("@/industries/registry", async () => {
    const { buildIndustryRegistry, defineIndustry } = await import("@/industries/_core/defineIndustry");
    const make = (key: string, features?: Partial<Record<IndustryFeature, boolean>>) =>
        defineIndustry({ key, label: { en: key, es: key }, visibility: "public", roles: "standard", categories: {}, features });
    const all = {
        weddings: make("weddings"),
        poc_a: make("poc_a", { billing: false, payments: false, gmail: false }),
        poc_pay: make("poc_pay", { billing: false }),
        poc_b: make("poc_b", { files: false }),
        system: make("system"),
    };
    m.entries = Object.values(all);
    return {
        LEGACY_INDUSTRY_KEYS: ["lovebooks", "custom"],
        get industryRegistry() {
            return buildIndustryRegistry(m.entries as Parameters<typeof buildIndustryRegistry>[0]);
        },
        __entries: all,
    };
});

// Auth is the platform module's job; here it only resolves the membership.
vi.mock("@moix197/web_auth", () => ({
    authMiddleware: {
        name: "auth",
        before(ctx: RequestContext) {
            ctx.userToken = { id: "u1", role: "owner" } as RequestContext["userToken"];
            ctx.userTenant = m.userTenant as AuthenticatedUserTenant | null;
        },
    },
    getVerifiedSessionUser: vi.fn(async () => ({ id: "u1" })),
    requireUserWithRole: vi.fn(async () => ({ userTenant: m.userTenant, userToken: { id: "u1" } })),
}));
vi.mock("@moix197/rate-limit/server", () => ({
    rateLimitMiddleware: { name: "rateLimit" },
    resolveRateLimitPolicy: () => ({ strategy: "fixed-window", limit: 100, windowMs: 1000 }),
}));
vi.mock("@moix197/observability/server", () => ({ createObservabilityMiddleware: vi.fn(), circuitBreaker: {} }));
vi.mock("@moix197/db/server", () => ({
    addItemToDb: vi.fn(),
    getDataFromDb: vi.fn(async () => []),
    updateItemFromDb: vi.fn(),
    deleteItemFromDb: vi.fn(),
}));
vi.mock("@moix197/validation", () => ({ validateValuesFromDataModelAndReturnOnlyValidOnes: vi.fn() }));
vi.mock("@/data/config/configs", () => ({ basicConfigs: {}, getConfigByCategory: () => ({}) }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/config/setupAuth", () => ({ setupAuth: vi.fn() }));
vi.mock("@/config/setupFileExplorer", () => ({ setupFileExplorer: vi.fn() }));
vi.mock("@/config/setupMailer", () => ({ setupMailer: vi.fn() }));
vi.mock("@/config/setupRateLimit", () => ({ setupDurableRateLimitStore: vi.fn() }));
// Bootstrap gate is covered by customApiHandlerBootstrap.test.ts
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined) }));
// Upload route collaborators.
vi.mock("@moix197/file_explorer", () => ({ uploadFile: m.uploadFile, getMaxUploadBytes: () => 1024 }));
vi.mock("@moix197/file_explorer/config", () => ({ getStorageClient: vi.fn(), getFileExplorerConfig: vi.fn(() => ({})) }));
vi.mock("@moix197/web_auth/src/server/membershipCheck", () => ({ checkUpdatePermission: vi.fn(async () => true) }));
vi.mock("@/lib/fileSystemParentAccess", () => ({ assertParentItemUpdateAccess: vi.fn(async () => undefined) }));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/server-helpers", () => ({ attachDocumentReference: vi.fn() }));
vi.mock("@/lib/boundedRequestBody", () => ({
    BodyTooLargeError: class BodyTooLargeError extends Error {},
    bodyTooLargeResponse: vi.fn(),
    rejectDeclaredBodyLength: () => null,
    readBoundedFormData: async () => {
        const form = new FormData();
        form.set("file", new Blob(["x"]), "a.txt");
        form.set("parentFolderId", "64b0000000000000000000f2");
        form.set("imageCategory", "tasks");
        form.set("tenantId", TENANT);
        return form;
    },
}));

import { customApiHandler } from "@/lib/customApiHandler";
import { POST as uploadPost } from "../app/api/upload/route";
import * as registryModule from "@/industries/registry";

const entries = (registryModule as unknown as { __entries: Record<string, unknown> }).__entries;

function useRegistry(...keys: string[]) {
    m.entries = keys.map((key) => entries[key]);
}

function makeUserTenant(industry: string, role = "owner"): AuthenticatedUserTenant {
    return { _id: "64b0000000000000000000aa", userId: "64b0000000000000000000ff", role, tenantId: { _id: TENANT, industry, status: "active" } };
}

const AUTH = { auth: { action: "create" as const, systemRoles: ["owner", "user"], requiredPermissions: ["*"], secret: "test-secret" } };

async function call(path: string, options: { industry?: string; auth?: boolean; method?: "GET" | "POST" } = {}) {
    const { industry, auth = true, method = "POST" } = options;
    m.userTenant = industry ? makeUserTenant(industry) : null;
    const handler = vi.fn(async () => ({ ok: true }));
    const route = customApiHandler({ [method]: handler }, auth ? AUTH : undefined);
    const res = await route(new Request(`http://localhost${path}`, { method }));
    return { res, handler, body: (await res.json()) as Record<string, unknown> };
}

beforeEach(() => {
    vi.clearAllMocks();
    useRegistry("weddings", "poc_a", "poc_pay", "poc_b", "system");
});

describe("workspace layer (403, independent of permissions)", () => {
    it.each([
        ["weddings", "/api/fileSystem/createFolder"],
        ["poc_pay", "/api/payments/checkout"],
        ["poc_a", "/api/create"],
        ["poc_b", "/api/payments/subscription"],
    ])("%s reaches %s", async (industry, path) => {
        const { res, handler } = await call(path, { industry });
        expect(res.status).toBe(200);
        expect(handler).toHaveBeenCalledTimes(1);
    });

    it.each([
        ["poc_b", "/api/fileSystem/createFolder"],
        ["poc_pay", "/api/payments/subscription"],
        ["poc_a", "/api/payments/checkout"],
        ["poc_a", "/api/email/connect/gmail"],
        ["lovebooks", "/api/pdf/extract-and-update"],
        ["custom", "/api/getUserTenantForSocket"],
        ["unknown_industry", "/api/fileSystem/delete"],
    ])("%s owner is refused on %s and the handler never runs", async (industry, path) => {
        const { res, handler, body } = await call(path, { industry });
        expect(res.status).toBe(403);
        expect(body).toEqual(expect.objectContaining({ err: true, code: "feature_not_enabled" }));
        expect(handler).not.toHaveBeenCalled();
    });

    it("a missing industry on the membership fails closed", async () => {
        m.userTenant = { ...makeUserTenant("weddings"), tenantId: { _id: TENANT } };
        const handler = vi.fn(async () => ({ ok: true }));
        const res = await customApiHandler({ POST: handler }, AUTH)(new Request("http://localhost/api/fileSystem/delete", { method: "POST" }));
        expect(res.status).toBe(403);
        expect(handler).not.toHaveBeenCalled();
    });

    it("auth that resolved no membership is refused on a feature route (fail closed)", async () => {
        const { res, handler } = await call("/api/payments/subscription");
        expect(res.status).toBe(403);
        expect(handler).not.toHaveBeenCalled();
    });

    it("auth that resolved no membership still reaches an ungated route", async () => {
        const { res, handler } = await call("/api/getData");
        expect(res.status).toBe(200);
        expect(handler).toHaveBeenCalled();
    });

    it("the system industry has the deployment's features", async () => {
        const { res, handler } = await call("/api/payments/subscription", { industry: "system" });
        expect(res.status).toBe(200);
        expect(handler).toHaveBeenCalled();
    });
});

describe("deployment layer (404, unauthenticated and system routes)", () => {
    it("a deployment without gmail answers a gmail route with 404 before auth decides", async () => {
        useRegistry("poc_a", "system");
        const { res, handler } = await call("/api/email/connect/gmail", { industry: "system", method: "GET" });
        expect(res.status).toBe(404);
        expect(handler).not.toHaveBeenCalled();
    });

    it("refuses the shared payment webhook when no industry has billing or payments", async () => {
        useRegistry("poc_a", "system");
        const { res, handler } = await call("/api/webhooks/paypal", { auth: false });
        expect(res.status).toBe(404);
        expect(handler).not.toHaveBeenCalled();
    });

    it("runs the shared payment webhook when an industry has payments only", async () => {
        useRegistry("poc_pay", "system");
        const { res, handler } = await call("/api/webhooks/paypal", { auth: false });
        expect(res.status).toBe(200);
        expect(handler).toHaveBeenCalled();
    });

    it("runs the system-owner billing operator route (in-handler auth, no routeConfig)", async () => {
        const { res, handler } = await call("/api/admin/billing/tenants", { auth: false, method: "GET" });
        expect(res.status).toBe(200);
        expect(handler).toHaveBeenCalled();
    });

    it("refuses the billing operator route when no industry has billing", async () => {
        useRegistry("poc_pay", "system");
        const { res, handler } = await call("/api/admin/billing/tenants", { auth: false, method: "GET" });
        expect(res.status).toBe(404);
        expect(handler).not.toHaveBeenCalled();
    });

    it("refuses a pathname with no route entry (fail closed)", async () => {
        const { res, handler } = await call("/api/not-a-route", { industry: "weddings" });
        expect(res.status).toBe(404);
        expect(handler).not.toHaveBeenCalled();
    });
});

describe("MIDDLEWARE_ENABLED=false kill switch (chain skipped)", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("still answers a route whose feature the deployment lacks with 404", async () => {
        vi.stubEnv("MIDDLEWARE_ENABLED", "false");
        useRegistry("poc_a", "system");
        const { res, handler } = await call("/api/webhooks/paypal", { auth: false });
        expect(res.status).toBe(404);
        expect(handler).not.toHaveBeenCalled();
    });

    it("runs the route when the deployment has the feature", async () => {
        vi.stubEnv("MIDDLEWARE_ENABLED", "false");
        const { res, handler } = await call("/api/admin/billing/tenants", { auth: false, method: "GET" });
        expect(res.status).toBe(200);
        expect(handler).toHaveBeenCalled();
    });
});

describe("POST /api/upload (in-handler auth exception)", () => {
    const upload = () => uploadPost(new Request("http://localhost/api/upload", { method: "POST" }));

    it("refuses a workspace whose industry lacks files and writes nothing", async () => {
        m.userTenant = makeUserTenant("poc_b", "user");
        const res = await upload();
        expect(res.status).toBe(403);
        expect(m.uploadFile).not.toHaveBeenCalled();
    });

    it("uploads for a workspace with files", async () => {
        m.userTenant = makeUserTenant("weddings", "user");
        const res = await upload();
        expect(res.status).toBe(200);
        expect(m.uploadFile).toHaveBeenCalledTimes(1);
    });
});
