/**
 * Lifecycle jobs write status with a compare-and-set; when it matches nothing
 * (another writer moved the row first) no side effect runs: no tenant sync,
 * broadcast, email or count.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
    activateScheduledSubscriptions,
    cancelExpiredSubscriptions,
    cleanupDuplicateActiveSubscriptions,
    expireTrials,
} from "../helpers/subscriptionLifecycle";
import type { GetDataFromDb, UpdateItemFromDb } from "../documents";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));

const SYSTEM = "000000000000000000000001";
const TENANT = "0000000000000000000000aa";
const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

function makeSub(overrides: Record<string, unknown> = {}) {
    return {
        _id: "0000000000000000000000b1", tenantId: SYSTEM, parentModel: "Tenant", parent_id: TENANT,
        planId: "0000000000000000000000e1", price: 10, currency: "USD", interval: "month", intervalCount: 1,
        status: "active", createdAt: daysFromNow(-30), meta: {},
        ...overrides,
    };
}

/** Reads return `rows` for subscriptions; every write matches nothing (lost the CAS). */
function setup(rows: unknown[]) {
    const getDataFromDb = vi.fn(async ({ category }: { category: string }) => (category === "subscriptions" ? rows : [])) as unknown as GetDataFromDb;
    const updateItemFromDb = vi.fn().mockResolvedValue({ matchedCount: 0 }) as unknown as UpdateItemFromDb;
    const deps = {
        getDataFromDb,
        updateItemFromDb,
        initializePaymentProvider: vi.fn(),
        secureBroadcast: vi.fn().mockResolvedValue(undefined),
        sendEmails: vi.fn().mockResolvedValue(undefined),
        addItemToDb: vi.fn(),
        models: {},
        systemTenantId: SYSTEM,
    };
    return deps;
}

beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("lifecycle side effects run only after a matched write", () => {
    it("cancel-expired: no broadcast, not counted", async () => {
        const deps = setup([makeSub({ cancelAt: daysFromNow(-1) })]);
        const result = await cancelExpiredSubscriptions(deps);
        expect(deps.secureBroadcast).not.toHaveBeenCalled();
        expect(result.processed).toBe(0);
    });

    it("activate-scheduled (free plan): no tenant sync, no broadcast, not counted", async () => {
        const deps = setup([makeSub({ status: "scheduled", price: 0, scheduledActivationDate: daysFromNow(-1) })]);
        const result = await activateScheduledSubscriptions(deps);
        expect(deps.updateItemFromDb).toHaveBeenCalledTimes(1);
        expect(deps.secureBroadcast).not.toHaveBeenCalled();
        expect(result.processed).toBe(0);
    });

    it("expire-trials: CAS also on the trial markers; on a miss no freeze and no email", async () => {
        const tenant = { _id: TENANT, name: "Acme", slug: "acme" };
        const deps = setup([makeSub({ parent_id: tenant, billToDisplay: { name: "O", email: "o@acme.test" }, meta: { trial: { isTrial: true, endDate: daysFromNow(-1) } } })]);
        const result = await expireTrials(deps);
        expect(deps.updateItemFromDb).toHaveBeenCalledTimes(1);
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                filterValues: expect.objectContaining({ status: "active", "meta.trial.isTrial": true, "meta.trial.expiredAt": null }),
            })
        );
        expect(deps.sendEmails).not.toHaveBeenCalled();
        expect(result).toEqual(expect.objectContaining({ subscriptionsCancelled: 0, tenantsFrozen: 0 }));
    });

    it("cleanup-duplicates: a duplicate no longer active is not counted", async () => {
        const deps = setup([
            makeSub({ _id: "0000000000000000000000b2", createdAt: daysFromNow(-1) }),
            makeSub({ _id: "0000000000000000000000b3", createdAt: daysFromNow(-60) }),
        ]);
        const result = await cleanupDuplicateActiveSubscriptions(deps);
        expect(result.processed).toBe(0);
    });
});
