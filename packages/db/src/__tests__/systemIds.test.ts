import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
    getSystemDefaultPlanId,
    getSystemTenantId,
    resetResolvedSystemIds,
    setResolvedSystemIds,
} from "../../utils/systemIds";

const ENV_TENANT = "aaaaaaaaaaaaaaaaaaaaaaaa";
const CACHED_TENANT = "bbbbbbbbbbbbbbbbbbbbbbbb";
const ENV_PLAN = "cccccccccccccccccccccccc";
const CACHED_PLAN = "dddddddddddddddddddddddd";

beforeEach(() => {
    resetResolvedSystemIds();
    vi.stubEnv("SYSTEM_TENANT_ID", "");
    vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "");
});

afterEach(() => {
    vi.unstubAllEnvs();
    resetResolvedSystemIds();
});

describe("system ids", () => {
    it("returns undefined when neither env nor cache holds a value", () => {
        expect(getSystemTenantId()).toBeUndefined();
        expect(getSystemDefaultPlanId()).toBeUndefined();
    });

    it("returns the cached ids when env is unset", () => {
        setResolvedSystemIds({ tenantId: CACHED_TENANT, defaultPlanId: CACHED_PLAN });
        expect(getSystemTenantId()).toBe(CACHED_TENANT);
        expect(getSystemDefaultPlanId()).toBe(CACHED_PLAN);
    });

    it("an explicitly set env value wins over the cache (trimmed)", () => {
        vi.stubEnv("SYSTEM_TENANT_ID", ` ${ENV_TENANT} `);
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", ENV_PLAN);
        setResolvedSystemIds({ tenantId: CACHED_TENANT, defaultPlanId: CACHED_PLAN });
        expect(getSystemTenantId()).toBe(ENV_TENANT);
        expect(getSystemDefaultPlanId()).toBe(ENV_PLAN);
    });

    it.each(["", "  "])("treats env %j as unset", (value) => {
        vi.stubEnv("SYSTEM_TENANT_ID", value);
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", value);
        setResolvedSystemIds({ tenantId: CACHED_TENANT, defaultPlanId: CACHED_PLAN });
        expect(getSystemTenantId()).toBe(CACHED_TENANT);
        expect(getSystemDefaultPlanId()).toBe(CACHED_PLAN);
    });

    it("leaves the plan id unresolved when only the tenant id is set", () => {
        setResolvedSystemIds({ tenantId: CACHED_TENANT });
        expect(getSystemTenantId()).toBe(CACHED_TENANT);
        expect(getSystemDefaultPlanId()).toBeUndefined();
    });

    it("rejects a non-ObjectId tenant id and leaves the cache untouched", () => {
        expect(() => setResolvedSystemIds({ tenantId: "not-an-id" })).toThrow();
        expect(getSystemTenantId()).toBeUndefined();
    });

    it("rejects a non-ObjectId plan id", () => {
        expect(() =>
            setResolvedSystemIds({ tenantId: CACHED_TENANT, defaultPlanId: "123" })
        ).toThrow();
        expect(getSystemTenantId()).toBeUndefined();
    });

    it("reset clears the cache", () => {
        setResolvedSystemIds({ tenantId: CACHED_TENANT, defaultPlanId: CACHED_PLAN });
        resetResolvedSystemIds();
        expect(getSystemTenantId()).toBeUndefined();
        expect(getSystemDefaultPlanId()).toBeUndefined();
    });
});
