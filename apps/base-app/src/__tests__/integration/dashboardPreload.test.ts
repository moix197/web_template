/**
 * What the server puts in a dashboard page, against a real MongoDB and the
 * real API routes (session check, membership guard, field filtering): it must
 * never be more than the same user gets from the API, whatever the URL,
 * the forwarded path header or a concurrent request says.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { encodeSessionToken } from "@moix197/auth/src/server/token";
import { REQUEST_PATH_HEADER } from "@moix197/auth/src/requestPath";

const SECRET = vi.hoisted(() => {
    const value = "integration-test-session-secret-0123456789";
    process.env.NEXTAUTH_SECRET = value;
    return value;
});
// The session of the request being handled, as Auth.js would read it from that request.
const requestSession = vi.hoisted(() => ({ scope: null as AsyncLocalStorage<unknown> | null, read: vi.fn() }));
const slowCategory = vi.hoisted(() => ({ name: "", ms: 0 }));

vi.mock("@/lib/systemBootstrap", () => ({
    ensureSystemBootstrap: vi.fn(async () => undefined),
    systemNotInitializedResponse: vi.fn(),
}));
// Auth.js reads the cookie through Next's request scope, which a test has not got.
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));
vi.mock("@/lib/appAuth", () => ({ auth: () => requestSession.read(), handlers: {} }));
vi.mock("@/app/api/getData/route", async (importOriginal) => {
    const { GET } = await importOriginal<typeof import("@/app/api/getData/route")>();
    return {
        GET: async (req: Request) => {
            const category = new URL(req.url).searchParams.get("category");
            if (category === slowCategory.name) await new Promise((resolve) => setTimeout(resolve, slowCategory.ms));
            return GET(req);
        },
    };
});

import { GET as getData } from "@/app/api/getData/route";
import { preloadDashboard, singleWorkspacePath } from "@/lib/dashboardPreload";
import type { DashboardPageSeed } from "@/lib/dashboardSeed";

requestSession.scope = new AsyncLocalStorage<unknown>();

const id = () => new mongoose.Types.ObjectId();

type Person = { _id: mongoose.Types.ObjectId; name: string; account: string; role: string };
type Workspace = { _id: mongoose.Types.ObjectId; slug: string; [key: string]: unknown };

const makePerson = (name: string, overrides: Partial<Person> = {}): Person => ({
    _id: id(),
    name,
    account: `${name}@example.com`,
    role: "user",
    ...overrides,
});
const makeWorkspace = (slug: string): Workspace => ({
    _id: id(),
    slug,
    name: slug,
    industry: "workshop",
    status: "active",
    isSystem: false,
    plan: "starter",
});

let db: TestDbHandle;
let alice: Person, bob: Person, carla: Person;
let acme: Workspace, rival: Workspace;

const collection = (name: string) => mongoose.connection.collection(name);

async function join(person: Person, workspace: Workspace, role = "owner", status = "active") {
    const member = {
        _id: id(),
        userId: person._id,
        tenantId: workspace._id,
        role,
        status,
        display: { name: person.name, email: person.account },
    };
    await collection("usertenants").insertOne(member);
    return member;
}

async function cookieFor(person: Person): Promise<string> {
    const { name, value } = await encodeSessionToken({
        token: { id: String(person._id), sub: String(person._id), name: person.name, email: person.account, role: person.role },
        secureCookie: false,
        maxAgeSeconds: 3600,
        secret: SECRET,
    });
    return `${name}=${value}`;
}

const sessionOf = (person: Person) => ({
    user: { id: String(person._id), name: person.name, email: person.account, role: person.role },
    expires: "2999-01-01T00:00:00.000Z",
});

async function open(person: Person, path: string, headers: Record<string, string> = {}) {
    const requestHeaders = new Headers({
        cookie: await cookieFor(person),
        "sec-fetch-dest": "document",
        [REQUEST_PATH_HEADER]: path,
        ...headers,
    });
    return requestSession.scope?.run(sessionOf(person), () => preloadDashboard(requestHeaders)) ?? null;
}

const categoriesOf = (seed: DashboardPageSeed | null) => seed?.workspace?.lists.map(({ category }) => category) ?? [];
const rowsOf = (seed: DashboardPageSeed | null, category: string) =>
    seed?.workspace?.lists.find((list) => list.category === category)?.rows;

beforeAll(async () => {
    db = await setupTestDb();
});
afterAll(async () => {
    await teardownTestDb(db);
});

beforeEach(async () => {
    await clearCollections();
    requestSession.read.mockReset().mockImplementation(async () => requestSession.scope?.getStore() ?? null);
    Object.assign(slowCategory, { name: "", ms: 0 });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    [alice, bob, carla] = [makePerson("alice"), makePerson("bob"), makePerson("carla")];
    [acme, rival] = [makeWorkspace("acme"), makeWorkspace("rival")];
    await collection("users").insertMany([alice, bob, carla]);
    await collection("tenants").insertMany([acme, rival]);
    await join(alice, acme);
    await join(bob, rival);
    await collection("repairs").insertMany([
        { tenantId: acme._id, title: "Acme repair", seqId: 1, notes: "acme-private-note", dueAt: new Date("2999-01-01") },
        { tenantId: rival._id, title: "Rival repair", seqId: 1, notes: "rival-private-note", dueAt: new Date("2999-01-01") },
    ]);
    await collection("merchantaccounts").insertOne({
        tenantId: acme._id,
        provider: "mercadopago",
        name: "Acme payments",
        credentials: { mp_access_token: "SECRET-access-token", mp_webhook_secret: "SECRET-webhook" },
    });
});

describe("a member opening their own workspace", () => {
    it("gets the home page's data, all of it their own workspace's", async () => {
        const seed = await open(alice, "/dashboard/acme");

        expect(seed?.workspace).toMatchObject({ slug: "acme", tenantId: String(acme._id), rendersPage: true });
        expect(categoriesOf(seed)).toEqual(expect.arrayContaining(["userTenants", "repairs"]));
        expect(JSON.stringify(seed)).toContain("Acme repair");
        expect(JSON.stringify(seed)).not.toMatch(/rival/i);
    });

    it("gets exactly the rows the API answers with", async () => {
        const seed = await open(alice, "/dashboard/acme/repairs");
        const list = seed?.workspace?.lists.find(({ category }) => category === "repairs");
        const query = new URLSearchParams({
            category: "repairs",
            activeTenantId: String(acme._id),
            filters: JSON.stringify(list?.filters ?? {}),
        });
        const response = await getData(
            new Request(`http://localhost/api/getData?${query}`, { headers: { cookie: await cookieFor(alice) } }),
        );
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(list?.rows).toHaveLength(1);
        expect(list?.rows).toEqual(body.result.value);
    });

    it("gets no credentials and nothing from the session token", async () => {
        for (const path of ["/dashboard/acme", "/dashboard/acme/merchantAccounts"]) {
            const seed = await open(alice, path);
            const html = JSON.stringify(seed);
            if (path.endsWith("merchantAccounts")) expect(rowsOf(seed, "merchantAccounts")).toHaveLength(1);
            expect(html).toContain("acme");
            expect(html).not.toContain("SECRET-");
            expect(html).not.toContain((await cookieFor(alice)).slice(0, 40));
            expect(html).not.toContain("authjs.session-token");
        }
    });
});

describe("a role with limited access", () => {
    it("gets only the fields its role may read", async () => {
        await join(carla, acme, "technician");
        await collection("appointments").insertOne({
            tenantId: acme._id,
            title: "Check the brakes",
            status: "todo",
            visibility: "public",
            repairTitle: "Brakes",
            internalCost: "hidden-cost",
        });
        const owner = await open(alice, "/dashboard/acme/appointments");
        const limited = await open(carla, "/dashboard/acme/appointments");

        expect(JSON.stringify(rowsOf(owner, "appointments"))).toContain("repairTitle");
        expect(JSON.stringify(rowsOf(owner, "appointments"))).toContain("visibility");
        expect(limited?.workspace?.slug).toBe("acme");
        expect(rowsOf(limited, "appointments")).toBeDefined();
        const text = JSON.stringify(rowsOf(limited, "appointments"));
        expect(text).not.toContain("visibility");
        expect(text).not.toContain("repairTitle");
    });

    it("gets no list for a category it may not open", async () => {
        await join(carla, acme, "technician");
        const seed = await open(carla, "/dashboard/acme/merchantAccounts");

        expect(categoriesOf(seed)).not.toContain("merchantAccounts");
    });
});

describe("a role that may read only its own membership", () => {
    /** The rows GET /api/getData answers with for the members list, and the status. */
    async function readMembers(person: Person, params: Record<string, string> = {}) {
        const query = new URLSearchParams({ category: "userTenants", activeTenantId: String(kiosk._id), ...params });
        const response = await getData(
            new Request(`http://localhost/api/getData?${query}`, { headers: { cookie: await cookieFor(person) } }),
        );
        return { status: response.status, rows: (await response.json()).result?.value };
    }
    let kiosk: Workspace;

    beforeEach(async () => {
        kiosk = { ...makeWorkspace("corner"), industry: "kiosk" };
        await collection("tenants").insertOne(kiosk);
        await join(alice, kiosk, "owner");
    });

    it("opens the dashboard with its own row", async () => {
        const own = await join(carla, kiosk, "viewer");
        const seed = await open(carla, "/dashboard/corner");

        expect(seed?.workspace?.slug).toBe("corner");
        expect(rowsOf(seed, "userTenants")).toEqual([expect.objectContaining({ _id: String(own._id), role: "viewer" })]);
        expect(JSON.stringify(seed)).not.toContain("alice");
    });

    it("never reads another member, whatever it asks for", async () => {
        const own = await join(carla, kiosk, "viewer");
        const others = await collection("usertenants").findOne({ userId: alice._id, tenantId: kiosk._id });
        const otherId = String(others?._id);
        const asked: Record<string, string>[] = [
            {},
            { filters: JSON.stringify({ userId: String(alice._id) }) },
            { filters: JSON.stringify({ _id: otherId }) },
            { data: JSON.stringify({ _id: otherId }) },
            { filters: JSON.stringify({ $or: [{ role: "owner" }] }) },
            { filters: JSON.stringify({ _search: "alice" }) },
        ];
        for (const params of asked) {
            const { status, rows } = await readMembers(carla, params);
            expect(status).toBe(200);
            for (const row of rows) expect(row._id).toBe(String(own._id));
        }
    });

    it("a role without the right is still refused, one that manages members still sees all", async () => {
        await join(carla, kiosk, "cashierWithoutMembers");
        expect((await readMembers(carla)).status).toBe(403);
        expect((await readMembers(alice)).rows).toHaveLength(2);
    });

    it("someone who is not a member is refused", async () => {
        expect((await readMembers(bob)).status).toBeGreaterThanOrEqual(400);
    });
});

