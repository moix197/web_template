/**
 * interests: accepting / declining an application records who answered and
 * when, inside the update write (forms.update.beforeUpdate, as /api/update
 * runs it). afterUpdate addValue output is never saved.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const queue = vi.hoisted(() => ({ addJob: vi.fn() }));
vi.mock("@moix197/queue/server", () => ({ QueueManager: queue }));

import { runConfigActions } from "@moix197/helpers/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import interests from "../../../../../packages/product/weddings/config/interests";

const TENANT_ID = "64b000000000000000000001";
const INTEREST_ID = "64b0000000000000000000f1";
const RESPONDER_ID = "64b0000000000000000000a1";
const user = {
    userTenant: {
        _id: RESPONDER_ID,
        tenantId: { _id: TENANT_ID },
        role: "owner",
        display: { name: "Olivia Owner", email: "olivia@example.com" },
    },
};

beforeEach(() => {
    vi.clearAllMocks();
    queue.addJob.mockResolvedValue(undefined);
});

/** Runs beforeUpdate against a stored interest with `storedStatus`. */
async function updateInterest(data: Record<string, unknown>, storedStatus = "pending") {
    const getCb = vi.fn().mockResolvedValue({ _id: INTEREST_ID, tenantId: TENANT_ID, status: storedStatus });
    const { resultValues } = await runConfigActions({
        config: interests.forms.update.beforeUpdate,
        values: { ...data, _id: INTEREST_ID, tenantId: TENANT_ID },
        changedFields: Object.keys(data),
        user,
        getCb,
        models: {},
    });
    return resultValues;
}

describe("interests update hooks", () => {
    it.each(["accepted", "declined"])("a %s status stores respondedAt / respondedBy / respondedByDisplay", async (status) => {
        const before = Date.now();
        const values = await updateInterest({ status });
        expect(values).toEqual(
            expect.objectContaining({
                status,
                respondedBy: RESPONDER_ID,
                respondedByDisplay: { name: "Olivia Owner", email: "olivia@example.com" },
            }),
        );
        expect(values.respondedAt).toBeInstanceOf(Date);
        expect((values.respondedAt as Date).getTime()).toBeGreaterThanOrEqual(before);
    });

    it("an update without an answer leaves them untouched", async () => {
        const values = await updateInterest({ note: "unrelated" });
        expect(values).not.toHaveProperty("respondedAt");
        expect(values).not.toHaveProperty("respondedBy");
        expect(values).not.toHaveProperty("respondedByDisplay");
    });

    it("afterUpdate no longer declares an addValue (its output was discarded)", () => {
        expect(interests.forms.update.afterUpdate.map((hook) => hook.type)).not.toContain("addValue");
    });

    it.each(["bogus", "", "pending", "withdrawn"])("the update form rejects status %j", (status) => {
        expect(() =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs: { interests },
                category: "interests",
                values: { status },
                validFields: interests.forms.update.values,
                valueType: "update",
            }),
        ).toThrow();
    });

    it.each([
        ["accepted", "accepted"],
        ["declined", "accepted"],
        ["pending", "pending"],
    ])("a %s interest cannot be set to %s; rejected before any hook runs", async (stored, status) => {
        await expect(updateInterest({ status }, stored)).rejects.toThrow(
            "This application status change is not allowed.",
        );
        expect(queue.addJob).not.toHaveBeenCalled();
    });

    it("validates the transition against the stored interest in the caller's tenant", async () => {
        const getCb = vi.fn().mockResolvedValue({ status: "pending" });
        await runConfigActions({
            config: interests.forms.update.beforeUpdate,
            values: { status: "declined", _id: INTEREST_ID, tenantId: TENANT_ID },
            changedFields: ["status"],
            user,
            getCb,
            models: {},
        });
        expect(getCb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "interests", data: { _id: INTEREST_ID, tenantId: TENANT_ID } }),
        );
    });
});
