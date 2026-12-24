import { afterAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import type { CategoryConfig, FieldDef, ProductCategoryChange, ProductSettings } from "@moix197/helpers";
import { basicConfigs, getConfigByCategory } from "@/data/config/configs";
import { extendCoreModels } from "@/data/models/productModels";
import { applyCategoryChanges, buildCategoryChanges } from "@/lib/categoryChanges";
import { PROTECTED_CATEGORIES } from "@/lib/protectedCategories";
import { settings as exampleSettings } from "./exampleApp/settings";

const text = (value: string) => ({ en: value, es: value });
const birthday = { name: "birthday", label: text("Birthday"), type: "date", validation: "date", inTable: true } as const;

function change(category: string, changes: ProductCategoryChange): CategoryConfig {
    return applyCategoryChanges(basicConfigs, buildCategoryChanges(basicConfigs, { [category]: changes }))[category]!;
}
const fieldsOf = (config: CategoryConfig, form: "update" | "read") => config.forms?.[form]?.values ?? [];

describe("buildCategoryChanges", () => {
    it("changes nothing without changes: every config keeps its identity", () => {
        const map = applyCategoryChanges(basicConfigs, buildCategoryChanges(basicConfigs));
        for (const [key, config] of Object.entries(basicConfigs)) expect(map[key], key).toBe(config);
    });

    it("renames, hides, relabels and requires", () => {
        const contacts = change("contacts", {
            pluralName: text("Patients"),
            hideFromNav: true,
            fields: { displayName: { label: text("Full name"), required: true } },
        });
        expect(contacts.data).toEqual({ ...basicConfigs.contacts!.data, pluralName: text("Patients"), hideFromNav: true });
        expect(fieldsOf(contacts, "update").find((field) => field.name === "displayName")).toMatchObject({ label: text("Full name"), required: true, type: "text" });
        expect(contacts.itemsTable!.values[0]).toMatchObject({ value: "displayName", label: text("Full name") });
        expect(basicConfigs.contacts!.data).not.toHaveProperty("hideFromNav");
    });

    it("adds a field to the forms and, before the menu, to the list; not required unless asked", () => {
        const contacts = change("contacts", { addFields: [birthday] });
        expect(fieldsOf(contacts, "update").at(-1)).toEqual({ name: "birthday", label: text("Birthday"), type: "date", validation: "date", required: false });
        expect(fieldsOf(contacts, "read").at(-1)).toEqual({ name: "birthday" });
        expect(contacts.itemsTable!.values.map((column) => (column as { value?: string }).value).slice(-2)).toEqual(["birthday", "actions"]);
    });

    it("changes one form without touching the other, and adds options after core's", () => {
        const roleIn = (config: CategoryConfig, form: "create" | "update") => JSON.parse(JSON.stringify(config.forms))[form].values.find((field: FieldDef) => field.name === "role");
        const core = basicConfigs.memberships!;
        const guide = { value: "guide", name: text("Guide") };
        const memberships = change("memberships", { formFields: { update: { role: { label: text("Part"), addOptions: [guide] } } } });
        expect(roleIn(memberships, "update")).toEqual({ ...roleIn(core, "update"), label: text("Part"), options: [...roleIn(core, "update").options, guide] });
        expect(memberships.forms!.create).toEqual(core.forms!.create);
    });

    it.each<[string, string, ProductCategoryChange, RegExp]>([
        ["a field the form does not have", "memberships", { formFields: { update: { scope: { label: text("x") } } } }, /update form has no such field: scope/],
        ["an option core has", "memberships", { fields: { role: { addOptions: [{ value: "owner", name: text("x") }] } } }, /already has one of the added options/],
        ["options without a fixed list", "memberships", { formFields: { create: { userTenantId: { addOptions: [] } } } }, /no fixed list of options/],
        ["options of a text", "contacts", { fields: { displayName: { addOptions: [] } } }, /no fixed list of options/],
        ["a kind of workspace", "tenants", { formFields: { create: { industry: { addOptions: [{ value: "system", name: text("x") }] } } } }, /protected records/],
        ["a role of a member", "userTenants", { fields: { role: { addOptions: [{ value: "owner2", name: text("x") }] } } }, /protected records/],
    ])("refuses %s", (_name, category, changes, message) => expect(() => change(category, changes)).toThrow(message));

    it("stops with a clear message when core no longer has the category or the field", () => {
        expect(() => change("patients", { hideFromNav: true })).toThrow('categoryChanges "patients": core has no such category any more');
        expect(() => change("toString", {})).toThrow("no such category");
        expect(() => change("contacts", { fields: { nope: { label: text("x") } } })).toThrow("core has no such field any more: nope");
    });

    it("refuses texts that would change nothing", () => {
        const withForms = Object.entries(basicConfigs).flatMap(([key, config]) => (config?.forms?.update?.arrayList ?? []).map((section) => [key, section.name] as const));
        const [category, section] = withForms[0]!;
        expect(() => change(category, { fields: { [section]: { label: text("x") } } })).toThrow(`"${section}" is a list section`);

        const contacts = basicConfigs.contacts!;
        const shown = { ...contacts, itemsTable: { ...contacts.itemsTable!, values: [{ key: "seen", label: text("Seen"), value: "seen" }] } };
        const changeShown = (texts: object) => () => buildCategoryChanges({ contacts: shown }, { contacts: { fields: { seen: texts } } });
        expect(changeShown({ label: text("x") })).not.toThrow();
        expect(changeShown({ required: true })).toThrow('"seen" is not in a form');
    });

    it.each(["email", "tenantId", "scopeId", "a.b", "$where", "__proto__"])("refuses the added field name %s", (name) => {
        expect(() => change("contacts", { addFields: [{ ...birthday, name }] })).toThrow('categoryChanges "contacts"');
    });

    it("refuses added fields on protected, membership and account records", () => {
        const locked = [...Object.keys(PROTECTED_CATEGORIES), "tenants", "userTenants", "invites"].filter((key) => key in basicConfigs);
        expect(locked.length).toBeGreaterThan(10);
        for (const key of locked) expect(() => change(key, { addFields: [birthday] }), key).toThrow("protected records");
    });
});

it("an added field reaches the stored model of a category whose records have another name", () => {
    mongoose.model("CategoryChangeRecord", new mongoose.Schema({ title: String }));
    const configs = { jobs: { data: { name: "jobs", model: "records", singularName: text("Job"), pluralName: text("Jobs") } } };
    const extended = extendCoreModels({ records: mongoose.models.CategoryChangeRecord as mongoose.Model<never> }, configs, { jobs: { addFields: [birthday] } });
    expect(Object.keys(extended)).toEqual(["records"]);
    expect(extended.records!.schema.path("birthday")).toBeDefined();
});

describe("core's protection", () => {
    /** Everything a change could try to loosen, handed over untyped. */
    const attack = {
        singularName: text("x"),
        access: { tenant: { read: ["*"], update: ["*"] } },
        preventDelete: undefined,
        disableBulkUpdate: false,
        skipRoleCheckForCreate: true,
        requiresActiveTenant: false,
        beforeDelete: [],
        beforeNew: [],
        data: { model: "invoices", scope: "all" },
        forms: {},
    } as unknown as ProductCategoryChange;

    it("stays the same in every category", () => {
        for (const [key, config] of Object.entries(basicConfigs)) {
            const changed = change(key, attack);
            expect(changed, key).toEqual({ ...config, data: { ...config!.data, singularName: text("x") } });
        }
    });

    it("stays on every field: write-only, access and rules cannot be changed", () => {
        const name = "mp_access_token_wrapper";
        const field = fieldsOf(basicConfigs.merchantAccounts!, "update").find((candidate) => "writeOnly" in candidate)!;
        const fields = { [field.name]: { label: text(name), writeOnly: false, access: {}, validation: "text", required: false } } as unknown as ProductCategoryChange["fields"];
        const changed = fieldsOf(change("merchantAccounts", { fields }), "update").find((candidate) => candidate.name === field.name);
        expect(changed).toEqual({ ...field, label: text(name) });
    });
});

describe("in the running app", () => {
    afterAll(() => vi.resetModules());

    async function loadWith(settings: ProductSettings) {
        vi.resetModules();
        vi.doMock("@moix197/product", async (importActual) => ({ ...(await importActual<object>()), settings: { ...exampleSettings, ...settings } }));
        const configs = await import("@/data/config/configs");
        const models = await import("@/data/models/models").finally(() => vi.doUnmock("@moix197/product"));
        return { ...configs, ...models };
    }

    it("reaches every industry that has the category, and the stored model", async () => {
        const app = await loadWith({ categoryChanges: { contacts: { addFields: [{ ...birthday, name: "allergies", type: "text", validation: "text" }] } } });
        for (const industry of ["workshop", "kiosk"]) {
            const contacts = app.getConfigByCategory(industry).contacts!;
            expect(fieldsOf(contacts, "update").at(-1), industry).toMatchObject({ name: "allergies" });
            expect(app.getConfigByCategory(industry).plans!.data).toEqual(getConfigByCategory(industry).plans!.data);
        }
        expect(app.basicModels.contacts.schema.path("allergies")).toBeDefined();
    });

    it("refuses a field the stored records already use, even one no form shows", async () => {
        await expect(loadWith({ categoryChanges: { contacts: { addFields: [{ ...birthday, name: "vendorProfile" }] } } })).rejects.toThrow('already uses the name "vendorProfile"');
    });
});
