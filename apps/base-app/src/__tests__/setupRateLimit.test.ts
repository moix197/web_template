import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const setDurableRateLimitStore = vi.hoisted(() => vi.fn());
const createMongoRateLimitStore = vi.hoisted(() => vi.fn(() => ({ get: vi.fn(), increment: vi.fn() })));

vi.mock("@moix197/rate-limit/server", () => ({ setDurableRateLimitStore }));
vi.mock("@moix197/db/server", () => ({ createMongoRateLimitStore }));
vi.mock("@/data/models/RateLimitBucket.model", () => ({ default: { modelName: "RateLimitBucket" } }));

import { setupDurableRateLimitStore } from "../config/setupRateLimit";

const SYSTEM_TENANT_ID = "64b000000000000000000001";

describe("setupDurableRateLimitStore", () => {
    beforeEach(() => {
        setDurableRateLimitStore.mockClear();
        createMongoRateLimitStore.mockClear();
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it("registers a Mongo store scoped to SYSTEM_TENANT_ID", () => {
        vi.stubEnv("SYSTEM_TENANT_ID", SYSTEM_TENANT_ID);
        setupDurableRateLimitStore();
        expect(createMongoRateLimitStore).toHaveBeenCalledWith(
            expect.objectContaining({ tenantId: SYSTEM_TENANT_ID, bucketModel: { modelName: "RateLimitBucket" } }),
        );
        expect(setDurableRateLimitStore).toHaveBeenCalledWith(createMongoRateLimitStore.mock.results[0]!.value);
    });

    it("registers nothing without SYSTEM_TENANT_ID (durable limits then fail closed)", () => {
        vi.stubEnv("SYSTEM_TENANT_ID", "");
        setupDurableRateLimitStore();
        expect(setDurableRateLimitStore).not.toHaveBeenCalled();
    });

    // Regression: an invalid id registered a store that threw on every request (auth 500s).
    it.each(["not-an-id", "64b00000000000000000000", "your-system-tenant-id"])(
        "throws at setup for an invalid SYSTEM_TENANT_ID (%s)",
        (value) => {
            vi.stubEnv("SYSTEM_TENANT_ID", value);
            expect(() => setupDurableRateLimitStore()).toThrow(/SYSTEM_TENANT_ID/);
            expect(setDurableRateLimitStore).not.toHaveBeenCalled();
        },
    );
});
