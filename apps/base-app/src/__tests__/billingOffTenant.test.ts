import { describe, it, expect, vi, beforeEach } from "vitest";
import type { TransactionInputOperation } from "@moix197/db/server";

// Creating a workspace (tenants beforeNew + afterNew through the hook engine,
// DI mocks): a known industry with `billing` off is created active with no
// trial subscription; billing-on industries insert the same trial
// subscription as before. Plus the industry lock (update form + model).
// Registry: core's own and the example app's entries (workshop billing on) plus `poc_a` (billing off).

const env = vi.hoisted(() => {
    const values = {
        SYSTEM_TENANT_ID: "64b0000000000000000000s1",
        SYSTEM_DEFAULT_PLAN_ID: "64b0000000000000000000p1",
        TRIAL_DURATION_DAYS: "30",
    };
    Object.assign(process.env, values);
    return values;
});

vi.mock("@/industries/registry", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/industries/registry")>();
    const { buildIndustryRegistry, defineIndustry } = await import("@/industries/_core/defineIndustry");
    const pocA = defineIndustry({
        key: "poc_a",
        label: { en: "POC A", es: "POC A" },
        visibility: "public",
        roles: "standard",
        categories: {},
        features: { billing: false },
    });
    const { exampleIndustries } = await import("./exampleApp/registry");
    return { ...actual, industryRegistry: buildIndustryRegistry([...exampleIndustries(actual.industryRegistry.list), pocA]) };
});

import { runConfigActions } from "@moix197/helpers/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import type { HookReadArgs } from "@moix197/server-helpers";
import tenants from "@/data/config/tenants";
import Tenant from "@/data/models/Tenants.model";
import { industriesWithFeature, industriesWithoutFeature } from "@/industries/featureKeys";

const TENANT_ID = "64b000000000000000000001";
const USER_ID = "64b0000000000000000000u1";
const user = { id: USER_ID, name: "Ana", account: "ana@example.com", userTenant: {} };

const defaultPlan = {
    _id: env.SYSTEM_DEFAULT_PLAN_ID,
    tenantId: env.SYSTEM_TENANT_ID,
    name: "Free",
    entitlements: ["basic"],
    limits: { seats: 3 },
    price: 0,
    currency: "USD",
    interval: "month",
    intervalCount: 1,
};

function makeCreateBody(overrides: Record<string, unknown> = {}) {
    return { name: "Studio", industry: "workshop", language: "en", timezone: "UTC", ...overrides };
}

/** The create route's validation: only the create form's fields pass. */
function validateCreate(body: Record<string, unknown>) {
    return validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: { tenants },
        category: "tenants",
        values: body,
        validFields: tenants.forms.create.values,
    });
}

async function createTenant(body: Record<string, unknown>) {
    const getCb = vi.fn(async ({ category }: HookReadArgs) => (category === "plans" ? defaultPlan : null));
    const before = await runConfigActions({ config: tenants.beforeNew, values: validateCreate(body), user, getCb, models: {} });
    const values = { ...before.resultValues, _id: TENANT_ID };
    const transactionCb = vi.fn(async (operations: TransactionInputOperation[]) =>
        operations.map((op, index) => ({
            category: op.category,
            id: index === 0 ? TENANT_ID : `id-${index}`,
            data: op.type === "insert" ? { ...op.data } : {},
        })),
    );
    await runConfigActions({
        config: tenants.afterNew,
        values,
        user,
        cb: vi.fn(),
        transactionCb,
        getCb,
        models: {},
        mainOperation: { type: "insert", category: "tenants", data: values },
    });
    const inserts = transactionCb.mock.calls
        .flatMap(([operations]) => operations)
        .map((op) => ({ category: op.category, data: op.type === "insert" ? op.data : undefined }));
    return {
        tenant: inserts.find((op) => op.category === "tenants")?.data,
        subscriptions: inserts.filter((op) => op.category === "subscriptions").map((op) => op.data),
        memberships: inserts.filter((op) => op.category === "userTenants"),
        getCb,
    };
}

describe("industry keys by feature", () => {
    it("splits registry industries by billing; system follows the deployment; legacy keys are in neither", () => {
        expect(industriesWithFeature("billing")).toEqual(["workshop", "kiosk", "system"]);
        expect(industriesWithoutFeature("billing")).toEqual(["poc_a"]);
        expect(industriesWithoutFeature("files")).toEqual([]);
        for (const legacy of ["lovebooks", "custom"]) {
            expect(industriesWithFeature("billing")).not.toContain(legacy);
            expect(industriesWithoutFeature("billing")).not.toContain(legacy);
        }
    });
});

describe("creating a workspace", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-09T12:00:00.000Z"));
    });

    it("billing on (workshop): one trial subscription, status left to today's default", async () => {
        const { tenant, subscriptions, memberships } = await createTenant(makeCreateBody());
        vi.useRealTimers();
        expect(tenant).not.toHaveProperty("status");
        expect(memberships).toHaveLength(1);
        expect(subscriptions).toEqual([
            expect.objectContaining({
                parent_id: TENANT_ID,
                billingAccountCustomerId: TENANT_ID,
                billToDisplay: { name: "Ana", email: "ana@example.com" },
                status: "active",
                tenantId: env.SYSTEM_TENANT_ID,
                parentModel: "Tenant",
                ownerType: "tenant",
                planId: env.SYSTEM_DEFAULT_PLAN_ID,
                meta: {
                    trial: {
                        isTrial: true,
                        startDate: new Date("2026-12-09T12:00:00.000Z"),
                        endDate: new Date("2027-01-08T12:00:00.000Z"),
                    },
                },
                appliedEntitlements: ["basic"],
                planName: "Free",
                appliedLimits: { seats: 3 },
                price: 0,
                currency: "USD",
                interval: "month",
                intervalCount: 1,
            }),
        ]);
    });

    it("billing off (poc_a): no subscription, created active", async () => {
        const { tenant, subscriptions, memberships, getCb } = await createTenant(makeCreateBody({ industry: "poc_a" }));
        vi.useRealTimers();
        expect(subscriptions).toEqual([]);
        expect(tenant).toEqual(expect.objectContaining({ industry: "poc_a", status: "active" }));
        expect(memberships).toHaveLength(1);
        expect(getCb).not.toHaveBeenCalledWith(expect.objectContaining({ category: "plans" }));
    });

    it.each(["lovebooks", "acme"])("a legacy/unknown industry (%s) never takes the billing-off path", async (industry) => {
        const values = await runConfigActions({
            config: tenants.beforeNew,
            values: makeCreateBody({ industry }),
            user,
            getCb: vi.fn(),
            models: {},
        });
        vi.useRealTimers();
        expect(values.resultValues).not.toHaveProperty("status");
    });
});

describe("industry lock", () => {
    it("the update form drops industry", () => {
        const validated = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs: { tenants },
            category: "tenants",
            values: { industry: "poc_a", language: "es" },
            validFields: tenants.forms.update.values,
            valueType: "update",
        });
        expect(validated).not.toHaveProperty("industry");
        expect(validated).toEqual(expect.objectContaining({ language: "es" }));
    });

    it("the model marks industry immutable", () => {
        expect(Tenant.schema.path("industry").options.immutable).toBe(true);
    });

    it("a stored workshop tenant keeps its industry when set to poc_a", () => {
        const stored = Tenant.hydrate({ _id: TENANT_ID, name: "Studio", slug: "studio", industry: "workshop", status: "active" });
        stored.set("industry", "poc_a");
        expect(stored.get("industry")).toBe("workshop");
        expect(stored.isModified("industry")).toBe(false);
    });
});
