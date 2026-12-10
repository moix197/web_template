/**
 * `tenantStatusForPlan`: the default plan is an explicit `SYSTEM_DEFAULT_PLAN_ID`,
 * else the id the system bootstrap resolved (cache); neither means `null`.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { resetResolvedSystemIds, setResolvedSystemIds } from "@moix197/db/server";
import { tenantStatusForPlan } from "../helpers/tenantStatus";

const SYSTEM_TENANT = "0000000000000000000000aa";
const ENV_PLAN = "0000000000000000000000e0";
const CACHED_PLAN = "0000000000000000000000e5";
const PAID_PLAN = "0000000000000000000000e1";

afterEach(() => {
    vi.unstubAllEnvs();
    resetResolvedSystemIds();
});

describe("tenantStatusForPlan", () => {
    it("uses the resolved default plan when the env is unset", () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "");
        setResolvedSystemIds({ tenantId: SYSTEM_TENANT, defaultPlanId: CACHED_PLAN });
        expect(tenantStatusForPlan(CACHED_PLAN)).toBe("paused");
        expect(tenantStatusForPlan(null)).toBe("paused");
        expect(tenantStatusForPlan(PAID_PLAN)).toBe("active");
    });

    it("lets an explicit env plan win over the resolved one", () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", ENV_PLAN);
        setResolvedSystemIds({ tenantId: SYSTEM_TENANT, defaultPlanId: CACHED_PLAN });
        expect(tenantStatusForPlan(ENV_PLAN)).toBe("paused");
        expect(tenantStatusForPlan(CACHED_PLAN)).toBe("active");
    });

    it("returns null when no default plan is resolved", () => {
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "");
        expect(tenantStatusForPlan(PAID_PLAN)).toBeNull();
        expect(tenantStatusForPlan(null)).toBeNull();
    });
});
