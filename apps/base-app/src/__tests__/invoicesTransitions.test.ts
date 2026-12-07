/**
 * Invoice payment-integrity gate on the generic update routes (/api/update and
 * /api/bulkUpdate both run forms.update.beforeUpdate via updateItemForCaller).
 *
 * Runs the real invoices beforeUpdate config through the hook engine the same
 * way updateItemForCaller does. The DB read used by validateStatusTransition is
 * a DI mock that applies the hook's lookup filter to an in-memory invoice.
 */
import { describe, it, expect, vi } from "vitest";
import { runConfigActions } from "@moix197/helpers/server";
import invoices from "@/data/config/invoices";
import { INVOICE_USER_TRANSITIONS, isRecord, readProperty } from "@moix197/helpers";
import type { HookReadArgs } from "@moix197/server-helpers";
import {
    INVOICE_STATUS_TRANSITIONS,
    isInvoiceTransitionAllowed,
} from "@moix197/payments/src/helpers/invoiceStatus";

const TENANT_ID = "64b000000000000000000001";
const SYSTEM_TENANT_ID = "64b000000000000000000009";
const INVOICE_ID = "64b0000000000000000000c1";

type Row = Record<string, unknown>;

function makeCustomerInvoice(overrides: Row = {}): Row {
    return {
        _id: INVOICE_ID,
        tenantId: TENANT_ID,
        kind: "one_time",
        parentModel: "Plan",
        parent_id: "64b0000000000000000000a1",
        subscriptionId: null,
        status: "pending",
        ...overrides,
    };
}

function makePlatformInvoice(overrides: Row = {}): Row {
    return makeCustomerInvoice({
        tenantId: SYSTEM_TENANT_ID,
        kind: "recurring",
        parentModel: "Subscription",
        parent_id: "64b0000000000000000000b1",
        subscriptionId: "64b0000000000000000000b1",
        ...overrides,
    });
}

function isNinCondition(cond: unknown): cond is { $nin: readonly unknown[] } {
    return typeof cond === "object" && cond !== null && "$nin" in cond && Array.isArray(cond.$nin);
}

/** The hook's lookup filter: always an object here (a string filter fails the test). */
function objectFilter(data: unknown): Row {
    if (!isRecord(data)) throw new Error("expected an object lookup filter");
    return data;
}

/** Applies equality / null / $nin filters like Mongo would. */
function matchesFilter(doc: Row, filter: Row): boolean {
    return Object.entries(filter).every(([key, cond]) => {
        if (cond === null) return doc[key] === null || doc[key] === undefined;
        if (isNinCondition(cond)) return !cond.$nin.includes(doc[key]);
        return String(doc[key]) === String(cond);
    });
}

const user = { userTenant: { _id: "64b0000000000000000000u1", tenantId: { _id: TENANT_ID } } };

function updateInvoiceStatus(doc: Row, newStatus: string, tenantId = TENANT_ID) {
    const getCb = vi.fn(async ({ data }: HookReadArgs) => (matchesFilter(doc, objectFilter(data)) ? doc : null));
    const run = runConfigActions({
        config: invoices.forms.update.beforeUpdate,
        values: { status: newStatus, _id: INVOICE_ID, tenantId },
        changedFields: ["status"],
        user,
        getCb,
        models: {},
    });
    return { run, getCb };
}

