import { afterEach, describe, expect, it, vi } from "vitest";
import { zonedWallClockToUtc } from "@moix197/helpers";
import { sanitizeRichTextHtml } from "@moix197/helpers/src/sanitizeHtml";
import { buildCategorySchema, validateValuesFromDataModelAndReturnOnlyValidOnes } from "../../index";
import type { RuleContext } from "../rules/ruleContext";

// Literal fixtures modelled on real configs (tasks / weddings `couple.*` /
// quote line items); never imported from base-app.

const HEX = "64b7f0c2a1b2c3d4e5f60718";

const invariantConfigs = {
    orders: {
        forms: {
            update: {
                values: [{ name: "title", type: "text", validation: "text" }],
                fieldList: [{ name: "items", values: [{ name: "qty", type: "number", validation: "number" }] }],
            },
        },
    },
} as const;

const tasksConfig = {
    forms: {
        create: {
            values: [
                { name: "title", type: "text", validation: "text" },
                { name: "tenantId", type: "hidden", validation: "objectId" },
            ],
        },
        update: {
            hasSepareteActivationToggle: true,
            values: [
                { name: "title", type: "text", validation: "text" },
                { name: "notes", type: "textarea", validation: "textAllowEmptyString", required: false },
                {
                    name: "priority",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "low", name: "Low" },
                        { value: "high", name: "High" },
                    ],
                },
                { name: "assignee", type: "searchableSelect", validation: "text", options: "contacts" },
                { name: "dueDate", type: "date", validation: "date", required: false },
                { name: "body", type: "texteditor", validation: "richText", required: false },
                { name: "couple.partnerA", type: "text", validation: "name" },
                { name: "budget", type: "number", validation: "number", required: false },
            ],
            fieldList: [
                {
                    name: "items",
                    hasSepareteActivationToggle: true,
                    values: [
                        { name: "label", type: "text", validation: "text" },
                        { name: "qty", type: "number", validation: "number" },
                        { name: "when", type: "date", validation: "date", required: false },
                        { name: "desc", type: "texteditor", validation: "richText", required: false },
                    ],
                },
            ],
            arrayList: [{ name: "links", values: [{ name: "url", type: "text", validation: "relativeURL" }] }],
        },
    },
} as const;

const configs = { tasks: tasksConfig };

// Passes the richText blocklist, but the allow-list sanitiser still rewrites it.
const UNSAFE_BUT_ALLOWED_HTML = "<p>hi</p><marquee>m</marquee>";

type ValidateArgs = Parameters<typeof validateValuesFromDataModelAndReturnOnlyValidOnes>[0];

function runInvariant(values: object) {
    return validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: invariantConfigs,
        category: "orders",
        values,
        validFields: invariantConfigs.orders.forms.update.values,
    });
}

function runTasks(values: object, overrides: Partial<ValidateArgs> = {}) {
    return validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs,
        category: "tasks",
        values,
        validFields: tasksConfig.forms.update.values,
        ...overrides,
    });
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("server write path: plan invariant", () => {
    it("strips unknown keys", () => {
        expect(runInvariant({ title: "x", evil: 1 })).toEqual({ title: "x" });
    });

    it("throws on an invalid top-level field", () => {
        expect(() => runInvariant({ title: "" })).toThrow("value is empty");
    });

    it("drops an invalid top level when the array sections are valid (case C)", () => {
        expect(runInvariant({ title: "", items: [{ _id: HEX, qty: "2" }] })).toEqual({
            items: [{ _id: HEX, qty: "2" }],
        });
    });

    it("throws when no whitelisted field is provided", () => {
        expect(() => runInvariant({ evil: 1 })).toThrow("No valid fields provided for update.");
    });
});