describe("a tampered workspace", () => {
    it.each([
        ["another workspace's slug", () => "/dashboard/rival"],
        ["another workspace's list page", () => "/dashboard/rival/repairs"],
        ["another workspace's id", () => `/dashboard/${rival._id}`],
        ["a slug that does not exist", () => "/dashboard/ghost"],
        ["a query operator", () => "/dashboard/%7B%22%24ne%22%3Anull%7D"],
        ["an encoded path back into another workspace", () => "/dashboard/acme%2F..%2Frival"],
    ])("%s gives no workspace data", async (_name, path) => {
        const seed = await open(alice, path());

        expect(seed?.workspace).toBeUndefined();
        expect(seed?.tenants?.map(({ slug }) => slug)).toEqual(["acme"]);
        expect(JSON.stringify(seed)).not.toMatch(/rival/i);
    });

    it("an activeTenantId in the URL does not change the workspace that is read", async () => {
        const seed = await open(alice, `/dashboard/acme?activeTenantId=${rival._id}&tenantSlug=rival`);

        expect(seed?.workspace?.tenantId).toBe(String(acme._id));
        expect(JSON.stringify(seed)).not.toMatch(/rival/i);
    });

    it("a membership that is no longer active gives nothing", async () => {
        await join(carla, acme, "owner", "banned");
        const seed = await open(carla, "/dashboard/acme");

        expect(seed?.workspace).toBeUndefined();
        expect(JSON.stringify(seed)).not.toContain("Acme repair");
    });
});

