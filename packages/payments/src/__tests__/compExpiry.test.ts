/**
 * Comps end on their own at `meta.compedBy.until` through the cancel-expired
 * job (same end state as a normally expired subscription), never through
 * `cancelAt`, so the 48h-before-cancelAt provider cancellation never fires
 * for a comp. A real payment clears the marker.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cancelExpiredSubscriptions } from "../helpers/subscriptionLifecycle";
import {
    getExpiredSubscriptionsQuery,
    getSubscriptionsPendingPayPalCancellationQuery,
} from "../helpers/subscriptionQueries";
import { paidRenewalFields } from "../helpers/periods";
import { isRecord, type DbFilter, type SubscriptionDoc, type UpdateItemFromDb } from "../documents";
import { mockGetDataFromDb } from "./fakeDb";

vi.mock("@moix197/i18n/server", () => ({ resolveTenantLanguage: () => "en" }));
vi.mock("@moix197/server-helpers", () => ({
    resolveRecipients: vi.fn().mockResolvedValue([]),
    getUserDisplay: vi.fn().mockResolvedValue({ name: "T", email: "t@t.com" }),
}));

const SYSTEM = "64b000000000000000000009";
const UNTIL = new Date("2027-03-01T00:00:00Z");

type Row = Record<string, unknown>;

function makeCompedSubscription(overrides: Partial<SubscriptionDoc> = {}): SubscriptionDoc & Row {
    return {
        _id: "64b0000000000000000000b1",
        tenantId: SYSTEM,
        parentModel: "Tenant",
        parent_id: "64b0000000000000000000aa",
        status: "active",
        cancelAt: null,
        paypalCancelledAt: null,
        meta: { compedBy: { userId: "64b0000000000000000000e1", until: UNTIL } },
        ...overrides,
    };
}

const getPath = (row: Row, path: string) =>
    path.split(".").reduce<unknown>((acc, k) => (isRecord(acc) ? acc[k] : undefined), row);

/** Mongo-ish matcher: dotted paths, $or, $lte, $ne (incl. missing fields). */
function matches(row: Row, filter: DbFilter): boolean {
    return Object.entries(filter).every(([key, cond]) => {
        if (key === "$or") return Array.isArray(cond) && cond.some((f) => isRecord(f) && matches(row, f));
        const value = getPath(row, key);
        if (isRecord(cond) && !(cond instanceof Date)) {
            const lte = cond.$lte;
            if ("$lte" in cond && !(value instanceof Date && lte instanceof Date && value <= lte)) return false;
            if ("$ne" in cond && value === cond.$ne) return false;
            return true;
        }
        return value === cond || (value == null && cond == null);
    });
}

function runExpiryJob(rows: Row[]) {
    const deps = {
        getDataFromDb: mockGetDataFromDb(async ({ data }) => rows.filter((r) => matches(r, data))),
        updateItemFromDb: vi.fn<UpdateItemFromDb>().mockResolvedValue({}),
        secureBroadcast: vi.fn().mockResolvedValue(undefined),
        initializePaymentProvider: vi.fn(),
        sendEmails: vi.fn(),
        models: {},
        systemTenantId: SYSTEM,
    };
    return cancelExpiredSubscriptions(deps).then(() => deps);
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
    vi.useRealTimers();
});

describe("comp expiry", () => {
    it("keeps a comp active before its end date", async () => {
        vi.setSystemTime(new Date("2027-02-28T23:59:00Z"));
        const deps = await runExpiryJob([makeCompedSubscription()]);
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("cancels a comp once its end date passes, like a normally expired subscription", async () => {
        vi.setSystemTime(new Date("2027-03-01T00:01:00Z"));
        const deps = await runExpiryJob([makeCompedSubscription()]);
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "subscriptions",
                customUpdateField: { $set: expect.objectContaining({ status: "cancelled" }) },
                // pinned + compare-and-set on the status and end dates read
                filterValues: { tenantId: SYSTEM, status: "active", cancelAt: null, "meta.compedBy.until": UNTIL },
            }),
        );
    });

    it("never matches the 48h provider-cancellation job (no cancelAt)", () => {
        vi.setSystemTime(new Date("2027-02-28T00:00:00Z"));
        const query = getSubscriptionsPendingPayPalCancellationQuery(SYSTEM);
        expect(matches(makeCompedSubscription(), query)).toBe(false);
    });

    it("leaves trial comps to expireTrials (which also freezes the tenant)", () => {
        vi.setSystemTime(new Date("2027-03-02T00:00:00Z"));
        const trialComp = makeCompedSubscription({
            meta: { compedBy: { until: UNTIL }, trial: { isTrial: true, endDate: UNTIL } },
        });
        expect(matches(trialComp, getExpiredSubscriptionsQuery(SYSTEM))).toBe(false);
    });

    it("a real payment clears the marker, so the comp no longer expires the subscription", () => {
        vi.setSystemTime(new Date("2027-03-02T00:00:00Z"));
        const renewed = makeCompedSubscription();
        renewed.meta = { ...renewed.meta, compedBy: paidRenewalFields(renewed, new Date()).meta.compedBy };
        expect(renewed.meta.compedBy).toBeNull();
        expect(matches(renewed, getExpiredSubscriptionsQuery(SYSTEM))).toBe(false);
    });

    it("still expires subscriptions by cancelAt", () => {
        vi.setSystemTime(new Date("2027-03-02T00:00:00Z"));
        const sub = makeCompedSubscription({ meta: {}, cancelAt: new Date("2027-03-01T00:00:00Z") });
        expect(matches(sub, getExpiredSubscriptionsQuery(SYSTEM))).toBe(true);
    });
});
