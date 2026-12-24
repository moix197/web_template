/** Everyone reads their own notifications and marks them read, and nobody anyone else's: the real routes and a real database. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { create, get, openWorkspace, post, startDatabase, stored } from "./extrasHarness";

vi.hoisted(() => {
    process.env.NEXTAUTH_SECRET = "integration-test-session-secret-0123456789";
});
const { broadcast } = vi.hoisted(() => ({ broadcast: vi.fn<(event: Record<string, unknown>) => Promise<void>>(async () => undefined) }));
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined), systemNotInitializedResponse: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));
vi.mock("@moix197/helpers/src/realtimeBroadcast", () => ({ broadcastRealtimeEvent: broadcast }));

import { processNotificationJob, type NotificationWorkerConfig } from "@moix197/server-helpers/src/workers/notificationWorker";
import { addItemToDb, checkIfItemExistsOnDb } from "@moix197/db/server";
import { basicModels } from "@/data/models/models";

type Shop = Awaited<ReturnType<typeof openWorkspace>>;
type Person = Shop["owner"];
type Rows = Record<string, unknown>[];

/** Core's three roles, and one an app added without a word about notifications. */
const ROLES = [["workshop", "owner"], ["workshop", "member"], ["workshop", "viewer"], ["kiosk", "cashier"]] as const;

let db: TestDbHandle;
let shop: Shop;

beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    broadcast.mockClear();
});

const membershipOf = async (person: Person, tenantId: unknown = shop.tenantId) => (await stored("usertenants", { userId: person._id, tenantId }))[0]!;
const personWith = (role: string, name = "mia") => (role === "owner" ? Promise.resolve(shop.owner) : shop.addPerson(name, role));

async function notify(person: Person, title: string, tenantId: unknown = shop.tenantId) {
    const { _id } = await membershipOf(person, tenantId);
    return shop.add("notifications", { tenantId, recipientId: _id, title, message: `About ${title}`, type: "info", priority: "normal", read: false, createdAt: new Date() });
}

async function read(person: Person, query: Record<string, string> = {}, tenantId: unknown = shop.tenantId) {
    const { GET } = await import("@/app/api/getData/route");
    const { status, body } = await get("getData", GET, person, { category: "notifications", activeTenantId: String(tenantId), ...query });
    return { status, body, titles: ((body.result as { value?: Rows } | undefined)?.value ?? []).map((row) => row.title) };
}

async function markRead(person: Person, ids: unknown[], data: Record<string, unknown> = { read: true, readAt: new Date().toISOString() }) {
    const activeTenant = { _id: String(shop.tenantId) };
    const one = await import("@/app/api/update/route");
    const several = await import("@/app/api/bulkUpdate/route");
    if (ids.length === 1) return post("update", one.POST, person, { category: "notifications", id: String(ids[0]), data, activeTenant });
    return post("bulkUpdate", several.POST, person, { category: "notifications", ids: ids.map(String), data, activeTenant });
}

