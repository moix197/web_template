/**
 * A field the item can't be without is refused when it is empty, on creation and
 * on edits: otherwise only the database refuses it, with a vague message.
 */
import { describe, expect, it } from "vitest";
import { readProperty, setNestedValue, type ValidatedFieldDef } from "@moix197/helpers";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { basicConfigs, getConfigByCategory } from "@/data/config/configs";
import { basicModels } from "@/data/models/models";

type FormName = "create" | "update";

/** Every registered config once, with its category. */
const configs = Array.from(
    new Map<unknown, string>(
        [basicConfigs, getConfigByCategory("weddings"), getConfigByCategory("system")].flatMap((registry) =>
            Object.entries(registry).map(([category, config]): [unknown, string] => [config, category]),
        ),
    ),
    ([config, category]): [string, unknown] => [category, config],
);

function readFields(config: unknown, form: FormName): ValidatedFieldDef[] {
    const values = readProperty(readProperty(readProperty(config, "forms"), form), "values");
    return Array.isArray(values) ? values : [];
}

/** The database refuses an item without the field. */
function isStoredRequired(config: unknown, category: string, field: string): boolean {
    const name = readProperty(readProperty(config, "data"), "model") ?? category;
    const schema = readProperty(readProperty(basicModels, String(name)), "schema") as
        | { path(field: string): { options?: { required?: unknown } } | undefined }
        | undefined;
    return schema?.path(field)?.options?.required === true;
}

function refusesEmpty(config: unknown, form: FormName, field: ValidatedFieldDef): boolean {
    const values = {};
    setNestedValue(values, field.name, "");
    try {
        validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs: { any: config },
            category: "any",
            values,
            validFields: [field],
            valueType: form,
        });
        return false;
    } catch {
        return true;
    }
}

/** Needed fields that no generated form has a user fill in, or that are checked elsewhere. */
const EXCEPTIONS: Record<string, readonly string[]> = {
    // Written with its own editor, which does not send an empty comment.
    comments: ["body"],
    // Found by the payment routes ("Optional - auto-detected").
    checkoutSessions: ["billToModel", "billToId"],
    // Written by hooks; nested values are left to the database.
    relationships: ["from.kind", "from.id", "to.kind", "to.id"],
};

/** Filled in by the server or by another field, never by the user. */
const isAutomatic = (field: ValidatedFieldDef) => field.type === "hidden" || field.type === "calculated";

describe("required fields of the forms", () => {
    it.each(configs)("%s: can't be left empty on creation or emptied on edits", (category, config) => {
        const neededOnCreate = new Set(
            readFields(config, "create")
                .filter((field) => !isAutomatic(field) && refusesEmpty(config, "create", field))
                .map(({ name }) => name),
        );
        const accepted = (["create", "update"] as const).flatMap((form) =>
            readFields(config, form)
                .filter((field) => !isAutomatic(field) && !EXCEPTIONS[category]?.includes(field.name))
                .filter(({ name }) => neededOnCreate.has(name) || isStoredRequired(config, category, name))
                .filter((field) => !refusesEmpty(config, form, field))
                .map(({ name }) => `${form}: ${name}`),
        );
        expect(accepted).toEqual([]);
    });
});
