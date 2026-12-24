/**
 * The daily summary email against a real MongoDB, from the queue's processor
 * down to the mail library, which is replaced: every email is captured, none
 * is sent. Who gets one, what it holds, and that nobody gets two.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";

const { sendMail, verify } = vi.hoisted(() => ({ sendMail: vi.fn(), verify: vi.fn() }));
vi.mock("nodemailer", () => ({ createTransport: () => ({ sendMail, verify, close: () => {} }) }));
vi.mock("@moix197/observability/server", async (importActual) => ({
    ...(await importActual<object>()),
    logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

import { brand } from "@moix197/product";
import { getDataFromDb } from "@moix197/db/server";
import { initializeScheduledJobWorkers, type NotificationDigestDeps } from "@moix197/mailer/server";
import { QueueManager } from "@moix197/queue/server";
import { isNotificationDigestEnabled } from "@/config/scheduledJobs";
import { basicModels } from "@/data/models/models";
import Notification from "@/data/models/Notification.model";
import NotificationDigestRecipient from "@/data/models/NotificationDigestRecipient.model";
import NotificationDigestRun from "@/data/models/NotificationDigestRun.model";
import Tenant from "@/data/models/Tenants.model";
import User from "@/data/models/Users.model";
import UserPreferences from "@/data/models/UserPreferences.model";
import UserTenant from "@/data/models/UserTenants";
import { industryRoleRegistry } from "@/data/roles/registry";
import { saveDailySummaryChoice } from "@/lib/dailySummaryChoice";
import { readUnsubscribeToken } from "@/lib/dailySummaryUnsubscribe";
import { createNotificationDigestDeps } from "@/lib/notificationDigest";

const SYSTEM_TENANT_ID = "64b000000000000000000001";
const SITE = "https://app.example.com";
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const QUARTER = HOUR / 4;
const START = new Date("2026-12-24T09:00:00Z");

interface Mail {
    to: string;
    from: string;
    subject: string;
    html: string;
    headers: Record<string, string>;
}

let db: TestDbHandle;
let nextId = 1;
/** One app instance: its own processor, as `setupWorkers` registers it. */
let trigger: () => Promise<unknown>;

const mails = (): Mail[] => sendMail.mock.calls.map(([mail]) => mail);
const recipients = () => mails().map(({ to }) => to).sort();
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR);

async function startInstance(overrides: Partial<NotificationDigestDeps> = {}): Promise<() => Promise<unknown>> {
    const register = vi.spyOn(QueueManager, "registerWorker").mockImplementation(() => undefined as never);
    const deps = createNotificationDigestDeps({ systemTenantId: SYSTEM_TENANT_ID, isEnabled: isNotificationDigestEnabled });
    await initializeScheduledJobWorkers({
        models: basicModels,
        systemTenantId: SYSTEM_TENANT_ID,
        getDataFromDb,
        notificationDigest: { ...deps, sleep: async () => {}, ...overrides },
    });
    const processor = register.mock.calls.at(-1)![1] as (job: unknown) => Promise<unknown>;
    register.mockRestore();
    return () => processor({ id: "1", data: { jobType: "notification-digest", jobName: "daily-notification-digest", data: {} } });
}

async function makeTenant(overrides: Record<string, unknown> = {}) {
    const slug = `shop-${nextId++}`;
    // The example app's industries are not in this app's industry type
    const values: Record<string, unknown> = { name: `Name of ${slug}`, slug, industry: "workshop", ...overrides };
    return new Tenant(values).save();
}

async function makeUser(overrides: Record<string, unknown> = {}) {
    const id = nextId++;
    return User.create({ name: `Person ${id}`, account: `person${id}@example.com`, role: "user", ...overrides });
}

type Doc = { _id: Types.ObjectId };

async function join(user: Doc & { account: string }, tenant: Doc, overrides: Record<string, unknown> = {}) {
    return UserTenant.create({
        userId: user._id,
        tenantId: tenant._id,
        role: "owner",
        status: "active",
        display: { name: "Shown", email: `shown-${user.account}` },
        ...overrides,
    });
}

