/** Weddings sells plans, expenses and add-ons on projects, stored as before the setting existed. */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type mongoose from "mongoose";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { create, openWorkspace, startDatabase, stored } from "../extrasHarness";

vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");
vi.hoisted(() => {
    process.env.NEXTAUTH_SECRET = "integration-test-session-secret-0123456789";
});
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined), systemNotInitializedResponse: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));

let db: TestDbHandle;
let studio: Awaited<ReturnType<typeof openWorkspace>>;
let project: { _id: mongoose.Types.ObjectId };

beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    studio = await openWorkspace("weddings", {
        includedSessions: [{ label: "Wedding Day", kind: "full", count: 2 }],
    });
    project = await studio.add("projects", { tenantId: studio.tenantId, title: "Ana and Leo", status: "active" });
});

const sell = (category: string, data: Record<string, unknown>) =>
    create(studio.owner, studio.tenantId, category, { scope: "projects", scopeId: String(project._id), ...data });

// What a plan creates from its deliverables is pinned in `typedConfigsShape.test.ts` only: the hook that
// adds their first version is refused by Mongoose 9, before and after weddings moved here.
it("a plan creates its sessions, each with its task", async () => {
    expect((await sell("applied_plans", { planId: String(studio.catalog.plan._id) })).status).toBe(200);
    const onProject = { scope: "projects", scopeId: project._id, tenantId: studio.tenantId };
    expect(await stored("applied_plans")).toMatchObject([{ ...onProject, projectTitle: "Ana and Leo", planName: "Gold", basePrice: 100, totalPrice: 88 }]);
    const day = { ...onProject, label: "Wedding Day", kind: "full", status: "pending" };
    expect(await stored("shootsessions")).toMatchObject([day, day]);
    expect((await stored("tasks")).map(({ kind, scope }) => ({ kind, scope }))).toEqual([
        { kind: "filming", scope: "projects" }, { kind: "filming", scope: "projects" },
    ]);
});

it("an expense and an add-on keep the catalog's amounts", async () => {
    expect((await sell("applied_expenses", { expenseId: String(studio.catalog.expense._id), quantity: 1 })).status).toBe(200);
    expect((await sell("applied_addons", { addonId: String(studio.catalog.addon._id), quantity: 1 })).status).toBe(200);
    expect(await stored("applied_expenses")).toMatchObject([{ scope: "projects", scopeId: project._id, totalAmount: 40 }]);
    expect(await stored("applied_addons")).toMatchObject([{ scope: "projects", scopeId: project._id, totalPrice: 30 }]);
});

it("an add-on cannot be sold on a wedding, which is not in the list", async () => {
    const wedding = await studio.add("weddings", { tenantId: studio.tenantId, title: "Ana and Leo" });
    const answer = await create(studio.owner, studio.tenantId, "applied_addons", { scope: "weddings", scopeId: String(wedding._id), addonId: String(studio.catalog.addon._id), quantity: 1 });
    expect(answer.status).toBe(400);
    expect(await stored("applied_addons")).toEqual([]);
});