describe("different users at the same time", () => {
    it("each gets only their own data, and nothing is kept for the next request", async () => {
        const pages = await Promise.all(
            Array.from({ length: 10 }, (_, i) => (i % 2 ? open(bob, "/dashboard/rival") : open(alice, "/dashboard/acme"))),
        );
        pages.forEach((seed, i) => {
            const [own, other] = i % 2 ? [/rival repair/i, /acme/i] : [/acme repair/i, /rival/i];
            expect(seed?.userId).toBe(String((i % 2 ? bob : alice)._id));
            expect(JSON.stringify(seed)).toMatch(own);
            expect(JSON.stringify(seed)).not.toMatch(other);
        });

        await collection("repairs").updateOne({ tenantId: acme._id }, { $set: { title: "Renamed repair" } });
        const later = JSON.stringify(await open(alice, "/dashboard/acme"));
        expect(later).toContain("Renamed repair");
        expect(later).not.toContain("Acme repair");
        expect(new Set(pages.map((seed) => seed?.id)).size).toBe(10);
    });
});

describe("no usable session", () => {
    it("gives nothing without a session", async () => {
        const seed = await preloadDashboard(
            new Headers({ "sec-fetch-dest": "document", [REQUEST_PATH_HEADER]: "/dashboard/acme" }),
        );
        expect(seed).toBeNull();
    });

    it("gives no workspace data to a user banned after signing in", async () => {
        await collection("users").updateOne({ _id: alice._id }, { $set: { role: "banned" } });
        const seed = await open(alice, "/dashboard/acme");
        expect(seed?.tenants).toBeUndefined();
        expect(seed?.workspace).toBeUndefined();
    });

    it("trusts the cookie, not the session object, for data", async () => {
        requestSession.read.mockResolvedValueOnce(sessionOf(bob));
        const seed = await preloadDashboard(
            new Headers({
                cookie: await cookieFor(alice),
                "sec-fetch-dest": "document",
                [REQUEST_PATH_HEADER]: "/dashboard/rival",
            }),
        );
        expect(seed?.workspace).toBeUndefined();
    });
});

