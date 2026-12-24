/**
 * What an AI email draft may quote: every category it reads has a rule that
 * limits it to the sender, and an app cannot loosen core's.
 */
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CONTEXT_SCOPES } from "@moix197/ai-email/server";
import { buildContext } from "@moix197/ai-email/src/pipeline/contextBuilder";
import type { ProductAiEmail } from "@moix197/helpers";
import aiEmailConfig from "@/data/config/aiEmailConfig";
import { resolveProductAiEmail } from "@/data/config/productAiEmail";
import { settings } from "./exampleApp/settings";

const TENANT = "tenant-1";

// Core's own categories, whichever industries the app ships.
it.each(["contacts", "invoices", "plans", "addons"])("has a rule for %s", (category) => {
    expect(DEFAULT_CONTEXT_SCOPES[category]).toBeDefined();
});

it("reads the app's own records, the sender's only", async () => {
    const getDataFromDb = vi.fn(async ({ category }: { category: string }) =>
        ({ emailIntegrations: [{ _id: "i1" }], contacts: [{ _id: "c1", email: "a@example.com" }], repairs: [{ _id: "r1", title: "Bike" }], appointments: [{ _id: "p1" }] })[category] ?? []);
    const params = { incomingEmailId: "e1", tenantId: TENANT, integrationId: "i1", intent: "follow_up", industry: "workshop", senderEmail: "a@example.com" } as const;

    const context = await buildContext(params, aiEmailConfig, { getDataFromDb: getDataFromDb as never, models: {} });

    expect("categories" in context && context.categories.map(({ category, items }) => [category, items.length])).toEqual([["contacts", 1], ["repairs", 1], ["appointments", 1]]);
    expect(getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({ category: "repairs", data: { customer: "c1", tenantId: TENANT } }));
    expect(getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({ category: "appointments", data: { scope: "repairs", scopeId: { $in: ["r1"] }, tenantId: TENANT } }));
    expect(aiEmailConfig.toneInstructions.workshop).toBe("Short and practical.");
});

it("accepts the named fields of a core category, with details from a catalog", () => {
    const comments = { kind: "scopedTo", parentCategory: "repairs", fields: ["text"], details: { category: "plans", idField: "planId", fields: ["features.description"] } } as const;
    const { contextScopes } = resolveProductAiEmail({ workshop: { scopes: { repairs: { kind: "contactRef", field: "customer" }, comments } } }, settings.industries);
    expect(contextScopes.workshop!.comments).toEqual(comments);
});

describe("refused AI email settings", () => {
    const customer = { kind: "contactRef", field: "customer" } as const;
    it.each<[string, Record<string, ProductAiEmail>, RegExp]>([
        ["an industry that is not the product's", { system: {} }, /not an industry of the product/],
        ["a category without a rule", { workshop: { context: { inquiry: ["repairs"] } } }, /context "repairs": it needs a rule/],
        ["a looser rule for contacts", { workshop: { scopes: { contacts: { kind: "catalog" } } } }, /core already limits it/],
        ["a rule for invoices", { workshop: { scopes: { invoices: { kind: "scopedTo", parentCategory: "repairs" }, repairs: customer } } }, /core already limits it/],
        ["credentials", { workshop: { scopes: { repairs: customer, merchantAccounts: { kind: "scopedTo", parentCategory: "repairs" } } } }, /core protects/],
        ["every record of a core category", { workshop: { scopes: { comments: { kind: "catalog" } } } }, /can only hang from one that is/],
        ["a parent open to everybody", { workshop: { scopes: { repairs: { kind: "catalog" }, appointments: { kind: "scopedTo", parentCategory: "repairs" } } } }, /with a contactRef or senderEmail rule/],
        ["a core category sent whole", { workshop: { scopes: { repairs: customer, comments: { kind: "scopedTo", parentCategory: "repairs" } } } }, /needs `fields`/],
        ["a query in a listed field", { workshop: { scopes: { repairs: customer, comments: { kind: "scopedTo", parentCategory: "repairs", fields: ["$where"] } } } }, /not a field name/],
        ["details of customers", { workshop: { scopes: { repairs: customer, comments: { kind: "scopedTo", parentCategory: "repairs", fields: ["text"], details: { category: "contacts", idField: "contactId", fields: ["email"] } } } } }, /only a catalog/],
        ["details without fields", { workshop: { scopes: { repairs: customer, appointments: { kind: "scopedTo", parentCategory: "repairs", details: { category: "plans", idField: "planId", fields: ["name"] } } } } }, /need `fields`/],
        ["a query in a field name", { workshop: { scopes: { repairs: { kind: "contactRef", field: "$where" } } } }, /not a field name/],
    ])("%s", (_name, aiEmail, message) => {
        expect(() => resolveProductAiEmail(aiEmail, settings.industries)).toThrow(message);
    });
});
