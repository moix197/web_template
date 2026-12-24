import { describe, expect, it } from "vitest";
import type { ProductPayments } from "@moix197/helpers";
import { basicModels } from "@/data/models/models";
import { assertPaymentParentNames, resolvePaymentParents } from "@/lib/productPayments";

const OWN = ["repairs", "appointments"];

describe("what the app lets people pay for", () => {
    it("is nothing when the app says nothing", () => {
        expect(resolvePaymentParents(undefined, OWN)).toEqual({ checkout: {}, records: [] });
    });

    it.each<[string, ProductPayments, RegExp]>([
        ["a core category at checkout", { checkoutParents: { Person: "contacts" } }, /"contacts" is not a category of the product/],
        ["a core category as a record", { recordParents: ["invoices"] }, /"invoices" is not a category of the product/],
        ["a name that is not one", { checkoutParents: { __proto__x: "repairs" } }, /capital letter/],
        ["two names for one category", { checkoutParents: { Repair: "repairs", Job: "repairs" } }, /lists a category twice/],
    ])("refuses %s", (_name, payments, message) => {
        expect(() => resolvePaymentParents(payments, OWN)).toThrow(message);
    });

    it.each(["Tenant", "Subscription", "Plan"])("refuses core's own name %s", (name) => {
        const parents = resolvePaymentParents({ checkoutParents: { [name]: "repairs" } }, OWN);
        expect(() => assertPaymentParentNames(parents, basicModels)).toThrow(/name of the model of "(tenants|subscriptions|plans)"/);
    });

    it("refuses the name of another of the app's own records, not the record's own name", () => {
        const parents = resolvePaymentParents({ checkoutParents: { Repair: "appointments" } }, OWN);
        expect(() => assertPaymentParentNames(parents, { repairs: { modelName: "Repair" }, appointments: { modelName: "Appointment" } })).toThrow(/model of "repairs"/);
        expect(() => assertPaymentParentNames(parents, { appointments: { modelName: "Repair" } })).not.toThrow();
    });

    it("cannot change once the server runs", () => {
        const { checkout, records } = resolvePaymentParents({ checkoutParents: { Repair: "repairs" }, recordParents: ["repairs"] }, OWN);
        expect(() => Object.assign(checkout, { Tenant: "tenants" })).toThrow();
        expect(() => (records as string[]).push("tenants")).toThrow();
    });
});

describe("stored payment records", () => {
    const problems = (model: { new (doc: object): { validate(): Promise<void> } }, parentModel: string) =>
        new model({ parentModel }).validate().then(() => [], ({ errors }: { errors: object }) => Object.keys(errors).filter((path) => path === "parentModel"));

    it("accept the app's own parents next to core's, and nothing else", async () => {
        for (const parent of ["books", "gymMemberships", "repairs"]) expect(await problems(basicModels.payments, parent), parent).toEqual([]);
        for (const parent of ["Tenant", "Repair"]) expect(await problems(basicModels.subscriptions, parent), parent).toEqual([]);
        expect(await problems(basicModels.payments, "invoices")).toEqual(["parentModel"]);
        expect(await problems(basicModels.subscriptions, "Invoice")).toEqual(["parentModel"]);
    });
});
