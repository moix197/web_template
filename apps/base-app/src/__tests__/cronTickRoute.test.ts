/**
 * /api/cron/tick bearer auth: an explicit CRON_SECRET always wins; off Vercel
 * it is derived from APP_SECRET; on Vercel it is never derived (Vercel Cron
 * only sends an explicitly configured one), so the tick fails closed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
    runDueRecurringJobs: vi.fn(),
    ensureWorkersReady: vi.fn(),
}));

vi.mock("@moix197/queue/server", () => ({
    isInlineQueueDriver: () => true,
    QueueManager: {
        getWorkerStatus: () => [{ name: "worker" }],
        getInlineRecurringJobs: () => [],
        runDueRecurringJobs: mocks.runDueRecurringJobs,
    },
}));
vi.mock("@/config/setupWorkers", () => ({ ensureWorkersReady: mocks.ensureWorkersReady }));
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined) }));

import { GET } from "../app/api/cron/tick/route";

const V = "0123456789abcdef0123456789abcdef";
const DERIVED_CRON = "2fea85418cfef59c1500d4a1b9a6a35bcb1138e0f18f19a5eabd2dd1b2527795";

function tick(authorization?: string) {
    return GET(new Request("http://localhost/api/cron/tick", {
        headers: authorization ? { authorization } : {},
    }));
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("CRON_SECRET", "");
    vi.stubEnv("APP_SECRET", "");
    vi.stubEnv("VERCEL", "");
    mocks.runDueRecurringJobs.mockResolvedValue([]);
    mocks.ensureWorkersReady.mockResolvedValue(undefined);
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("cron tick auth", () => {
    it("accepts the bearer derived from APP_SECRET off Vercel", async () => {
        vi.stubEnv("APP_SECRET", V);

        const res = await tick(`Bearer ${DERIVED_CRON}`);

        expect(res.status).toBe(200);
        expect(mocks.runDueRecurringJobs).toHaveBeenCalledTimes(1);
    });

    it("rejects a wrong bearer", async () => {
        vi.stubEnv("APP_SECRET", V);

        const res = await tick("Bearer wrong");

        expect(res.status).toBe(401);
        expect(mocks.runDueRecurringJobs).not.toHaveBeenCalled();
    });

    it("fails closed when nothing is set", async () => {
        expect((await tick("Bearer ")).status).toBe(401);
        expect((await tick("Bearer undefined")).status).toBe(401);
        expect(mocks.runDueRecurringJobs).not.toHaveBeenCalled();
    });

    it("on Vercel with only APP_SECRET, rejects even the derived bearer and never runs jobs", async () => {
        vi.stubEnv("VERCEL", "1");
        vi.stubEnv("APP_SECRET", V);

        expect((await tick(`Bearer ${DERIVED_CRON}`)).status).toBe(401);
        expect((await tick("Bearer ")).status).toBe(401);
        expect(mocks.runDueRecurringJobs).not.toHaveBeenCalled();
        expect(mocks.ensureWorkersReady).not.toHaveBeenCalled();
    });

    it("on Vercel, accepts an explicit CRON_SECRET (and not the derived one)", async () => {
        vi.stubEnv("VERCEL", "1");
        vi.stubEnv("APP_SECRET", V);
        vi.stubEnv("CRON_SECRET", "vercel-cron-secret");

        expect((await tick(`Bearer ${DERIVED_CRON}`)).status).toBe(401);
        expect((await tick("Bearer vercel-cron-secret")).status).toBe(200);
        expect(mocks.runDueRecurringJobs).toHaveBeenCalledTimes(1);
    });
});
