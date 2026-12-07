/**
 * expenses forms.update.beforeUpdate keeps periodMonth / vendorDisplay in sync
 * on update, run through the hook engine as /api/update runs it.
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

import { runConfigActions } from "@moix197/helpers/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { listValidatedChangedFields } from "@moix197/server-helpers/src/routeHelpers";
import expenses from "@/data/config/expenses";

const TENANT_ID = "64b000000000000000000001";
const EXPENSE_ID = "64b0000000000000000000e1";
const VENDOR_ID = "64b0000000000000000000c1";
const user = { userTenant: { _id: "64b0000000000000000000a1", tenantId: { _id: TENANT_ID } } };

function updateExpense(data: Record<string, unknown>) {
    const getCb = vi.fn().mockResolvedValue({ _id: VENDOR_ID, displayName: "Acme", email: "acme@example.com" });
    const result = runConfigActions({
        config: expenses.forms.update.beforeUpdate,
        values: { ...data, _id: EXPENSE_ID, tenantId: TENANT_ID },
        changedFields: Object.keys(data),
        user,
        getCb,
        models: {},
    });
    return { getCb, result };
}

describe("expenses update hooks", () => {
    it("recomputes periodMonth when incurredAt changes", async () => {
        const { getCb, result } = updateExpense({ incurredAt: "2026-04-15T00:00:00.000Z" });
        const { resultValues } = await result;
        expect(resultValues.periodMonth).toBe("2026-04");
        expect(getCb).not.toHaveBeenCalled();
    });

    it("refreshes vendorDisplay when the vendor changes", async () => {
        const { getCb, result } = updateExpense({ vendor: VENDOR_ID });
        const { resultValues } = await result;
        expect(getCb).toHaveBeenCalledWith(expect.objectContaining({ category: "contacts", data: { _id: VENDOR_ID } }));
        expect(resultValues.vendorDisplay).toEqual({ name: "Acme", email: "acme@example.com" });
    });

    it("a vendor key that did not reach the validated values skips the lookup instead of failing", async () => {
        const getCb = vi.fn().mockResolvedValue({ displayName: "Other" });
        const { resultValues } = await runConfigActions({
            config: expenses.forms.update.beforeUpdate,
            values: { title: "Renamed", _id: EXPENSE_ID, tenantId: TENANT_ID },
            changedFields: ["title", "vendor"],
            user,
            getCb,
            models: {},
        });
        expect(getCb).not.toHaveBeenCalled();
        expect(resultValues).not.toHaveProperty("vendorDisplay");
    });

    it("a vendor key stripped by field permissions does not trigger the vendor hooks", async () => {
        const sent = { title: "Renamed", vendor: VENDOR_ID };
        // As /api/update runs it: the caller's role may write title but not vendor.
        const validated = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs: { expenses },
            category: "expenses",
            values: sent,
            validFields: expenses.forms.update.values.filter((f) => f.name !== "vendor"),
            valueType: "update",
        });
        const getCb = vi.fn().mockResolvedValue({ displayName: "Other" });

        const { resultValues } = await runConfigActions({
            config: expenses.forms.update.beforeUpdate,
            values: { ...validated, _id: EXPENSE_ID, tenantId: TENANT_ID },
            changedFields: listValidatedChangedFields(sent, validated),
            user,
            getCb,
            models: {},
        });

        expect(getCb).not.toHaveBeenCalled();
        expect(resultValues).not.toHaveProperty("vendor");
        expect(resultValues).not.toHaveProperty("vendorDisplay");
    });

    it('the update form rejects vendor: "" (required)', () => {
        expect(() =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs: { expenses },
                category: "expenses",
                values: { vendor: "" },
                validFields: expenses.forms.update.values,
            }),
        ).toThrow("vendor value is empty");
    });

    it("clearing the vendor (null passes validation) clears vendorDisplay without a lookup", async () => {
        const { getCb, result } = updateExpense({ vendor: null });
        const { resultValues } = await result;
        expect(getCb).not.toHaveBeenCalled();
        expect(resultValues).toEqual(expect.objectContaining({ vendor: null, vendorDisplay: null }));
    });

    it("a title-only update derives nothing and reads nothing", async () => {
        const { getCb, result } = updateExpense({ title: "Renamed" });
        const { resultValues } = await result;
        expect(resultValues.periodMonth).toBeUndefined();
        expect(getCb).not.toHaveBeenCalled();
    });
});