describe("requests that are not a page being opened", () => {
    it.each([["empty"], ["image"], [""]])("sec-fetch-dest %j reads nothing", async (destination) => {
        const seed = await preloadDashboard(
            new Headers({
                cookie: await cookieFor(alice),
                "sec-fetch-dest": destination,
                [REQUEST_PATH_HEADER]: "/dashboard/acme",
            }),
        );
        expect(seed).toBeNull();
        expect(requestSession.read).not.toHaveBeenCalled();
    });
});

describe("a slow or failing piece", () => {
    it("is left to the browser while the rest is there", async () => {
        Object.assign(slowCategory, { name: "repairs", ms: 1500 });
        const start = Date.now();
        const seed = await open(alice, "/dashboard/acme");

        expect(Date.now() - start).toBeLessThan(1400);
        expect(seed?.workspace?.slug).toBe("acme");
        expect(categoriesOf(seed)).toContain("userTenants");
        expect(categoriesOf(seed)).not.toContain("repairs");
    });

    it("does not fail the page when the session can't be read", async () => {
        requestSession.read.mockRejectedValueOnce(new Error("db down"));
        const seed = await preloadDashboard(
            new Headers({ "sec-fetch-dest": "document", [REQUEST_PATH_HEADER]: "/dashboard/acme" }),
        );
        expect(seed).toBeNull();
    });
});

describe("singleWorkspacePath", () => {
    it("opens the only workspace, and only from /dashboard itself", async () => {
        const seed = await open(alice, "/dashboard");
        expect(singleWorkspacePath("/dashboard", seed)).toBe("/dashboard/acme");
        expect(singleWorkspacePath("/dashboard/acme", seed)).toBeNull();
        expect(singleWorkspacePath("/dashboard", null)).toBeNull();
    });

    it("leaves the choice to the browser with several workspaces", async () => {
        await join(alice, rival);
        const seed = await open(alice, "/dashboard");
        expect(seed?.tenants).toHaveLength(2);
        expect(singleWorkspacePath("/dashboard", seed)).toBeNull();
    });
});
