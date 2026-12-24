/** Who is refused gets 403, the same answer whether the workspace or the record exists or not; a crash stays a 500. Real routes, real database. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { create, get, openWorkspace, post, startDatabase, stored } from "./extrasHarness";

vi.hoisted(() => {
    process.env.NEXTAUTH_SECRET = "integration-test-session-secret-0123456789";
});
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined), systemNotInitializedResponse: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));

type Shop = Awaited<ReturnType<typeof openWorkspace>>;
type Person = Shop["owner"];
type Answer = Awaited<ReturnType<typeof get>>;

let db: TestDbHandle;
let shop: Shop;
let contactId: string;

beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    shop = await openWorkspace("workshop", {});
    contactId = String((await shop.add("contacts", { tenantId: shop.tenantId, displayName: "Ada", email: "ada@example.com", kind: "person", status: "active", roles: ["customer"] }))._id);
});
afterEach(() => {
    vi.restoreAllMocks();
});

const NOBODYS_ID = "64b0000000000000000000aa";
const category = "contacts";

/** Every route of a workspace's records, as this person asks it. */
const ROUTES: Record<string, (person: Person, tenantId: string, id: string) => Promise<Answer>> = {
    getData: async (person, tenantId) => get("getData", (await import("@/app/api/getData/route")).GET, person, { category, activeTenantId: tenantId }),
    members: async (person, tenantId) => get("getData", (await import("@/app/api/getData/route")).GET, person, { category: "userTenants", activeTenantId: tenantId }),
    getAssignedItems: async (person, tenantId) => get("getAssignedItems", (await import("@/app/api/getAssignedItems/route")).GET, person, { category, activeTenantId: tenantId }),
    getBulkData: async (person, tenantId) => post("getBulkData", (await import("@/app/api/getBulkData/route")).POST, person, { activeTenantId: tenantId, requests: [{ category }] }),
    create: async (person, tenantId) => create(person, new mongoose.Types.ObjectId(tenantId), category, { displayName: "Eve" }),
    bulkCreate: async (person, tenantId) => post("bulkCreate", (await import("@/app/api/bulkCreate/route")).POST, person, { category, items: [{ displayName: "Eve" }], activeTenant: { _id: tenantId } }),
    update: async (person, tenantId, id) => post("update", (await import("@/app/api/update/route")).POST, person, { category, id, data: { displayName: "Eve" }, activeTenant: { _id: tenantId } }),
    bulkUpdate: async (person, tenantId, id) => post("bulkUpdate", (await import("@/app/api/bulkUpdate/route")).POST, person, { category, ids: [id], data: { displayName: "Eve" }, activeTenant: { _id: tenantId } }),
    delete: async (person, tenantId, id) => post("delete", (await import("@/app/api/delete/route")).POST, person, { category, id, activeTenant: { _id: tenantId } }),
};
const openBySlug = async (person: Person, tenantSlug: string) => get("getFilteredConfigs", (await import("@/app/api/getFilteredConfigs/route")).GET, person, { tenantSlug });
const readId = () => contactId;

const REFUSED = { err: true, message: "You don't have access to this workspace.", code: "forbidden" };

const PEOPLE: Record<string, () => Promise<Person>> = {
    "a stranger": () => shop.add("users", { name: "sam", account: "sam@example.com", role: "user" }),
    "the owner of another workspace": async () => {
        const rival = await shop.add("users", { name: "rita", account: "rita@example.com", role: "user" });
        await shop.add("usertenants", { userId: rival._id, tenantId: shop.rivalId, role: "owner", status: "active", display: {} });
        return rival;
    },
    "a removed owner": async () => {
        const gone = await shop.addPerson("gus", "owner");
        await shop.remove(gone);
        return gone;
    },
    ...Object.fromEntries(["paused", "banned", "invited"].map((status) => [`a ${status} owner`, async () => {
        const person = await shop.addPerson("pat", "owner");
        await shop.setStatus(person, status);
        return person;
    }])),
};

describe.each(Object.keys(PEOPLE))("%s", (who) => {
    let person: Person;
    beforeEach(async () => {
        person = await PEOPLE[who]!();
    });

    it.each(Object.keys(ROUTES))("%s refuses with 403, and does not say what exists", async (name) => {
        const ask = ROUTES[name]!;
        const before = await stored("contacts");
        const workspace = String(shop.tenantId);
        expect(await ask(person, workspace, readId())).toEqual({ status: 403, body: REFUSED });
        // The same for a record nobody has, and for a workspace nobody has
        expect(await ask(person, workspace, NOBODYS_ID)).toEqual({ status: 403, body: REFUSED });
        expect(await ask(person, NOBODYS_ID, readId())).toEqual({ status: 403, body: REFUSED });
        expect(await stored("contacts")).toEqual(before);
    });

    it("opening the workspace by its address refuses the same way as an address nobody has", async () => {
        expect(await openBySlug(person, "acme")).toEqual({ status: 403, body: REFUSED });
        expect(await openBySlug(person, "nobodys")).toEqual({ status: 403, body: REFUSED });
    });
});

it("says so in the person's language", async () => {
    const stranger = await PEOPLE["a stranger"]!();
    const { GET } = await import("@/app/api/getData/route");
    const inSpanish = (request: Request) => {
        request.headers.set("accept-language", "es");
        request.headers.set("cookie", `${request.headers.get("cookie")}; NEXT_LOCALE=es; locale=es`);
        return GET(request);
    };
    const { status, body } = await get("getData", inSpanish, stranger, { category, activeTenantId: String(shop.tenantId) });
    expect({ status, message: body.message }).toEqual({ status: 403, message: "No tienes acceso a este espacio de trabajo." });
});

it("a crash of the membership lookup is still a 500", async () => {
    const memberships = Object.values(mongoose.models).find((model) => model.collection.name === "usertenants")!;
    vi.spyOn(memberships, "findOne").mockImplementation(() => {
        throw new Error("the disk is on fire");
    });
    const { status, body } = await ROUTES.getData!(shop.owner, String(shop.tenantId), contactId);
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("fire");
});

describe("the members of a workspace", () => {
    const membershipOf = async (person: Person) => String((await stored("usertenants", { userId: person._id, tenantId: shop.tenantId }))[0]!._id);
    const remove = async (caller: Person, id: string) =>
        post("delete", (await import("@/app/api/delete/route")).POST, caller, { category: "userTenants", id, activeTenant: { _id: String(shop.tenantId) } });
    const change = async (caller: Person, id: string, data: Record<string, unknown>) =>
        post("update", (await import("@/app/api/update/route")).POST, caller, { category: "userTenants", id, data, activeTenant: { _id: String(shop.tenantId) } });

    it("the last owner is neither removed nor changed: 403 with the reason", async () => {
        const id = await membershipOf(shop.owner);
        const before = await stored("usertenants");
        expect(await remove(shop.owner, id)).toMatchObject({ status: 403, body: { err: true, message: "A workspace must keep at least one active owner." } });
        expect(await change(shop.owner, id, { role: "viewer" })).toMatchObject({ status: 403, body: { err: true, message: "You cannot change your own role or status." } });
        expect(await stored("usertenants")).toEqual(before);
    });

    it("with a second owner, one of them can go", async () => {
        const second = await shop.addPerson("olga", "owner");
        expect((await remove(shop.owner, await membershipOf(second))).status).toBe(200);
        expect(await stored("usertenants", { role: "owner" })).toHaveLength(1);
    });
});
