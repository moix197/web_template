import { describe, it, expect, vi, beforeEach } from "vitest";
import type { DbReadQuery, UpdateItemFromDb } from "../documents";

const getDataFromDb = vi.fn<(query: DbReadQuery) => Promise<unknown[]>>();
vi.mock("@moix197/db/server", () => ({ getDataFromDb: (query: DbReadQuery) => getDataFromDb(query) }));

import { findOrReturnExistingPaymentSession } from "../helpers/deduplication";

const SYSTEM = "64b000000000000000000009";
const SUB_ID = "64b0000000000000000000b1";

function pendingSubscription() {
    return { _id: SUB_ID, tenantId: SYSTEM, parent_id: "64b0000000000000000000aa", status: "pending_activation" };
}

function session(status: string) {
    return { _id: "64b0000000000000000000c1", tenantId: SYSTEM, targetModel: "Subscription", targetId: SUB_ID, status, approvalUrl: "https://pay" };
}

function run(updateItemFromDb?: UpdateItemFromDb) {
    return findOrReturnExistingPaymentSession(
        { type: "subscription", filters: { tenantId: SYSTEM, planId: "64b0000000000000000000d1", parent_id: "64b0000000000000000000aa" }, models: {} },
        { updateItemFromDb },
    );
}

beforeEach(() => {
    getDataFromDb.mockReset();
    vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("findOrReturnExistingPaymentSession", () => {
    // Regression: the checkoutSessions read had no tenantId (cross-tenant by targetId only).
    it("scopes the checkout session lookup to the server tenant", async () => {
        getDataFromDb.mockResolvedValueOnce([pendingSubscription()]).mockResolvedValueOnce([session("pending")]);

        const result = await run();

        expect(result?.shouldCreateNew).toBe(false);
        const sessionQuery = getDataFromDb.mock.calls.find(([q]) => q.category === "checkoutSessions")?.[0];
        expect(sessionQuery?.data).toEqual(expect.objectContaining({ tenantId: SYSTEM, targetId: SUB_ID }));
        for (const [query] of getDataFromDb.mock.calls) {
            expect(query.data).toEqual(expect.objectContaining({ tenantId: SYSTEM }));
        }
    });

    it("creates new without a session read when no pending subscription exists", async () => {
        getDataFromDb.mockResolvedValueOnce([]);

        expect(await run()).toEqual({ shouldCreateNew: true });
        expect(getDataFromDb).toHaveBeenCalledTimes(1);
    });

    it("expires the subscription (tenant-scoped) when its session expired", async () => {
        getDataFromDb.mockResolvedValueOnce([pendingSubscription()]).mockResolvedValueOnce([session("expired")]);
        const updateItemFromDb = vi.fn<UpdateItemFromDb>().mockResolvedValue({ matchedCount: 1 });

        const result = await run(updateItemFromDb);

        expect(result).toEqual(expect.objectContaining({ shouldCreateNew: true }));
        expect(updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "subscriptions", id: SUB_ID, data: { status: "expired" }, filterValues: { tenantId: SYSTEM } }),
        );
    });
});
