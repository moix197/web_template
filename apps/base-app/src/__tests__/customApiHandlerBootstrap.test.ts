/**
 * customApiHandler runs the system bootstrap gate before anything else: a
 * rejected gate answers 503 with a generic body (no env values, ids or
 * error detail) and never reaches the route handler.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
    ensureSystemBootstrap: vi.fn<() => Promise<void>>(),
    setupAuth: vi.fn(),
}));

vi.mock("@/lib/systemBootstrap", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/systemBootstrap")>()),
    ensureSystemBootstrap: mocks.ensureSystemBootstrap,
}));

vi.mock("@moix197/db/server", () => ({
    getDataFromDb: vi.fn(async () => []),
    addItemToDb: vi.fn(async () => ({})),
}));

vi.mock("@moix197/next-server", () => ({
    tryGetRequestContext: vi.fn(() => undefined),
    apiHandler: vi.fn((handlers: Record<string, (req: Request) => Promise<unknown>>) =>
        async (req: Request) => handlers[req.method]!(req)
    ),
    composeMiddleware: vi.fn(({ dispatch }: { dispatch: (req: Request) => Promise<unknown> }) =>
        (req: Request) => dispatch(req)
    ),
    refreshLocaleFromUserPreferences: vi.fn(async () => null),
}));

vi.mock("@moix197/i18n/server", () => ({ setRequestLocale: vi.fn() }));
vi.mock("@moix197/web_auth", () => ({ authMiddleware: {} }));
vi.mock("@moix197/observability/server", () => ({
    createObservabilityMiddleware: vi.fn(() => ({})),
    circuitBreaker: {},
}));
vi.mock("@moix197/validation", () => ({
    validateValuesFromDataModelAndReturnOnlyValidOnes: vi.fn((v: unknown) => v),
}));
vi.mock("@moix197/rate-limit/server", () => ({
    rateLimitMiddleware: {},
    resolveRateLimitPolicy: vi.fn(() => false),
}));
vi.mock("@/data/config/configs", () => ({ basicConfigs: {} }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/config/setupAuth", () => ({ setupAuth: mocks.setupAuth }));
vi.mock("@/config/setupFileExplorer", () => ({ setupFileExplorer: vi.fn() }));
vi.mock("@/config/setupMailer", () => ({ setupMailer: vi.fn() }));
vi.mock("@/config/setupRateLimit", () => ({ setupDurableRateLimitStore: vi.fn() }));

import { customApiHandler } from "../lib/customApiHandler";

const SECRET_LOOKING_ID = "0123456789abcdef01234567";

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SYSTEM_TENANT_ID", SECRET_LOOKING_ID);
    vi.stubEnv("SYSTEM_OWNER_EMAIL", "owner@example.com");
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("customApiHandler: system bootstrap gate", () => {
    it("gate rejection → 503 with a generic body; the handler and config setup are not called", async () => {
        mocks.ensureSystemBootstrap.mockRejectedValue(
            new Error(`[Bootstrap] SYSTEM_TENANT_ID=${SECRET_LOOKING_ID} is not a system tenant`),
        );
        const handler = vi.fn(async () => ({ ok: true }));

        const res = await customApiHandler({ GET: handler })(new Request("http://localhost/api/x"));

        expect(res).toBeInstanceOf(Response);
        const response = res as Response;
        expect(response.status).toBe(503);
        const text = await response.text();
        expect(JSON.parse(text)).toEqual({ err: true, message: "Server is not initialized" });
        expect(text).not.toContain(SECRET_LOOKING_ID);
        expect(text).not.toContain("owner@example.com");
        expect(text).not.toContain("Bootstrap");
        expect(handler).not.toHaveBeenCalled();
        expect(mocks.setupAuth).not.toHaveBeenCalled();
    });

    it("gate success → the handler runs once", async () => {
        mocks.ensureSystemBootstrap.mockResolvedValue(undefined);
        const handler = vi.fn(async () => ({ ok: true }));

        const res = await customApiHandler({ GET: handler })(new Request("http://localhost/api/x"));

        expect(res).toEqual({ ok: true });
        expect(handler).toHaveBeenCalledTimes(1);
        expect(mocks.ensureSystemBootstrap).toHaveBeenCalledTimes(1);
    });
});
