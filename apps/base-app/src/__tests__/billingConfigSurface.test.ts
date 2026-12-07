/**
 * Client-writable billing fields through the generic CRUD routes. The update
 * whitelist is built from forms.update.values (allowedFieldsForAction), so a
 * field absent here can't be written by /api/update or /api/bulkUpdate.
 * Entitlement-bearing fields (status, price, period, provider ids, links) must
 * stay out; invoices.status is the exception and is guarded by beforeUpdate.
 */
import { describe, it, expect } from "vitest";
import invoices from "@/data/config/invoices";
import transactions from "@/data/config/transactions";
import subscriptions from "@/data/config/subscriptions";
import checkoutSessions from "@/data/config/checkoutSessions";

const updateFields = (cfg: any) => (cfg.forms?.update?.values ?? []).map((f: any) => f.name);

describe("billing configs: client-writable update fields", () => {
    it("transactions: provider-recorded fields are not writable", () => {
        expect(updateFields(transactions)).toEqual(["paymentMethod"]);
    });

    it("transactions: nothing is client-creatable (manual payments only via the audited operator action)", () => {
        const createFields = (transactions as any).forms?.create?.values ?? (transactions as any).forms?.create ?? [];
        expect(createFields).toEqual([]);
    });

    it("subscriptions: nothing is writable", () => {
        expect(updateFields(subscriptions)).toEqual([]);
    });

    it("checkoutSessions: status is not writable", () => {
        expect(updateFields(checkoutSessions)).toEqual([]);
    });

    it("invoices: only guarded status and notes", () => {
        expect(updateFields(invoices)).toEqual(["status", "notes"]);
        expect((invoices.forms.update as any).beforeUpdate[0].type).toBe("validateStatusTransition");
    });

    it("no billing category opts into bulk create", () => {
        for (const cfg of [invoices, transactions, subscriptions, checkoutSessions]) {
            expect((cfg as any).allowCreateInBulk).toBeFalsy();
        }
    });
});
