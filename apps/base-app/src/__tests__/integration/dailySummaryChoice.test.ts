/**
 * Turning the daily summary email off and on, against a real MongoDB and the
 * real API routes: the switch in the settings, and the link that works signed out.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import type { MembershipStatus } from "@moix197/helpers";
import { encodeSessionToken } from "@moix197/auth/src/server/token";

const SECRET = vi.hoisted(() => {
    const value = "integration-test-session-secret-0123456789";
    process.env.NEXTAUTH_SECRET = value;
    // The shared rate-limit counters are kept in the system tenant
    process.env.SYSTEM_TENANT_ID = "64b000000000000000000001";
    return value;
});
vi.mock("@/lib/systemBootstrap", () => ({
    ensureSystemBootstrap: vi.fn(async () => undefined),
    systemNotInitializedResponse: vi.fn(),
}));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: vi.fn() }) }));

import { GET as readChoice, POST as saveChoice } from "@/app/api/account/daily-summary/route";
import { GET as openLink, POST as unsubscribe } from "@/app/api/unsubscribe/daily-summary/route";
import UnsubscribePage from "@/app/unsubscribe/daily-summary/page";
import Tenant from "@/data/models/Tenants.model";
import User from "@/data/models/Users.model";
import UserTenant from "@/data/models/UserTenants";
import { createUnsubscribeToken } from "@/lib/dailySummaryUnsubscribe";
import { findSettingsPath } from "@/lib/settingsPath";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const SITE = "https://app.example.com";
const SETTINGS_API = `${SITE}/api/account/daily-summary`;
const LINK = `${SITE}/api/unsubscribe/daily-summary`;
const DAY = 24 * 60 * 60_000;

let db: TestDbHandle;
let nextId = 1;
let logged: ReturnType<typeof vi.spyOn>[];

type Person = Awaited<ReturnType<typeof makePerson>>;
async function makePerson(overrides: Record<string, unknown> = {}) {
    const n = nextId++;
    return User.create({ name: `Person ${n}`, account: `person${n}@example.com`, role: "user", ...overrides });
}

const stored = async (person: Person) => (await User.findById(person._id).lean<{ dailySummaryEmail?: boolean }>())?.dailySummaryEmail;

async function asPerson(person: Person, body?: unknown): Promise<Request> {
    const { name, value } = await encodeSessionToken({
        token: { id: String(person._id), sub: String(person._id), name: person.name, email: person.account, role: person.role },
        secureCookie: true,
        maxAgeSeconds: 3600,
        secret: SECRET,
    });
    const headers = { cookie: `${name}=${value}`, "content-type": "application/json" };
    return new Request(SETTINGS_API, body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) });
}

const linkRequest = (token: string, init?: RequestInit) => new Request(`${LINK}?token=${token}`, init);
/** What a mail program sends (RFC 8058). */
const ONE_CLICK: RequestInit = {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "List-Unsubscribe=One-Click",
};
const tokenFor = (person: Person, now?: Date) => createUnsubscribeToken(String(person._id), now);