async function notify(member: Doc & { tenantId: Types.ObjectId }, overrides: Record<string, unknown> = {}) {
    const seqId = nextId++;
    return Notification.create({
        tenantId: member.tenantId,
        recipientId: member._id,
        title: `Title ${seqId}`,
        message: `Message ${seqId}`,
        seqId,
        createdAt: hoursAgo(1),
        ...overrides,
    });
}

const prefer = (member: Doc & { tenantId: Types.ObjectId }, preferences: Record<string, unknown>) =>
    UserPreferences.create({ userTenantId: member._id, tenantId: member.tenantId, seqId: nextId++, preferences });

/** A person with one workspace and one unread notification. */
async function makeReader({ user = {}, tenant = {}, member = {}, notification = {} }: Record<string, Record<string, unknown>> = {}) {
    const person = await makeUser(user);
    const workspace = await makeTenant(tenant);
    const membership = await join(person, workspace, member);
    const unread = await notify(membership, notification);
    return { user: person, tenant: workspace, membership, notification: unread };
}

const smtpError = (fields: Record<string, unknown>) => Object.assign(new Error("mail server says no"), fields);
const REFUSED = { code: "EENVELOPE", responseCode: 451 };
const BROKEN_OFF = { code: "ETIMEDOUT", timeoutType: "SOCKET_TIMEOUT" };

beforeAll(async () => {
    db = await setupTestDb();
});

afterAll(async () => {
    await teardownTestDb(db);
});

beforeEach(async () => {
    await clearCollections();
    vi.useFakeTimers({ toFake: ["Date"], now: START });
    vi.stubEnv("SMTP_URL", "smtp://localhost:1025");
    vi.stubEnv("EMAIL_FROM", "app@example.com");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", SITE);
    vi.stubEnv("ENABLE_NOTIFICATION_DIGEST", undefined);
    vi.stubEnv("APP_SECRET", "0123456789abcdef0123456789abcdef");
    verify.mockReset();
    sendMail.mockReset();
    sendMail.mockResolvedValue({ messageId: "1", response: "250 OK" });
    trigger = await startInstance();
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
});