describe("server write path: top-level only (B)", () => {
    it("returns only whitelisted keys; tenantId is stripped when not in the form", () => {
        const values = { title: "Hello", evil: 1, tenantId: HEX, $where: "1" };
        const result = runTasks(values);
        expect(result).toEqual({ title: "Hello" });
        expect(result).not.toBe(values);
    });

    it("accepts tenantId only where the form whitelists it", () => {
        const result = runTasks(
            { title: "Hello", tenantId: HEX, evil: 1 },
            { valueType: "create", validFields: tasksConfig.forms.create.values },
        );
        expect(result).toEqual({ title: "Hello", tenantId: HEX });
    });

    it("rejects a malformed whitelisted tenantId", () => {
        expect(() =>
            runTasks({ title: "Hello", tenantId: "nope" }, { valueType: "create", validFields: tasksConfig.forms.create.values }),
        ).toThrow("- tenantId Invalid ObjectId format (must be 24 hex characters)\n");
    });

    it("lists every failing field in form order, first message each", () => {
        expect(() => runTasks({ priority: "nope", title: "" })).toThrow(
            new Error("- title value is empty\n- priority Invalid option selected\n"),
        );
    });

    it("skips optional fields sent empty and keeps them in the output", () => {
        expect(runTasks({ title: "x", notes: "", budget: "" })).toEqual({ title: "x", notes: "", budget: "" });
    });

    it("validates an optional field when it has a value", () => {
        expect(() => runTasks({ title: "x", budget: "abc" })).toThrow(
            new Error("- budget only numbers and decimal point are allowed\n"),
        );
    });

    it("checks select options and DB-reference selects via resolveOptions", () => {
        expect(runTasks({ priority: "high" })).toEqual({ priority: "high" });
        expect(() => runTasks({ assignee: "c2" }, { resolveOptions: () => ["c1"] })).toThrow(
            new Error("- assignee Invalid option selected\n"),
        );
        expect(runTasks({ assignee: "c1" }, { resolveOptions: () => ["c1"] })).toEqual({ assignee: "c1" });
        // Unresolvable source: plain rule only.
        expect(runTasks({ assignee: "c2" }, { resolveOptions: () => undefined })).toEqual({ assignee: "c2" });
        expect(runTasks({ assignee: "anyone" })).toEqual({ assignee: "anyone" });
    });

    it("converts date-only strings to UTC noon and date-times in the tenant timezone", () => {
        expect(runTasks({ dueDate: "2025-06-15" })).toEqual({ dueDate: new Date(Date.UTC(2025, 5, 15, 12)) });
        const local = "2025-06-15T10:30:00";
        expect(runTasks({ dueDate: local }, { tenantTimezone: "America/New_York" })).toEqual({
            dueDate: zonedWallClockToUtc(new Date(local), "America/New_York"),
        });
        expect(runTasks({ dueDate: local })).toEqual({ dueDate: zonedWallClockToUtc(new Date(local), "UTC") });
    });

    it("sanitises richText after validation", () => {
        const html = UNSAFE_BUT_ALLOWED_HTML;
        const sanitized = sanitizeRichTextHtml(html);
        expect(sanitized).not.toBe(html);
        expect(runTasks({ body: html })).toEqual({ body: sanitized });
    });

    it("rejects richText the blocklist catches before sanitising", () => {
        expect(() => runTasks({ body: "<script>x</script>" })).toThrow(/^- body /);
    });

    it("accepts isActive only with the activation toggle, as a boolean", () => {
        expect(runTasks({ isActive: false })).toEqual({ isActive: false });
        expect(runTasks({ isActive: "true" })).toEqual({ isActive: "true" });
        expect(() => runTasks({ isActive: "yes" })).toThrow(new Error("- isActive Value must be true or false\n"));
        expect(runInvariant({ title: "x", isActive: true })).toEqual({ title: "x" });
    });

    it("keeps nested dot-name payloads whitelisted (nested keys outside the form are stripped)", () => {
        expect(runTasks({ couple: { partnerA: "Ann", partnerB: "Bob" } })).toEqual({ couple: { partnerA: "Ann" } });
    });

    it("quirk: a nested dot-name value is not run through its rule on the server path", () => {
        expect(runTasks({ couple: { partnerA: "<Ann>" } })).toEqual({ couple: { partnerA: "<Ann>" } });
    });

    it("quirk: a flat dot-name key is validated against the (absent) nested value and kept flat", () => {
        expect(runTasks({ "couple.partnerA": "<Ann>" })).toEqual({ "couple.partnerA": "<Ann>" });
    });

    it("validates a value-and-parent field (userPreferences shape) with its own rule only", () => {
        const cfg = {
            prefs: {
                forms: {
                    update: {
                        values: [
                            { name: "preferences", type: "hidden", validation: "object" },
                            { name: "preferences.theme", type: "select", validation: "text", options: ["dark"] },
                        ],
                    },
                },
            },
        } as const;
        const run = (values: object) =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs: cfg,
                category: "prefs",
                values,
                validFields: cfg.prefs.forms.update.values,
            });
        expect(run({ preferences: { theme: "light", locale: "es" } })).toEqual({
            preferences: { theme: "light", locale: "es" },
        });
        expect(() => run({ preferences: { $where: "1" } })).toThrow(/^- preferences /);
    });

    it("fails closed on an unknown rule name and logs it", () => {
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        const cfg = { odd: { forms: { update: { values: [{ name: "x", validation: "nonexistent" }] } } } };
        expect(() =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs: cfg,
                category: "odd",
                values: { x: "1" },
                validFields: cfg.odd.forms.update.values,
            }),
        ).toThrow(new Error('- x Missing validation rules for type "nonexistent"\n'));
        expect(errorSpy).toHaveBeenCalledWith(
            "SECURITY WARNING: No validation functions found for validation type: nonexistent",
        );
    });

    it("rethrows a legacy validator's TypeError", () => {
        const cfg = { odd: { forms: { update: { values: [{ name: "x", validation: "letters" }] } } } };
        expect(() =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs: cfg,
                category: "odd",
                values: { x: null },
                validFields: cfg.odd.forms.update.values,
            }),
        ).toThrow(TypeError);
    });
});

