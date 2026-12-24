/**
 * Applies the product's changes to core category configs. Only the parts of
 * `ProductCategoryChange` are read, so access rules, hooks, delete and update
 * protection always stay core's. Client-safe (`configs.ts` imports it).
 */
import {
    createFormValues,
    type CategoryConfig,
    type CategoryConfigMap,
    type FieldDef,
    type FieldOption,
    type FormFieldsDef,
    type ItemsTableColumn,
    type ItemsTableColumnDef,
    type ProductCategoryChange,
    type ProductCategoryField,
} from "@moix197/helpers";
import { isProtectedCategory } from "./protectedCategories";

type FieldTexts = NonNullable<ProductCategoryChange["fields"]>;
type FormName = keyof NonNullable<ProductCategoryChange["formFields"]>;
const FORMS: readonly FormName[] = ["create", "update"];
export type CategoryChangeMap = ReadonlyMap<CategoryConfig, CategoryConfig>;

/** Membership, invites and the workspace itself decide who gets in: their shape is core's too. */
const FIXED_SHAPE_CATEGORIES: readonly string[] = ["tenants", "userTenants", "invites"];
const ADDED_FIELD_NAME = /^[a-z][A-Za-z0-9]*$/;
const SYSTEM_FIELDS: readonly string[] = ["tenantId", "seqId", "createdAt", "updatedAt", "userTenantId", "createdBy", "scope", "scopeId"];

function changeError(category: string, reason: string): Error {
    return new Error(`packages/product/settings.ts, categoryChanges "${category}": ${reason}`);
}

function namesIn(form: FormFieldsDef | undefined): string[] {
    return [...(form?.values ?? []), ...(form?.fieldList ?? []), ...(form?.arrayList ?? [])].map((field) => field.name);
}

function createFormOf(config: CategoryConfig): FormFieldsDef | undefined {
    const create = config.forms?.create;
    return createFormValues(create) ? (create as FormFieldsDef) : undefined;
}

function inputNames(config: CategoryConfig): Set<string> {
    return new Set([createFormOf(config), config.forms?.update].flatMap((form) => form?.values ?? []).map((field) => field.name));
}

function sectionNames(config: CategoryConfig): Set<string> {
    const forms = [createFormOf(config), config.forms?.update];
    return new Set(forms.flatMap((form) => [...(form?.fieldList ?? []), ...(form?.arrayList ?? [])]).map((section) => section.name));
}

function isDefinition(column: ItemsTableColumn): column is ItemsTableColumnDef & { readonly value: string } {
    return typeof column === "object" && typeof column.value === "string";
}

/** Every field name the config uses, in forms and list columns. */
function fieldNames(config: CategoryConfig): Set<string> {
    const columns = (config.itemsTable?.values ?? []).flatMap((column) => (isDefinition(column) ? [column.value] : []));
    const read = config.forms?.read?.values.map((field) => field.name) ?? [];
    return new Set([...namesIn(createFormOf(config)), ...namesIn(config.forms?.update), ...read, ...columns]);
}

/** Refuses texts that would change nothing: of a field that is gone, of a list section, or `required` without an input. */
function assertFieldsExist(category: string, config: CategoryConfig, fields: FieldTexts): void {
    const known = fieldNames(config);
    const inputs = inputNames(config);
    for (const [name, texts] of Object.entries(fields)) {
        if (!known.has(name)) throw changeError(category, `core has no such field any more: ${name}`);
        if (sectionNames(config).has(name)) throw changeError(category, `"${name}" is a list section, its texts cannot be changed`);
        if (texts.required && !inputs.has(name)) throw changeError(category, `"${name}" is not in a form, so it cannot be required`);
    }
}

function formOf(config: CategoryConfig, form: FormName): FormFieldsDef | undefined {
    return form === "create" ? createFormOf(config) : config.forms?.update;
}

function isFixed(category: string, { data }: CategoryConfig): boolean {
    return [category, data.name, data.model ?? data.name].some((key) => isProtectedCategory(key) || FIXED_SHAPE_CATEGORIES.includes(key));
}

function assertFormFieldsExist(category: string, config: CategoryConfig, formFields: NonNullable<ProductCategoryChange["formFields"]>): void {
    for (const form of FORMS) {
        const names = (formOf(config, form)?.values ?? []).map((field) => field.name);
        const gone = Object.keys(formFields[form] ?? {}).find((name) => !names.includes(name));
        if (gone !== undefined) throw changeError(category, `core's ${form} form has no such field: ${gone}`);
    }
}

/** Options can only be added to a fixed list, and never take a value core already uses. */
function assertOptions(category: string, config: CategoryConfig, texts: FieldTexts, forms: readonly FormName[]): void {
    for (const [name, { addOptions }] of Object.entries(texts)) {
        if (!addOptions) continue;
        if (isFixed(category, config)) throw changeError(category, "options cannot be added to protected records");
        const fields = forms.flatMap((form) => (formOf(config, form)?.values ?? []).filter((field) => field.name === name));
        if (fields.length === 0) throw changeError(category, `"${name}" is not in a form, so it has no options`);
        for (const field of fields) {
            const options = field.type === "select" && Array.isArray(field.options) ? (field.options as readonly FieldOption[]) : undefined;
            if (!options) throw changeError(category, `"${name}" has no fixed list of options`);
            const values = [...options, ...addOptions].map((option) => (typeof option === "string" ? option : option.value));
            if (new Set(values).size !== values.length) throw changeError(category, `"${name}" already has one of the added options`);
        }
    }
}