describe("at most one summary per person and day", () => {
    it("sends once however often it is triggered, and again the next day only for something new", async () => {
        const { membership, user } = await makeReader();
        await trigger();
        await trigger();
        vi.setSystemTime(START.getTime() + 2 * HOUR);
        await notify(membership);
        await trigger();
        expect(recipients()).toEqual([user.account]);

        vi.setSystemTime(START.getTime() + DAY);
        await trigger();
        expect(mails()).toHaveLength(2);
        expect(mails()[1]!.subject).toContain("1 unread notification");

        vi.setSystemTime(START.getTime() + 2 * DAY);
        await trigger();
        expect(mails()).toHaveLength(2);
    });

    it("sends once when several app instances run it at the same moment", async () => {
        const people = await Promise.all(Array.from({ length: 15 }, () => makeReader()));
        const instances = [await startInstance(), await startInstance(), await startInstance()];
        await Promise.all(instances.map((run) => run()));
        expect(recipients()).toEqual(people.map(({ user }) => user.account).sort());
    });

    it("sends a refused one again, and not the ones that went out", async () => {
        const [first, second, third] = [await makeReader(), await makeReader(), await makeReader()];
        sendMail.mockImplementation(async ({ to }: Mail) => {
            if (to === second.user.account && mails().filter((mail) => mail.to === to).length === 1) throw smtpError(REFUSED);
            return {};
        });
        await trigger();
        await trigger();
        expect(mails()).toHaveLength(3);
        vi.setSystemTime(START.getTime() + QUARTER);
        await trigger();
        await trigger();
        expect(recipients()).toEqual([first, second, second, third].map(({ user }) => user.account).sort());
        expect(await NotificationDigestRecipient.countDocuments({ status: "sent" })).toBe(3);
    });

    it("gives up a summary refused five times, and includes its notifications the next day", async () => {
        await makeReader();
        sendMail.mockRejectedValue(smtpError(REFUSED));
        for (let i = 0; i < 8; i++) {
            vi.setSystemTime(START.getTime() + i * QUARTER);
            await trigger();
            await trigger();
        }
        expect(mails()).toHaveLength(5);

        sendMail.mockResolvedValue({});
        vi.setSystemTime(START.getTime() + DAY);
        await trigger();
        expect(mails()).toHaveLength(6);
        expect(await NotificationDigestRecipient.findOne()).toMatchObject({ period: "2026-12-25", status: "sent" });
    });

    it("does not repeat a send that may have gone out", async () => {
        await makeReader();
        sendMail.mockRejectedValue(smtpError(BROKEN_OFF));
        await expect(trigger()).rejects.toThrow("can't be used now");
        vi.setSystemTime(START.getTime() + HOUR);
        await trigger();
        await trigger();
        expect(mails()).toHaveLength(1);
        expect((await NotificationDigestRun.findOne())?.completedAt).toBeDefined();
    });

    it("does not repeat a send whose instance died before writing it down", async () => {
        const { user } = await makeReader();
        const other = await makeReader();
        await NotificationDigestRecipient.create({
            tenantId: SYSTEM_TENANT_ID,
            userId: user._id,
            period: "2026-12-24",
            status: "pending",
            attempts: 0,
            claimedAt: START,
            coveredUntil: hoursAgo(24),
            expiresAt: new Date(START.getTime() + DAY),
        });
        await trigger();
        expect(recipients()).toEqual([other.user.account]);
    });

    describe("a run that goes on past midnight", () => {
        const NIGHT = new Date("2026-12-24T23:59:30Z");
        const MORNING = new Date("2026-12-25T00:00:30Z");

        it("the next day's run leaves alone a summary that is still being sent", async () => {
            vi.setSystemTime(NIGHT);
            const { user } = await makeReader();
            let finishSend: (result: object) => void = () => {};
            sendMail.mockImplementationOnce(() => new Promise((resolve) => (finishSend = resolve)));
            const slowRun = trigger();
            await vi.waitFor(() => expect(sendMail).toHaveBeenCalledOnce());

            vi.setSystemTime(MORNING);
            await (await startInstance())();
            finishSend({});
            await slowRun;
            expect(recipients()).toEqual([user.account]);
            expect(await NotificationDigestRecipient.findOne()).toMatchObject({ period: "2026-12-24", status: "sent" });
        });

        it("does not send again what the day before sent after the next day's run had read it", async () => {
            vi.setSystemTime(NIGHT);
            const { user } = await makeReader();
            vi.setSystemTime(MORNING);
            const deps = createNotificationDigestDeps({ systemTenantId: SYSTEM_TENANT_ID, isEnabled: () => true });
            let overtaken = false;
            const nextDay = await startInstance({
                loadDigests: async (params) => {
                    const digests = await deps.loadDigests(params);
                    if (!overtaken) {
                        overtaken = true;
                        vi.setSystemTime(NIGHT);
                        await trigger();
                        vi.setSystemTime(MORNING);
                    }
                    return digests;
                },
            });
            await nextDay();
            expect(recipients()).toEqual([user.account]);
        });
    });

    it("sends to everyone once the mail server is back", async () => {
        const people = [await makeReader(), await makeReader()];
        sendMail.mockRejectedValueOnce(smtpError({ code: "ECONNREFUSED" })).mockRejectedValueOnce(smtpError({ code: "ECONNREFUSED" }));
        await expect(trigger()).rejects.toThrow("can't be used now");
        await expect(trigger().then(trigger)).resolves.toMatchObject({ success: true });
        const delivered = await NotificationDigestRecipient.find({ status: "sent" });
        expect(delivered).toHaveLength(people.length);
        expect(mails()).toHaveLength(4);
    });

    it("claims nobody while the mail server can't be used, and sends once it can", async () => {
        const { user } = await makeReader();
        verify.mockRejectedValueOnce(smtpError({ code: "ESOCKET", originalCode: "CERT_HAS_EXPIRED" }));
        await expect(trigger()).rejects.toThrow("CERT_HAS_EXPIRED");
        expect(await NotificationDigestRecipient.countDocuments()).toBe(0);
        await trigger();
        expect(recipients()).toEqual([user.account]);
    });

    it("skips a refused one that was read in the meantime", async () => {
        const { notification } = await makeReader();
        sendMail.mockRejectedValue(smtpError(REFUSED));
        await trigger();
        vi.setSystemTime(START.getTime() + QUARTER);
        await Notification.updateOne({ _id: notification._id }, { read: true });
        await trigger();
        expect(mails()).toHaveLength(1);
        expect(await NotificationDigestRecipient.findOne()).toMatchObject({ status: "skipped" });
    });
});

