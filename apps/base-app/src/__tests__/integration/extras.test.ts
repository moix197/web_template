/** Plans, expenses and add-ons sold on the example app's own record, through the real route and a real database. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { create, openWorkspace, startDatabase, stored } from "./extrasHarness";

vi.hoisted(() => {
    process.env.NEXTAUTH_SECRET = "integration-test-session-secret-0123456789";
});
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined), systemNotInitializedResponse: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));

type Shop = Awaited<ReturnType<typeof openWorkspace>>;
let db: TestDbHandle;
let shop: Shop;
let repair: Awaited<ReturnType<Shop["add"]>>;

beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    shop = await openWorkspace("workshop", { includedInspections: [{ kind: "Brakes", times: 2 }, { kind: "Lights", times: 1 }] });
    repair = await shop.add("repairs", { tenantId: shop.tenantId, title: "Blue van", status: "active" });
});

const EXTRAS = ["applied_plans", "applied_expenses", "applied_addons"] as const;
type Extra = (typeof EXTRAS)[number];

const itemFor = (category: Extra, scopeId: unknown, scope: unknown = "repairs") => {
    const { plan, expense, addon } = shop.catalog;
    const sold = { applied_plans: { planId: String(plan._id) }, applied_expenses: { expenseId: String(expense._id), quantity: 2 }, applied_addons: { addonId: String(addon._id), quantity: 1 } }[category];
    return { ...sold, scopeId: String(scopeId), ...(scope !== undefined && { scope }) };
};
const sell = (category: Extra, scopeId: unknown, scope?: unknown) => create(shop.owner, shop.tenantId, category, itemFor(category, scopeId, scope));

describe("sold on a repair", () => {
    it("a plan keeps the plan's prices, whatever the browser sends, and creates what it includes", async () => {
        const answer = await create(shop.owner, shop.tenantId, "applied_plans", { ...itemFor("applied_plans", repair._id), basePrice: 1, totalPrice: 1 });
        expect(answer.status).toBe(200);
        expect(await stored("applied_plans")).toMatchObject([
            { tenantId: shop.tenantId, scope: "repairs", scopeId: repair._id, projectTitle: "Blue van", planName: "Gold", basePrice: 100, taxSnapshot: 10, discountSnapshot: 20, totalPrice: 88, currency: "USD", status: "active" },
        ]);
        expect((await stored("inspections")).map(({ result, notes, scope, scopeId, tenantId }) => ({ result, notes, scope, scopeId, tenantId }))).toEqual(
            ["Brakes", "Brakes", "Lights"].map((result) => ({ result, notes: "From the plan", scope: "repairs", scopeId: repair._id, tenantId: shop.tenantId })),
        );
        expect(await stored("relationships", { "from.kind": "applied_plans" })).toMatchObject([{ rel: "applied_to", to: { kind: "repairs", id: repair._id } }]);
    });

    it("a second plan creates nothing more", async () => {
        await sell("applied_plans", repair._id);
        expect((await sell("applied_plans", repair._id)).status).toBe(200);
        expect(await stored("applied_plans")).toHaveLength(2);
        expect(await stored("inspections")).toHaveLength(3);
    });

    it.each([2, 6])("%i plans sold at the same instant are all kept and create what one includes", async (people) => {
        const answers = await Promise.all(Array.from({ length: people }, () => sell("applied_plans", repair._id)));
        expect(answers.map(({ status }) => status)).toEqual(Array(people).fill(200));
        expect(await stored("applied_plans")).toHaveLength(people);
        expect(await stored("inspections")).toHaveLength(3);
    });

    it("a first plan on each of two repairs at the same instant creates both", async () => {
        const other = await shop.add("repairs", { seqId: 2, tenantId: shop.tenantId, title: "Red van", status: "active" });
        await Promise.all([sell("applied_plans", repair._id), sell("applied_plans", other._id)]);
        expect(await stored("inspections", { scopeId: repair._id })).toHaveLength(3);
        expect(await stored("inspections", { scopeId: other._id })).toHaveLength(3);
    });

    it("an expense and an add-on keep the amounts of the catalog", async () => {
        expect((await sell("applied_expenses", repair._id)).status).toBe(200);
        expect((await sell("applied_addons", repair._id)).status).toBe(200);
        expect(await stored("applied_expenses")).toMatchObject([{ scope: "repairs", scopeId: repair._id, expenseTitle: "Van", amountSnapshot: 40, totalAmount: 40, status: "active" }]);
        expect(await stored("applied_addons")).toMatchObject([{ scope: "repairs", scopeId: repair._id, addonName: "Extra hour", priceSnapshot: 30, totalPrice: 30, status: "pending" }]);
    });

    it("a new add-on is for repairs", async () => {
        const answer = await create(shop.owner, shop.tenantId, "addons", { name: "Wash", basePrice: 5, tax: 0, discount: 0, totalPrice: 5, currency: "USD", unit: "once" });
        expect(answer.status).toBe(200);
        expect(await stored("addons", { name: "Wash" })).toMatchObject([{ applicableScopes: ["repairs"], tenantId: shop.tenantId }]);
    });
});

describe.each(EXTRAS)("%s is refused", (category) => {
    const nothingStored = async () => expect(await stored(category)).toEqual([]);

    it.each(["contacts", "appointments", "tenants", "projects", "", "__proto__", { $ne: "" }])("on another category (%j)", async (scope) => {
        const contact = await shop.add("contacts", { tenantId: shop.tenantId, displayName: "Bob", email: "bob@example.com" });
        const answer = await sell(category, contact._id, scope);
        expect(answer.status).toBeGreaterThanOrEqual(400);
        expect(answer.body.err).toBe(true);
        await nothingStored();
    });

    it("without saying on what", async () => {
        const data = { ...itemFor(category, repair._id), scope: undefined };
        expect((await create(shop.owner, shop.tenantId, category, data)).status).toBeGreaterThanOrEqual(400);
        await nothingStored();
    });

    it("on another workspace's repair", async () => {
        const rival = await shop.add("repairs", { tenantId: shop.rivalId, title: "Rival van", status: "active" });
        const answer = await sell(category, rival._id);
        expect(answer.status).toBeGreaterThanOrEqual(400);
        expect(JSON.stringify(answer.body)).not.toContain("Rival");
        await nothingStored();
        expect(await stored("inspections")).toEqual([]);
    });

    it("from a role without the right", async () => {
        const technician = await shop.addPerson("carla", "technician");
        const answer = await create(technician, shop.tenantId, category, itemFor(category, repair._id));
        expect(answer.status).toBe(403);
        await nothingStored();
    });
});
