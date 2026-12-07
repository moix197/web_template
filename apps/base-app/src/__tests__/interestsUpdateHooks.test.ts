/**
 * interests: accepting / declining an application records who answered and
 * when, inside the update write (forms.update.beforeUpdate, as /api/update
 * runs it). afterUpdate addValue output is never saved.
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

import { runConfigActions } from "@moix197/helpers/server";
import interests from "@/data/config/interests";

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

async function updateInterest(data: Record<string, unknown>) {
    const getCb = vi.fn();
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

    it.each([{ status: "pending" }, { note: "unrelated" }])("an update without an answer (%o) leaves them untouched", async (data) => {
        const values = await updateInterest(data);
        expect(values).not.toHaveProperty("respondedAt");
        expect(values).not.toHaveProperty("respondedBy");
        expect(values).not.toHaveProperty("respondedByDisplay");
    });

    it("afterUpdate no longer declares an addValue (its output was discarded)", () => {
        expect(interests.forms.update.afterUpdate.map((hook) => hook.type)).not.toContain("addValue");
    });
});
