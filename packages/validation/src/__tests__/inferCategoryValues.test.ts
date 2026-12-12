import { describe, expectTypeOf, it } from "vitest";
import type * as z from "zod/mini";
import type { ValidationRuleName } from "@moix197/helpers";
import { buildCategorySchema, type InferCategoryValues } from "../../index";
import type { RuleValueTypes, RuleValueTypesAreComplete } from "../schema/ruleValueTypes";

// Type-level tests: `tsc --noEmit` (npm run typecheck) is the real assertion.

const config = {
    data: { name: "tasks" },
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
                { name: "tags", type: "multiSearchableSelect", validation: "text", options: ["a", "b"] },
                { name: "assignee", type: "searchableSelect", validation: "text", options: "contacts" },
                { name: "budget", type: "number", validation: "number", required: false },
                { name: "done", type: "checkbox", validation: "boolean" },
                { name: "dueDate", type: "date", validation: "date", required: false },
                { name: "couple.partnerA", type: "text", validation: "name" },
                { name: "couple.partnerB", type: "text", validation: "name", required: false },
                { name: "meta.trial.endDate", type: "date", validation: "date", required: false },
                { name: "preferences", type: "hidden", validation: "object" },
                { name: "preferences.theme", type: "select", validation: "text", options: [{ value: "dark", name: "Dark" }] },
            ],
            fieldList: [
                {
                    name: "items",
                    hasSepareteActivationToggle: true,
                    values: [
                        { name: "label", type: "text", validation: "text" },
                        { name: "qty", type: "number", validation: "number" },
                    ],
                },
            ],
            arrayList: [{ name: "links", values: [{ name: "url", type: "text", validation: "relativeURL" }] }],
        },
    },
} as const;

type BooleanInput = boolean | "true" | "false";
type NumericInput = number | `${number}`;

describe("RuleValueTypes", () => {
    it("has one key per rule name", () => {
        expectTypeOf<keyof RuleValueTypes>().toEqualTypeOf<ValidationRuleName>();
        expectTypeOf<RuleValueTypesAreComplete>().toEqualTypeOf<true>();
    });
});

describe("InferCategoryValues", () => {
    it("types a flat create form", () => {
        expectTypeOf<InferCategoryValues<typeof config, "create">>().toEqualTypeOf<{
            title: string;
            tenantId: string;
        }>();
    });

    it("types the update form: nesting, optionality, option unions, toggle and sections", () => {
        type Values = InferCategoryValues<typeof config, "update">;
        expectTypeOf<Values>().toEqualTypeOf<{
            title: string;
            notes?: string;
            priority: "low" | "high";
            tags: readonly ("a" | "b")[];
            assignee: string;
            budget?: NumericInput;
            done: BooleanInput;
            dueDate?: Date | string;
            couple: { partnerA: string; partnerB?: string };
            meta?: { trial?: { endDate?: Date | string } };
            preferences: Record<string, unknown> & { theme: "dark" };
            isActive?: BooleanInput;
            items?: readonly { label: string; qty: NumericInput; _id?: string; isActive: BooleanInput }[];
            links?: readonly { url: string; _id?: string }[];
        }>();
    });

    it("is empty for a form the config does not define", () => {
        expectTypeOf<InferCategoryValues<typeof config, "read">>().toEqualTypeOf<{}>();
    });
});

describe("buildCategorySchema", () => {
    it("returns a schema whose output is the inferred values", () => {
        const schema = buildCategorySchema(config, { valueType: "update" });
        expectTypeOf(schema).toEqualTypeOf<z.ZodMiniType<InferCategoryValues<typeof config, "update">, unknown>>();
        expectTypeOf<z.output<typeof schema>>().toEqualTypeOf<InferCategoryValues<typeof config, "update">>();
    });
});
