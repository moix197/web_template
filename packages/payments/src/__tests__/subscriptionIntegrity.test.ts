/**
 * Regression tests for three payment-integrity findings:
 *  A. a scheduled downgrade to a cheaper PAID plan became `active` (free
 *     forever) at period end with no checkout and no provider subscription;
 *  B. a MercadoPago upgrade activated on the proration Preference payment
 *     alone (PreApproval never authorized), with a fresh full period;
 *  C. a superseded subscription was cancelled in the DB only (the provider
 *     kept charging), and each later charge advanced its period.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { activateScheduledSubscriptions, activatePaidSubscriptions } from "../helpers/subscriptionLifecycle";
import { hasVerifiedPlatformPayment } from "../helpers/platformPaymentVerification";
import { dispatchWebhookEvent } from "../helpers/webhookDispatcher";
import type { CanonicalPaymentEvent } from "../interface";
import { createMemoryDb, type MemoryTables, type Row } from "./memoryDb";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));
vi.mock("@moix197/server-helpers", () => ({
    resolveRecipients: vi.fn().mockResolvedValue([]),
    getUserDisplay: vi.fn().mockResolvedValue({ name: "T", email: "t@t.com" }),
}));

const SYSTEM = "000000000000000000000001";
const TENANT = "0000000000000000000000aa";
const FREE_PLAN = "0000000000000000000000e0";
const PAID_PLAN = "0000000000000000000000e1";
const OLD_SUB = "0000000000000000000000b0";
const NEW_SUB = "0000000000000000000000b1";
const DAY = 24 * 60 * 60 * 1000;

const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

function makeTenant(overrides: Row = {}): Row {
    return { _id: TENANT, name: "Acme", slug: "acme", status: "active", ...overrides };
}

function makeSub(overrides: Row = {}): Row {
    return {
        _id: NEW_SUB,
        tenantId: SYSTEM,
        parentModel: "Tenant",
        parent_id: TENANT,
        billingAccountCustomerId: TENANT,
        planId: PAID_PLAN,
        planName: "Basic",
        price: 10,
        currency: "USD",
        interval: "month",
        intervalCount: 1,
        billToDisplay: { name: "Owner", email: "owner@acme.test" },
        status: "active",
        meta: {},
        ...overrides,
    };
}

function lifecycleDeps(tables: MemoryTables) {
    const db = createMemoryDb(tables);
    return {
        db,
        deps: {
            getDataFromDb: db.getDataFromDb,
            updateItemFromDb: db.updateItemFromDb,
            addItemToDb: db.addItemToDb,
            secureBroadcast: vi.fn().mockResolvedValue(undefined),
            initializePaymentProvider: vi.fn(),
            sendEmails: vi.fn().mockResolvedValue(undefined),
            models: {},
            systemTenantId: SYSTEM,
        },
    };
}

function dispatchDeps(tables: MemoryTables) {
    const db = createMemoryDb(tables);
    return {
        db,
        deps: {
            getDataFromDb: db.getDataFromDb,
            addItemToDb: db.addItemToDb,
            updateItemFromDb: db.updateItemFromDb,
            secureBroadcast: vi.fn().mockResolvedValue(undefined),
            models: {},
        },
    };
}

function event(overrides: Partial<CanonicalPaymentEvent>): CanonicalPaymentEvent {
    return { type: "ignored", tenantId: SYSTEM, providerEventId: `evt-${Math.random()}`, raw: {}, ...overrides };
}

beforeEach(() => {
    vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", FREE_PLAN);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

// ==================== A. scheduled paid downgrade ====================

describe("A — scheduled downgrade activation", () => {
    function scheduled(overrides: Row = {}): Row {
        return makeSub({ status: "scheduled", scheduledActivationDate: daysFromNow(-0.01), ...overrides });
    }

    it("never activates a PAID scheduled plan on its own: it awaits checkout and the tenant is paused", async () => {
        const { db, deps } = lifecycleDeps({ subscriptions: [scheduled()], tenants: [makeTenant()] });

        await activateScheduledSubscriptions(deps);

        const sub = db.find("subscriptions", NEW_SUB)!;
        expect(sub.status).toBe("payment_session_pending");
        expect(sub.meta).toEqual(expect.objectContaining({ awaitingCheckout: expect.objectContaining({ reason: "scheduled_downgrade" }) }));
        expect(db.find("tenants", TENANT)!.status).toBe("paused");
        expect(deps.sendEmails).toHaveBeenCalledWith(expect.objectContaining({ recipients: ["owner@acme.test"] }));
    });

    it("is idempotent: a second run neither writes nor emails again", async () => {
        const { deps } = lifecycleDeps({ subscriptions: [scheduled()], tenants: [makeTenant()] });

        await activateScheduledSubscriptions(deps);
        await activateScheduledSubscriptions(deps);

        expect(deps.sendEmails).toHaveBeenCalledTimes(1);
    });

    it("once the owner pays, the activate-paid fallback activates it and unfreezes the tenant", async () => {
        const invoice = {
            _id: "0000000000000000000000c1", tenantId: SYSTEM, kind: "recurring", subscriptionId: NEW_SUB, parentModel: "Subscription", parent_id: NEW_SUB,
            payerCustomerId: TENANT, amountDue: 10, currency: "USD", provider: "paypal", status: "paid", transactions: ["0000000000000000000000d1"],
        };
        const tx = { _id: "0000000000000000000000d1", tenantId: SYSTEM, invoiceId: invoice._id, transactionId: "SALE-1", provider: "paypal", amount: 10, currency: "USD", status: "paid" };
        const { db, deps } = lifecycleDeps({
            subscriptions: [makeSub({ status: "pending_activation" })],
            tenants: [makeTenant({ status: "paused" })],
            invoices: [invoice],
            transactions: [tx],
        });

        await activatePaidSubscriptions(deps);

        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("active");
        expect(db.find("tenants", TENANT)!.status).toBe("active");
    });

    it("keeps today's behaviour for a FREE scheduled plan (price 0): activates it", async () => {
        const { db, deps } = lifecycleDeps({
            subscriptions: [scheduled({ planId: FREE_PLAN, price: 0 })],
            tenants: [makeTenant()],
        });

        await activateScheduledSubscriptions(deps);

        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("active");
        expect(db.find("tenants", TENANT)!.status).toBe("paused");
        expect(deps.sendEmails).not.toHaveBeenCalled();
    });
});

// ==================== B. MercadoPago upgrade on proration alone ====================

describe("B — upgrade proration payment", () => {
    const PRORATION = 7.5;

    function upgradeSub(overrides: Row = {}): Row {
        return makeSub({
            price: 20,
            currency: "ARS",
            status: "payment_session_pending",
            currentPeriodStart: daysFromNow(-20),
            currentPeriodEnd: daysFromNow(10),
            meta: { proratedAmount: PRORATION, daysRemaining: 10, totalDays: 30 },
            ...overrides,
        });
    }

    function mpSession(status: string): Row {
        return {
            _id: "0000000000000000000000c9",
            tenantId: SYSTEM,
            targetModel: "Subscription",
            targetId: NEW_SUB,
            provider: "mercadopago",
            providerSessionId: "preapproval-1",
            status,
        };
    }

    function prorationPaymentEvent(): CanonicalPaymentEvent {
        return event({
            type: "subscription.payment_completed",
            subscriptionId: NEW_SUB,
            amount: PRORATION,
            currency: "ARS",
            captureId: "mp-pay-proration-1",
        });
    }

    it("the proration charge does not grant a fresh full billing period", async () => {
        const sub = upgradeSub();
        const periodEnd = sub.currentPeriodEnd;
        const { db, deps } = dispatchDeps({ subscriptions: [sub], checkoutSessions: [mpSession("pending")] });

        await dispatchWebhookEvent(prorationPaymentEvent(), deps, "mercadopago");

        const after = db.find("subscriptions", NEW_SUB)!;
        expect(after.currentPeriodEnd).toEqual(periodEnd);
        const invoice = db.tables.invoices![0]!;
        expect(invoice.status).toBe("paid");
        expect(invoice.amountDue).toBe(PRORATION);
    });

    it("a partial refund of it is recorded, also when it is the first message to arrive", async () => {
        const { db, deps } = dispatchDeps({ subscriptions: [upgradeSub()], checkoutSessions: [mpSession("pending")] });
        const refunded = (amount: number, total: number) => ({ ...prorationPaymentEvent(), providerEventId: `mp:refunded-${total}`, refunded: { amount, total } });

        await dispatchWebhookEvent(refunded(2, 2), deps, "mercadopago");
        const result = await dispatchWebhookEvent(refunded(1, 3), deps, "mercadopago");
        await dispatchWebhookEvent(prorationPaymentEvent(), deps, "mercadopago"); // the approval, delivered late

        expect(result.message).toContain("3 of 7.5");
        expect(db.tables.transactions).toHaveLength(1);
        expect(db.tables.transactions![0]).toMatchObject({
            status: "paid",
            amount: PRORATION,
            meta: { refundedTotal: 3, partialRefunds: [{ amount: 2, refundedTotal: 2 }, { amount: 1, refundedTotal: 3 }] },
        });
        expect(db.tables.invoices).toHaveLength(1);
        expect(db.tables.invoices![0]!.status).toBe("paid");
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("pending_activation");
    });

    it("a paid proration Preference alone (PreApproval never authorized) does NOT activate the upgrade", async () => {
        const { db, deps: dDeps } = dispatchDeps({
            subscriptions: [upgradeSub()],
            checkoutSessions: [mpSession("pending")],
            tenants: [makeTenant()],
        });
        await dispatchWebhookEvent(prorationPaymentEvent(), dDeps, "mercadopago");
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("pending_activation");

        const deps = { ...dDeps, initializePaymentProvider: vi.fn(), sendEmails: vi.fn(), systemTenantId: SYSTEM };
        const result = await activatePaidSubscriptions(deps);

        expect(result.processed).toBe(0);
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("pending_activation");
    });

    it("hasVerifiedPlatformPayment: an MP proration payment counts only once the PreApproval is authorized", async () => {
        const { db, deps } = dispatchDeps({
            subscriptions: [upgradeSub()],
            checkoutSessions: [mpSession("pending")],
        });
        await dispatchWebhookEvent(prorationPaymentEvent(), deps, "mercadopago");
        const sub = db.find("subscriptions", NEW_SUB)!;
        const verify = () =>
            hasVerifiedPlatformPayment({ subscription: sub as never, systemTenantId: SYSTEM, getDataFromDb: db.getDataFromDb, models: {} });

        expect(await verify()).toBe(false);

        db.tables.checkoutSessions![0]!.status = "approved"; // PreApproval `authorized` webhook
        expect(await verify()).toBe(true);
    });

    it("a proration amount never satisfies a full-price renewal on an active subscription", async () => {
        const sub = upgradeSub({ status: "active", currentPeriodEnd: daysFromNow(-1) });
        const periodEnd = sub.currentPeriodEnd;
        const { db, deps } = dispatchDeps({ subscriptions: [sub], checkoutSessions: [mpSession("approved")] });

        await dispatchWebhookEvent(
            event({ type: "subscription.payment_completed", subscriptionId: NEW_SUB, amount: PRORATION, currency: "ARS", captureId: "mp-recurring-short" }),
            deps,
            "mercadopago",
        );

        // Proration only covers up to the current period end: nothing past it.
        expect(db.find("subscriptions", NEW_SUB)!.currentPeriodEnd).toEqual(periodEnd);
    });
});

// ==================== Path 1: activation webhook gate on upgrades ====================

describe("upgrade activation needs authorization AND a paid proration (either order)", () => {
    const PRORATION = 7.5;
    const OLD_SESSION = { _id: "0000000000000000000000c0", tenantId: SYSTEM, kind: "recurring", targetModel: "Subscription", targetId: OLD_SUB, provider: "mercadopago", providerSessionId: "preapproval-old", status: "approved" };

    function tables(provider: "mercadopago" | "paypal"): MemoryTables {
        return {
            subscriptions: [
                makeSub({ _id: OLD_SUB, price: 10, currency: "ARS", currentPeriodEnd: daysFromNow(10) }),
                makeSub({
                    price: 20, currency: "ARS", planId: "0000000000000000000000e2", status: "payment_session_pending",
                    currentPeriodStart: daysFromNow(-20), currentPeriodEnd: daysFromNow(10),
                    meta: { proratedAmount: PRORATION, daysRemaining: 10, totalDays: 30 },
                }),
            ],
            checkoutSessions: [
                { ...OLD_SESSION, provider },
                { _id: "0000000000000000000000c9", tenantId: SYSTEM, kind: "recurring", targetModel: "Subscription", targetId: NEW_SUB, provider, providerSessionId: "PROV-NEW", status: "pending" },
            ],
            tenants: [makeTenant({ status: "paused" })],
        };
    }

    const authorized = () => event({ type: "subscription.activated", providerSubscriptionId: "PROV-NEW" });
    const prorationPaid = (provider: "mercadopago" | "paypal") =>
        event({
            type: "subscription.payment_completed",
            ...(provider === "paypal" ? { providerSubscriptionId: "PROV-NEW" } : { subscriptionId: NEW_SUB }),
            amount: PRORATION,
            currency: "ARS",
            captureId: `${provider}-proration-1`,
        });

    it.each(["mercadopago", "paypal"] as const)("%s: authorization first waits; the proration payment then activates", async (provider) => {
        const { db, deps } = dispatchDeps(tables(provider));

        const first = await dispatchWebhookEvent(authorized(), deps, provider);
        expect(first.message).toMatch(/awaiting|once the proration payment/i);
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("payment_session_pending");
        expect(db.find("checkoutSessions", "0000000000000000000000c9")!.status).toBe("approved");
        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("active");
        expect(db.find("tenants", TENANT)!.status).toBe("paused");

        await dispatchWebhookEvent(prorationPaid(provider), deps, provider);

        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("active");
        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("cancelled");
        expect(db.find("tenants", TENANT)!.status).toBe("active");
    });

    it.each(["mercadopago", "paypal"] as const)("%s: payment first waits; the authorization then activates", async (provider) => {
        const { db, deps } = dispatchDeps(tables(provider));

        await dispatchWebhookEvent(prorationPaid(provider), deps, provider);
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("pending_activation");
        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("active");

        await dispatchWebhookEvent(authorized(), deps, provider);

        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("active");
        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("cancelled");
    });

    it("an unpaid proration invoice (short amount) never activates", async () => {
        const { db, deps } = dispatchDeps(tables("mercadopago"));
        await dispatchWebhookEvent(authorized(), deps, "mercadopago");
        await dispatchWebhookEvent({ ...prorationPaid("mercadopago"), amount: 1 }, deps, "mercadopago");
        expect(db.find("subscriptions", NEW_SUB)!.status).not.toBe("active");
        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("active");
    });

    // Regression: `meta.proratedAmount` stays after activation; a charge on a
    // later-suspended upgrade must not supersede the tenant's newer subscription.
    it.each(["mercadopago", "paypal"] as const)("%s: a charge on a suspended former upgrade never supersedes the newer active subscription", async (provider) => {
        const t = tables(provider);
        t.subscriptions = [
            makeSub({ _id: OLD_SUB, price: 10, currency: "ARS", currentPeriodEnd: daysFromNow(20) }),
            makeSub({
                price: 20, currency: "ARS", planId: "0000000000000000000000e2", status: "suspended",
                currentPeriodStart: daysFromNow(-40), currentPeriodEnd: daysFromNow(-10),
                meta: { proratedAmount: PRORATION, daysRemaining: 10, totalDays: 30 },
            }),
        ];
        t.checkoutSessions = t.checkoutSessions!.map((row) => (row.targetId === NEW_SUB ? { ...row, status: "approved" } : row));
        const { db, deps } = dispatchDeps(t);

        await dispatchWebhookEvent({ ...prorationPaid(provider), amount: 20, captureId: `${provider}-retry-1` }, deps, provider);

        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("active");
        expect(db.find("subscriptions", OLD_SUB)!.meta).not.toHaveProperty("pendingProviderCancel");
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("suspended");
        expect(db.tables.invoices).toEqual([expect.objectContaining({ subscriptionId: NEW_SUB, status: "paid", amountDue: 20 })]);
    });

    it("a new subscription (no proration) still activates on the authorization alone (unchanged)", async () => {
        const { db, deps } = dispatchDeps({
            subscriptions: [makeSub({ status: "payment_session_pending" })],
            checkoutSessions: [{ _id: "0000000000000000000000c9", tenantId: SYSTEM, kind: "recurring", targetModel: "Subscription", targetId: NEW_SUB, provider: "mercadopago", providerSessionId: "PROV-NEW", status: "pending" }],
            tenants: [makeTenant({ status: "paused" })],
        });
        await dispatchWebhookEvent(authorized(), deps, "mercadopago");
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("active");
    });
});

// ==================== Failed / pending payments and re-sent activations ====================

describe("failed payments never strand or bypass an upgrade; re-sent activations never resurrect", () => {
    const PRORATION = 7.5;
    const UPGRADE_SESSION = "0000000000000000000000c9";

    function upgradeTables(provider: "mercadopago" | "paypal", sessionStatus = "pending"): MemoryTables {
        return {
            subscriptions: [
                makeSub({ _id: OLD_SUB, price: 10, currency: "ARS", currentPeriodEnd: daysFromNow(10) }),
                makeSub({
                    price: 20, currency: "ARS", planId: "0000000000000000000000e2", status: "payment_session_pending",
                    currentPeriodStart: daysFromNow(-20), currentPeriodEnd: daysFromNow(10),
                    meta: { proratedAmount: PRORATION, daysRemaining: 10, totalDays: 30 },
                }),
            ],
            checkoutSessions: [
                { _id: "0000000000000000000000c0", tenantId: SYSTEM, kind: "recurring", targetModel: "Subscription", targetId: OLD_SUB, provider, providerSessionId: "PROV-OLD", status: "approved" },
                { _id: UPGRADE_SESSION, tenantId: SYSTEM, kind: "recurring", targetModel: "Subscription", targetId: NEW_SUB, provider, providerSessionId: "PROV-NEW", status: sessionStatus },
            ],
            tenants: [makeTenant({ status: "active" })],
        };
    }

    const authorized = (id = "PROV-NEW") => event({ type: "subscription.activated", providerSubscriptionId: id });
    const subRef = (provider: "mercadopago" | "paypal") =>
        provider === "paypal" ? { providerSubscriptionId: "PROV-NEW" } : { subscriptionId: NEW_SUB };
    const prorationFailed = (provider: "mercadopago" | "paypal") =>
        event({ type: "subscription.payment_failed", ...subRef(provider), amount: PRORATION, currency: "ARS" });
    const prorationPaid = (provider: "mercadopago" | "paypal") =>
        event({ type: "subscription.payment_completed", ...subRef(provider), amount: PRORATION, currency: "ARS", captureId: `${provider}-pr-ok` });

    it.each(["mercadopago", "paypal"] as const)("%s A: failed proration, then authorization => still not active, old plan kept", async (provider) => {
        const { db, deps } = dispatchDeps(upgradeTables(provider));

        await dispatchWebhookEvent(prorationFailed(provider), deps, provider);
        const afterFail = db.find("subscriptions", NEW_SUB)!;
        expect(afterFail.status).toBe("payment_session_pending");
        expect(afterFail.meta).toEqual(expect.objectContaining({ lastPaymentFailure: expect.objectContaining({ type: "subscription.payment_failed" }) }));

        await dispatchWebhookEvent(authorized(), deps, provider);

        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("payment_session_pending");
        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("active");
    });

    it.each(["mercadopago", "paypal"] as const)("%s B: authorization, failed attempt, then paid proration => active", async (provider) => {
        const { db, deps } = dispatchDeps(upgradeTables(provider));

        await dispatchWebhookEvent(authorized(), deps, provider);
        await dispatchWebhookEvent(prorationFailed(provider), deps, provider);
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("payment_session_pending");

        await dispatchWebhookEvent(prorationPaid(provider), deps, provider);

        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("active");
        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("cancelled");
    });

    it.each(["mercadopago", "paypal"] as const)("%s: a re-sent authorization on a suspended former upgrade never supersedes the newer active one", async (provider) => {
        const t = upgradeTables(provider, "approved");
        t.subscriptions = [
            makeSub({ _id: OLD_SUB, price: 10, currency: "ARS", currentPeriodEnd: daysFromNow(20) }),
            makeSub({ price: 20, currency: "ARS", status: "suspended", meta: { proratedAmount: PRORATION } }),
        ];
        const { db, deps } = dispatchDeps(t);

        const result = await dispatchWebhookEvent(authorized(), deps, provider);

        expect(result.status).toBe("ignored");
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("suspended");
        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("active");
        expect(db.find("subscriptions", OLD_SUB)!.meta).not.toHaveProperty("pendingProviderCancel");
    });

    it("a re-sent authorization on a suspended former (non-upgrade) subscription is refused while another is active", async () => {
        const t = upgradeTables("paypal", "approved");
        t.subscriptions = [makeSub({ _id: OLD_SUB, currentPeriodEnd: daysFromNow(20) }), makeSub({ status: "suspended" })];
        const { db, deps } = dispatchDeps(t);
        await dispatchWebhookEvent(authorized(), deps, "paypal");
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("suspended");
        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("active");
    });

    it("a re-sent authorization on an ended subscription is ignored", async () => {
        const t = upgradeTables("paypal", "approved");
        t.subscriptions = [makeSub({ _id: OLD_SUB }), makeSub({ status: "cancelled" })];
        const { db, deps } = dispatchDeps(t);
        expect((await dispatchWebhookEvent(authorized(), deps, "paypal")).status).toBe("ignored");
        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("active");
    });

    it("a pending activation refuses when the tenant has a NEWER active subscription", async () => {
        const t = upgradeTables("paypal");
        t.subscriptions = [
            makeSub({ _id: OLD_SUB, createdAt: daysFromNow(-1) }),
            makeSub({ status: "pending_activation", createdAt: daysFromNow(-30) }),
        ];
        const { db, deps } = dispatchDeps(t);
        expect((await dispatchWebhookEvent(authorized(), deps, "paypal")).status).toBe("ignored");
        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("active");
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("pending_activation");
    });

    // Regression (hole): MP re-sends `authorized` after every charge attempt,
    // paid or not; a suspended row must not come back without money.
    it.each(["mercadopago", "paypal"] as const)("%s: suspended + authorization without a covering payment stays suspended", async (provider) => {
        const t = upgradeTables(provider, "approved");
        t.subscriptions = [makeSub({ status: "suspended", currentPeriodEnd: daysFromNow(-2) })];
        t.tenants = [makeTenant({ status: "paused" })];
        const { db, deps } = dispatchDeps(t);
        await dispatchWebhookEvent(authorized(), deps, provider);
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("suspended");
        expect(db.find("tenants", TENANT)!.status).toBe("paused");
    });

    it.each(["mercadopago", "paypal"] as const)("%s: suspended + a full payment covering the period => active, tenant unpaused", async (provider) => {
        const t = upgradeTables(provider, "approved");
        t.subscriptions = [makeSub({ status: "suspended", currentPeriodEnd: daysFromNow(-2) })];
        t.tenants = [makeTenant({ status: "paused" })];
        const { db, deps } = dispatchDeps(t);
        await dispatchWebhookEvent(
            event({ type: "subscription.payment_completed", ...subRef(provider), amount: 10, currency: "USD", captureId: `${provider}-recover` }),
            deps,
            provider,
        );
        const sub = db.find("subscriptions", NEW_SUB)!;
        expect(sub.status).toBe("active");
        expect((sub.currentPeriodEnd as Date).getTime()).toBeGreaterThan(Date.now());
        expect(db.find("tenants", TENANT)!.status).toBe("active");
    });

    it("a failed FIRST payment leaves a new subscription pending", async () => {
        const t = upgradeTables("paypal");
        t.subscriptions = [makeSub({ status: "pending_activation" })];
        const { db, deps } = dispatchDeps(t);
        await dispatchWebhookEvent(event({ type: "subscription.payment_failed", providerSubscriptionId: "PROV-NEW" }), deps, "paypal");
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("pending_activation");
    });

    it.each(["subscription.payment_failed", "subscription.suspended"] as const)("%s on an ACTIVE subscription still suspends it", async (type) => {
        const t = upgradeTables("paypal", "approved");
        t.subscriptions = [makeSub({ status: "active" })];
        const { db, deps } = dispatchDeps(t);
        const result = await dispatchWebhookEvent(event({ type, providerSubscriptionId: "PROV-NEW" }), deps, "paypal");
        expect(result.status).toBe("processed");
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("suspended");
    });

    it("a failure on an ended subscription changes nothing", async () => {
        const t = upgradeTables("mercadopago", "approved");
        t.subscriptions = [makeSub({ status: "cancelled" })];
        const { db, deps } = dispatchDeps(t);
        await dispatchWebhookEvent(event({ type: "subscription.payment_failed", subscriptionId: NEW_SUB }), deps, "mercadopago");
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("cancelled");
    });
});

// ==================== C. superseded subscriptions ====================

describe("C — superseded subscription on upgrade", () => {
    function sessions(): Row[] {
        return [
            { _id: "0000000000000000000000c0", tenantId: SYSTEM, targetModel: "Subscription", targetId: OLD_SUB, provider: "paypal", providerSessionId: "I-OLD", merchantAccountId: "0000000000000000000000d0", status: "approved" },
            { _id: "0000000000000000000000c1", tenantId: SYSTEM, targetModel: "Subscription", targetId: NEW_SUB, provider: "paypal", providerSessionId: "I-NEW", merchantAccountId: "0000000000000000000000d0", status: "pending" },
        ];
    }

    it("activation marks the old subscription for provider cancellation (not a DB-only cancel)", async () => {
        const { db, deps } = dispatchDeps({
            subscriptions: [
                makeSub({ _id: OLD_SUB, price: 10, currentPeriodEnd: daysFromNow(10) }),
                makeSub({ _id: NEW_SUB, price: 20, planId: "0000000000000000000000e2", status: "pending_activation" }),
            ],
            checkoutSessions: sessions(),
            tenants: [makeTenant()],
        });

        await dispatchWebhookEvent(event({ type: "subscription.activated", providerSubscriptionId: "I-NEW" }), deps, "paypal");

        const old = db.find("subscriptions", OLD_SUB)!;
        expect(old.status).toBe("cancelled");
        expect(old.meta).toEqual(expect.objectContaining({ pendingProviderCancel: expect.objectContaining({ supersededBy: NEW_SUB }) }));
        expect(db.find("subscriptions", NEW_SUB)!.status).toBe("active");
    });

    it("a charge on a cancelled (superseded) subscription is recorded but never advances its period; flagged for refund review", async () => {
        const periodEnd = daysFromNow(-1);
        const { db, deps } = dispatchDeps({
            subscriptions: [makeSub({ _id: OLD_SUB, status: "cancelled", currentPeriodEnd: periodEnd })],
            checkoutSessions: sessions(),
        });

        await dispatchWebhookEvent(
            event({ type: "subscription.payment_completed", providerSubscriptionId: "I-OLD", amount: 10, currency: "USD", captureId: "SALE-AFTER-CANCEL" }),
            deps,
            "paypal",
        );

        const old = db.find("subscriptions", OLD_SUB)!;
        expect(old.status).toBe("cancelled");
        expect(old.currentPeriodEnd).toEqual(periodEnd);
        expect(db.tables.transactions).toHaveLength(1);
        expect(db.tables.auditLogs).toEqual([
            expect.objectContaining({ action: "billing.payment.refund_review", targetModel: "Subscription", targetId: OLD_SUB }),
        ]);
    });

    it("a charge without an id is refused before the subscription changes", async () => {
        const { db, deps } = dispatchDeps({
            subscriptions: [makeSub({ _id: OLD_SUB, status: "payment_session_pending" })],
            checkoutSessions: sessions(),
        });

        await expect(
            dispatchWebhookEvent(
                event({ type: "subscription.payment_completed", providerSubscriptionId: "I-OLD", amount: 10, currency: "USD" }),
                deps,
                "paypal",
            ),
        ).rejects.toThrow("no charge id");

        expect(db.find("subscriptions", OLD_SUB)!.status).toBe("payment_session_pending");
        expect(deps.secureBroadcast).not.toHaveBeenCalled();
    });

    describe("a redelivered charge whose invoice was deleted", () => {
        const charge = (providerEventId: string) =>
            event({ type: "subscription.payment_completed", providerSubscriptionId: "I-OLD", amount: 10, currency: "USD", captureId: "SALE-1", providerEventId });

        async function recordThenDeleteInvoice(status: string) {
            const run = dispatchDeps({ subscriptions: [makeSub({ _id: OLD_SUB, status })], checkoutSessions: sessions() });
            await dispatchWebhookEvent(charge("evt-1"), run.deps, "paypal");
            run.db.tables.invoices = [];
            return run;
        }

        // Throwing answers non-2xx, and no retry can bring the invoice back.
        it("is acknowledged as an error, with no new invoice, transaction or paid period", async () => {
            const { db, deps } = await recordThenDeleteInvoice("active");
            const periodEnd = db.find("subscriptions", OLD_SUB)!.currentPeriodEnd;

            const result = await dispatchWebhookEvent(charge("evt-2"), deps, "paypal");

            expect(result).toEqual(expect.objectContaining({ status: "error", message: expect.stringContaining("Invoice not found") }));
            expect(result.retryable).toBeUndefined();
            expect(db.tables.invoices).toEqual([]);
            expect(db.tables.transactions).toHaveLength(1);
            expect(db.find("subscriptions", OLD_SUB)!.currentPeriodEnd).toEqual(periodEnd);
        });

        it("on an ended subscription still leaves the refund-review flag", async () => {
            const { db, deps } = await recordThenDeleteInvoice("cancelled");
            db.tables.auditLogs = [];

            const result = await dispatchWebhookEvent(charge("evt-2"), deps, "paypal");

            expect(result.status).toBe("error");
            expect(db.tables.auditLogs).toEqual([
                expect.objectContaining({ action: "billing.payment.refund_review", targetId: OLD_SUB }),
            ]);
        });
    });
});
