import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../connection", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));

import { claimRecurringJobRun } from "../recurringJobRuns";

const TENANT_ID = "64b000000000000000000001";
const OCCURRENCE = new Date("2026-03-25T04:00:00Z");

function makeRunModel() {
    return { findOneAndUpdate: vi.fn() };
}

describe("claimRecurringJobRun", () => {
    let runModel: ReturnType<typeof makeRunModel>;

    beforeEach(() => {
        runModel = makeRunModel();
    });

    it("claims when the stale record is advanced", async () => {
        runModel.findOneAndUpdate.mockResolvedValue({ lastRunAt: new Date("2026-03-25T03:45:00Z") });

        await expect(
            claimRecurringJobRun({ tenantId: TENANT_ID, key: "subscriptions:cancel-paypal", occurrence: OCCURRENCE, runModel })
        ).resolves.toBe(true);

        const [filter, update, options] = runModel.findOneAndUpdate.mock.calls[0]!;
        expect(filter).toEqual(
            expect.objectContaining({
                key: "subscriptions:cancel-paypal",
                $or: [{ lastRunAt: { $lt: OCCURRENCE } }, { lastRunAt: { $exists: false } }],
            })
        );
        expect(String(filter.tenantId)).toBe(TENANT_ID);
        expect(update).toEqual({ $set: { lastRunAt: OCCURRENCE } });
        expect(options).toEqual(expect.objectContaining({ upsert: true }));
    });

    it("claims when the record is inserted for the first time", async () => {
        runModel.findOneAndUpdate.mockResolvedValue(null);
        await expect(
            claimRecurringJobRun({ tenantId: TENANT_ID, key: "k", occurrence: OCCURRENCE, runModel })
        ).resolves.toBe(true);
    });

    it("does not claim when the occurrence already ran (upsert hits the unique index)", async () => {
        runModel.findOneAndUpdate.mockRejectedValue(Object.assign(new Error("E11000 duplicate key"), { code: 11000 }));
        await expect(
            claimRecurringJobRun({ tenantId: TENANT_ID, key: "k", occurrence: OCCURRENCE, runModel })
        ).resolves.toBe(false);
    });

    it("rethrows other database errors", async () => {
        runModel.findOneAndUpdate.mockRejectedValue(new Error("network"));
        await expect(
            claimRecurringJobRun({ tenantId: TENANT_ID, key: "k", occurrence: OCCURRENCE, runModel })
        ).rejects.toThrow("network");
    });
});
