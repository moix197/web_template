/** What of a record may reach the AI provider: named fields only, and never notes or internal ids. */
import { describe, expect, it, vi } from "vitest";
import { buildContext } from "../pipeline/contextBuilder";
import { pickContextFields } from "../pipeline/contextFields";
import { limitContextData, resolveContextRules } from "../pipeline/contextRules";
import type { ContextBuilderConfig } from "../pipeline/contextBuilder";
import type { ContextData, ContextScopeRule } from "../types";

const TENANT_ID = "64b000000000000000000001";
const objectId = (hex: string) => ({ _bsontype: "ObjectId", toHexString: () => hex, toString: () => hex, toJSON: () => hex });

const contact = {
    _id: objectId("64b0000000000000000000c1"),
    tenantId: objectId(TENANT_ID),
    seqId: 4,
    kind: "person",
    displayName: "Alice Doe",
    givenName: "Alice",
    email: "alice@example.com",
    phones: [{ number: "+34 612 345 678", type: "mobile", primary: true }, { number: "555-1234" }],
    addresses: [{ line1: "SECRET street" }],
    taxId: "SECRET-TAX",
    customerProfile: { blocked: true, external: { stripeCustomerId: "SECRET-STRIPE" } },
    vendorProfile: { payoutMethod: { bankName: "SECRET-BANK" } },
    userTenantId: objectId("64b0000000000000000000d1"),
    notes: "SECRET: pays late",
    addedLater: "SECRET-NEW",
};
const invoice = {
    _id: objectId("64b0000000000000000000e1"), tenantId: objectId(TENANT_ID), seqId: 12, kind: "one_time", amountDue: 50, currency: "USD", status: "pending",
    billToName: "Alice Doe", billToEmail: "alice@example.com", createdAt: new Date("2026-12-01T00:00:00Z"), notes: "SECRET", meta: { raw: "SECRET" },
    payerCustomerId: objectId("64b0000000000000000000e2"), transactions: [objectId("64b0000000000000000000e3")], captureClaim: { token: "SECRET" },
};
const plan = { _id: objectId("64b0000000000000000000f1"), tenantId: objectId(TENANT_ID), name: "Gold", desc: "All in", price: 100, totalPrice: 88, currency: "USD", interval: "once", status: "active", features: [{ description: "Photos", isActive: true }, { description: "Off", isActive: false }], meta: { pp_plan_id: "SECRET" }, notes: "SECRET", includedVisits: [{ title: "Check-up", times: 2, cost: "SECRET" }] };
const addon = { _id: objectId("64b0000000000000000000f2"), name: "Extra hour", description: "One more", basePrice: 30, totalPrice: 30, unit: "hour", currency: "USD", status: "active", createdByDisplay: { email: "SECRET@example.com" }, notes: "SECRET" };
const repair = {
    _id: objectId("64b0000000000000000000a1"), tenantId: objectId(TENANT_ID), seqId: 1, title: "Bike", customer: contact._id, assignees: [objectId("64b0000000000000000000d2")],
    notes: "SECRET", internalNotes: "SECRET", noteText: "SECRET", staff_notes: "SECRET", external_id: "SECRET", stripeCustomerID: "SECRET", owner: "64b0000000000000000000d3", pin: { code: "SECRET" }, dueAt: new Date("2026-12-31T00:00:00Z"), place: { city: "Rome", placeId: "SECRET", notes: "SECRET" }, parts: [{ _id: objectId("64b0000000000000000000a2"), name: "Chain", note: "SECRET" }],
};

const rows: Record<string, unknown[]> = { emailIntegrations: [{ _id: "i1" }], contacts: [contact], invoices: [invoice], plans: [plan], addons: [addon], repairs: [repair] };

const config = (rules: Record<string, ContextScopeRule> = {}): ContextBuilderConfig => ({
    contextCategories: { workshop: { inquiry: ["contacts", "invoices", "plans", "addons", "repairs"] } },
    maxItemsPerCategory: 5,
    maxCharsPerItem: 200,
    industryContextScopes: { workshop: { repairs: { kind: "contactRef", field: "customer", omit: ["pin"] }, ...rules } },
});

async function build(cfg = config(), over: Record<string, unknown[]> = {}): Promise<ContextData> {
    const getDataFromDb = vi.fn(async ({ category }: { category: string }) => ({ ...rows, ...over })[category] ?? []);
    const params = { incomingEmailId: "e1", tenantId: TENANT_ID, integrationId: "i1", intent: "inquiry", industry: "workshop", senderEmail: "alice@example.com" } as const;
    const result = await buildContext(params, cfg, { getDataFromDb: getDataFromDb as never, models: {} });
    if ("skipped" in result) throw new Error(result.reason);
    return result;
}
const items = (context: ContextData, category: string) => context.categories.find((entry) => entry.category === category)?.items;

const CONTACT = { displayName: "Alice Doe", givenName: "Alice", kind: "person", email: "alice@example.com", phones: "+34 612 345 678; 555-1234" };

