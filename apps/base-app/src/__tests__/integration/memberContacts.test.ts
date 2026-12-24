/** What a standard member can and cannot do with contacts, through the real routes and a real database. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { create, get, openWorkspace, post, startDatabase, stored } from "./extrasHarness";

vi.hoisted(() => {
    process.env.NEXTAUTH_SECRET = "integration-test-session-secret-0123456789";
});
vi.mock("@/lib/systemBootstrap", () => ({ ensureSystemBootstrap: vi.fn(async () => undefined), systemNotInitializedResponse: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));

type Shop = Awaited<ReturnType<typeof openWorkspace>>;
type Person = Shop["owner"];
let db: TestDbHandle;
let shop: Shop;
let member: Person;
let bob: Person;
let rivalContact: Person;

/** What a contact stores that no list or form shows. */
const PRIVATE = {
    givenName: "Robert",
    familyName: "Stone",
    companyName: "Stone Ltd",
    addresses: [{ line1: "1 Hidden Street" }],
    taxId: "20-12345678-9",
    customerProfile: { blocked: true, billingTerms: "NET_60" },
    vendorProfile: { payoutMethod: { bankName: "Hidden Bank", iban: "XX00HIDDEN" } },
    tags: ["hidden-tag"],
    notes: "hidden note",
};
const SHOWN = ["_id", "defaultCurrency", "displayName", "email", "kind", "phones", "roles", "status"];

beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    shop = await openWorkspace("workshop", {});
    member = await shop.addPerson("mia", "member");
    const shown = { kind: "person", roles: ["customer"], phones: [{ number: "555" }], defaultCurrency: "USD", status: "active" };
    bob = await shop.add("contacts", { ...shown, ...PRIVATE, tenantId: shop.tenantId, displayName: "Bob", email: "bob@example.com" });
    rivalContact = await shop.add("contacts", { ...shown, tenantId: shop.rivalId, displayName: "Rival", email: "rival@example.com" });
});

type Rows = Record<string, unknown>[];

async function readContacts(person: Person, query: Record<string, string> = {}) {
    const { GET } = await import("@/app/api/getData/route");
    const { status, body } = await get("getData", GET, person, { category: "contacts", activeTenantId: String(shop.tenantId), ...query });
    return { status, body, rows: (body.result as { value?: Rows } | undefined)?.value ?? [] };
}

describe("a member reads contacts", () => {
    it("of the own workspace only, also those someone else added, without the private fields", async () => {
        const { status, rows, body } = await readContacts(member);
        expect(status).toBe(200);
        expect(rows.map((row) => row.displayName)).toEqual(["Bob"]);
        expect(Object.keys(rows[0]!).sort()).toEqual(SHOWN);
        expect(JSON.stringify(body)).not.toMatch(/hidden|20-12345678-9|NET_60|Stone/i);
    });

    it("in the bulk read the dashboard uses, with the same limits", async () => {
        const { POST } = await import("@/app/api/getBulkData/route");
        const { body } = await post("getBulkData", POST, member, { activeTenantId: String(shop.tenantId), requests: [{ category: "contacts" }] });
        const { contacts } = (body.result as { results: Record<string, { value: Rows }> }).results;
        expect(contacts!.value.map((row) => Object.keys(row).sort())).toEqual([SHOWN]);
    });

    it("not another workspace's, whatever the request names", async () => {
        const byId = { data: JSON.stringify({ _id: String(rivalContact._id) }) };
        expect((await readContacts(member, byId)).rows).toEqual([]);
        expect((await readContacts(member, { filters: JSON.stringify({ tenantId: String(shop.rivalId) }) })).rows.map((row) => row.displayName)).toEqual(["Bob"]);
        const elsewhere = await readContacts(member, { activeTenantId: String(shop.rivalId) });
        expect(elsewhere.status).toBeGreaterThanOrEqual(400);
        expect(JSON.stringify(elsewhere.body)).not.toContain("Rival");
    });

    it.each([
        ["taxId", PRIVATE.taxId, "0"],
        ["notes", PRIVATE.notes, "0"],
        ["tags", "hidden-tag", "0"],
        ["customerProfile.blocked", true, false],
        ["vendorProfile.payoutMethod.bankName", "Hidden Bank", "0"],
    ])("and cannot guess %s with a filter: right and wrong guesses answer the same", async (field, right, wrong) => {
        const guess = async (value: unknown) => (await readContacts(member, { filters: JSON.stringify({ [field]: value }) })).rows;
        expect(await guess(right)).toHaveLength(1);
        expect(await guess(wrong)).toEqual(await guess(right));
    });
});

describe("a member changes no contact", () => {
    const unchanged = async () => {
        const contacts = await stored("contacts", { tenantId: shop.tenantId });
        expect(contacts).toMatchObject([{ _id: bob._id, displayName: "Bob" }]);
        expect(contacts).toHaveLength(1);
    };
    const contact = { displayName: "Eve", email: "eve@example.com", kind: "person", defaultCurrency: "USD", roles: ["customer"] };
    const activeTenant = () => ({ _id: String(shop.tenantId) });

    it("by creating", async () => {
        expect((await create(member, shop.tenantId, "contacts", contact)).status).toBe(403);
        await unchanged();
    });

    it("by creating several", async () => {
        const { POST } = await import("@/app/api/bulkCreate/route");
        const answer = await post("bulkCreate", POST, member, { category: "contacts", rows: [contact], activeTenant: activeTenant() });
        expect(answer.status).toBe(403);
        await unchanged();
    });

    it("by editing", async () => {
        const { POST } = await import("@/app/api/update/route");
        const answer = await post("update", POST, member, { category: "contacts", id: String(bob._id), data: { displayName: "Changed" }, activeTenant: activeTenant() });
        expect(answer.status).toBe(403);
        await unchanged();
    });

    it("by editing several", async () => {
        const { POST } = await import("@/app/api/bulkUpdate/route");
        const answer = await post("bulkUpdate", POST, member, { category: "contacts", ids: [String(bob._id)], data: { displayName: "Changed" }, activeTenant: activeTenant() });
        expect(answer.status).toBe(403);
        await unchanged();
    });

    it("by deleting", async () => {
        const { POST } = await import("@/app/api/delete/route");
        const answer = await post("delete", POST, member, { category: "contacts", id: String(bob._id), activeTenant: activeTenant() });
        expect(answer.status).toBe(403);
        await unchanged();
    });
});

describe("a member picks a customer", () => {
    const repair = (customer: unknown) => ({ title: "Blue van", customer: String(customer), status: "active" });

    it("and the customer's name is kept with the record", async () => {
        expect((await create(member, shop.tenantId, "repairs", repair(bob._id))).status).toBe(200);
        expect(await stored("repairs")).toMatchObject([{ customer: bob._id, customerDisplay: { name: "Bob" } }]);
    });

    it("but learns nothing about another workspace's contact", async () => {
        const answer = await create(member, shop.tenantId, "repairs", repair(rivalContact._id));
        expect(JSON.stringify(answer.body)).not.toContain("Rival");
        expect(JSON.stringify(await stored("repairs"))).not.toContain("Rival");
    });
});

it("a viewer still reads no contacts", async () => {
    const viewer = await shop.addPerson("vera", "viewer");
    expect(await readContacts(viewer)).toMatchObject({ status: 403, rows: [] });
});
