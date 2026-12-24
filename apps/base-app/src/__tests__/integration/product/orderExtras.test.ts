/** The example app sells plans, expenses and add-ons on orders, on the in-memory database. */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type mongoose from "mongoose";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { create, openWorkspace, startDatabase, stored } from "../extrasHarness";

// The app's own industries, without the example app of core's tests
vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");
vi.hoisted(() => {
    process.env.NEXTAUTH_SECRET = "integration-test-session-secret-0123456789";
});
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined), systemNotInitializedResponse: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));

let db: TestDbHandle;
let workspace: Awaited<ReturnType<typeof openWorkspace>>;
let order: { _id: mongoose.Types.ObjectId };

beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    workspace = await openWorkspace("services", { includedVisits: [{ title: "Check-up", times: 2 }] });
    order = await workspace.add("orders", { tenantId: workspace.tenantId, title: "Kitchen repair", status: "active" });
});

const sell = (category: string, data: Record<string, unknown>) =>
    create(workspace.owner, workspace.tenantId, category, { scope: "orders", scopeId: String(order._id), ...data });

it("a plan creates the visits it includes", async () => {
    expect((await sell("applied_plans", { planId: String(workspace.catalog.plan._id) })).status).toBe(200);
    const visit = { scope: "orders", scopeId: order._id, tenantId: workspace.tenantId, title: "Check-up", projectTitle: "Kitchen repair", status: "pending" };
    expect(await stored("visits")).toMatchObject([visit, visit]);
});

it("an add-on cannot be sold on a visit, which is not in the list", async () => {
    const visit = await workspace.add("visits", { tenantId: workspace.tenantId, title: "Check-up", scope: "orders", scopeId: order._id });
    const answer = await sell("applied_addons", { scope: "visits", scopeId: String(visit._id), addonId: String(workspace.catalog.addon._id), quantity: 1 });
    expect(answer.status).toBe(400);
    expect(await stored("applied_addons")).toEqual([]);
});