describe("who gets no summary", () => {
    const cases: [string, Record<string, Record<string, unknown>>][] = [
        ["someone who has read everything", { notification: { read: true } }],
        ["a banned person", { user: { role: "banned" } }],
        ["someone who turned it off", { user: { dailySummaryEmail: false } }],
        ["someone without an email address", { user: { account: "0xabc" } }],
        ["a paused member", { member: { status: "paused" } }],
        ["a banned member", { member: { status: "banned" } }],
        ["someone invited who has not joined", { member: { status: "invited" } }],
        ["a role that no longer exists", { member: { role: "gone" } }],
    ];
    it.each(cases)("%s", async (_who, parts) => {
        await makeReader(parts);
        const control = await makeReader();
        await trigger();
        expect(recipients()).toEqual([control.user.account]);
    });

    it("a role without any right", async () => {
        const kiosk = industryRoleRegistry.kiosk!;
        const cashier = kiosk.cashier!;
        await makeReader({ member: { role: "cashier" }, tenant: { industry: "kiosk" } });
        kiosk.cashier = { ...cashier, permissions: [] };
        await trigger().finally(() => (kiosk.cashier = cashier));
        expect(sendMail).not.toHaveBeenCalled();
    });

    it.each(["member", "viewer", "cashier"])("but a %s does get one: every role with a right reads its own notifications", async (role) => {
        const { user } = await makeReader({ member: { role }, tenant: { industry: "kiosk" } });
        await trigger();
        expect(recipients()).toEqual([user.account]);
    });

    it("someone without notifications", async () => {
        await join(await makeUser(), await makeTenant());
        await trigger();
        expect(sendMail).not.toHaveBeenCalled();
        expect(await NotificationDigestRecipient.countDocuments()).toBe(0);
    });

    it("someone removed from the workspace, or whose workspace is gone", async () => {
        const removed = await makeReader();
        await UserTenant.deleteOne({ _id: removed.membership._id });
        const closed = await makeReader();
        await Tenant.collection.deleteOne({ _id: closed.tenant._id });
        await trigger();
        expect(sendMail).not.toHaveBeenCalled();
    });

    const changes: [string, (reader: Awaited<ReturnType<typeof makeReader>>) => Promise<unknown>][] = [
        ["banned", ({ user }) => User.updateOne({ _id: user._id }, { role: "banned" })],
        ["who turned it off", ({ user }) => saveDailySummaryChoice(String(user._id), false)],
        ["removed from the workspace", ({ membership }) => UserTenant.deleteOne({ _id: membership._id })],
        ["paused in the workspace", ({ membership }) => UserTenant.updateOne({ _id: membership._id }, { status: "paused" })],
        ["left without a workspace", ({ tenant }) => Tenant.collection.deleteOne({ _id: tenant._id })],
    ];
    it.each(changes)("someone %s while the run is already sending to others", async (_what, change) => {
        const first = [];
        for (let i = 0; i < 10; i++) first.push(await makeReader());
        const late = await makeReader();
        sendMail.mockImplementationOnce(async () => {
            await change(late);
            return {};
        });
        await trigger();
        expect(recipients()).toEqual(first.map(({ user }) => user.account).sort());
        expect(await NotificationDigestRecipient.countDocuments({ userId: late.user._id })).toBe(0);
    });

    it.each([
        ["banned", { role: "banned" }],
        ["who turned it off", { dailySummaryEmail: false }],
    ])("someone %s before a refused one is tried again", async (_what, change) => {
        const { user } = await makeReader();
        sendMail.mockRejectedValueOnce(smtpError(REFUSED));
        await trigger();
        await User.updateOne({ _id: user._id }, change);
        vi.setSystemTime(START.getTime() + QUARTER);
        await trigger();
        expect(mails()).toHaveLength(1);
        expect(await NotificationDigestRecipient.findOne()).toMatchObject({ status: "skipped" });
    });

    it("members of an industry this deployment does not serve", async () => {
        await makeReader({ tenant: { industry: "workshop" } });
        vi.stubEnv("ENABLED_INDUSTRIES", "kiosk");
        await trigger();
        expect(sendMail).not.toHaveBeenCalled();
    });

    it("turning it off counts for all their workspaces, turning it on again brings it back", async () => {
        const { user } = await makeReader();
        await notify(await join(user, await makeTenant()));
        await saveDailySummaryChoice(String(user._id), false);
        await trigger();
        expect(sendMail).not.toHaveBeenCalled();

        await saveDailySummaryChoice(String(user._id), true);
        vi.setSystemTime(START.getTime() + DAY);
        await trigger();
        expect(recipients()).toEqual([user.account]);
    });
});