describe.each(ROLES)("%s/%s", (industry, role) => {
    let me: Person;
    let other: Person;
    let mine: Person;
    let theirs: Person;

    beforeEach(async () => {
        shop = await openWorkspace(industry, {});
        me = await personWith(role);
        // Someone of the same role: rights are equal, only the person differs
        other = await shop.addPerson("otto", role);
        mine = await notify(me, "Mine");
        theirs = await notify(other, "Theirs");
    });

    it("reads the own ones, alone and in the bulk read the bell uses", async () => {
        expect(await read(me)).toMatchObject({ status: 200, titles: ["Mine"] });
        const { POST } = await import("@/app/api/getBulkData/route");
        const { status, body } = await post("getBulkData", POST, me, { activeTenantId: String(shop.tenantId), requests: [{ category: "notifications", filters: {} }] });
        expect(status).toBe(200);
        expect(JSON.stringify(body)).toContain("Mine");
        expect(JSON.stringify(body)).not.toContain("Theirs");
    });

    it("marks one and several read, which only their own screens hear of", async () => {
        const second = await notify(me, "Second");
        expect((await markRead(me, [mine._id])).status).toBe(200);
        expect((await markRead(me, [mine._id, second._id])).status).toBe(200);
        expect(await stored("notifications", { read: true })).toHaveLength(2);
        const { _id } = await membershipOf(me);
        expect(broadcast).toHaveBeenCalled();
        for (const [event] of broadcast.mock.calls) expect(String(event.targetUserTenantId)).toBe(String(_id));
    });

    it("does not reach another person's with any filter, sort, id or search", async () => {
        const { _id: otherMembership } = await membershipOf(other);
        const theirId = String(theirs._id);
        const attempts: Record<string, string>[] = [
            { data: JSON.stringify({ _id: theirId }) },
            { data: JSON.stringify({ recipientId: String(otherMembership) }) },
            ...[
                { recipientId: String(otherMembership) },
                { recipientId: { $ne: null } },
                { recipientId: [String(otherMembership)] },
                { $or: [{ recipientId: String(otherMembership) }] },
                { _id: theirId },
                { title: "Theirs" },
                { search: "Theirs" },
                { userTenantId: String(otherMembership) },
                { userId: String(other._id) },
                { memberId: String(otherMembership) },
                { senderId: null },
                { _sort: { recipientId: 1 }, _limit: 100 },
            ].map((filters) => ({ filters: JSON.stringify(filters) })),
            { parentCategory: "contacts", parentItemId: String(otherMembership) },
        ];
        for (const attempt of attempts) expect(JSON.stringify((await read(me, attempt)).body), JSON.stringify(attempt)).not.toContain("Theirs");
    });

    it("does not reach another person's through assigned items", async () => {
        const { _id: otherMembership } = await membershipOf(other);
        for (const userTenantId of [otherMembership, (await membershipOf(me))._id]) {
            await shop.add("memberships", { tenantId: shop.tenantId, scope: "notifications", scopeId: theirs._id, userTenantId, status: "active" });
        }
        const { GET } = await import("@/app/api/getAssignedItems/route");
        for (const filters of [{}, { memberId: String(otherMembership) }]) {
            const { body } = await get("getAssignedItems", GET, me, { category: "notifications", activeTenantId: String(shop.tenantId), filters: JSON.stringify(filters) });
            expect(JSON.stringify(body)).not.toContain("Theirs");
        }
    });

    it("cannot change, hand over or delete another person's", async () => {
        const before = await stored("notifications", { _id: theirs._id });
        expect((await markRead(me, [theirs._id])).status).toBe(404);
        expect((await markRead(me, [mine._id, theirs._id])).status).toBe(404);
        const { POST } = await import("@/app/api/delete/route");
        const answer = await post("delete", POST, me, { category: "notifications", id: String(theirs._id), activeTenant: { _id: String(shop.tenantId) } });
        expect(answer.status).toBeGreaterThanOrEqual(400);
        const extract = await import("@/app/api/pdf/extract-and-update/route");
        const extracted = await post("pdf/extract-and-update", extract.POST, me, { category: "notifications", itemId: String(theirs._id), activeTenant: { _id: String(shop.tenantId) } });
        expect(extracted.status).toBe(404);
        expect(await stored("notifications", { _id: theirs._id })).toEqual(before);
        expect(broadcast.mock.calls.filter(([event]) => String(event.itemId) === String(theirs._id))).toEqual([]);
    });

    it("changes nothing of the own ones but whether they are read", async () => {
        const { _id: otherMembership } = await membershipOf(other);
        await markRead(me, [mine._id], { read: true, title: "Forged", message: "Forged", recipientId: String(otherMembership), senderDisplay: { name: "Boss" }, tenantId: String(shop.rivalId) });
        const [after] = await stored("notifications", { _id: mine._id });
        expect(after).toMatchObject({ read: true, title: "Mine", message: "About Mine", recipientId: (await membershipOf(me))._id, tenantId: shop.tenantId });
        expect(after!.senderDisplay).toBeUndefined();
    });

    it("cannot create one, for nobody", async () => {
        const { _id: otherMembership } = await membershipOf(other);
        const forged = { title: "Forged", message: "Forged", recipientId: String(otherMembership), tenantId: String(shop.tenantId) };
        expect((await create(me, shop.tenantId, "notifications", forged)).status).toBeGreaterThanOrEqual(400);
        const { POST } = await import("@/app/api/bulkCreate/route");
        const answer = await post("bulkCreate", POST, me, { category: "notifications", items: [forged], rows: [forged], activeTenant: { _id: String(shop.tenantId) } });
        const refused = answer.status >= 400 || JSON.stringify(answer.body).includes("err");
        expect(refused).toBe(true);
        expect(await stored("notifications")).toHaveLength(2);
    });
});

