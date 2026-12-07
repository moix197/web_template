/**
 * Timestamps set by lifecycle hooks are computed per hook run (`modifiedValues`
 * rules `now` / `futureDate`), never a `new Date()` literal frozen at module
 * load (server start / serverless cold start).
 */
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

import { buildValuesFromConfig } from "@moix197/helpers/server";
import { basicConfigs, getConfigByCategory } from "@/data/config/configs";
import tenants from "@/data/config/tenants";
import applied_plans from "@/data/config/applied_plans";
import invites from "@/data/config/invites";

const TENANT_ID = "64b000000000000000000001";
/** `futureDate` adds calendar days (local time, as Date#setDate). */
function addDays(iso: string, days: number): Date {
    const date = new Date(iso);
    date.setDate(date.getDate() + days);
    return date;
}

/** Paths of Date instances anywhere in `value` (functions are not walked). */
function findDates(value: unknown, path = ""): string[] {
    if (value instanceof Date) return [path];
    if (!value || typeof value !== "object") return [];
    return Object.entries(value).flatMap(([key, entry]) => findDates(entry, `${path}.${key}`));
}

afterEach(() => {
    vi.useRealTimers();
});

describe("no config holds a module-load Date", () => {
    const registries = { common: basicConfigs, weddings: getConfigByCategory("weddings"), system: getConfigByCategory("system") };
    it.each(Object.entries(registries))("%s configs", (_name, registry) => {
        expect(findDates(registry)).toEqual([]);
    });
});

describe("hook timestamps are computed per run", () => {
    it("applied_plans appliedAt is the time of the create", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-03-01T10:00:00Z"));
        const first = await buildValuesFromConfig(applied_plans.beforeNew[0], { tenantId: TENANT_ID });
        vi.setSystemTime(new Date("2026-03-02T10:00:00Z"));
        const second = await buildValuesFromConfig(applied_plans.beforeNew[0], { tenantId: TENANT_ID });
        expect(first.appliedAt).toEqual(new Date("2026-03-01T10:00:00Z"));
        expect(second.appliedAt).toEqual(new Date("2026-03-02T10:00:00Z"));
    });

    it("tenants trial runs TRIAL_DURATION_DAYS (default 30) from the tenant's creation, config untouched", async () => {
        const subscriptionHook = tenants.afterNew.find((action) => action.type === "newItem" && action.category === "subscriptions");
        if (!subscriptionHook) throw new Error("tenants afterNew subscription hook missing");
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-03-01T10:00:00Z"));
        const built = await buildValuesFromConfig({ ...subscriptionHook, fromDbValues: undefined }, { _id: TENANT_ID });
        expect(built.meta).toEqual({
            trial: {
                isTrial: true,
                startDate: new Date("2026-03-01T10:00:00Z"),
                endDate: addDays("2026-03-01T10:00:00Z", 30),
            },
        });
        // The shared staticValues literal is not mutated by the nested write.
        expect(subscriptionHook.staticValues).toEqual(expect.objectContaining({ meta: { trial: { isTrial: true } } }));
    });
});

describe("invites expiry", () => {
    it("expiresAt is 14 days after the invite is created", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-03-01T10:00:00Z"));
        const built = await buildValuesFromConfig(invites.beforeNew[0], { tenantId: TENANT_ID });
        expect(built.expiresAt).toEqual(addDays("2026-03-01T10:00:00Z", 14));
    });
});
