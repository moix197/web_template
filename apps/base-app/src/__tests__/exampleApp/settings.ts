/**
 * The small neutral app core's tests run with, in place of whatever the real
 * app put in its product folder (`vitest.product.setup.ts`). Test-only: nothing
 * outside `__tests__` may import it.
 *
 * `workshop` is a repair shop: a repair is the parent of appointments and
 * inspections, has members and a signed contract. `kiosk` has no categories of
 * its own.
 */
import type { CategoryConfig, HomeConfig, ProductExtras, ProductIndustry, ProductSettings } from "@moix197/helpers";

const same = (text: string) => ({ en: text, es: text });
const text = (name: string, label: string) => ({ name, label: same(label), type: "text", validation: "text" }) as const;
const optionalText = (name: string, label: string) => ({ ...text(name, label), validation: "textAllowEmptyString" }) as const;
const options = (...values: string[]) => values.map((value) => ({ value, name: same(value) }));
const status = (...values: string[]) =>
    ({ name: "status", label: same("Status"), type: "select", validation: "text", defaultValue: values[0], options: options(...values) }) as const;

/** The repair an appointment or an inspection belongs to. */
const repairField = { name: "scopeId", label: same("Repair"), type: "searchableSelect", validation: "objectId", keyToUseAsValue: "_id", keyToDisplay: "title", options: "repairs" } as const;
const visibility = {
    rules: {
        private: { allowedRoles: [], allowCreator: true, allowOwner: true, allowAssignees: true, allowTenantOwner: true },
        public: { allowedRoles: ["*"], allowCreator: true, allowOwner: true, allowAssignees: true, allowTenantOwner: true },
    },
    availableOptions: ["private", "public"],
    defaultVisibility: "private",
} satisfies CategoryConfig["visibility"];

/** That parent is fixed by the server and looked up in the caller's workspace. */
const inheritsRepair = {
    type: "addValue",
    staticValues: { scope: "repairs" },
    fromDbValues: [{ name: "repairs", dynamicData: [{ key: "_id", value: "scopeId" }], valuesToUse: [{ key: "repairTitle", value: "title" }] }],
} as const;
const customerName = {
    name: "contacts",
    dynamicData: [{ key: "_id", value: "customer" }],
    valuesToUse: [{ key: "customerDisplay.name", value: "displayName" }],
} as const;

export const repairs = {
    data: { name: "repairs", singularName: same("Repair"), pluralName: same("Repairs"), scope: "all", navOrder: 1 },
    views: { enabled: true },
    itemsTable: { values: [{ key: "title", label: same("Title"), value: "title" }, { key: "dueAt", label: same("Due"), value: "dueAt", type: "date" }] },
    beforeNew: [
        { type: "addValue", modifiedValues: [{ name: "receivedAt", rule: "now" }], userValues: { createdBy: "userTenant._id" }, fromDbValues: [customerName] },
    ],
    afterNew: [
        {
            type: "newItem",
            category: "memberships",
            triggerAfterHooks: true,
            staticValues: { scope: "repairs", role: "owner", status: "active" },
            insertedItemValues: { scopeId: "_id" },
            userValues: { userTenantId: "userTenant._id", tenantId: "userTenant.tenantId" },
        },
    ],
    forms: {
        create: {
            values: [
                text("title", "Title"),
                { name: "customer", label: same("Customer"), type: "searchableSelect", validation: "objectId", keyToUseAsValue: "_id", keyToDisplay: "email", options: "contacts" },
                status("active", "on_hold", "completed"),
            ],
        },
        read: { values: ["title", "customer", "customerDisplay", "status", "dueAt", "documentReferences", "tenantId", "seqId"].map((name) => ({ name })) },
        update: {
            values: [
                text("title", "Title"),
                status("active", "on_hold", "completed"),
                { name: "dueAt", label: same("Due"), type: "date", validation: "date", required: false },
                { name: "documentReferences.contract", label: same("Contract"), type: "file", validation: "fileObject", rootName: "repairs", parentId: "_id", documentFolder: "contract", tenantId: "tenantId", required: false },
            ],
            beforeUpdate: [{ type: "addValue", triggerFields: ["customer"], fromDbValues: [customerName] }],
            afterUpdate: [{ type: "broadcastRefetch", category: "repairs", triggerFields: ["visibility"] }],
            related: [
                { name: "appointments", sectionTitle: same("Appointments"), relatedValue: "scopeId", passedValue: "_id" },
                { name: "inspections", sectionTitle: same("Inspections"), relatedValue: "scopeId", passedValue: "_id" },
            ],
        },
    },
    visibility,
    accessMirroring: { enabled: true, targets: [{ category: "inspections", strategy: "indirect", matchField: "scopeId" }] },
} satisfies CategoryConfig;