describe("server write path: array sections only (A)", () => {
    it("whitelists item keys plus _id and the section's isActive", () => {
        expect(runTasks({ items: [{ _id: HEX, label: "a", qty: "2", isActive: true, evil: 1, tenantId: HEX }] })).toEqual({
            items: [{ _id: HEX, label: "a", qty: "2", isActive: true }],
        });
    });

    it("strips isActive from a section without its own toggle", () => {
        expect(runTasks({ links: [{ url: "/a", isActive: true }] })).toEqual({ links: [{ url: "/a" }] });
    });

    it("accepts new items without _id and rejects a malformed _id", () => {
        expect(runTasks({ items: [{ label: "a", qty: "1", isActive: true }] })).toEqual({
            items: [{ label: "a", qty: "1", isActive: true }],
        });
        expect(() => runTasks({ items: [{ _id: "bad", label: "a", qty: "1", isActive: true }] })).toThrow(
            new Error("- _id Invalid ObjectId format (must be 24 hex characters)\n"),
        );
    });

    it("runs required item rules on missing keys, including the section's isActive", () => {
        expect(() => runTasks({ items: [{ label: "a" }] })).toThrow(
            new Error("- qty only numbers and decimal point are allowed\n- isActive Value must be true or false\n"),
        );
        expect(() => runTasks({ links: [{}] })).not.toThrow();
    });

    it("validates a non-object item as an empty one", () => {
        expect(() => runTasks({ items: ["x"], links: [7] })).toThrow(
            new Error("- qty only numbers and decimal point are allowed\n- isActive Value must be true or false\n"),
        );
        expect(runTasks({ links: [7] })).toEqual({ links: [{}] });
    });

    it("joins per-item errors with ' | '", () => {
        expect(() => runTasks({
                items: [
                    { label: "", qty: "x", isActive: true },
                    { label: "ok", qty: "1", isActive: true },
                    { qty: "y", isActive: false },
                ],
            })).toThrow(
            new Error(
                "- label value is empty\n- qty only numbers and decimal point are allowed\n | - qty only numbers and decimal point are allowed\n",
            ),
        );
    });

    it("rejects a non-array section", () => {
        expect(() => runTasks({ items: "x" })).toThrow(new Error("items must be an array."));
    });

    it("converts item dates and sanitises item richText", () => {
        const html = UNSAFE_BUT_ALLOWED_HTML;
        expect(runTasks({ items: [{ label: "a", qty: "1", isActive: true, when: "2025-01-02", desc: html }] })).toEqual({
            items: [
                { label: "a", qty: "1", isActive: true, when: new Date(Date.UTC(2025, 0, 2, 12)), desc: sanitizeRichTextHtml(html) },
            ],
        });
    });

    it("returns an empty list for an empty section", () => {
        expect(runTasks({ items: [] })).toEqual({ items: [] });
    });

    it("works without validFields (sections only)", () => {
        expect(runTasks({ title: "x", links: [{ url: "/a" }] }, { validFields: undefined })).toEqual({
            links: [{ url: "/a" }],
        });
    });
});

