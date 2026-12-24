/**
 * Writing to a category the workspace does not have answers "not found", the
 * same for a made-up name, one of another industry and an internal one of
 * core. Real routes, real database.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { openWorkspace, post, startDatabase, stored } from "./extrasHarness";

vi.hoisted(() => {
    process.env.NEXTAUTH_SECRET = "integration-test-session-secret-0123456789";
});
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined), systemNotInitializedResponse: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));

type Shop = Awaited<ReturnType<typeof openWorkspace>>;
let db: TestDbHandle;
let shop: Shop;

beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // The kiosk lacks repairs (another industry's), books (the system's) and auditLogs (internal, has no config).
    shop = await openWorkspace("kiosk", {});
});

const ITEM = "64b0000000000000000000a1";
const ROUTES = {
    create: { load: () => import("@/app/api/create/route"), body: { data: { title: "x" } } },
    bulkCreate: { load: () => import("@/app/api/bulkCreate/route"), body: { items: [{ title: "x" }] } },
    update: { load: () => import("@/app/api/update/route"), body: { id: ITEM, data: { title: "x" } } },
    bulkUpdate: { load: () => import("@/app/api/bulkUpdate/route"), body: { ids: [ITEM], data: { title: "x" } } },
    delete: { load: () => import("@/app/api/delete/route"), body: { id: ITEM } },
    "pdf/extract-and-update": { load: () => import("@/app/api/pdf/extract-and-update/route"), body: { itemId: ITEM } },
} as const;
type RouteName = keyof typeof ROUTES;
const NAMES = Object.keys(ROUTES) as RouteName[];
const NOT_THERE = ["nonsense", "constructor", "repairs", "books", "auditLogs"];

async function send(route: RouteName, category: string, person = shop.owner) {
    const { load, body } = ROUTES[route];
    const { POST } = await load();
    return post(route, POST, person, { ...body, category, activeTenant: { _id: String(shop.tenantId) } });
}

describe.each(NAMES)("/api/%s", (route) => {
    it("answers 404 and the same words for every category the workspace lacks", async () => {
        const answers = [];
        for (const category of NOT_THERE) answers.push(await send(route, category));
        expect(answers.map(({ status }) => status)).toEqual(NOT_THERE.map(() => 404));
        expect(new Set(answers.map(({ body }) => body.message))).toEqual(new Set(["Category not found"]));
    });

    it("answers a member without the right the same for a category that exists and one that does not", async () => {
        const viewer = await shop.addPerson("vera", "viewer");
        const known = await send(route, "plans", viewer);
        const unknown = await send(route, "nonsense", viewer);
        expect([known.status, unknown.status]).toEqual([403, 403]);
        expect(String(unknown.body.message).replace("nonsense", "plans")).toBe(known.body.message);
    });
});

describe("a category the workspace has", () => {
    it("still takes new items", async () => {
        const { status } = await post("create", (await ROUTES.create.load()).POST, shop.owner, {
            category: "contacts",
            data: { displayName: "Ana", email: "ana@example.com", roles: ["customer"] },
            activeTenant: { _id: String(shop.tenantId) },
        });
        expect(status).toBe(200);
        expect(await stored("contacts")).toHaveLength(1);
    });
});