describe("the way out of it", () => {
    it("each email carries that person's own links, in its text and for mail programs", async () => {
        const people = [await makeReader(), await makeReader()];
        await trigger();
        expect(mails()).toHaveLength(2);
        for (const { user } of people) {
            const { html, headers } = mails().find(({ to }) => to === user.account)!;
            const page = html.match(/href="([^"]+\/unsubscribe\/daily-summary[^"]*)"/)![1]!;
            const oneClick = headers["List-Unsubscribe"]!.match(/^<(https:[^>]+)>$/)![1]!;
            expect(page.startsWith(`${SITE}/unsubscribe/daily-summary?token=`)).toBe(true);
            expect(oneClick.startsWith(`${SITE}/api/unsubscribe/daily-summary?token=`)).toBe(true);
            for (const link of [page, oneClick]) {
                expect(readUnsubscribeToken(new URL(link).searchParams.get("token"))).toBe(String(user._id));
            }
            expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
            expect(html).toContain(`${SITE}/dashboard/settings`);
        }
    });

    it("sends nothing without a secret to make the link with", async () => {
        await makeReader();
        for (const name of ["APP_SECRET", "AUTH_SECRET", "NEXTAUTH_SECRET"]) vi.stubEnv(name, undefined);
        await expect(trigger()).resolves.toMatchObject({ success: false });
        expect(sendMail).not.toHaveBeenCalled();
    });
});