function assertCanAdd(category: string, config: CategoryConfig, added: readonly ProductCategoryField[]): void {
    if (added.length === 0) return;
    if (isFixed(category, config)) throw changeError(category, "fields cannot be added to protected records");
    const taken = new Set([...fieldNames(config), ...SYSTEM_FIELDS]);
    for (const { name } of added) {
        if (!ADDED_FIELD_NAME.test(name)) throw changeError(category, `field name "${name}" must be letters and digits, starting with a lowercase letter`);
        if (taken.has(name)) throw changeError(category, `field "${name}" already exists`);
        taken.add(name);
    }
}

/** Core's field with the product's texts; `required` can be switched on, never off. */
function withTexts<T extends { readonly name: string }>(field: T, texts: FieldTexts): T {
    if (!Object.hasOwn(texts, field.name)) return field;
    const { label, placeholder, helperText, required, addOptions } = texts[field.name] ?? {};
    const { options } = field as { options?: unknown };
    return {
        ...field,
        ...(label && { label }), ...(placeholder && { placeholder }), ...(helperText && { helperText }), ...(required && { required: true }),
        ...(addOptions && Array.isArray(options) && { options: [...options, ...addOptions] }),
    };
}

export function toFieldDef({ name, label, type, validation, required, placeholder, helperText, options }: ProductCategoryField): FieldDef {
    const field = {
        name, label, type, validation,
        required: required ?? false,
        ...(placeholder && { placeholder }),
        ...(helperText && { helperText }),
        ...(type === "select" && { options }),
    };
    return field as FieldDef; // `type` is a union here, so TypeScript cannot pick the member of FieldDef
}

function changeForm<T extends FormFieldsDef>(form: T | undefined, texts: FieldTexts, own: FieldTexts | undefined, added: readonly FieldDef[]): T | undefined {
    if (!form?.values) return form;
    return { ...form, values: [...form.values.map((field) => withTexts(withTexts(field, texts), own ?? {})), ...added] };
}

function changeColumns(columns: readonly ItemsTableColumn[], texts: FieldTexts, added: readonly ProductCategoryField[]): ItemsTableColumn[] {
    const changed = columns.map((column): ItemsTableColumn => {
        const definition = isDefinition(column) ? column : undefined;
        const label = definition && Object.hasOwn(texts, definition.value) ? texts[definition.value]?.label : undefined;
        return definition && label ? { ...definition, label } : column;
    });
    const isMenu = (column: ItemsTableColumn) => typeof column === "object" && column.type === "quickMenu";
    const menuAt = changed.findIndex(isMenu);
    const newColumns = added.filter((field) => field.inTable).map(({ name, label, type }): ItemsTableColumn => ({
        key: name, label, value: name, ...(type === "date" && { type }),
    }));
    changed.splice(menuAt === -1 ? changed.length : menuAt, 0, ...newColumns);
    return changed;
}

function changeCategory(config: CategoryConfig, change: ProductCategoryChange): CategoryConfig {
    const texts = change.fields ?? {};
    const added = change.addFields ?? [];
    const defs = added.map(toFieldDef);
    const { forms, itemsTable } = config;
    const createForm = createFormOf(config);
    return {
        ...config,
        data: {
            ...config.data,
            ...(change.singularName && { singularName: change.singularName }),
            ...(change.pluralName && { pluralName: change.pluralName }),
            ...(change.hideFromNav && { hideFromNav: true }),
        },
        ...(forms && {
            forms: {
                ...forms,
                ...(createForm && { create: changeForm(createForm, texts, change.formFields?.create, defs) }),
                ...(forms.update && { update: changeForm(forms.update, texts, change.formFields?.update, defs) }),
                ...(forms.read && {
                    read: { ...forms.read, values: [...forms.read.values.map((field) => withTexts(field, texts)), ...added.map(({ name }) => ({ name }))] },
                }),
            },
        }),
        ...(itemsTable && { itemsTable: { ...itemsTable, values: changeColumns(itemsTable.values, texts, added) } }),
    };
}

/** Old config -> changed config. Throws when a change names a category or field core does not have. */
export function buildCategoryChanges(
    coreConfigs: CategoryConfigMap,
    changes: Readonly<Record<string, ProductCategoryChange>> = {},
): CategoryChangeMap {
    return new Map(Object.entries(changes).map(([category, change]) => {
        const config = Object.hasOwn(coreConfigs, category) ? coreConfigs[category] : undefined;
        if (!config) throw changeError(category, "core has no such category any more; remove the change or use its new name");
        assertFieldsExist(category, config, change.fields ?? {});
        assertFormFieldsExist(category, config, change.formFields ?? {});
        assertOptions(category, config, change.fields ?? {}, FORMS);
        for (const form of FORMS) assertOptions(category, config, change.formFields?.[form] ?? {}, [form]);
        assertCanAdd(category, config, change.addFields ?? []);
        return [config, changeCategory(config, change)];
    }));
}

/** The map with changed configs in place; the others keep their identity. */
export function applyCategoryChanges(map: CategoryConfigMap, changes: CategoryChangeMap): CategoryConfigMap {
    return Object.fromEntries(Object.entries(map).map(([key, config]) => [key, config && (changes.get(config) ?? config)]));
}
