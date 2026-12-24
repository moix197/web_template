/**
 * App readers of the system tenant id: an explicit SYSTEM_TENANT_ID wins, else
 * the id the system bootstrap resolved from the database (cache); neither
 * means fail closed (request throws, no durable store, no workers).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { resetResolvedSystemIds, setResolvedSystemIds } from "@moix197/db/utils/systemIds";

const mocks = vi.hoisted(() => ({
    setDurableRateLimitStore: vi.fn(),
    createMongoRateLimitStore: vi.fn((opts: { tenantId: string }) => ({ store: opts.tenantId })),
    claimRecurringJobRun: vi.fn(async () => true),
    setRecurringRunClaim: vi.fn(),
    initializeQueues: vi.fn(async () => undefined),
    initializeScheduledJobWorkers: vi.fn(async () => undefined),
    createNotificationDigestDeps: vi.fn(() => "digest deps"),
}));

vi.mock("@moix197/rate-limit/server", () => ({ setDurableRateLimitStore: mocks.setDurableRateLimitStore }));
vi.mock("@/data/models/RateLimitBucket.model", () => ({ default: { modelName: "RateLimitBucket" } }));
vi.mock("@moix197/db/server", () => ({
    createMongoRateLimitStore: mocks.createMongoRateLimitStore,
    claimRecurringJobRun: mocks.claimRecurringJobRun,
    getDataFromDb: vi.fn(),
    addItemToDb: vi.fn(),
    updateItemFromDb: vi.fn(),
    findOneAndUpdateInDb: vi.fn(),
    deleteItemFromDb: vi.fn(),
    checkIfItemExistsOnDb: vi.fn(),
}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@moix197/queue/server", () => ({
    isInlineQueueDriver: () => true,
    initializeQueues: mocks.initializeQueues,
    QueueManager: {
        getDriver: () => "inline",
        setInlineDefer: vi.fn(),
        setRecurringRunClaim: mocks.setRecurringRunClaim,
        addRecurringJob: vi.fn(),
    },
}));
vi.mock("@moix197/payments/server", () => ({ initializeSubscriptionWorkers: vi.fn() }));
vi.mock("@moix197/email-integrations/server", () => ({ initializeEmailIngestWorker: vi.fn() }));
vi.mock("@moix197/email-integrations/config", () => ({ getEmailIntegrationsConfig: () => ({}) }));
vi.mock("@moix197/ai-email/server", () => ({ initializeAiPipelineWorker: vi.fn() }));
vi.mock("@moix197/server-helpers/src/workers/notificationWorker", () => ({ initializeNotificationWorker: vi.fn() }));
vi.mock("@moix197/server-helpers", () => ({ isHookActionEntry: () => false }));
vi.mock("@moix197/observability/server", () => ({ circuitBreaker: {} }));
vi.mock("@moix197/validation", () => ({ validateValuesFromDataModelAndReturnOnlyValidOnes: vi.fn() }));
vi.mock("@moix197/mailer/server", () => ({
    sendEmails: vi.fn(),
    initializeEmailWorkers: vi.fn(),
    initializeScheduledJobWorkers: mocks.initializeScheduledJobWorkers,
    SCHEDULED_QUEUE: "scheduled",
}));
vi.mock("@/lib/notificationDigest", () => ({ createNotificationDigestDeps: mocks.createNotificationDigestDeps }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/data/config/configs", () => ({ basicConfigs: {} }));
vi.mock("@/data/config/incomingEmails", () => ({ default: { afterNew: [] } }));
vi.mock("@/data/config/aiEmailConfig", () => ({ default: {} }));
vi.mock("@/data/models/RecurringJobRun.model", () => ({ default: { modelName: "RecurringJobRun" } }));
vi.mock("../config/scheduledJobs", () => ({
    scheduledJobs: [],
    getJobSchedule: vi.fn(),
    isJobEnabled: () => false,
    isNotificationDigestEnabled: () => false,
    isUnfinishedPaymentsCheckEnabled: () => false,
}));

import { requireSystemTenantId } from "../lib/systemTenant";
import { setupDurableRateLimitStore } from "../config/setupRateLimit";
import { ensureWorkersReady } from "../config/setupWorkers";

const ENV_ID = "64b000000000000000000001";
const CACHED_ID = "64b0000000000000000000c2";

const globalForWorkers = globalThis as typeof globalThis & { __workersSetupPromise?: Promise<void> };

beforeEach(() => {
    vi.clearAllMocks();
    resetResolvedSystemIds();
    globalForWorkers.__workersSetupPromise = undefined;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    resetResolvedSystemIds();
    globalForWorkers.__workersSetupPromise = undefined;
});

describe("requireSystemTenantId", () => {
    it("returns the env id over the cache", () => {
        vi.stubEnv("SYSTEM_TENANT_ID", ENV_ID);
        setResolvedSystemIds({ tenantId: CACHED_ID });
        expect(requireSystemTenantId()).toBe(ENV_ID);
    });

    it.each(["", "   "])("uses the cache when SYSTEM_TENANT_ID is %j", (value) => {
        vi.stubEnv("SYSTEM_TENANT_ID", value);
        setResolvedSystemIds({ tenantId: CACHED_ID });
        expect(requireSystemTenantId()).toBe(CACHED_ID);
    });

    it("throws when neither env nor cache holds an id", () => {
        vi.stubEnv("SYSTEM_TENANT_ID", "");
        expect(() => requireSystemTenantId()).toThrow(/system tenant id unresolved/);
    });

    it("still throws for a malformed env id (cache never masks it)", () => {
        vi.stubEnv("SYSTEM_TENANT_ID", "not-an-id");
        setResolvedSystemIds({ tenantId: CACHED_ID });
        expect(() => requireSystemTenantId()).toThrow(/system tenant id unresolved/);
    });
});

describe("setupDurableRateLimitStore", () => {
    it("registers the store with the cached id when env is unset", () => {
        vi.stubEnv("SYSTEM_TENANT_ID", "");
        setResolvedSystemIds({ tenantId: CACHED_ID });
        setupDurableRateLimitStore();
        expect(mocks.createMongoRateLimitStore).toHaveBeenCalledWith(
            expect.objectContaining({ tenantId: CACHED_ID }),
        );
        expect(mocks.setDurableRateLimitStore).toHaveBeenCalledWith({ store: CACHED_ID });
    });

    it("registers the env id over the cache", () => {
        vi.stubEnv("SYSTEM_TENANT_ID", ENV_ID);
        setResolvedSystemIds({ tenantId: CACHED_ID });
        setupDurableRateLimitStore();
        expect(mocks.createMongoRateLimitStore).toHaveBeenCalledWith(expect.objectContaining({ tenantId: ENV_ID }));
    });

    it("registers nothing and warns when unresolved", () => {
        vi.stubEnv("SYSTEM_TENANT_ID", "");
        setupDurableRateLimitStore();
        expect(mocks.setDurableRateLimitStore).not.toHaveBeenCalled();
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("durable rate limits"));
    });
});

describe("setupWorkers (inline driver)", () => {
    it("claims recurring runs under the cached id when env is unset", async () => {
        vi.stubEnv("SYSTEM_TENANT_ID", "");
        setResolvedSystemIds({ tenantId: CACHED_ID });

        await ensureWorkersReady();

        const claim = mocks.setRecurringRunClaim.mock.calls[0]![0] as (key: string, occurrence: Date) => Promise<boolean>;
        const occurrence = new Date("2026-12-09T00:00:00Z");
        await claim("queue:job", occurrence);
        expect(mocks.claimRecurringJobRun).toHaveBeenCalledWith(
            expect.objectContaining({ tenantId: CACHED_ID, key: "queue:job", occurrence }),
        );
    });

    it("registers the worker of the scheduled jobs, with what the daily summary needs", async () => {
        vi.stubEnv("SYSTEM_TENANT_ID", ENV_ID);
        await ensureWorkersReady();
        expect(mocks.createNotificationDigestDeps).toHaveBeenCalledWith(expect.objectContaining({ systemTenantId: ENV_ID }));
        expect(mocks.initializeScheduledJobWorkers).toHaveBeenCalledWith(
            expect.objectContaining({ systemTenantId: ENV_ID, notificationDigest: "digest deps" }),
        );
    });

    it("rejects and registers no claim when the id is unresolved", async () => {
        vi.stubEnv("SYSTEM_TENANT_ID", "");

        await expect(ensureWorkersReady()).rejects.toThrow(/system tenant id unresolved/);
        expect(mocks.setRecurringRunClaim).not.toHaveBeenCalled();
        expect(mocks.initializeQueues).not.toHaveBeenCalled();
    });
});