describe("what a summary holds", () => {
    it("only that person's notifications, from the workspaces they can still open", async () => {
        const ana = await makeReader({ notification: { title: "For Ana" } });
        const colleague = await join(await makeUser(), ana.tenant);
        await notify(colleague, { title: "For the colleague" });
        const left = await makeTenant({ name: "Left workspace" });
        const paused = await join(ana.user, left, { status: "paused" });
        await notify(paused, { title: "From the left workspace" });
        // A notification that names Ana's membership but another workspace
        await notify({ _id: ana.membership._id, tenantId: left._id }, { title: "Wrong workspace" });

        await trigger();
        const mine = mails().filter(({ to }) => to === ana.user.account);
        expect(mine).toHaveLength(1);
        expect(mine[0]!.subject).toContain("1 unread notification");
        expect(mine[0]!.html).toContain("For Ana");
        expect(mine[0]!.html).toContain(ana.tenant.name);
        expect(mine[0]!.html).not.toMatch(/For the colleague|left workspace|Wrong workspace/i);
        expect(mails()).toHaveLength(2);
    });

    it("goes to the address they sign in with, not one shown in a workspace", async () => {
        const { user } = await makeReader();
        await trigger();
        expect(mails()[0]).toMatchObject({ to: user.account, from: "app@example.com" });
    });

    it("one email for all workspaces: the ten newest listed, all counted", async () => {
        const { user, membership, tenant } = await makeReader({ notification: { title: "Oldest", createdAt: hoursAgo(20) } });
        const second = await makeTenant();
        const other = await join(user, second);
        for (let i = 1; i <= 6; i++) await notify(membership, { title: `First-${i}`, createdAt: hoursAgo(i) });
        for (let i = 1; i <= 6; i++) await notify(other, { title: `Second-${i}`, createdAt: hoursAgo(i) });
        await trigger();
        expect(mails()).toHaveLength(1);
        const { subject, html } = mails()[0]!;
        expect(subject).toContain("13 unread notifications");
        expect(html.match(/(First|Second)-\d/g)).toHaveLength(10);
        expect(html).not.toMatch(/Oldest|-6/);
        expect(html).toContain("+ 3 more notifications");
        expect(html).toContain(tenant.name);
        expect(html).toContain(second.name);
    });

    it("links to the item when they may open it, else to the workspace", async () => {
        const itemId = new Types.ObjectId();
        const { tenant, membership } = await makeReader({
            member: { role: "technician" },
            notification: { relatedItem: { category: "appointments", itemId } },
        });
        await notify(membership, { relatedItem: { category: "inspections", itemId } });
        await notify(membership, { relatedItem: { category: "removed-category", itemId } });
        await trigger();
        const links = [...mails()[0]!.html.matchAll(/href="([^"]+)"/g)].map(([, href]) => href);
        const workspace = `${SITE}/dashboard/${tenant.slug}`;
        expect(links).toContain(`${workspace}/appointments/${String(itemId)}`);
        const toDashboard = links.filter((link) => link?.startsWith(`${SITE}/dashboard/`) && !link.endsWith("/settings"));
        expect(new Set(toDashboard)).toEqual(new Set([workspace, `${workspace}/appointments/${String(itemId)}`]));
    });

    it("the first run sends the last day only; a later one a week at most", async () => {
        const { membership } = await makeReader({ notification: { title: "Two months old", createdAt: hoursAgo(24 * 60) } });
        await notify(membership, { title: "Two days old", createdAt: hoursAgo(48) });
        await notify(membership, { title: "Fresh" });
        await trigger();
        expect(mails()[0]!.html).toContain("Fresh");
        expect(mails()[0]!.html).not.toMatch(/months old|days old/);

        vi.setSystemTime(START.getTime() + 30 * DAY);
        await notify(membership, { title: "Nine days old", createdAt: hoursAgo(9 * 24) });
        await notify(membership, { title: "Six days old", createdAt: hoursAgo(6 * 24) });
        await trigger();
        expect(mails()[1]!.html).toContain("Six days old");
        expect(mails()[1]!.html).not.toMatch(/Nine days old|Fresh/);
    });

    it("misses nothing when a day was skipped", async () => {
        const { membership } = await makeReader({ notification: { read: true } });
        await trigger();
        vi.setSystemTime(START.getTime() + 3 * DAY);
        await notify(membership, { title: "While it was down", createdAt: hoursAgo(50) });
        await trigger();
        expect(mails()[0]!.html).toContain("While it was down");
    });

    it("is in the language they chose, else the workspace's, else English", async () => {
        const chose = await makeReader({ tenant: { language: "en" } });
        await prefer(chose.membership, { locale: "es" });
        const workspace = await makeReader({ tenant: { language: "es" } });
        const neither = await makeReader();
        await prefer(neither.membership, { locale: "xx" });
        await trigger();
        const subjectOf = (account: string) => mails().find(({ to }) => to === account)?.subject;
        expect(subjectOf(chose.user.account)).toBe(`${brand.name}: tienes 1 notificación sin leer`);
        expect(subjectOf(workspace.user.account)).toBe(`${brand.name}: tienes 1 notificación sin leer`);
        expect(subjectOf(neither.user.account)).toBe(`${brand.name}: you have 1 unread notification`);
    });

    it("carries the product's name and colour, and no HTML from people's texts", async () => {
        await makeReader({ notification: { title: `<img src=x onerror="alert(1)">`, message: "<script>x</script>" } });
        await trigger();
        const { html } = mails()[0]!;
        expect(html).toContain(brand.name);
        expect(html.toLowerCase()).toContain(String(brand.emailColor).toLowerCase());
        expect(html).not.toMatch(/<img|<script/);
    });
});

