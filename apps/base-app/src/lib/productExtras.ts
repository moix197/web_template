/**
 * Plans, expenses and add-ons sold on a record: the categories they can hang
 * from are the product's (`extras` in `packages/product/settings.ts`). The list
 * is read once at startup and refused there when wrong; a request never adds to
 * it, and the create routes refuse any other (`extraParents.ts`). Without it
 * the four categories below do not exist in the app. Client-safe.
 */
import { settings } from "@moix197/product";
import type { CategoryConfig, CategoryConfigMap, HookActionOfType, ProductExtras, ProductIndustry, ProductPlanCreate } from "@moix197/helpers";

export const EXTRA_CATEGORIES: readonly string[] = ["addons", "applied_addons", "applied_expenses", "applied_plans"];
/** The ones stored with the record they were sold on. */
export const APPLIED_CATEGORIES: readonly string[] = ["applied_addons", "applied_expenses", "applied_plans"];

const FIELD_NAME = /^[a-z][A-Za-z0-9]*$/;
/** Set by core on every item a plan creates. */
const CORE_FIELDS: readonly string[] = ["tenantId", "seqId", "scope", "scopeId", "projectTitle", "appliedBy", "appliedByDisplay", "appliedAt", "userTenantId", "createdBy", "createdAt", "updatedAt"];
const SECTION_HOOKS: readonly string[] = ["beforeNew", "beforeUpdate", "afterUpdate", "beforeDelete", "afterDelete", "customActions", "customActionHooks"];

const refuse = (problem: string): never => {
    throw new Error(`packages/product/settings.ts, extras: ${problem}`);
};

const repeated = (names: readonly string[]): string | undefined => names.find((name, index) => names.indexOf(name) !== index);

function assertParents(parents: readonly string[], ownCategories: readonly string[]): void {
    if (parents.length === 0) refuse("parents is empty; leave extras out when nothing can be sold on a record");
    const unknown = parents.find((parent) => !ownCategories.includes(parent));
    if (unknown !== undefined) refuse(`"${unknown}" is not a category of the product's industries`);
    if (repeated(parents) !== undefined) refuse(`parents lists "${repeated(parents)}" twice`);
}

/** A section of a record's page that sells extras must say it sells them on that record. */
function assertSections(category: string, config: CategoryConfig, parents: readonly string[]): void {
    for (const { name, additionalDataValues } of config.forms?.update?.related ?? []) {
        if (!APPLIED_CATEGORIES.includes(name)) continue;
        if (!parents.includes(category)) refuse(`"${category}" shows ${name} but is not in parents`);
        // The add-on form has no parent of its own to fall back to.
        const scope = additionalDataValues?.scope ?? (name === "applied_addons" ? undefined : parents[0]);
        if (scope !== category) refuse(`the ${name} section of "${category}" needs additionalDataValues { scope: "${category}" }`);
    }
}

function assertPlanLists({ planLists = [] }: ProductExtras): void {
    const names = planLists.map(({ name }) => name);
    const wrong = names.find((name) => !FIELD_NAME.test(name));
    if (wrong !== undefined) refuse(`planLists "${wrong}": the name must be letters and digits, starting with a lowercase letter`);
    if (repeated(names) !== undefined) refuse(`planLists has "${repeated(names)}" twice`);
    for (const section of planLists) {
        const hook = SECTION_HOOKS.find((key) => key in section);
        if (hook !== undefined) refuse(`planLists "${section.name}": ${hook} is not allowed here`);
    }
}

function assertPlanCreate(create: ProductPlanCreate, { planLists = [] }: ProductExtras, ownCategories: readonly string[]): void {
    const problem = (text: string) => refuse(`planCreates "${create.list}": ${text}`);
    const section = planLists.find(({ name }) => name === create.list);
    if (!ownCategories.includes(create.category)) problem(`"${create.category}" is not a category of the product's industries`);
    const entryFields = section?.values?.map(({ name }) => name) ?? problem("planLists has no such list");
    const used = [...Object.values(create.entryValues), ...(create.repeatBy === undefined ? [] : [create.repeatBy])];
    const gone = used.find((name) => !entryFields.includes(name));
    if (gone !== undefined) problem(`the list has no field "${gone}"`);
    const set = [...Object.keys(create.entryValues), ...Object.keys(create.staticValues ?? {})];
    const bad = set.find((name) => !FIELD_NAME.test(name) || CORE_FIELDS.includes(name));
    if (bad !== undefined) problem(`"${bad}" cannot be set here`);
    if (repeated(set) !== undefined) problem(`"${repeated(set)}" is set twice`);
}

