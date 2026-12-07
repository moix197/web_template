import { describe, it, expect, vi, beforeEach } from "vitest";

// ============================================
// Module-level mocks
// ============================================
// All external collaborators are DI-mocked so customApiHandler can be
// exercised in isolation without a real DB, auth layer, or ALS runtime.

vi.mock("@moix197/db/server", () => ({
    getDataFromDb: vi.fn(async () => []),
    addItemToDb: vi.fn(async () => ({})),
}));

vi.mock("@moix197/next-server", () => ({
    tryGetRequestContext: vi.fn(() => ({ userTenantId: "ut1", tenantId: "t1" })),
    apiHandler: vi.fn((handlers: Record<string, (req: Request) => Promise<unknown>>) =>
        async (req: Request) => {
            const method = req.method as string;
            const handler = handlers[method];
            if (!handler) throw new Error(`No handler for ${method}`);
            // Pass-through: invoke handler and propagate throws so the
            // error-path test exercises setRequestLocale before the throw.
            return handler(req);
        }
    ),
    composeMiddleware: vi.fn(({ dispatch }: { dispatch: (req: Request) => Promise<unknown> }) =>
        (req: Request) => dispatch(req)
    ),
    refreshLocaleFromUserPreferences: vi.fn(async () => "es"),
    basicModels: {},
}));

vi.mock("@moix197/i18n/server", () => ({
    setRequestLocale: vi.fn(),
    getRequestLocale: vi.fn(() => "en"),
}));

vi.mock("@moix197/web_auth", () => ({
    authMiddleware: {},
}));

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

vi.mock("@/data/config/configs", () => ({
    basicConfigs: {},
    getConfigByCategory: vi.fn(() => ({})),
}));

vi.mock("@/data/models/models", () => ({
    basicModels: {},
}));

vi.mock("@/config/setupAuth", () => ({
    setupAuth: vi.fn(),
}));

vi.mock("@/config/setupFileExplorer", () => ({
    setupFileExplorer: vi.fn(),
}));

vi.mock("@/config/setupMailer", () => ({
    setupMailer: vi.fn(),
}));

vi.mock("@/config/setupRateLimit", () => ({
    setupDurableRateLimitStore: vi.fn(),
}));

// Import after mocks so the module picks them up
import { customApiHandler } from "../lib/customApiHandler";
import { refreshLocaleFromUserPreferences, tryGetRequestContext } from "@moix197/next-server";
import { setRequestLocale } from "@moix197/i18n/server";

/** Builds a minimal fake GET Request */
function makeRequest(method = "GET"): Request {
    return new Request("http://localhost/api/test", { method });
}

beforeEach(() => {
    vi.clearAllMocks();
    // Default: ctx has both IDs
    (tryGetRequestContext as ReturnType<typeof vi.fn>).mockReturnValue({
        userTenantId: "ut1",
        tenantId: "t1",
    });
    // Default: helper returns "es"
    (refreshLocaleFromUserPreferences as ReturnType<typeof vi.fn>).mockResolvedValue("es");
});

// ============================================
// customApiHandler — locale wiring
// ============================================
describe("customApiHandler — locale wiring", () => {
    it("happy-path locale upgrade: calls setRequestLocale with the locale returned by refreshLocaleFromUserPreferences", async () => {
        const handler = customApiHandler({ GET: async () => ({ ok: true }) });
        await handler(makeRequest("GET"));

        expect(refreshLocaleFromUserPreferences).toHaveBeenCalledWith(
            "ut1",
            "t1",
            expect.any(Function),
            expect.any(Object),
        );
        expect(setRequestLocale).toHaveBeenCalledWith("es");
    });

    it("error-path locale upgrade (throw-survival regression guard): setRequestLocale is called before the route handler throws", async () => {
        // refreshLocaleFromUserPreferences returns "es"; route handler throws (simulating
        // a UserFacingError). setRequestLocale must have been called before the throw,
        // so apiHandler's catch block reads the user locale when it unwinds.
        const handler = customApiHandler({
            GET: async () => {
                throw new Error("Not found");
            },
        });

        await expect(handler(makeRequest("GET"))).rejects.toThrow("Not found");
        expect(setRequestLocale).toHaveBeenCalledWith("es");
    });

    it("null-preference fall-through: setRequestLocale is NOT called when refreshLocaleFromUserPreferences returns null", async () => {
        (refreshLocaleFromUserPreferences as ReturnType<typeof vi.fn>).mockResolvedValue(null);

        const handler = customApiHandler({ GET: async () => ({ ok: true }) });
        await handler(makeRequest("GET"));

        expect(setRequestLocale).not.toHaveBeenCalled();
    });

    it("best-effort error swallow: setRequestLocale is NOT called and handler runs normally when refreshLocaleFromUserPreferences throws", async () => {
        (refreshLocaleFromUserPreferences as ReturnType<typeof vi.fn>).mockRejectedValue(
            new Error("DB timeout"),
        );

        const routeHandler = vi.fn(async () => ({ ok: true }));
        const handler = customApiHandler({ GET: routeHandler });
        const result = await handler(makeRequest("GET"));

        expect(setRequestLocale).not.toHaveBeenCalled();
        // The helper's throw must NOT propagate — route handler still runs
        expect(routeHandler).toHaveBeenCalled();
        expect(result).toEqual(expect.objectContaining({ ok: true }));
    });

    it("no-ctx guard: refreshLocaleFromUserPreferences is NOT called when tryGetRequestContext returns undefined", async () => {
        (tryGetRequestContext as ReturnType<typeof vi.fn>).mockReturnValue(undefined);

        const handler = customApiHandler({ GET: async () => ({ ok: true }) });
        await handler(makeRequest("GET"));

        expect(refreshLocaleFromUserPreferences).not.toHaveBeenCalled();
        expect(setRequestLocale).not.toHaveBeenCalled();
    });
});