describe("server write path: both sent (C) and neither (D)", () => {
    it("merges a valid top level with valid sections", () => {
        expect(runTasks({ title: "x", items: [{ label: "a", qty: "1", isActive: true }] })).toEqual({
            title: "x",
            items: [{ label: "a", qty: "1", isActive: true }],
        });
    });

    it("throws the section errors even when the top level is valid", () => {
        expect(() => runTasks({ title: "x", items: [{ label: "a", qty: "z", isActive: true }] })).toThrow(
            new Error("- qty only numbers and decimal point are allowed\n"),
        );
    });

    it("throws when nothing whitelisted is sent", () => {
        expect(() => runTasks({ evil: 1, items: undefined })).toThrow("No valid fields provided for update.");
        expect(() => runTasks({ title: "x" }, { validFields: undefined })).toThrow("No valid fields provided for update.");
    });

    it("reads sections from the requested form (default update)", () => {
        expect(() =>
            runTasks({ items: [{ label: "a", qty: "1" }] }, { valueType: "create", validFields: tasksConfig.forms.create.values }),
        ).toThrow("No valid fields provided for update.");
    });

    it("throws for an unknown category", () => {
        expect(() => runTasks({ title: "x" }, { category: "nope" })).toThrow(
            "Sorry, we cannot update this item at the time.",
        );
    });
});

// ---------------------------------------------------------------------------
// The generator
// ---------------------------------------------------------------------------

const fixedCtx: RuleContext = {
    now: () => new Date("2030-01-01T00:00:00Z"),
    env: () => ({}),
};