describe("invoices status transition guard", () => {
    it.each([
        ["paid", "pending"],
        ["paid", "unpaid"],
        ["paid", "void"],
        ["paid", "failed"],
        ["pending", "refunded"],
        ["unpaid", "refunded"],
        ["pending", "failed"],
        ["void", "paid"],
        ["failed", "paid"],
        ["refunded", "paid"],
        ["refunded", "pending"],
        ["refunded", "void"],
        ["pending", "not-a-status"],
    ])("rejects %s -> %s on a customer invoice", async (from, to) => {
        const { run } = updateInvoiceStatus(makeCustomerInvoice({ status: from }), to);
        await expect(run).rejects.toThrow("This invoice status change is not allowed.");
    });

    it.each([
        ["pending", "paid"],
        ["unpaid", "paid"],
        ["pending", "void"],
        ["unpaid", "void"],
        ["pending", "unpaid"],
        ["unpaid", "pending"],
        ["failed", "void"],
        ["paid", "paid"],
        ["paid", "refunded"],
        ["refunded", "refunded"],
    ])("allows %s -> %s on a tenant-issued customer invoice", async (from, to) => {
        const { run } = updateInvoiceStatus(makeCustomerInvoice({ status: from }), to);
        await expect(run).resolves.toEqual(
            expect.objectContaining({ resultValues: expect.objectContaining({ status: to }) }),
        );
    });

    it("rejects marking a platform (subscription) invoice paid, even by a SYSTEM member", async () => {
        const { run } = updateInvoiceStatus(makePlatformInvoice(), "paid", SYSTEM_TENANT_ID);
        await expect(run).rejects.toThrow();
    });

    it("rejects refunding a paid platform (subscription) invoice by hand", async () => {
        const { run } = updateInvoiceStatus(
            makePlatformInvoice({ status: "paid" }),
            "refunded",
            SYSTEM_TENANT_ID,
        );
        await expect(run).rejects.toThrow();
    });

    it("every manual move is also allowed by the provider-driven state machine", () => {
        for (const [from, targets] of Object.entries(INVOICE_USER_TRANSITIONS)) {
            for (const to of targets) {
                expect(isInvoiceTransitionAllowed(from, to), `${from} -> ${to}`).toBe(true);
            }
        }
        expect(INVOICE_STATUS_TRANSITIONS.refunded).toEqual([]);
    });

    it("offers every status reachable by hand in the status select", () => {
        const statusField = invoices.forms.update.values.find((f) => f.name === "status");
        if (!statusField || !("options" in statusField)) throw new Error("status select not found");
        const options = statusField.options.map((o) => o.value);
        for (const targets of Object.values(INVOICE_USER_TRANSITIONS)) {
            targets.forEach((to) => expect(options).toContain(to));
        }
    });

    it.each([
        ["a recurring invoice", { kind: "recurring" }],
        ["an invoice linked to a subscription", { subscriptionId: "64b0000000000000000000b1" }],
        ["an invoice whose parent is a Subscription", { parentModel: "Subscription" }],
    ])("rejects any manual status change on %s", async (_label, overrides) => {
        const { run } = updateInvoiceStatus(makeCustomerInvoice(overrides), "paid");
        await expect(run).rejects.toThrow();
    });

    it("looks up the invoice scoped to the caller's tenant and to customer invoices", async () => {
        const { run, getCb } = updateInvoiceStatus(makeCustomerInvoice(), "void");
        await run;
        expect(getCb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "invoices",
                data: {
                    _id: INVOICE_ID,
                    tenantId: TENANT_ID,
                    kind: "one_time",
                    subscriptionId: null,
                    parentModel: { $nin: ["Subscription", "Tenant"] },
                },
            }),
        );
    });

    it("a notes-only edit skips the guard (no DB lookup)", async () => {
        const getCb = vi.fn();
        await runConfigActions({
            config: invoices.forms.update.beforeUpdate,
            values: { notes: "hi", _id: INVOICE_ID, tenantId: TENANT_ID },
            changedFields: ["notes"],
            user,
            getCb,
            models: {},
        });
        expect(getCb).not.toHaveBeenCalled();
    });
});

describe("invoices create surface", () => {
    it("exposes no client-writable create fields and no bulk create", () => {
        // forms.create is an empty array: no field definitions to whitelist.
        expect(invoices.forms.create).toEqual([]);
        expect(readProperty(invoices, "allowCreateInBulk")).toBeFalsy();
        expect(invoices.access.tenant.create).toEqual([]);
    });

    it("only status and notes are client-updatable", () => {
        expect(invoices.forms.update.values.map((f) => f.name)).toEqual(["status", "notes"]);
    });
});
