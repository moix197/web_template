import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const setupMailer = vi.fn();
const noop = vi.fn();

vi.mock("@moix197/rate-limit/server", () => ({ checkClientIpConfiguration: noop }));
vi.mock("../../lib/clientIpConfigReminder", () => ({ startClientIpConfigReminder: noop }));
vi.mock("@moix197/helpers/src/server/appSecrets", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    reportAppSecretStatus: noop,
}));
vi.mock("../../config/setupMailer", () => ({ setupMailer }));
vi.mock("../../config/setupEmailIntegrations", () => ({ setupEmailIntegrations: noop }));
vi.mock("../../config/setupAiEmail", () => ({ setupAiEmail: noop }));
vi.mock("../../lib/systemBootstrap", () => ({
    ensureSystemBootstrap: vi.fn().mockResolvedValue(undefined),
    onSystemBootstrapSuccess: noop,
}));
vi.mock("../../config/setupRateLimit", () => ({ setupDurableRateLimitStore: noop }));
vi.mock("../../config/setupWorkers", () => ({
    setupWorkers: noop,
    ensureWorkersReady: vi.fn().mockResolvedValue(undefined),
    setupGracefulShutdown: noop,
}));
vi.mock("@moix197/queue/server", () => ({ isInlineQueueDriver: () => false }));

const VALID_PROD = {
    NODE_ENV: "production",
    NEXT_RUNTIME: "nodejs",
    DB_CONN_STRING: "mongodb://localhost:27017",
    DB_NAME: "app",
    AUTH_SECRET: "a-long-enough-secret-value",
    SMTP_URL: "smtp://user:pass@smtp.example.com:587",
};

describe("register() env check", () => {
    const original = { ...process.env };

    function replaceEnv(next: Record<string, string>): void {
        for (const key of Object.keys(process.env)) delete process.env[key];
        Object.assign(process.env, next);
    }

    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.spyOn(console, "error").mockImplementation(() => undefined);
    });

    afterEach(() => {
        replaceEnv(original as Record<string, string>);
        vi.restoreAllMocks();
    });

    it("throws before setupMailer on an invalid production env", async () => {
        replaceEnv({ NODE_ENV: "production", NEXT_RUNTIME: "nodejs" });
        const { register } = await import("../../instrumentation");
        await expect(register()).rejects.toThrow(/\[env\]/);
        expect(setupMailer).not.toHaveBeenCalled();
    });

    it("proceeds to setup on a valid production env", async () => {
        replaceEnv(VALID_PROD);
        const { register } = await import("../../instrumentation");
        await expect(register()).resolves.toBeUndefined();
        expect(setupMailer).toHaveBeenCalledTimes(1);
    });
});