describe("buildCategorySchema", () => {
    it("parses a create form and strips keys outside it", () => {
        const schema = buildCategorySchema(tasksConfig, { valueType: "create" });
        const parsed = schema.safeParse({ title: "Hello", tenantId: HEX, evil: 1 });
        expect(parsed.success).toBe(true);
        expect(parsed.data).toEqual({ title: "Hello", tenantId: HEX });
    });

    it("nests dot names and validates them", () => {
        const schema = buildCategorySchema(tasksConfig, { valueType: "update" });
        const ok = schema.safeParse({ title: "x", priority: "low", couple: { partnerA: "Ann", partnerB: "Bob" } });
        expect(ok.success).toBe(true);
        expect(ok.data?.couple).toEqual({ partnerA: "Ann" });

        const bad = schema.safeParse({ title: "x", priority: "low", couple: { partnerA: "<Ann>" } });
        expect(bad.success).toBe(false);
        expect(bad.error?.issues.map((i) => [i.path, i.message])).toEqual([
            [["couple", "partnerA"], "only numbers, letters and blank spaces are allowed"],
        ]);
    });

    it("runs both rules of a value-and-parent field", () => {
        const cfg = {
            forms: {
                update: {
                    values: [
                        { name: "preferences", type: "hidden", validation: "object" },
                        { name: "preferences.theme", type: "select", validation: "text", options: ["dark"] },
                    ],
                },
            },
        } as const;
        const schema = buildCategorySchema(cfg, { valueType: "update" });
        expect(schema.safeParse({ preferences: { theme: "dark", locale: "es" } }).data).toEqual({
            preferences: { theme: "dark", locale: "es" },
        });
        const bad = schema.safeParse({ preferences: { theme: "light" } });
        expect(bad.error?.issues.map((i) => [i.path, i.message])).toEqual([
            [["preferences", "theme"], "Invalid option selected"],
        ]);
    });

    it("runs rules on absent required fields exactly as the engine does", () => {
        const schema = buildCategorySchema(tasksConfig, { valueType: "update" });
        const parsed = schema.safeParse({});
        expect(parsed.success).toBe(false);
        // text / name pass `undefined` (D1 loose typing); the select overlay does not.
        expect(parsed.error?.issues.map((i) => i.path.join("."))).toEqual(["priority"]);
    });

    it("injects _id and the section isActive into array items", () => {
        const schema = buildCategorySchema(tasksConfig, { valueType: "update" });
        const base = { title: "x", priority: "low" };
        const parsed = schema.safeParse({
            ...base,
            items: [{ _id: HEX, label: "a", qty: "1", isActive: true, evil: 1 }],
            links: [{ url: "/a", isActive: true }],
        });
        expect(parsed.success).toBe(true);
        expect(parsed.data?.items).toStrictEqual([{ _id: HEX, label: "a", qty: "1", isActive: true }]);
        expect(parsed.data?.links).toEqual([{ url: "/a" }]);

        const bad = schema.safeParse({ ...base, items: [{ _id: "bad", label: "a", qty: "1", isActive: "no" }] });
        expect(bad.error?.issues.map((i) => [i.path, i.message])).toEqual([
            [["items", 0, "_id"], "Invalid ObjectId format (must be 24 hex characters)"],
            [["items", 0, "isActive"], "Value must be true or false"],
        ]);
    });

    it("reports a non-array section with the engine's message", () => {
        const schema = buildCategorySchema(tasksConfig, { valueType: "update" });
        const bad = schema.safeParse({ title: "x", priority: "low", items: "x" });
        expect(bad.error?.issues.map((i) => [i.path, i.message])).toEqual([[["items"], "items must be an array."]]);
    });

    it("adds isActive at the top level only with the form's activation toggle", () => {
        const update = buildCategorySchema(tasksConfig, { valueType: "update" });
        expect(update.safeParse({ priority: "low", isActive: "yes" }).success).toBe(false);
        const create = buildCategorySchema(tasksConfig, { valueType: "create" });
        expect(create.safeParse({ title: "x", tenantId: HEX, isActive: "yes" }).data).toEqual({ title: "x", tenantId: HEX });
    });

    it("uses resolveOptions for string option sources", () => {
        const schema = buildCategorySchema(tasksConfig, { valueType: "update", resolveOptions: () => ["c1"] });
        expect(schema.safeParse({ priority: "low", assignee: "c2" }).success).toBe(false);
        expect(schema.safeParse({ priority: "low", assignee: "c1" }).success).toBe(true);
    });

    it("passes the injected RuleContext to time-dependent rules", () => {
        const cfg = { forms: { update: { values: [{ name: "endsAt", type: "date", validation: "end" }] } } } as const;
        const schema = buildCategorySchema(cfg, { valueType: "update", ctx: fixedCtx });
        expect(schema.safeParse({ endsAt: "2029-12-31" }).success).toBe(false);
        expect(schema.safeParse({ endsAt: "2030-06-01" }).success).toBe(true);
    });

    it("omits absent optional fields and empty parents (regression: review r1 N1)", () => {
        const cfg = {
            forms: {
                update: {
                    values: [
                        { name: "notes", type: "textarea", validation: "textAllowEmptyString", required: false },
                        { name: "address.city", type: "text", validation: "text", required: false },
                        { name: "address.geo.lat", type: "number", validation: "number", required: false },
                    ],
                    arrayList: [{ name: "links", values: [{ name: "url", type: "text", validation: "relativeURL" }] }],
                },
            },
        } as const;
        const schema = buildCategorySchema(cfg, { valueType: "update" });

        const empty = schema.safeParse({});
        expect(empty.success).toBe(true);
        expect(empty.data).toStrictEqual({});
        expect(empty.data).not.toHaveProperty("address");

        const partial = schema.safeParse({ address: { city: "Lima", geo: {} }, links: undefined });
        expect(partial.data).toStrictEqual({ address: { city: "Lima" } });
    });

    it("still runs required child rules when their parent is absent", () => {
        const cfg = {
            forms: {
                update: { values: [{ name: "address.kind", type: "select", validation: "text", options: ["home"] }] },
            },
        } as const;
        const bad = buildCategorySchema(cfg, { valueType: "update" }).safeParse({});
        expect(bad.error?.issues.map((i) => [i.path, i.message])).toEqual([
            [["address", "kind"], "Invalid option selected"],
        ]);
    });

    it("returns an empty object schema for a missing form", () => {
        const schema = buildCategorySchema(tasksConfig, { valueType: "read" });
        expect(schema.safeParse({ title: "x" }).data).toEqual({});
    });
});
