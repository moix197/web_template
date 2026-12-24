/** Weddings sells plans, expenses and add-ons on projects, stored as before the setting existed. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { getConfigByCategory } from "@/data/config/configs";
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

describe("deliverables", () => {
    /** Everything a sale on the project may write. */
    const WRITTEN = ["applied_plans", "shootsessions", "applied_deliverables", "tasks", "relationships"];
    const counts = async () => Object.fromEntries(await Promise.all(WRITTEN.map(async (name) => [name, (await stored(name)).length])));
    const NOTHING = Object.fromEntries(WRITTEN.map((name) => [name, 0]));
    /** The plan, two filming days and two deliverables; a task for each of the four. */
    const ONE_SALE = { applied_plans: 1, shootsessions: 2, applied_deliverables: 2, tasks: 4 };
    let film: { _id: mongoose.Types.ObjectId };

    const includes = (names: (string | undefined)[]) =>
        mongoose.connection.collection("plans").updateOne(
            { _id: studio.catalog.plan._id },
            { $set: { includedDeliverables: names.map((name) => ({ deliverableId: film._id, name })) } },
        );
    const sellPlan = () => sell("applied_plans", { planId: String(studio.catalog.plan._id) });

    beforeEach(async () => {
        film = await studio.add("deliverables", { tenantId: studio.tenantId, name: "Film", status: "active" });
        await includes(["Film", "Teaser"]);
    });

    it("one added by hand starts at version 1, with its editing task", async () => {
        const answer = await sell("applied_deliverables", { deliverableId: String(film._id) });
        expect(answer.body).toMatchObject({ err: false });
        expect(answer.status).toBe(200);
        expect(await stored("applied_deliverables")).toMatchObject([
            { deliverableName: "Film", projectTitle: "Ana and Leo", status: "draft", currentVersion: 1, versions: [{ version: 1, status: "draft" }] },
        ]);
        expect(await stored("tasks")).toMatchObject([{ kind: "edit", title: "Ana and Leo - Film", scope: "projects", scopeId: project._id }]);
    });

    it("the first plan creates everything it includes, once, at the catalog's price", async () => {
        expect((await sellPlan()).status).toBe(200);
        expect(await counts()).toMatchObject(ONE_SALE);
        expect(await stored("applied_plans")).toMatchObject([
            { planName: "Gold", basePrice: 100, taxSnapshot: 10, discountSnapshot: 20, totalPrice: 88, currency: "USD", status: "active" },
        ]);
        const onProject = { scope: "projects", scopeId: project._id, tenantId: studio.tenantId, projectTitle: "Ana and Leo" };
        const first = { ...onProject, status: "draft", currentVersion: 1, versions: [{ version: 1, status: "draft" }], appliedByDisplay: { name: "alice" } };
        const saved = await stored("applied_deliverables");
        expect(saved).toMatchObject([{ ...first, deliverableName: "Film" }, { ...first, deliverableName: "Teaser" }]);
        const edits = (await stored("tasks")).filter(({ kind }) => kind === "edit");
        expect(edits.map(({ title }) => title)).toEqual(["Ana and Leo - Film", "Ana and Leo - Teaser"]);
        expect(edits.map(({ meta }) => String(meta.deliverableId))).toEqual(saved.map(({ _id }) => String(_id)));
    });

    it("a revision becomes version 2, then 3", async () => {
        await sell("applied_deliverables", { deliverableId: String(film._id) });
        const [saved] = await stored("applied_deliverables");
        const { basicModels } = await import("@/data/models/models");
        const { runConfigActions } = await import("@moix197/server-helpers/addValuesFromConfig");
        const hook = getConfigByCategory("weddings").applied_deliverables!.forms!.update!.afterUpdate;
        for (const currentVersion of [1, 2]) {
            await runConfigActions({
                config: hook,
                values: { _id: saved!._id, status: "revision", currentVersion },
                changedFields: ["status"],
                user: { userTenant: { _id: String(studio.owner._id), tenantId: { _id: String(studio.tenantId) } } },
                getCb: async () => null,
                models: basicModels,
            });
        }
        const [revised] = await stored("applied_deliverables");
        expect(revised!.currentVersion).toBe(3);
        expect(revised!.versions.map(({ version }: { version: number }) => version)).toEqual([1, 2, 3]);
    });

    it("the person it is assigned to can be taken off again", async () => {
        await sell("applied_deliverables", { deliverableId: String(film._id) });
        const [saved] = await stored("applied_deliverables");
        const { basicModels } = await import("@/data/models/models");
        const { updateItemFromDb } = await import("@moix197/db/server");
        const save = (data: Record<string, unknown>) =>
            updateItemFromDb({ id: String(saved!._id), category: "applied_deliverables", data, models: basicModels, filterValues: { tenantId: studio.tenantId } });
        await save({ assignedTo: String(studio.owner._id), "versions.0.assignedTo": String(studio.owner._id) });
        await save({ assignedTo: "", "versions.0.assignedTo": "" });
        expect(await stored("applied_deliverables")).toMatchObject([{ assignedTo: null, versions: [{ version: 1, assignedTo: null }] }]);
    });

    it("a sale that fails part way saves nothing, and the retry saves it once", async () => {
        await includes(["Film", undefined]);
        expect((await sellPlan()).status).toBeGreaterThanOrEqual(400);
        expect(await counts()).toEqual(NOTHING);

        await includes(["Film", "Teaser"]);
        expect((await sellPlan()).status).toBe(200);
        expect(await counts()).toMatchObject(ONE_SALE);
    });

    it("a second plan on the project adds no second set", async () => {
        expect((await sellPlan()).status).toBe(200);
        expect((await sellPlan()).status).toBe(200);
        expect(await counts()).toMatchObject({ ...ONE_SALE, applied_plans: 2 });
    });

});
