/** Names whose address `/dashboard/<name>` the app uses itself: refused for a new workspace, moved for an existing one. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { migrations } from "@/migrations";
import { isGlobalRoute } from "@/lib/dashboardRoutes";
import { create, openWorkspace, startDatabase, stored } from "./extrasHarness";

vi.hoisted(() => {
    process.env.NEXTAUTH_SECRET = "integration-test-session-secret-0123456789";
});
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined), systemNotInitializedResponse: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));

let db: TestDbHandle;
let shop: Awaited<ReturnType<typeof openWorkspace>>;

beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    shop = await openWorkspace("workshop", {});
});

const createWorkspace = (name: string) =>
    create(shop.owner, shop.tenantId, "tenants", { name, industry: "workshop", language: "en", timezone: "UTC" });

describe("a new workspace", () => {
    it.each(["Settings", "  settings! ", "AcceptInvite", "Workspaces", "Profile"])("cannot be named %j", async (name) => {
        const answer = await createWorkspace(name);
        expect(answer.status).toBe(400);
        expect(answer.body.message).toContain("reserved");
        expect(await stored("tenants")).toHaveLength(2);
    });
});

describe("the migration of existing workspaces", () => {
    const migrate = async () => {
        const migration = migrations.find(({ id }) => id === "2026-12-24-move-reserved-workspace-addresses");
        if (!migration) throw new Error("no migration");
        await migration.up();
    };
    const addTenant = (slug: string) => shop.add("tenants", { slug, name: slug, industry: "workshop", status: "active" });
    const slugOf = async (_id: mongoose.Types.ObjectId) => (await stored("tenants", { _id }))[0]?.slug;

    it("gives one with a reserved address a free one, once, and leaves the others alone", async () => {
        const settings = await addTenant("settings");
        const taken = await addTenant("settings-1");
        const studio = await addTenant("settings-studio");

        await migrate();
        await migrate();

        expect(await slugOf(settings._id)).toBe("settings-2");
        expect(await slugOf(taken._id)).toBe("settings-1");
        expect(await slugOf(studio._id)).toBe("settings-studio");
        expect(await slugOf(shop.tenantId)).toBe("acme");
        expect((await stored("tenants", { _id: settings._id }))[0]?.name).toBe("settings");
        expect(isGlobalRoute("/dashboard/settings-2")).toBe(false);
    });
});