describe("many people", () => {
    it("reads them in batches and goes on where a run was cut short", async () => {
        const tenant = await makeTenant();
        const users = await User.insertMany(
            Array.from({ length: 230 }, (_, i) => ({ name: `P${i}`, account: `p${i}@example.com`, role: "user" })),
        );
        const members = await UserTenant.insertMany(
            users.map((user) => ({ userId: user._id, tenantId: tenant._id, role: "owner", status: "active", display: { email: user.account } })),
        );
        await Notification.insertMany(
            members.map((member, i) => ({ tenantId: tenant._id, recipientId: member._id, title: "T", message: "M", seqId: i + 1, createdAt: hoursAgo(1) })),
        );
        const batches: number[] = [];
        const deps = createNotificationDigestDeps({ systemTenantId: SYSTEM_TENANT_ID, isEnabled: () => true });
        const cutShort = {
            loadDigests: (params: Parameters<NotificationDigestDeps["loadDigests"]>[0]) => {
                batches.push(params.since.size);
                return deps.loadDigests(params);
            },
            maxRunMs: 12_000,
            sleep: async (ms: number) => void vi.setSystemTime(Date.now() + ms),
        };
        const run = await startInstance(cutShort);
        await run();
        expect(mails()).toHaveLength(120);
        await run();
        await run();
        expect(new Set(recipients())).toHaveLength(230);
        expect(mails()).toHaveLength(230);
        expect(Math.max(...batches)).toBe(100);
        expect((await NotificationDigestRun.findOne())?.completedAt).toBeDefined();
    });
});

describe("a day that is too short for everyone", () => {
    it("the next day begins with the people who were left out", async () => {
        const people = [];
        for (let i = 0; i < 30; i++) people.push(await makeReader());
        const accounts = people.map(({ user }) => user.account);
        const run = await startInstance({ maxRunMs: 1000, sleep: async (ms) => void vi.setSystemTime(Date.now() + ms) });
        const days: string[][] = [];
        for (let day = 0; day < 4; day++) {
            vi.setSystemTime(START.getTime() + day * DAY);
            for (const { membership } of people) await notify(membership);
            sendMail.mockClear();
            await run();
            days.push(recipients());
        }
        const slice = (from: number) => accounts.slice(from, from + 10).sort();
        expect(days).toEqual([slice(0), slice(10), slice(20), slice(0)]);
    });
});

describe("settings", () => {
    it("sends nothing while switched off, also for a job queued before", async () => {
        await makeReader();
        vi.stubEnv("ENABLE_NOTIFICATION_DIGEST", "false");
        await trigger();
        expect(sendMail).not.toHaveBeenCalled();
        expect(await NotificationDigestRun.countDocuments()).toBe(0);
        vi.stubEnv("ENABLE_NOTIFICATION_DIGEST", "true");
        await trigger();
        expect(sendMail).toHaveBeenCalledOnce();
    });

    it("sends nothing without a public address, since no link would work", async () => {
        await makeReader();
        for (const name of ["NEXT_PUBLIC_APP_URL", "BASE_URL", "NEXTAUTH_URL"]) vi.stubEnv(name, "");
        await expect(trigger()).resolves.toMatchObject({ success: false });
        expect(sendMail).not.toHaveBeenCalled();
    });

    it("keeps its records in the system tenant, unique and expiring", async () => {
        await makeReader();
        await trigger();
        for (const { collection } of [NotificationDigestRun, NotificationDigestRecipient]) {
            expect(String((await collection.findOne({}))?.tenantId)).toBe(SYSTEM_TENANT_ID);
            const indexes = await collection.indexes();
            expect(indexes.filter(({ unique }) => unique)).toHaveLength(1);
            expect(indexes.find(({ expireAfterSeconds }) => expireAfterSeconds === 0)?.key).toEqual({ expiresAt: 1 });
        }
    });
});
