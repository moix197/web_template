/** A workspace whose owner sells plans, expenses and add-ons through the real create route, on the in-memory database. */
import mongoose from "mongoose";
import { clearCollections, setupTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { encodeSessionToken } from "@moix197/auth/src/server/token";

export const TEST_SECRET = "integration-test-session-secret-0123456789";
/** The create route writes in transactions, which cannot wait for a collection that is still being created. */
export async function startDatabase(): Promise<TestDbHandle> {
    const db = await setupTestDb({ transactions: true });
    await import("@/data/models/models");
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    return db;
}

type Id = mongoose.Types.ObjectId;
type Row = Record<string, unknown> & { _id: Id };

const id = () => new mongoose.Types.ObjectId();
const rows = (collection: string) => mongoose.connection.collection(collection);

async function add(collection: string, fields: Record<string, unknown>): Promise<Row> {
    const row = { _id: id(), seqId: 1, ...fields };
    await rows(collection).insertOne(row);
    return row;
}

export const stored = (collection: string, filter: Record<string, unknown> = {}) => rows(collection).find(filter).sort({ seqId: 1 }).toArray();

export async function openWorkspace(industry: string, plan: Record<string, unknown>) {
    await clearCollections();
    const owner = await add("users", { name: "alice", account: "alice@example.com", role: "user" });
    const tenants = [];
    for (const slug of ["acme", "rival"]) {
        tenants.push(await add("tenants", { slug, name: slug, industry, status: "active", isSystem: false, plan: "starter" }));
    }
    const [acme, rival] = tenants as [Row, Row];
    const tenantId = acme._id;
    const join = (person: Row, role: string) =>
        add("usertenants", { userId: person._id, tenantId, role, status: "active", display: { name: person.name, email: person.account } });
    await join(owner, "owner");
    const catalog = {
        plan: await add("plans", { tenantId, code: "gold", name: "Gold", price: 100, tax: 10, discount: 20, totalPrice: 88, currency: "USD", interval: "once", status: "active", ownerType: "tenant", ...plan }),
        expense: await add("expenses", { tenantId, title: "Van", amount: 40, currency: "USD", cadence: "one_time", status: "posted" }),
        addon: await add("addons", { tenantId, name: "Extra hour", basePrice: 30, tax: 0, discount: 0, totalPrice: 30, currency: "USD", unit: "hour", status: "active" }),
    };
    const addPerson = async (name: string, role: string) => {
        const person = await add("users", { name, account: `${name}@example.com`, role: "user" });
        await join(person, role);
        return person;
    };
    const setStatus = (person: Row, status: string) => rows("usertenants").updateOne({ userId: person._id, tenantId }, { $set: { status } });
    const remove = (person: Row) => rows("usertenants").deleteOne({ userId: person._id, tenantId });
    return { owner, tenantId, rivalId: rival._id, catalog, addPerson, setStatus, remove, add };
}

/** The cookie header of this person's session. */
async function sessionCookie(person: Row): Promise<string> {
    const { name, value } = await encodeSessionToken({
        token: { id: String(person._id), sub: String(person._id), name: String(person.name), email: String(person.account), role: String(person.role) },
        secureCookie: false,
        maxAgeSeconds: 3600,
        secret: TEST_SECRET,
    });
    return `${name}=${value}`;
}

async function readAnswer(response: Response) {
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

/** What a GET route answers to this person. */
export async function get(path: string, route: (request: Request) => Promise<Response>, person: Row, query: Record<string, string>) {
    const url = `http://localhost/api/${path}?${new URLSearchParams(query)}`;
    return readAnswer(await route(new Request(url, { headers: { cookie: await sessionCookie(person) } })));
}

/** What a route answers to this person. */
export async function post(path: string, route: (request: Request) => Promise<Response>, person: Row, body: Record<string, unknown>) {
    const response = await route(new Request(`http://localhost/api/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: await sessionCookie(person) },
        body: JSON.stringify(body),
    }));
    return readAnswer(response);
}

/** What `/api/create` answers to this person. */
export async function create(person: Row, tenantId: Id, category: string, data: Record<string, unknown>) {
    const { POST } = await import("@/app/api/create/route");
    return post("create", POST, person, { category, data, activeTenant: { _id: String(tenantId) } });
}
