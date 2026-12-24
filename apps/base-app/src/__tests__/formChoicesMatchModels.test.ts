/**
 * Every choice and default a form offers must be one the database accepts, and
 * a default must be one of the choices: otherwise the form cannot be saved.
 */
import mongoose from "mongoose";
import type { Schema, SchemaType } from "mongoose";
import { describe, expect, it } from "vitest";
import { getConfigByCategory } from "@/data/config/configs";
import { basicModels } from "@/data/models/models";
import { industryRegistry } from "@/industries/registry";
import { readProperty } from "@moix197/helpers/src/propertyAccess";

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const entriesOf = (value: unknown): [string, unknown][] => (value && typeof value === "object" ? Object.entries(value) : []);
const isSet = (value: unknown): boolean => value !== undefined && value !== "" && !Array.isArray(value);

/** What the database may store in the field; null when it takes any value. */
function allowedValues(path: SchemaType | undefined): unknown[] | null {
    const item = path instanceof mongoose.Schema.Types.Array ? readProperty(path, "embeddedSchemaType") : path;
    const values = listOf(readProperty(readProperty(item, "options"), "enum"));
    const stored = values.length > 0 ? values : listOf(readProperty(item, "enumValues"));
    return stored.length > 0 ? stored : null;
}

/** Whether the database refuses the value, read as the model stores it (`uppercase`). */
function isRefused(path: SchemaType | undefined, value: unknown): boolean {
    const upper = readProperty(readProperty(path, "options"), "uppercase") === true;
    const stored = upper && typeof value === "string" ? value.toUpperCase() : value;
    return allowedValues(path)?.includes(stored) === false;
}

const choicesOf = (field: unknown): unknown[] | null => {
    const options = readProperty(field, "options");
    return Array.isArray(options) ? options.map((option) => (typeof option === "string" ? option : readProperty(option, "value"))) : null;
};

/** What is wrong with the fields of one form. */
function fieldProblems(fields: unknown, schema: Schema | undefined, at: string): string[] {
    return listOf(fields).flatMap((field) => {
        const name = String(readProperty(field, "name"));
        const path = schema?.path(name);
        const choices = choicesOf(field);
        const initial = readProperty(field, "defaultValue");
        return [
            ...(choices ?? []).filter((value) => isRefused(path, value)).map((value) => `${at}.${name}: the database refuses the choice "${value}"`),
            ...(isSet(initial) && isRefused(path, initial) ? [`${at}.${name}: the database refuses the default "${initial}"`] : []),
            ...(isSet(initial) && choices?.includes(initial) === false ? [`${at}.${name}: the default "${initial}" is not a choice`] : []),
        ];
    });
}

/** The values a new item gets without anyone choosing them. */
function presetProblems(values: unknown, schema: Schema | undefined, at: string): string[] {
    return entriesOf(values)
        .filter(([name, value]) => isSet(value) && isRefused(schema?.path(name), value))
        .map(([name, value]) => `${at}.${name}: the database refuses "${value}"`);
}

function formProblems(category: string, config: unknown, schema: Schema | undefined): string[] {
    const forms = readProperty(config, "forms");
    const ofForms = ["create", "update"].flatMap((form) => {
        const declared = readProperty(forms, form);
        const at = `${category}.${form}`;
        const lists = [...listOf(readProperty(declared, "fieldList")), ...listOf(readProperty(declared, "arrayList"))];
        return [
            ...fieldProblems(readProperty(declared, "values"), schema, at),
            ...lists.flatMap((list) => {
                const name = String(readProperty(list, "name"));
                return fieldProblems(readProperty(list, "values"), schema?.path(name)?.schema, `${at}.${name}`);
            }),
        ];
    });
    return [
        ...ofForms,
        ...presetProblems(readProperty(forms, "defaultValues"), schema, `${category}.defaultValues`),
        ...listOf(readProperty(config, "beforeNew")).flatMap((hook) => presetProblems(readProperty(hook, "staticValues"), schema, `${category}.beforeNew`)),
    ];
}

const schemas = new Map<string, Schema>(Object.entries(basicModels).map(([name, model]) => [name, model.schema]));

describe("the choices of every form", () => {
    it.each([null, ...industryRegistry.keys])("are accepted by the database (%s)", (industry) => {
        const configs = getConfigByCategory(industry);
        expect(Object.entries(configs).flatMap(([category, config]) => formProblems(category, config, schemas.get(category)))).toEqual([]);
    });

    it.each([null, ...industryRegistry.keys])("are compared with a model in every category that has a form (%s)", (industry) => {
        const withForm = Object.entries(getConfigByCategory(industry)).filter(([, config]) => {
            const forms = readProperty(config, "forms");
            return ["create", "update"].some((form) => listOf(readProperty(readProperty(forms, form), "values")).some(choicesOf));
        });
        expect(withForm.map(([category]) => category).filter((category) => !schemas.has(category))).toEqual([]);
    });

    it("finds a refused choice, a refused default and a default that is no choice, also in a list", () => {
        const schema = new mongoose.Schema({ unit: { type: String, enum: ["a", "b"] }, tags: [{ type: String, enum: ["t"] }], rows: [{ kind: { type: String, enum: ["k"] } }] });
        const field = (name: string, value: string, defaultValue?: string) => ({ name, options: [{ value }], defaultValue });
        const forms = {
            create: { values: [field("unit", "c", "a"), field("tags", "x")] },
            update: { values: [], fieldList: [{ name: "rows", values: [field("kind", "k", "z")] }] },
            defaultValues: { unit: "d" },
        };
        expect(formProblems("things", { forms, beforeNew: [{ staticValues: { unit: "e" } }] }, schema)).toEqual([
            'things.create.unit: the database refuses the choice "c"',
            'things.create.unit: the default "a" is not a choice',
            'things.create.tags: the database refuses the choice "x"',
            'things.update.rows.kind: the database refuses the default "z"',
            'things.update.rows.kind: the default "z" is not a choice',
            'things.defaultValues.unit: the database refuses "d"',
            'things.beforeNew.unit: the database refuses "e"',
        ]);
    });
});
