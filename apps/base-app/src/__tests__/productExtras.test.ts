/** The product's list of records plans, expenses and add-ons are sold on (`extras`): checked at startup, off without it. */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import type { ProductExtras, ProductPlanCreate } from "@moix197/helpers";
import { addPlanFields } from "@/data/models/planFields";
import { assertExtraParent } from "@/lib/extraParents";
import { EXTRA_CATEGORIES, resolveExtras } from "@/lib/productExtras";
import { appointments, extras, inspections, kiosk, repairs, workshop } from "./exampleApp/settings";

const industries = [workshop, kiosk];
const [section] = extras.planLists as [(typeof extras.planLists)[number]];
const resolve = (change: Partial<ProductExtras>) => () => resolveExtras({ ...extras, ...change }, industries);
const create = (change: Partial<ProductPlanCreate>) => resolve({ planCreates: [{ list: "includedInspections", category: "inspections", entryValues: { result: "kind" }, ...change }] });

describe("startup refuses", () => {
    it.each<[string, () => unknown, RegExp]>([
        ["no parents", resolve({ parents: [] }), /parents is empty/],
        ["a core category", resolve({ parents: ["contacts"] }), /"contacts" is not a category of the product/],
        ["a parent twice", resolve({ parents: ["repairs", "repairs"] }), /"repairs" twice/],
        ["a list with a dotted name", resolve({ planLists: [{ ...section, name: "a.b" }], planCreates: [] }), /letters and digits/],
        ["the same list twice", resolve({ planLists: [...extras.planLists, ...extras.planLists] }), /"includedInspections" twice/],
        ["a list with a hook", resolve({ planLists: [{ ...section, beforeUpdate: [] }] }), /beforeUpdate is not allowed/],
        ["creating from no list", create({ list: "gone" }), /no such list/],
        ["creating in a core category", create({ category: "userTenants" }), /not a category of the product/],
        ["a field the list has not", create({ entryValues: { result: "gone" } }), /no field "gone"/],
        ["a count the list has not", create({ repeatBy: "gone" }), /no field "gone"/],
        ["setting the workspace", create({ staticValues: { tenantId: "x" } }), /"tenantId" cannot be set/],
        ["setting the record from an entry", create({ entryValues: { scopeId: "kind" } }), /"scopeId" cannot be set/],
        ["an operator", create({ staticValues: { $set: "x" } }), /cannot be set/],
        ["a field set twice", create({ staticValues: { result: "x" } }), /"result" is set twice/],
    ])("%s", (_name, run, message) => {
        expect(run).toThrow(message);
    });

    it("a plan that creates items one of its industries does not have", () => {
        const other = { categories: { appointments } };
        expect(() => resolveExtras({ ...extras, parents: ["repairs", "appointments"] }, [workshop, other])).toThrow(/does not have "inspections"/);
        expect(() => resolveExtras(extras, [workshop, other])).not.toThrow();
    });

    const sells = (name: string, scope?: string) => ({
        ...appointments,
        forms: { ...appointments.forms, update: { ...appointments.forms.update, related: [{ name, sectionTitle: { en: "x", es: "x" }, relatedValue: "scopeId", passedValue: "_id", ...(scope && { additionalDataValues: { scope } }) }] } },
    });
    const withSection = (parents: readonly string[] | undefined, section: ReturnType<typeof sells>) => () =>
        resolveExtras(parents && { parents }, [{ categories: { repairs, appointments: section, inspections } }]);

    it("a page that sells extras on a record that is not in the list, or says another one", () => {
        expect(withSection(undefined, sells("applied_plans"))).toThrow(/"appointments" shows applied_plans but is not in parents/);
        expect(withSection(["repairs"], sells("applied_plans", "appointments"))).toThrow(/not in parents/);
        expect(withSection(["repairs", "appointments"], sells("applied_plans"))).toThrow(/needs additionalDataValues/);
        expect(withSection(["appointments"], sells("applied_addons"))).toThrow(/needs additionalDataValues/);
        expect(withSection(["repairs", "appointments"], sells("applied_plans", "appointments"))).not.toThrow();
        expect(withSection(["appointments"], sells("applied_expenses"))).not.toThrow();
    });

    it("plan fields that do not match the lists, or take a name of core's", () => {
        const schema = () => new mongoose.Schema({ name: String });
        expect(() => addPlanFields(schema(), {}, ["steps"])).toThrow(/"steps" is missing/);
        expect(() => addPlanFields(schema(), { steps: [] }, [])).toThrow(/not in planLists/);
        expect(() => addPlanFields(schema(), { steps: "x" }, ["steps"])).toThrow(/must be a list/);
        expect(() => addPlanFields(schema(), { name: [{}] }, ["name"])).toThrow(/already have "name"/);
    });
});

it("the list is fixed once read", () => {
    const resolved = resolve({})();
    expect(() => (resolved?.parents as string[]).push("contacts")).toThrow(TypeError);
});

it("a request can only name a listed record", () => {
    for (const scope of ["repairs"]) expect(() => assertExtraParent("applied_plans", { scope })).not.toThrow();
    for (const scope of ["contacts", "", undefined, null, ["repairs"], { $ne: "" }]) {
        expect(() => assertExtraParent("applied_plans", { scope }), JSON.stringify(scope)).toThrow();
    }
    expect(() => assertExtraParent("comments", { scope: "contacts" })).not.toThrow();
    expect(() => assertExtraParent("applied_plans", { scope: "repairs" }, null)).toThrow();
});

describe("with several records in the list", () => {
    beforeEach(() => vi.resetModules());
    afterAll(() => vi.resetModules());

    it("each sold item keeps the one it was sold on", async () => {
        vi.doMock("@moix197/product", () => ({ settings: { industries, extras: { ...extras, parents: ["repairs", "appointments"] } } }));
        const { default: applied_plans } = await import("@/data/config/applied_plans");
        const { default: addons } = await import("@/data/config/addons");
        const [, , hook] = applied_plans.afterNew as readonly { staticValues?: object; insertedItemValues?: object }[];
        expect(applied_plans.beforeNew[0].fromDbValues[0].name).toBe("{scope}");
        expect(hook?.staticValues).toEqual({ notes: "From the plan" });
        expect(hook?.insertedItemValues).toMatchObject({ scope: "scope", scopeId: "scopeId", tenantId: "tenantId" });
        expect(addons.beforeNew[0].staticValues.applicableScopes).toEqual(["repairs", "appointments"]);
    });

    it("without the setting nothing of it is left, in any industry, and its names stay taken", async () => {
        vi.doMock("@moix197/product", () => ({ settings: { industries } }));
        const { basicConfigs, getConfigByCategory } = await import("@/data/config/configs");
        for (const industry of ["workshop", "kiosk", "system", null]) {
            for (const category of EXTRA_CATEGORIES) expect(getConfigByCategory(industry), `${industry} ${category}`).not.toHaveProperty(category);
        }
        for (const category of EXTRA_CATEGORIES) expect(basicConfigs).not.toHaveProperty(category);
        const plans = getConfigByCategory("workshop").plans;
        expect(JSON.stringify(plans)).not.toMatch(/allowedAddons|includedInspections/);
        expect(getConfigByCategory("workshop")).toHaveProperty("expenses");

        vi.resetModules();
        vi.doMock("@moix197/product", () => ({ settings: { industries: [{ ...workshop, categories: { addons: { ...repairs, data: { ...repairs.data, name: "addons" } } } }] } }));
        await expect(import("@/data/config/configs")).rejects.toThrow(/addons/);
    });
});
