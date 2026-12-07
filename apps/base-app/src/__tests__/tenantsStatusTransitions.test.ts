/**
 * Tenant status on the generic update routes. Regression: the field was an
 * `updateToggle` validated as boolean, which can't be stored in the
 * active|inactive|paused enum. It is now a guarded select, and `paused` (the
 * billing freeze) can't be entered or left by hand: the tenants category is
 * exempt from assertTenantActive, so a frozen tenant could otherwise unfreeze
 * itself.
 */
import { describe, it, expect, vi } from "vitest";
import { runConfigActions } from "@moix197/helpers/server";
import { LifecycleStatusValues, readPropertyStrict } from "@moix197/helpers";
import type { HookReadArgs } from "@moix197/server-helpers";
import tenants from "@/data/config/tenants";

const TENANT_ID = "64b000000000000000000001";

type Row = Record<string, unknown>;

function makeTenant(overrides: Row = {}): Row {
    return { _id: TENANT_ID, name: "Studio", industry: "weddings", status: "active", ...overrides };
}

const user = { userTenant: { _id: "64b0000000000000000000u1", tenantId: { _id: TENANT_ID } } };
const updateForm = tenants.forms.update;

function updateTenantStatus(doc: Row, newStatus: unknown) {
    const getCb = vi.fn(async ({ data }: HookReadArgs) =>
        String(readPropertyStrict(data, "_id")) === String(doc._id) ? doc : null,
    );
    const run = runConfigActions({
        config: updateForm.beforeUpdate,
        values: { status: newStatus, _id: TENANT_ID, tenantId: TENANT_ID },
        changedFields: ["status"],
        user,
        getCb,
        models: {},
    });
    return { run, getCb };
}

describe("tenants status field", () => {
    it("is a string select over the model enum, not a boolean toggle", () => {
        const field = updateForm.values.find((f) => f.name === "status");
        expect(field?.type).toBe("select");
        expect(field?.validation).not.toBe("boolean");
        if (!field || !("options" in field)) throw new Error("status select not found");
        expect(field.options.map((o) => o.value)).toEqual([...LifecycleStatusValues]);
    });

    it.each([
        ["inactive", "active"],
        ["active", "inactive"],
        ["active", "active"],
    ])("allows %s -> %s", async (from, to) => {
        const { run } = updateTenantStatus(makeTenant({ status: from }), to);
        await expect(run).resolves.toEqual(
            expect.objectContaining({ resultValues: expect.objectContaining({ status: to }) }),
        );
    });

    it.each([
        ["paused", "active"],
        ["paused", "inactive"],
        ["active", "paused"],
        ["inactive", "paused"],
        ["active", true],
    ])("rejects %s -> %s (billing freeze is not hand-editable)", async (from, to) => {
        const { run } = updateTenantStatus(makeTenant({ status: from }), to);
        await expect(run).rejects.toThrow("This workspace status change is not allowed.");
    });
});