export type ResolvedExtras = Required<ProductExtras>;

/** The product's setting, checked; null when the app sells nothing on its records. */
export function resolveExtras(extras: ProductExtras | undefined, industries: readonly Pick<ProductIndustry, "categories">[]): ResolvedExtras | null {
    const own = industries.flatMap(({ categories }) => Object.entries(categories));
    const ownNames = own.map(([name]) => name);
    if (extras) assertParents(extras.parents, ownNames);
    for (const [name, config] of own) if (config) assertSections(name, config, extras?.parents ?? []);
    if (!extras) return null;
    assertPlanLists(extras);
    for (const create of extras.planCreates ?? []) {
        assertPlanCreate(create, extras, ownNames);
        const without = industries.find(({ categories }) => !Object.hasOwn(categories, create.category) && extras.parents.some((parent) => Object.hasOwn(categories, parent)));
        if (without) refuse(`planCreates "${create.list}": an industry in which plans are sold does not have "${create.category}"`);
    }
    return Object.freeze({
        parents: Object.freeze([...extras.parents]),
        planLists: Object.freeze([...(extras.planLists ?? [])]),
        planCreates: Object.freeze([...(extras.planCreates ?? [])]),
    });
}

export const productExtras = resolveExtras(settings.extras, settings.industries ?? []);

/** Without the setting the categories are gone, so every read and write of them is refused like an unknown one. */
export function withoutUnusedExtras(map: CategoryConfigMap, extras: ResolvedExtras | null = productExtras): CategoryConfigMap {
    if (extras) return map;
    return Object.fromEntries(Object.entries(map).filter(([category]) => !EXTRA_CATEGORIES.includes(category)));
}

/** The one parent, or null when there are several and each item names its own. */
const onlyParent = productExtras?.parents.length === 1 ? (productExtras.parents[0] ?? null) : null;

/** What the hidden `scope` of a new item starts with. */
export const defaultParent = productExtras?.parents[0] ?? "";
/** The category in which a hook looks up the record an item is sold on. */
export const parentLookup = onlyParent ?? "{scope}";

/** The items the first plan on a record creates, one hook per list, in the order the product lists them. */
export function planCreateHooks(extras: ResolvedExtras | null = productExtras): HookActionOfType<"newItemsFromArray">[] {
    return (extras?.planCreates ?? []).map(({ list, category, staticValues, entryValues, repeatBy, keepAppliedBy }) => ({
        type: "newItemsFromArray",
        condition: { path: "_guard_existingPlanId", exists: false },
        category,
        modelKey: category,
        sourceFromDb: { name: "plans", dynamicData: [{ key: "_id", value: "planId" }], arrayField: list },
        triggerAfterHooks: true,
        ...(repeatBy !== undefined && { repeatByField: repeatBy }),
        staticValues: { ...staticValues, ...(onlyParent !== null && { scope: onlyParent }) },
        insertedItemValues: {
            ...(onlyParent === null && { scope: "scope" }),
            scopeId: "scopeId",
            tenantId: "tenantId",
            projectTitle: "projectTitle",
            ...(keepAppliedBy && {
                appliedBy: "appliedBy",
                "appliedByDisplay.name": "appliedByDisplay.name",
                "appliedByDisplay.email": "appliedByDisplay.email",
            }),
        },
        arrayEntryValues: { ...entryValues },
        ...(keepAppliedBy && { modifiedValues: [{ name: "appliedAt", rule: "now" }] }),
    }));
}

/** The plan's own list fields, those that create items first. */
export function planListNames(extras: ResolvedExtras | null = productExtras): string[] {
    return [...new Set([...(extras?.planCreates ?? []).map(({ list }) => list), ...(extras?.planLists ?? []).map(({ name }) => name)])];
}