describe("what a draft gets of each record", () => {
    it("the sender's contact: name, address and phone, nothing else", async () => {
        const context = await build();
        expect(context.contactInfo).toEqual(CONTACT);
        expect(items(context, "contacts")).toEqual([CONTACT]);
    });

    it("invoices, plans and add-ons: only the listed fields", async () => {
        const context = await build();
        expect(items(context, "invoices")).toEqual([
            { seqId: 12, kind: "one_time", amountDue: 50, currency: "USD", status: "pending", billToName: "Alice Doe", billToEmail: "alice@example.com", createdAt: "2026-12-01T00:00:00.000Z" },
        ]);
        expect(items(context, "plans")).toEqual([{ name: "Gold", desc: "All in", price: 100, totalPrice: 88, currency: "USD", interval: "once", status: "active", features: "Photos" }]);
        expect(items(context, "addons")).toEqual([{ name: "Extra hour", description: "One more", basePrice: 30, totalPrice: 30, unit: "hour", currency: "USD", status: "active" }]);
    });

    it("an app's own records without a list: no notes, ids or workspace, at any depth", async () => {
        expect(items(await build(), "repairs")).toEqual([{ title: "Bike", assignees: [], dueAt: repair.dueAt, place: { city: "Rome" }, parts: [{ name: "Chain" }] }]);
    });

    it("an app's own records with a list: only what it names, notes included", async () => {
        const context = await build(config({ repairs: { kind: "contactRef", field: "customer", fields: ["title", "notes", "dueAt", "customer"] } }));
        expect(items(context, "repairs")).toEqual([{ title: "Bike", notes: "SECRET", dueAt: "2026-12-31T00:00:00.000Z" }]);
    });

    it("nothing internal is left anywhere", async () => {
        const { tenantId: _own, ...sent } = await build();
        expect(JSON.stringify(sent)).not.toMatch(/SECRET|64b0/);
    });
});

describe("a list as one text", () => {
    const plans = config({ plans: { kind: "catalog", fields: ["name", "features.description"] } });

    it("is cut between two entries, and says that there is more", async () => {
        const context = await build({ ...plans, maxCharsPerItem: 14 }, { plans: [{ name: "A name; as long as it is", features: ["Photos", "Album", "Video"].map((description) => ({ description })) }] });
        expect(items(context, "plans")).toEqual([{ name: "A name; as lon", features: "Photos; …" }]);
    });

    it("says so when even the first entry is too long", async () => {
        const context = await build({ ...plans, maxCharsPerItem: 5 }, { plans: [{ features: [{ description: "Photos" }] }] });
        expect(items(context, "plans")).toEqual([{ features: "Phot…" }]);
    });

    it("keeps dates", () => {
        expect(pickContextFields({ visits: [{ at: new Date("2026-12-31T00:00:00Z"), kind: "Check" }] }, ["visits.at", "visits.kind"])).toEqual({ visits: "at: 2026-12-31T00:00:00.000Z, kind: Check" });
    });
});

it("never sends a field the rule omits, even when it is named", async () => {
    const context = await build(config({ repairs: { kind: "contactRef", field: "customer", fields: ["title", "pin.code"], omit: ["pin"] } }));
    expect(items(context, "repairs")).toEqual([{ title: "Bike" }]);
});

describe("limitContextData", () => {
    const stored = (over: Partial<ContextData>): ContextData => ({ tenantId: TENANT_ID, incomingEmailId: "e1", threadHistory: [], contactInfo: null, categories: [], snapshotGeneratedAt: new Date(0), ...over });

    it("cleans a context stored before the lists existed", () => {
        const old = stored({ contactInfo: contact, categories: [{ category: "contacts", items: [contact] }, { category: "invoices", items: [invoice] }, { category: "repairs", items: [repair] }] });
        const clean = limitContextData(old, resolveContextRules(config(), "workshop"));
        expect(clean.contactInfo).toEqual(CONTACT);
        expect(JSON.stringify({ ...clean, tenantId: "" })).not.toMatch(/SECRET|64b0/);
    });

    it("changes nothing the second time", async () => {
        const context = await build();
        expect(limitContextData(context, resolveContextRules(config(), "workshop"))).toEqual(context);
    });

    it("keeps what the catalog added to a sold plan", () => {
        const rules = resolveContextRules(config({
            applied_plans: { kind: "scopedTo", parentCategory: "repairs", fields: ["planName"], details: { category: "plans", idField: "planId", fields: ["features.description"] } },
        }), "workshop");
        const sold = { planName: "Gold", features: "Photos; Album" };
        const context = stored({ categories: [{ category: "applied_plans", items: [{ ...sold, notes: "SECRET" }] }] });
        expect(limitContextData(context, rules).categories[0]!.items).toEqual([sold]);
    });

    it("sends nothing of a category that has no rule any more", () => {
        const context = stored({ categories: [{ category: "secrets", items: [{ title: "x" }] }] });
        expect(limitContextData(context, resolveContextRules(config(), "workshop")).categories).toEqual([{ category: "secrets", items: [] }]);
    });
});
