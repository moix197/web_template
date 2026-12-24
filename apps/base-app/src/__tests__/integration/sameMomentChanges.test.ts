/** Changes of one record that meet: no crash, and nobody is told "saved" for a change that is lost. Real routes and transactions. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { openWorkspace, post, startDatabase, stored } from "./extrasHarness";

vi.hoisted(() => {
    process.env.NEXTAUTH_SECRET = "integration-test-session-secret-0123456789";
});
/** Called before every write of the routes. */
const beforeWrite = vi.hoisted(() => ({ run: async () => {} }));
/** Called after a route read the record, before it opens its transaction. */
const beforeTransaction = vi.hoisted(() => ({ run: async () => {} }));
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined), systemNotInitializedResponse: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));
vi.mock("@moix197/db/server", async (original) => {
    const real = await original<typeof import("@moix197/db/server")>();
    const held = <A extends unknown[], R>(write: (...args: A) => Promise<R>) => async (...args: A) => {
        await beforeWrite.run();
        return write(...args);
    };
    const connectToDatabase = async () => {
        await beforeTransaction.run();
        return real.connectToDatabase();
    };
    return { ...real, connectToDatabase, updateItemFromDb: held(real.updateItemFromDb), addItemsWithTransaction: held(real.addItemsWithTransaction) };
});

type Shop = Awaited<ReturnType<typeof openWorkspace>>;

let db: TestDbHandle;
let shop: Shop;
let id: string;

beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    beforeWrite.run = async () => {};
    beforeTransaction.run = async () => {};
    vi.spyOn(console, "error").mockImplementation(() => {});
    shop = await openWorkspace("workshop", {});
    id = String((await shop.add("contacts", { tenantId: shop.tenantId, displayName: "Ada", email: "ada@example.com", kind: "person", status: "active", roles: ["customer"] }))._id);
});
afterEach(() => {
    vi.restoreAllMocks();
});

/** Lets the first `count` writes go on only when all of them are there; later ones (second tries) pass. */
function meetAtTheWrite(count: number) {
    let arrived = 0;
    let open = () => {};
    const gate = new Promise<void>((resolve) => { open = resolve; });
    beforeWrite.run = async () => {
        arrived += 1;
        if (arrived > count) return;
        if (arrived === count) open();
        await gate;
    };
}

const activeTenant = () => ({ _id: String(shop.tenantId) });
const update = async (data: Record<string, unknown>) =>
    post("update", (await import("@/app/api/update/route")).POST, shop.owner, { category: "contacts", id, data, activeTenant: activeTenant() });
const bulkUpdate = async (data: Record<string, unknown>) =>
    post("bulkUpdate", (await import("@/app/api/bulkUpdate/route")).POST, shop.owner, { category: "contacts", ids: [id], data, activeTenant: activeTenant() });
const remove = async (category = "contacts", itemId = id, person = shop.owner) =>
    post("delete", (await import("@/app/api/delete/route")).POST, person, { category, id: itemId, activeTenant: activeTenant() });
const contact = async () => (await stored("contacts", { displayName: { $exists: true } }))[0];

