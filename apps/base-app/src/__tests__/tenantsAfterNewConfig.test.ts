/**
 * The workspace trial subscription (`tenants` afterNew) reads the system ids per
 * hook run (rules `systemTenantId` / `systemDefaultPlanId`), never at module load:
 * on a first boot they are resolved from the database after the config is imported.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { resetResolvedSystemIds, setResolvedSystemIds } from "@moix197/db/utils/systemIds";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

const SYSTEM_TENANT = "64b000000000000000000a01";
const CACHED_PLAN = "64b000000000000000000b01";
const LOAD_TIME_PLAN = "64b000000000000000000b09";
const NEW_TENANT = "64b000000000000000000c01";

/** Imports a fresh copy of the tenants config with the given env at module load. */
async function loadSubscriptionAction(env: Record<string, string>) {
    vi.resetModules();
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const { default: tenants } = await import("@/data/config/tenants");
    type AfterNewAction = (typeof tenants.afterNew)[number];
    const action = tenants.afterNew.find(
        (entry): entry is Extract<AfterNewAction, { category: "subscriptions" }> => entry.category === "subscriptions",
    );
    if (!action) throw new Error("tenants afterNew has no subscriptions action");
    return action;
}

afterEach(() => {
    vi.unstubAllEnvs();
    resetResolvedSystemIds();
});

// Cold start (first-use module transforms / ts-morph project build) is CPU-bound and slows several-fold under a parallel full-suite run; assertions are unchanged, only the 5s default is too tight.
describe("tenants afterNew subscriptions action", { timeout: 30_000 }, () => {
    it("holds no system id literal, even when the env ids are set at module load", async () => {
        const action = await loadSubscriptionAction({
            SYSTEM_TENANT_ID: SYSTEM_TENANT,
            SYSTEM_DEFAULT_PLAN_ID: LOAD_TIME_PLAN,
        });
        expect(action.staticValues).not.toHaveProperty("tenantId");
        expect(action.staticValues).not.toHaveProperty("planId");
        expect(action.modifiedValues).toEqual(
            expect.arrayContaining([
                { name: "tenantId", rule: "systemTenantId" },
                { name: "planId", rule: "systemDefaultPlanId" },
            ]),
        );
        const plansLookup = action.fromDbValues.find((entry) => entry.name === "plans");
        expect(plansLookup).toEqual(
            expect.objectContaining({ dynamicData: [{ key: "_id", value: "planId" }] }),
        );
        expect(plansLookup).not.toHaveProperty("data");
    });

    it("builds the trial on the plan resolved after module load", async () => {
        const action = await loadSubscriptionAction({ SYSTEM_TENANT_ID: "", SYSTEM_DEFAULT_PLAN_ID: "" });
        setResolvedSystemIds({ tenantId: SYSTEM_TENANT, defaultPlanId: CACHED_PLAN });
        const { buildValuesFromConfig } = await import("@moix197/helpers/server");
        const getCb = vi.fn().mockResolvedValue({ name: "FREE", entitlements: { seats: 1 }, features: [{ description: "One seat" }] });

        const output = await buildValuesFromConfig(action, { _id: NEW_TENANT, name: "Acme" }, undefined, getCb, {});

        expect(getCb).toHaveBeenCalledWith(expect.objectContaining({ category: "plans", data: { _id: CACHED_PLAN } }));
        expect(output).toEqual(
            expect.objectContaining({
                tenantId: SYSTEM_TENANT,
                planId: CACHED_PLAN,
                parent_id: NEW_TENANT,
                planName: "FREE",
                appliedEntitlements: { seats: 1 },
                planContents: expect.objectContaining({ entitlements: { seats: 1 }, features: [{ description: "One seat" }], savedAt: expect.any(Date) }),
            }),
        );
    });
});