beforeAll(async () => {
    db = await setupTestDb();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    await clearCollections();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", SITE);
    vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", undefined);
    logged = (["log", "info", "warn", "error"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("the switch in the settings", () => {
    it("is on until turned off, and shows what is stored", async () => {
        const ana = await makePerson();
        expect(await (await readChoice(await asPerson(ana))).json()).toMatchObject({ err: false, enabled: true });
        expect(await (await saveChoice(await asPerson(ana, { enabled: false }))).json()).toMatchObject({ err: false, enabled: false });
        expect(await stored(ana)).toBe(false);
        expect(await (await readChoice(await asPerson(ana))).json()).toMatchObject({ enabled: false });
        await saveChoice(await asPerson(ana, { enabled: true }));
        expect(await stored(ana)).toBe(true);
    });

    it("changes only the person signed in, and nothing else about them", async () => {
        const [ana, bea] = [await makePerson(), await makePerson()];
        await saveChoice(await asPerson(ana, { enabled: false, userId: String(bea._id), id: String(bea._id), role: "owner" }));
        expect(await stored(bea)).toBeUndefined();
        expect(await User.findById(ana._id).lean()).toMatchObject({ dailySummaryEmail: false, role: "user", name: ana.name, account: ana.account });
    });

    it.each([{}, { enabled: "false" }, { enabled: null }, null])("refuses %j and stores nothing", async (body) => {
        const ana = await makePerson();
        expect((await saveChoice(await asPerson(ana, body))).status).toBe(400);
        expect(await stored(ana)).toBeUndefined();
    });

    it("needs a sign-in", async () => {
        for (const response of [
            await readChoice(new Request(SETTINGS_API)),
            await saveChoice(new Request(SETTINGS_API, { method: "POST", headers: { "content-type": "application/json" }, body: `{"enabled":false}` })),
        ]) {
            expect(response.status).toBeGreaterThanOrEqual(400);
            expect(await response.json()).toMatchObject({ err: true });
        }
    });

    it("says when this deployment does not send the summary", async () => {
        const ana = await makePerson();
        vi.stubEnv("ENABLE_NOTIFICATION_DIGEST", "false");
        expect(await (await readChoice(await asPerson(ana))).json()).toMatchObject({ enabled: true, isSending: false });
    });
});

describe("the unsubscribe link", () => {
    it("one click in a mail program turns it off for that person only", async () => {
        const [ana, bea] = [await makePerson(), await makePerson()];
        expect((await unsubscribe(linkRequest(tokenFor(ana), ONE_CLICK))).status).toBe(200);
        expect((await unsubscribe(linkRequest(tokenFor(ana), ONE_CLICK))).status).toBe(200);
        expect(await stored(ana)).toBe(false);
        expect(await stored(bea)).toBeUndefined();
        expect(await User.findById(ana._id).lean()).toMatchObject({ role: "user", name: ana.name, account: ana.account });
    });

    it("opening it changes nothing: neither the address for mail programs nor the page", async () => {
        const ana = await makePerson();
        const token = tokenFor(ana);
        const response = await openLink(linkRequest(token));
        expect(response.status).toBe(303);
        expect(response.headers.get("location")).toBe(`${SITE}/unsubscribe/daily-summary?token=${token}`);
        const page = await UnsubscribePage({ searchParams: Promise.resolve({ token }) });
        expect(page.props.children.props.endpoint).toBe(`/api/unsubscribe/daily-summary?token=${token}`);
        expect(await stored(ana)).toBeUndefined();
    });

    it("the page offers no button for a link that can't work", async () => {
        const ana = await makePerson();
        const expired = tokenFor(ana, new Date(Date.now() - 91 * DAY));
        for (const token of [undefined, "", "nonsense", expired, [tokenFor(ana), tokenFor(ana)]]) {
            const page = await UnsubscribePage({ searchParams: Promise.resolve({ token }) });
            expect(page.props.children.props.endpoint).toBeNull();
        }
    });

    it("answers the same for a person who does not exist, and creates nobody", async () => {
        const ana = await makePerson();
        const known = await unsubscribe(linkRequest(tokenFor(ana), ONE_CLICK));
        const unknown = await unsubscribe(linkRequest(createUnsubscribeToken(String(new Types.ObjectId())), ONE_CLICK));
        expect([known.status, unknown.status]).toEqual([200, 200]);
        expect(await unknown.text()).toBe(await known.text());
        expect(await User.countDocuments()).toBe(1);
    });

    it("refuses a changed, expired, foreign or missing token with one answer", async () => {
        const ana = await makePerson();
        const good = tokenFor(ana);
        const session = (await asPerson(ana)).headers.get("cookie")?.split("=")[1] ?? "";
        const bad = [`${good.slice(0, 30)}${good[30] === "A" ? "B" : "A"}${good.slice(31)}`, tokenFor(ana, new Date(Date.now() - 91 * DAY)), session, String(ana._id), ""];
        const answers = new Set<string>();
        for (const token of bad) {
            const response = await unsubscribe(linkRequest(token, ONE_CLICK));
            answers.add(`${response.status} ${await response.text()}`);
        }
        expect(answers.size).toBe(1);
        expect([...answers][0]).toMatch(/^400 /);
        expect(await stored(ana)).toBeUndefined();
    });

    it("does not serve as a sign-in, nor turn anything on", async () => {
        const ana = await makePerson({ dailySummaryEmail: false });
        const token = tokenFor(ana);
        const request = new Request(`${SETTINGS_API}?token=${token}`, {
            method: "POST",
            headers: { "content-type": "application/json", cookie: `__Secure-authjs.session-token=${token}`, authorization: `Bearer ${token}` },
            body: `{"enabled":true}`,
        });
        expect((await saveChoice(request)).status).toBeGreaterThanOrEqual(400);
        const response = await unsubscribe(linkRequest(token, { method: "POST", headers: { "content-type": "application/json" }, body: `{"enabled":true}` }));
        expect(response.status).toBe(200);
        expect(await stored(ana)).toBe(false);
    });

    it("writes neither the person nor the token to the log", async () => {
        const ana = await makePerson();
        const good = tokenFor(ana);
        const expired = tokenFor(ana, new Date(Date.now() - 91 * DAY));
        const answers = [await unsubscribe(linkRequest(good, ONE_CLICK)), await unsubscribe(linkRequest(expired, ONE_CLICK)), await openLink(linkRequest(good))];
        expect(answers.map(({ status }) => status)).toEqual([200, 400, 303]);
        const lines = logged.flatMap((spy) => spy.mock.calls.flat().map((part: unknown) => (part instanceof Error ? part.stack : JSON.stringify(part)))).join("\n");
        for (const secret of [good, expired, String(ana._id), ana.account, ana.name]) expect(lines).not.toContain(secret);
    });

    it("is limited to 120 a minute per address", async () => {
        vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "true");
        // The limit counts per clock minute: stay within one
        vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T09:00:05Z") });
        const from = (ip: string) => unsubscribe(linkRequest("nonsense", { method: "POST", headers: { "x-forwarded-for": ip } }));
        const statuses = [];
        for (let i = 0; i < 121; i++) statuses.push((await from("203.0.113.7")).status);
        expect(statuses.slice(0, 120).every((status) => status === 400)).toBe(true);
        expect(statuses[120]).toBe(429);
        expect((await from("203.0.113.8")).status).toBe(400);
    });
});

describe("the way to the settings", () => {
    async function join(person: Person, status: MembershipStatus = "active", industry = "workshop") {
        const slug = `shop-${nextId++}`;
        const values: Record<string, unknown> = { name: slug, slug, industry };
        const tenant = await new Tenant(values).save();
        await UserTenant.create({ userId: person._id, tenantId: tenant._id, role: "owner", status, display: { email: person.account } });
        return { tenant, path: `/dashboard/${slug}/settings/preferences` };
    }

    it("leads to the workspace used last, else to any they can open, else to the dashboard", async () => {
        const ana = await makePerson();
        const pathOf = () => findSettingsPath(String(ana._id));
        expect(await pathOf()).toBe("/dashboard");
        const paused = await join(ana, "paused");
        expect(await pathOf()).toBe("/dashboard");
        const first = await join(ana);
        const last = await join(ana);
        expect([first.path, last.path]).toContain(await pathOf());
        await User.updateOne({ _id: ana._id }, { lastSelectedTenantId: last.tenant._id });
        expect(await pathOf()).toBe(last.path);
        await User.updateOne({ _id: ana._id }, { lastSelectedTenantId: paused.tenant._id });
        expect([first.path, last.path]).toContain(await pathOf());
        expect(await findSettingsPath(undefined)).toBe("/dashboard");
    });

    it("skips a workspace whose industry this deployment does not serve", async () => {
        const ana = await makePerson();
        const closed = await join(ana, "active", "kiosk");
        await User.updateOne({ _id: ana._id }, { lastSelectedTenantId: closed.tenant._id });
        const open = await join(ana);
        vi.stubEnv("ENABLED_INDUSTRIES", "workshop");
        expect(await findSettingsPath(String(ana._id))).toBe(open.path);
    });

    it("skips a workspace whose industry the app no longer has", async () => {
        const ana = await makePerson();
        const old = await join(ana);
        // Written past the model, as left by an older version of the app
        await Tenant.collection.updateOne({ _id: old.tenant._id }, { $set: { industry: "acme" } });
        await User.updateOne({ _id: ana._id }, { lastSelectedTenantId: old.tenant._id });
        expect(await findSettingsPath(String(ana._id))).toBe("/dashboard");
        const open = await join(ana);
        expect(await findSettingsPath(String(ana._id))).toBe(open.path);
    });
});