export const appointments = {
    data: { name: "appointments", singularName: same("Appointment"), pluralName: same("Appointments"), scope: "all", navOrder: 2 },
    itemsTable: { values: [{ key: "title", label: same("Title"), value: "title" }, { key: "status", label: same("Status"), value: "status" }] },
    beforeNew: [inheritsRepair],
    afterNew: [
        {
            type: "newItem",
            category: "relationships",
            staticValues: { rel: "child_of", "from.kind": "appointments" },
            insertedItemValues: { "from.id": "_id", "to.id": "scopeId", "to.kind": "scope" },
            userValues: { tenantId: "userTenant.tenantId" },
        },
    ],
    forms: {
        create: { values: [repairField, text("title", "Title"), status("todo", "in_progress", "done")] },
        read: { values: ["scope", "scopeId", "repairTitle", "title", "status", "visibility", "notes", "tenantId", "seqId"].map((name) => ({ name })) },
        update: { values: [text("title", "Title"), status("todo", "in_progress", "done"), optionalText("notes", "Notes")] },
    },
    visibility,
} satisfies CategoryConfig;

export const inspections = {
    data: { name: "inspections", singularName: same("Inspection"), pluralName: same("Inspections"), scope: "all", hideFromNav: true },
    beforeNew: [inheritsRepair],
    forms: {
        create: { values: [repairField, text("result", "Result"), { name: "estimate", label: same("Estimate"), type: "number", validation: "number", required: false }] },
        read: { values: ["scope", "scopeId", "result", "estimate", "notes", "tenantId", "seqId"].map((name) => ({ name })) },
        update: { values: [text("result", "Result"), optionalText("notes", "Notes")] },
    },
    visibility,
} satisfies CategoryConfig;

const countWidget = (title: string, category: string) => ({ type: "stats", props: { title, category, statType: "count" } }) as const;

export const workshopHome = {
    dashboardWidgets: { owner: [countWidget("Repairs", "repairs")], user: [countWidget("My appointments", "appointments")], viewer: [countWidget("Appointments", "appointments")] },
} satisfies HomeConfig;

export const workshop = {
    key: "workshop",
    label: { en: "Workshop", es: "Taller" },
    categories: { repairs, appointments, inspections },
    navCategories: ["repairs", "appointments", "addons"],
    home: workshopHome,
} satisfies ProductIndustry;

export const kiosk = { key: "kiosk", label: { en: "Kiosk", es: "Quiosco" }, categories: {}, navCategories: [] } satisfies ProductIndustry;

/** Plans, expenses and add-ons are sold on repairs; a plan can include inspections. */
export const extras = {
    parents: ["repairs"],
    planLists: [
        {
            name: "includedInspections",
            sectionTitle: same("Inspections"),
            values: [text("kind", "Kind"), { name: "times", label: same("Times"), type: "number", validation: "number" }],
        },
    ],
    planCreates: [{ list: "includedInspections", category: "inspections", staticValues: { notes: "From the plan" }, entryValues: { result: "kind" }, repeatBy: "times" }],
} satisfies ProductExtras;

export const settings = { industries: [workshop, kiosk], extras } satisfies ProductSettings;
