/**
 * Regression: when the cold-start bootstrap fails, setupWorkers skips (no
 * system tenant id). The first later request whose gate succeeds must start
 * the workers, so enqueues stop throwing "Queue system not initialized".
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
    core: vi.fn<() => Promise<void>>(),
    setupWorkers: vi.fn(),
    ensureWorkersReady: vi.fn<() => Promise<void>>(),
    setupGracefulShutdown: vi.fn(),
    isInlineQueueDriver: vi.fn<() => boolean>(),
}));

vi.mock("@moix197/rate-limit/server", () => ({ checkClientIpConfiguration: vi.fn() }));
vi.mock("../lib/clientIpConfigReminder", () => ({ startClientIpConfigReminder: vi.fn() }));
vi.mock("@moix197/helpers/src/server/appSecrets", () => ({ reportAppSecretStatus: vi.fn() }));
vi.mock("../config/env/rules/features", () => ({ warnIfDerivedKeyUsedByEnabledFeatures: vi.fn() }));
vi.mock("../config/env/report", () => ({ runEnvCheck: vi.fn() }));
vi.mock("../config/setupMailer", () => ({ setupMailer: vi.fn() }));
vi.mock("../config/setupEmailIntegrations", () => ({ setupEmailIntegrations: vi.fn() }));
vi.mock("../config/setupAiEmail", () => ({ setupAiEmail: vi.fn() }));
vi.mock("../config/setupRateLimit", () => ({ setupDurableRateLimitStore: vi.fn() }));
vi.mock("../config/setupWorkers", () => ({
    setupWorkers: mocks.setupWorkers,
    ensureWorkersReady: mocks.ensureWorkersReady,
    setupGracefulShutdown: mocks.setupGracefulShutdown,
}));
vi.mock("@moix197/queue/server", () => ({ isInlineQueueDriver: mocks.isInlineQueueDriver }));
// Real gate, controllable bootstrap core
vi.mock("../lib/systemBootstrap", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../lib/systemBootstrap")>();
    return { ...actual, ensureSystemBootstrap: () => actual.runBootstrapGate(mocks.core) };
});

import { register } from "../instrumentation";
import { ensureSystemBootstrap, resetSystemBootstrapGate } from "../lib/systemBootstrap";

/** A later request: past the gate's backoff window, then through the gate. */
async function laterRequest(): Promise<void> {
    vi.advanceTimersByTime(120_000);
    await ensureSystemBootstrap();
}

beforeEach(() => {
    vi.useFakeTimers();
    resetSystemBootstrapGate();
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.core.mockReset();
    mocks.setupWorkers.mockReset();
    mocks.ensureWorkersReady.mockReset().mockResolvedValue(undefined);
    mocks.setupGracefulShutdown.mockReset();
    mocks.isInlineQueueDriver.mockReset().mockReturnValue(true);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    resetSystemBootstrapGate();
});

describe("instrumentation: workers after a failed cold-start bootstrap", () => {
    it("inline: starts and awaits the workers on the first later successful gate, once", async () => {
        mocks.core.mockRejectedValueOnce(new Error("db down")).mockResolvedValue(undefined);
        await register();
        expect(mocks.setupWorkers).toHaveBeenCalledTimes(1);

        await laterRequest();
        expect(mocks.setupWorkers).toHaveBeenCalledTimes(2);
        expect(mocks.ensureWorkersReady).toHaveBeenCalledTimes(2);

        await laterRequest();
        expect(mocks.setupWorkers).toHaveBeenCalledTimes(2);
    });

    it("bullmq: starts the workers on the later success without awaiting inline readiness", async () => {
        mocks.isInlineQueueDriver.mockReturnValue(false);
        mocks.core.mockRejectedValueOnce(new Error("db down")).mockResolvedValue(undefined);
        await register();

        await laterRequest();
        expect(mocks.setupWorkers).toHaveBeenCalledTimes(2);
        expect(mocks.ensureWorkersReady).not.toHaveBeenCalled();
    });

    it("a worker setup failure on the later run does not fail the gate", async () => {
        mocks.core.mockRejectedValueOnce(new Error("db down")).mockResolvedValue(undefined);
        await register();
        mocks.setupWorkers.mockImplementationOnce(() => {
            throw new Error("redis down");
        });

        await expect(laterRequest()).resolves.toBeUndefined();
    });

    it("cold-start success: workers start once and later gates never re-run them", async () => {
        mocks.core.mockResolvedValue(undefined);
        await register();
        expect(mocks.setupWorkers).toHaveBeenCalledTimes(1);

        await laterRequest();
        expect(mocks.setupWorkers).toHaveBeenCalledTimes(1);
        expect(mocks.core).toHaveBeenCalledTimes(1);
    });
});
