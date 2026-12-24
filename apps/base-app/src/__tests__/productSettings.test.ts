import { describe, expect, it, vi } from "vitest";

// What this app really set in `packages/product/`: a mistake that would stop
// startup fails here first. Core's other tests run with an empty product.
vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");

describe("this app's product settings", () => {
    it.each([
        ["industries, category changes and data models", () => import("@/data/models/models")],
        ["roles", () => import("@/data/roles/registry")],
        ["languages", () => import("@/config/languages")],
        ["jobs", () => import("@/config/productJobs")],
        ["migrations", () => import("@/migrations")],
        ["plans", () => import("@/lib/systemPlans")],
        ["environment rules", () => import("@/config/env/schema")],
    ])("%s are accepted by core", async (_name, load) => {
        await expect(load()).resolves.toBeDefined();
    }), 30_000); // loads the app's real modules: over the default 5 s when the whole suite runs

    it("every category of its industries has a data model that belongs to a workspace", async () => {
        const { settings } = await import("@moix197/product");
        const { basicModels } = await import("@/data/models/models");
        const models = new Map<string, (typeof basicModels)["contacts"]>(Object.entries(basicModels) as never);
        for (const key of (settings.industries ?? []).flatMap((industry) => Object.keys(industry.categories))) {
            expect(models.get(key)?.schema.path("tenantId").isRequired, key).toBe(true);
        }
    });
});
