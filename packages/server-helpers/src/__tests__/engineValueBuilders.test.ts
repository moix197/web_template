/** Value builders of the hook engine (`buildValuesFromConfig`). */
import { describe, it, expect, vi, afterEach } from "vitest";
import { resetResolvedSystemIds, setResolvedSystemIds } from "@moix197/db/server";
import { buildValuesFromConfig } from "../../addValuesFromConfig";
import type { HookRead } from "../tenantPinnedRead";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const MEMBER_A = "64b7f0c2a1b2c3d4e5f60720";
const MEMBER_B = "64b7f0c2a1b2c3d4e5f60721";

describe("fromDbValues array enrichment (arrayField + matchKey)", () => {
    it("reads each referenced record from the named category and enriches the array items", async () => {
        const names: Record<string, string> = { [MEMBER_A]: "Ana", [MEMBER_B]: "Bea" };
        const getCb = vi.fn<HookRead>().mockImplementation(async ({ data }) => {
            const id = typeof data === "object" && data ? String(data._id) : "";
            return { _id: id, display: { name: names[id] } };
        });
        const output = await buildValuesFromConfig(
            {
                fromDbValues: [
                    {
                        name: "userTenants",
                        arrayField: "assignees",
                        matchKey: "subjectId",
                        valuesToUse: [{ key: "name", value: "display.name" }],
                    },
                ],
            },
            { tenantId: TENANT, assignees: [{ subjectId: MEMBER_A }, { subjectId: MEMBER_B }] },
            undefined,
            getCb,
            {},
        );
        expect(getCb).toHaveBeenCalledWith(expect.objectContaining({ category: "userTenants", data: { _id: MEMBER_A } }));
        expect(output.assignees).toEqual([
            { subjectId: MEMBER_A, name: "Ana" },
            { subjectId: MEMBER_B, name: "Bea" },
        ]);
    });
});

describe("modifiedValues with a dot-path name", () => {
    it("sets the nested field per run without mutating the shared staticValues literal", async () => {
        vi.useFakeTimers();
        try {
            const action = {
                staticValues: { meta: { trial: { isTrial: true } } },
                modifiedValues: [{ name: "meta.trial.startDate", rule: "now" as const }],
            };
            vi.setSystemTime(new Date("2026-03-01T10:00:00Z"));
            const first = await buildValuesFromConfig(action, { tenantId: TENANT });
            vi.setSystemTime(new Date("2026-03-05T10:00:00Z"));
            const second = await buildValuesFromConfig(action, { tenantId: TENANT });
            expect(first.meta).toEqual({ trial: { isTrial: true, startDate: new Date("2026-03-01T10:00:00Z") } });
            expect(second.meta).toEqual({ trial: { isTrial: true, startDate: new Date("2026-03-05T10:00:00Z") } });
            expect(action.staticValues).toEqual({ meta: { trial: { isTrial: true } } });
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("fromDbValues single lookup with a missing dynamic value", () => {
    const lookup = (skipNotFound?: boolean) => ({
        fromDbValues: [
            {
                name: "contacts",
                skipNotFound,
                dynamicData: [{ key: "_id", value: "vendor" }],
                valuesToUse: [{ key: "vendorDisplay.name", value: "displayName" }],
            },
        ],
    });

    it.each([undefined, null, ""])("throws before querying when the value is %p and skipNotFound is off", async (vendor) => {
        const getCb = vi.fn<HookRead>().mockResolvedValue({ displayName: "Any" });
        await expect(
            buildValuesFromConfig(lookup(), { tenantId: TENANT, vendor }, undefined, getCb, {}),
        ).rejects.toThrow('fromDbValues lookup on "contacts" needs "vendor", which is missing or empty');
        expect(getCb).not.toHaveBeenCalled();
    });

    it("skips the lookup (no query, nothing set) when skipNotFound is on", async () => {
        const getCb = vi.fn<HookRead>().mockResolvedValue({ displayName: "Any" });
        const output = await buildValuesFromConfig(lookup(true), { tenantId: TENANT }, undefined, getCb, {});
        expect(getCb).not.toHaveBeenCalled();
        expect(output).toEqual({});
    });

    it("still queries with the resolved value", async () => {
        const getCb = vi.fn<HookRead>().mockResolvedValue({ displayName: "Acme" });
        const output = await buildValuesFromConfig(lookup(), { tenantId: TENANT, vendor: MEMBER_A }, undefined, getCb, {});
        expect(getCb).toHaveBeenCalledWith(expect.objectContaining({ category: "contacts", data: { _id: MEMBER_A } }));
        expect(output).toEqual({ vendorDisplay: { name: "Acme" } });
    });
});

describe("systemTenantId / systemDefaultPlanId rules (workspace trial subscription)", () => {
    const SYSTEM_TENANT = "64b7f0c2a1b2c3d4e5f607a0";
    const CACHED_PLAN = "64b7f0c2a1b2c3d4e5f607b0";
    const ENV_PLAN = "64b7f0c2a1b2c3d4e5f607b1";
    const ENV_TENANT = "64b7f0c2a1b2c3d4e5f607a1";
    const trialAction = {
        modifiedValues: [
            { name: "tenantId", rule: "systemTenantId" as const },
            { name: "planId", rule: "systemDefaultPlanId" as const },
        ],
        fromDbValues: [
            {
                name: "plans",
                dynamicData: [{ key: "_id", value: "planId" }],
                valuesToUse: [{ key: "planName", value: "name" }],
            },
        ],
    };

    afterEach(() => {
        vi.unstubAllEnvs();
        resetResolvedSystemIds();
    });

    it("uses the resolved ids when the env is unset", async () => {
        vi.stubEnv("SYSTEM_TENANT_ID", "");
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "");
        setResolvedSystemIds({ tenantId: SYSTEM_TENANT, defaultPlanId: CACHED_PLAN });
        const getCb = vi.fn<HookRead>().mockResolvedValue({ name: "FREE" });
        const output = await buildValuesFromConfig(trialAction, { _id: TENANT }, undefined, getCb, {});
        expect(getCb).toHaveBeenCalledWith(expect.objectContaining({ category: "plans", data: { _id: CACHED_PLAN } }));
        expect(output).toEqual({ tenantId: SYSTEM_TENANT, planId: CACHED_PLAN, planName: "FREE" });
    });

    it("lets explicit env ids win over the resolved ones", async () => {
        vi.stubEnv("SYSTEM_TENANT_ID", ENV_TENANT);
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", ENV_PLAN);
        setResolvedSystemIds({ tenantId: SYSTEM_TENANT, defaultPlanId: CACHED_PLAN });
        const getCb = vi.fn<HookRead>().mockResolvedValue({ name: "FREE" });
        const output = await buildValuesFromConfig(trialAction, { _id: TENANT }, undefined, getCb, {});
        expect(getCb).toHaveBeenCalledWith(expect.objectContaining({ category: "plans", data: { _id: ENV_PLAN } }));
        expect(output).toEqual(expect.objectContaining({ tenantId: ENV_TENANT, planId: ENV_PLAN }));
    });

    it("fails closed with no lookup when nothing is resolved", async () => {
        vi.stubEnv("SYSTEM_TENANT_ID", "");
        vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "");
        const getCb = vi.fn<HookRead>().mockResolvedValue({ name: "FREE" });
        await expect(
            buildValuesFromConfig(trialAction, { _id: TENANT }, undefined, getCb, {}),
        ).rejects.toThrow('fromDbValues lookup on "plans" needs "planId", which is missing or empty');
        expect(getCb).not.toHaveBeenCalled();
    });
});
