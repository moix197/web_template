/**
 * Scheduling a downgrade and cancelling one touch two records (the end date of
 * the current plan, the scheduled plan). Whatever the timing, a plan that ends
 * has a successor and a plan without one does not end. Real routes and
 * MongoDB; requests are held at every write to force each order.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose, { type Types } from "mongoose";
import { clearCollections, setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { providerRegistry, type PaymentProvider } from "@moix197/payments/server";
import Subscription from "@/data/models/Subscription.model";

const ctx = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
/** Called before every write of a route, with its number. */
const beforeWrite = vi.hoisted(() => ({ run: async () => {} }));
vi.mock("@/lib/customApiHandler", async () => {
    const { apiHandler } = await import("@moix197/next-server/src/api/handlers/handler");
    return { customApiHandler: (handlers: Parameters<typeof apiHandler>[0]) => apiHandler(handlers) };
});
vi.mock("@moix197/next-server", async (original) => ({
    ...(await original<typeof import("@moix197/next-server")>()),
    getRequestContext: () => ctx.current,
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/db/server", async (original) => {
    const real = await original<typeof import("@moix197/db/server")>();
    const held = <A extends unknown[], R>(write: (...args: A) => Promise<R>) => async (...args: A) => {
        await beforeWrite.run();
        return write(...args);
    };
    return {
        ...real,
        addItemToDb: held(real.addItemToDb),
        updateItemFromDb: held(real.updateItemFromDb),
        deleteItemFromDb: held(real.deleteItemFromDb),
        addItemsWithTransaction: held(real.addItemsWithTransaction),
    };
});

import { POST as subscribeRoute } from "@/app/api/payments/subscription/route";
import { POST as cancelScheduledRoute } from "@/app/api/subscriptions/cancel-scheduled/route";

const DAY = 24 * 60 * 60 * 1000;
const newId = () => new mongoose.Types.ObjectId();
let db: TestDbHandle;
let systemTenantId: Types.ObjectId;
let workspaceId: Types.ObjectId;
let cheap: Types.ObjectId;
let cheaper: Types.ObjectId;

async function call(route: (req: Request) => Promise<Response>, body: Record<string, unknown>) {
    ctx.current = { body, tenantId: String(workspaceId), userToken: { name: "Owner", email: "owner@example.com" } };
    const json: { err?: boolean; message: string } = await (await route(new Request("http://localhost/x", { method: "POST" }))).json();
    return json;
}
const downgrade = (planId: Types.ObjectId) => call(subscribeRoute, { newPlanId: String(planId) });
const cancelScheduled = (id: unknown) => call(cancelScheduledRoute, { subscriptionId: String(id) });
const scheduledRow = () => Subscription.findOne({ status: "scheduled" }).lean();
const activeRow = () => Subscription.findOne({ status: "active" }).lean();

async function seedPlan(price: number, code = `p-${price}`) {
    const _id = newId();
    await mongoose.connection.collection("plans").insertOne({
        _id, tenantId: systemTenantId, ownerType: "system", status: "active", code, name: `Plan ${price}`,
        price, currency: "USD", interval: "month", intervalCount: 1, meta: {},
    });
    return _id;
}

/** The two records agree. */
async function expectConsistent() {
    const [active, scheduled] = [await activeRow(), await scheduledRow()];
    expect({ ends: Boolean(active?.cancelAt), successor: Boolean(scheduled) }).toEqual(
        scheduled ? { ends: true, successor: true } : { ends: false, successor: false },
    );
}

beforeAll(async () => {
    db = await setupTestDb({ transactions: true });
    await Subscription.init();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    await clearCollections();
    beforeWrite.run = async () => {};
    [systemTenantId, workspaceId] = [newId(), newId()];
    vi.stubEnv("SYSTEM_TENANT_ID", String(systemTenantId));
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    await mongoose.connection.collection("tenants").insertOne({ _id: workspaceId, name: "W", slug: "w", industry: "kiosk", status: "active" });
    const planId = await seedPlan(100);
    [cheap, cheaper] = [await seedPlan(50), await seedPlan(20)];
    await Subscription.create({
        tenantId: systemTenantId, parentModel: "Tenant", ownerType: "tenant", parent_id: workspaceId, planId, planName: "Plan 100",
        price: 100, billingAccountCustomerId: workspaceId, status: "active", currentPeriodEnd: new Date(Date.now() + 20 * DAY),
    });
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("cancelling a scheduled downgrade while a new one is made", () => {
    it.each([1, 2, 3, 4, 5, 6])("a new downgrade at write %i of the cancellation leaves no plan ending without a successor", async (at) => {
        await downgrade(cheap);
        const old = await scheduledRow();
        let writes = 0;
        beforeWrite.run = async () => {
            writes += 1;
            if (writes !== at) return;
            const previous = ctx.current;
            await downgrade(cheaper);
            ctx.current = previous;
        };
        await cancelScheduled(old?._id);
        beforeWrite.run = async () => {};
        await expectConsistent();
    });

    it.each([1, 2, 3, 4, 5, 6])("a cancellation at write %i of a new downgrade leaves the two records in agreement", async (at) => {
        await downgrade(cheap);
        const old = await scheduledRow();
        let writes = 0;
        beforeWrite.run = async () => {
            writes += 1;
            if (writes !== at) return;
            const previous = ctx.current;
            await cancelScheduled(old?._id);
            ctx.current = previous;
        };
        await downgrade(cheaper);
        beforeWrite.run = async () => {};
        await expectConsistent();
    });

    it("a plan also cancelled at the provider still ends: nobody bills it any more", async () => {
        await downgrade(cheap);
        await Subscription.updateOne({ status: "active" }, { $set: { paypalCancelledAt: new Date() } });
        const answer = await cancelScheduled((await scheduledRow())?._id);
        expect(answer.err).toBeFalsy();
        expect(answer.message).toContain("still ends");
        expect(await scheduledRow()).toBeNull();
        expect((await activeRow())?.cancelAt).toBeInstanceOf(Date);
    });

    it.each([1, 2])("a provider cancellation at write %i of the cancellation: the plan still ends", async (at) => {
        await downgrade(cheap);
        const old = await scheduledRow();
        let writes = 0;
        beforeWrite.run = async () => {
            writes += 1;
            if (writes === at) await Subscription.updateOne({ status: "active" }, { $set: { paypalCancelledAt: new Date() } });
        };
        await cancelScheduled(old?._id);
        beforeWrite.run = async () => {};
        expect((await activeRow())?.cancelAt).toBeInstanceOf(Date);
    });

    describe("a plan the provider no longer bills, renewed by hand", () => {
        const start = Date.now();
        const at = (days: number) => new Date(start + days * DAY);
        const setActive = (fields: Record<string, unknown>) => Subscription.updateOne({ status: "active" }, { $set: fields });
        const cancelIt = async () => cancelScheduled((await scheduledRow())?._id);

        it("without an end date before the downgrade: it has none after cancelling it", async () => {
            await setActive({ paypalCancelledAt: at(-30) });
            await downgrade(cheap);
            await downgrade(cheaper); // changing the choice does not forget it
            const answer = await cancelIt();
            expect(answer.err).toBeFalsy();
            expect(answer.message).not.toContain("still ends");
            await expectConsistent();
        });

        it("renewed after the downgrade was scheduled: it ends no earlier than what is paid", async () => {
            await downgrade(cheap);
            await setActive({ paypalCancelledAt: at(-1), currentPeriodEnd: at(45) });
            expect((await cancelIt()).message).toContain("still ends");
            expect((await activeRow())?.cancelAt).toEqual(at(45));
        });

        it("ending later than the downgrade: it gets its own end date back", async () => {
            await setActive({ paypalCancelledAt: at(-1), cancelAt: at(60) });
            await downgrade(cheap);
            await cancelIt();
            expect((await activeRow())?.cancelAt).toEqual(at(60));
        });
    });

    it.each([["without an end", null], ["until a later day", new Date(Date.now() + 30 * DAY)]])("one past its date can be cancelled only while the active plan runs on, %s", async (_label, cancelAt) => {
        await downgrade(cheap);
        await Subscription.updateOne({ status: "scheduled" }, { $set: { scheduledActivationDate: new Date(Date.now() - DAY) } });
        await Subscription.updateOne({ status: "active" }, { $set: { cancelAt: new Date(Date.now() - DAY) } });
        const waiting = (await scheduledRow())?._id;
        expect((await cancelScheduled(waiting)).err).toBe(true);
        expect(await scheduledRow()).not.toBeNull();

        await Subscription.updateOne({ status: "active" }, { $set: { cancelAt } });
        expect((await cancelScheduled(waiting)).err).toBeFalsy();
        await expectConsistent();
        expect(await scheduledRow()).toBeNull();
    });

    it("both orders work again afterwards: nothing stays locked", async () => {
        await downgrade(cheap);
        await cancelScheduled((await scheduledRow())?._id);
        await expectConsistent();
        expect(await scheduledRow()).toBeNull();
        expect((await downgrade(cheaper)).err).toBeFalsy();
        await expectConsistent();
        expect((await activeRow())?.planChangeClaim).toBeUndefined();
    });

    it("a request that died holding the lock is replaced, one still running is not", async () => {
        const claim = (age: number) => ({ planChangeClaim: { token: "dead", claimedAt: new Date(Date.now() - age) } });
        await Subscription.updateOne({ status: "active" }, { $set: claim(1000) });
        expect(await downgrade(cheap)).toMatchObject({ err: true });
        expect(await scheduledRow()).toBeNull();
        await expectConsistent();

        await Subscription.updateOne({ status: "active" }, { $set: claim(10 * 60_000) });
        expect((await downgrade(cheap)).err).toBeFalsy();
        await expectConsistent();
    });
});

describe("the app stops in the middle", () => {
    /** Nothing is written any more from write `at` on. */
    async function stopAt(at: number, request: () => Promise<unknown>) {
        let writes = 0;
        beforeWrite.run = async () => {
            writes += 1;
            if (writes >= at) throw new Error("the app stopped");
        };
        await request();
        beforeWrite.run = async () => {};
    }

    it.each([1, 2, 3, 4, 5])("at write %i of scheduling a downgrade: no plan ends without a successor", async (at) => {
        await stopAt(at, () => downgrade(cheap));
        await expectConsistent();
    });

    it.each([1, 2, 3, 4, 5])("at write %i of changing a scheduled downgrade: the two records agree", async (at) => {
        await downgrade(cheap);
        await stopAt(at, () => downgrade(cheaper));
        await expectConsistent();
    });

    it.each([1, 2, 3, 4, 5])("at write %i of cancelling one: the two records agree", async (at) => {
        await downgrade(cheap);
        const old = await scheduledRow();
        await stopAt(at, () => cancelScheduled(old?._id));
        await expectConsistent();
    });
});

describe("a new plan and a downgrade", () => {
    async function connectProvider() {
        vi.stubEnv("PAYMENTS_PUBLIC_BASE_URL", "https://app.example.com");
        const accountId = newId();
        await mongoose.connection.collection("merchantaccounts").insertOne({
            _id: accountId, tenantId: systemTenantId, provider: "paypal", status: "connected", credentials: {},
        });
        const provider: Pick<PaymentProvider, "createSubscriptionPlan" | "createSubscription"> = {
            createSubscriptionPlan: async () => ({ billingPlanId: "P-1", productId: "PROD-1" }),
            createSubscription: async () => ({ subscriptionId: "I-1", approvalUrl: "https://example.com/approve" }),
        };
        vi.spyOn(providerRegistry, "resolve").mockReturnValue(() => provider as PaymentProvider);
        return accountId;
    }

    it("a plan of the same price is refused while a downgrade is scheduled", async () => {
        const accountId = await connectProvider();
        const samePrice = await seedPlan(100, "same-price");
        await downgrade(cheap);
        expect(await call(subscribeRoute, { newPlanId: String(samePrice), merchantAccountId: String(accountId) })).toMatchObject({
            err: true,
            message: expect.stringContaining("scheduled"),
        });
        expect(await Subscription.countDocuments({ status: "payment_session_pending" })).toBe(0);
    });

    it.each([1, 2, 3, 4, 5, 6])("a downgrade at write %i of an upgrade: only one of them goes on", async (at) => {
        const accountId = await connectProvider();
        const dearer = await seedPlan(200);
        let writes = 0;
        beforeWrite.run = async () => {
            writes += 1;
            if (writes !== at) return;
            const previous = ctx.current;
            await downgrade(cheap);
            ctx.current = previous;
        };
        await call(subscribeRoute, { newPlanId: String(dearer), merchantAccountId: String(accountId) });
        beforeWrite.run = async () => {};

        const [scheduled, upgrade] = [await scheduledRow(), await Subscription.findOne({ status: "payment_session_pending" }).lean()];
        expect([Boolean(scheduled), Boolean(upgrade)].filter(Boolean)).toHaveLength(1);
        await expectConsistent();
    });
});

describe("what a scheduled plan includes", () => {
    const include = (planId: Types.ObjectId, description: string) =>
        mongoose.connection.collection("plans").updateOne({ _id: planId }, { $set: { features: [{ description, isActive: true }] } });
    const copy = async () => (await Subscription.collection.findOne({ status: "scheduled" }))?.planContents;

    it("is kept from the moment it is scheduled, and follows another choice", async () => {
        await include(cheap, "Five seats");
        await include(cheaper, "One seat");
        await downgrade(cheap);
        await include(cheap, "Nothing");
        expect(await copy()).toEqual({ features: [{ description: "Five seats", isActive: true }], interval: "month", intervalCount: 1, savedAt: expect.any(Date) });
        await downgrade(cheaper);
        expect(await copy()).toMatchObject({ features: [{ description: "One seat" }] });
    });
});