describe("two changes of one record at the same moment", () => {
    it.each([["update", update], ["bulkUpdate", bulkUpdate]])("of different fields are both kept (update and %s)", async (_name, second) => {
        meetAtTheWrite(2);
        const answers = await Promise.all([update({ displayName: "Ada Lovelace" }), second({ email: "ada@lovelace.example" })]);
        expect(answers.map(({ status }) => status)).toEqual([200, 200]);
        expect(await contact()).toMatchObject({ displayName: "Ada Lovelace", email: "ada@lovelace.example" });
    });

    it("of the same field: one is saved, the other is told so and stays unsaved", async () => {
        meetAtTheWrite(2);
        const answers = await Promise.all([update({ displayName: "One" }), update({ displayName: "Two" })]);
        expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
        const saved = answers[0]!.status === 200 ? "One" : "Two";
        expect(await contact()).toMatchObject({ displayName: saved });
        const told = answers.find(({ status }) => status === 409)!;
        expect(told.body).toEqual({ err: true, message: "Somebody else changed this at the same moment. Reload to see it, then make your change again." });
    });

    it("to the same value are both fine, such as a double click", async () => {
        meetAtTheWrite(2);
        const answers = await Promise.all([update({ displayName: "Ada L." }), update({ displayName: "Ada L." })]);
        expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    });

    it("one after the other are both saved, the last one stays", async () => {
        expect((await update({ displayName: "One" })).status).toBe(200);
        expect((await update({ displayName: "Two" })).status).toBe(200);
        expect(await contact()).toMatchObject({ displayName: "Two" });
    });

    it.each([["before its transaction", beforeTransaction], ["in its transaction", beforeWrite]])("a change saved while another request is %s is not overwritten unseen", async (_when, moment) => {
        let isFirst = true;
        // The other request runs from beginning to end here.
        moment.run = async () => {
            if (!isFirst) return;
            isFirst = false;
            expect((await update({ displayName: "Quick" })).status).toBe(200);
        };
        expect((await update({ displayName: "Slow" })).status).toBe(409);
        expect(await contact()).toMatchObject({ displayName: "Quick" });
    });

    it("many at once of different fields: none is lost and none crashes", async () => {
        const fields = { displayName: "Ada Lovelace", email: "ada@lovelace.example", kind: "organization", defaultCurrency: "ARS", roles: ["vendor"] };
        const answers = await Promise.all(Object.entries(fields).map(([name, value]) => update({ [name]: value })));
        expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
        expect(await contact()).toMatchObject(fields);
    });
});

describe("a change and a deletion at the same moment", () => {
    it("the record is gone, and nobody gets a crash", async () => {
        meetAtTheWrite(2);
        const [changed, deleted] = await Promise.all([update({ displayName: "Late" }), remove()]);
        expect([200, 404]).toContain(changed.status);
        expect(deleted.status).toBe(200);
        expect(await contact()).toBeUndefined();
    });

    it("two deletions: one deletes, the other finds nothing", async () => {
        meetAtTheWrite(2);
        const answers = await Promise.all([remove(), remove()]);
        expect(answers.map(({ status }) => status).sort()).toEqual([200, 404]);
    });

    it("a deletion after another one that ended meanwhile finds nothing, and its hooks do not run again", async () => {
        let isFirst = true;
        beforeTransaction.run = async () => {
            if (!isFirst) return;
            isFirst = false;
            expect((await remove()).status).toBe(200);
        };
        expect((await remove()).status).toBe(404);
    });

    it("a clash that only the commit reports is tried again too", async () => {
        const { MongoServerError, ClientSession } = await import("mongodb");
        const commit = ClientSession.prototype.commitTransaction;
        let clashes = 1;
        vi.spyOn(ClientSession.prototype, "commitTransaction").mockImplementation(async function (this: InstanceType<typeof ClientSession>) {
            if (clashes-- <= 0) return commit.call(this);
            // As the driver leaves it: the server gave up the transaction, and nothing can be aborted any more.
            await this.abortTransaction();
            throw new MongoServerError({ message: "WriteConflict", code: 112, errorLabels: ["TransientTransactionError"] });
        });
        expect((await update({ displayName: "Ada L." })).status).toBe(200);
        clashes = 1;
        expect((await remove()).status).toBe(200);
        expect(await contact()).toBeUndefined();
    });

    it("two owners who remove each other: one owner stays", async () => {
        const second = await shop.addPerson("olga", "owner");
        const membershipOf = async (person: Shop["owner"]) => String((await stored("usertenants", { userId: person._id }))[0]!._id);
        const [mine, hers] = [await membershipOf(shop.owner), await membershipOf(second)];
        meetAtTheWrite(2);
        const answers = await Promise.all([remove("userTenants", hers, shop.owner), remove("userTenants", mine, second)]);
        expect(await stored("usertenants", { role: "owner" })).toHaveLength(1);
        expect(answers.map(({ status }) => status).sort()).toEqual([200, 403]);
    });
});