it("members and viewers cannot delete, not even their own", async () => {
    shop = await openWorkspace("workshop", {});
    const { POST } = await import("@/app/api/delete/route");
    for (const role of ["member", "viewer"]) {
        const person = await shop.addPerson(role, role);
        const own = await notify(person, "Own");
        const answer = await post("delete", POST, person, { category: "notifications", id: String(own._id), activeTenant: { _id: String(shop.tenantId) } });
        expect(answer.status).toBe(403);
    }
    expect(await stored("notifications")).toHaveLength(2);
});

describe("the person and the workspace", () => {
    let member: Person;
    beforeEach(async () => {
        shop = await openWorkspace("workshop", {});
        member = await shop.addPerson("mia", "member");
    });

    it("a person in two workspaces sees each one's in that workspace only", async () => {
        await shop.add("usertenants", { userId: member._id, tenantId: shop.rivalId, role: "viewer", status: "active", display: {} });
        await notify(member, "At Acme");
        const atRival = await notify(member, "At Rival", shop.rivalId);
        expect((await read(member)).titles).toEqual(["At Acme"]);
        expect((await read(member, {}, shop.rivalId)).titles).toEqual(["At Rival"]);
        expect((await read(member, { filters: JSON.stringify({ tenantId: String(shop.rivalId) }) })).titles).toEqual(["At Acme"]);
        // Marked read from the other workspace: not found there
        expect((await markRead(member, [atRival._id])).status).toBe(404);
    });

    it("one for the whole workspace is a separate one for each member, and read by each for themselves", async () => {
        const viewer = await shop.addPerson("vera", "viewer");
        const gone = await shop.addPerson("gus", "member");
        await shop.setStatus(gone, "paused");
        await processNotificationJob(
            {
                itemData: { _id: String(shop.tenantId), tenantId: String(shop.tenantId), title: "Closed on Friday" },
                hookConfig: {
                    recipients: { type: "roles", roles: ["owner", "member", "viewer"] },
                    notification: { title: "Closed on Friday", message: "All day", linkTo: { category: "tenants", itemId: "_id" } },
                },
                userContext: { tenantId: String(shop.tenantId) },
            },
            { models: basicModels, addItemToDb, checkIfItemExistsOnDb } as unknown as NotificationWorkerConfig,
        );
        const rows = await stored("notifications");
        const active = await Promise.all([shop.owner, member, viewer].map((person) => membershipOf(person)));
        expect(rows.map((row) => String(row.recipientId)).sort()).toEqual(active.map((row) => String(row._id)).sort());

        for (const person of [shop.owner, member, viewer]) expect((await read(person)).titles).toEqual(["Closed on Friday"]);
        const { _id: mine } = await membershipOf(member);
        await markRead(member, [rows.find((row) => String(row.recipientId) === String(mine))!._id]);
        expect((await stored("notifications", { read: true })).map((row) => String(row.recipientId))).toEqual([String(mine)]);
    });

    it.each(["paused", "removed"])("a %s member reads and changes nothing any more", async (what) => {
        const own = await notify(member, "Before leaving");
        if (what === "paused") await shop.setStatus(member, "paused");
        else await shop.remove(member);
        const answer = await read(member);
        expect(answer.status).toBeGreaterThanOrEqual(400);
        expect(JSON.stringify(answer.body)).not.toContain("Before leaving");
        expect((await markRead(member, [own._id])).status).toBeGreaterThanOrEqual(400);
        expect(await stored("notifications", { read: true })).toEqual([]);
    });

    it("someone who was removed and invited again starts empty", async () => {
        await notify(member, "Before leaving");
        await shop.remove(member);
        await shop.add("usertenants", { userId: member._id, tenantId: shop.tenantId, role: "member", status: "active", display: {} });
        expect(await read(member)).toMatchObject({ status: 200, titles: [] });
    });

    it("someone of another workspace gets nothing", async () => {
        const stranger = await shop.add("users", { name: "sam", account: "sam@example.com", role: "user" });
        await notify(member, "Private");
        const answer = await read(stranger);
        expect(answer.status).toBeGreaterThanOrEqual(400);
        expect(JSON.stringify(answer.body)).not.toContain("Private");
    });
});
