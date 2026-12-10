import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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

// Bootstrap gate is covered by customApiHandlerBootstrap.test.ts
vi.mock("@/lib/systemBootstrap", () => ({
    ensureSystemBootstrap: vi.fn(async () => undefined),
}));

// Import after mocks so the module picks them up
import { customApiHandler } from "../lib/customApiHandler";
import { composeMiddleware, refreshLocaleFromUserPreferences, tryGetRequestContext } from "@moix197/next-server";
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

// ============================================
// customApiHandler — session secret defaults (AUTH → NEXTAUTH → APP_SECRET)
// ============================================
describe("customApiHandler — auth secret wiring", () => {
    const V = "0123456789abcdef0123456789abcdef";
    const DERIVED_SESSION = "1dc7ea87376b6b43218861ed0195714a0a8e08434bf2356595c0630b94b8d696";

    function setEnv(env: { AUTH_SECRET?: string; NEXTAUTH_SECRET?: string; APP_SECRET?: string }) {
        vi.stubEnv("AUTH_SECRET", env.AUTH_SECRET ?? "");
        vi.stubEnv("NEXTAUTH_SECRET", env.NEXTAUTH_SECRET ?? "");
        vi.stubEnv("APP_SECRET", env.APP_SECRET ?? "");
        vi.stubEnv("NEXT_PHASE", "");
    }

    /** The `auth.secret` customApiHandler hands to the middleware chain. */
    function wiredAuthSecret(): string | undefined {
        customApiHandler({ GET: async () => ({ ok: true }) }, { auth: { action: "read" } });
        const call = vi.mocked(composeMiddleware).mock.calls.at(-1)?.[0] as
            | { routeConfig?: { auth?: { secret?: string } } }
            | undefined;
        return call?.routeConfig?.auth?.secret;
    }

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("APP_SECRET only: the route receives the derived session secret", () => {
        setEnv({ APP_SECRET: V });
        expect(wiredAuthSecret()).toBe(DERIVED_SESSION);
    });

    it("AUTH_SECRET only: no longer throws and wires AUTH_SECRET", () => {
        setEnv({ AUTH_SECRET: "a" });
        expect(wiredAuthSecret()).toBe("a");
    });

    it.each([
        [{ NEXTAUTH_SECRET: "n", APP_SECRET: V }, "n"],
        [{ AUTH_SECRET: "a", APP_SECRET: V }, "a"],
        [{ AUTH_SECRET: "a", NEXTAUTH_SECRET: "n" }, "a"],
    ])("explicit secret wins: %j → %s", (env, expected) => {
        setEnv(env);
        expect(wiredAuthSecret()).toBe(expected);
    });

    it("nothing set: still throws", () => {
        setEnv({});
        expect(() => wiredAuthSecret()).toThrow(/no session secret \(AUTH_SECRET\/NEXTAUTH_SECRET\/APP_SECRET\)/);
    });

    it("nothing set during next build: skips the throw", () => {
        setEnv({});
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        expect(wiredAuthSecret()).toBeUndefined();
    });
});
