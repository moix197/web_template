/** An expense must be savable with every cadence its forms offer, and saved ones must stay valid. */
import { describe, expect, it } from "vitest";
import expenses from "@/data/config/expenses";
import AppliedExpense from "@/data/models/AppliedExpense.model";
import Expense from "@/data/models/Expense.model";
import ExpenseTemplate from "@/data/models/ExpenseTemplate.model";
import { readProperty } from "@moix197/helpers/src/propertyAccess";

/** Values stored before the lists were shared. */
const SAVED_CADENCES = ["one_time", "per_hour", "per_unit", "monthly", "annual"];

type FieldLike = { name?: unknown; options?: unknown; defaultValue?: unknown };

function cadenceField(fields: readonly FieldLike[] | undefined) {
    const field = fields?.find(({ name }) => name === "cadence");
    const values = Array.isArray(field?.options) ? field.options.map((option: { value?: unknown }) => option.value) : [];
    return { values, initial: field?.defaultValue };
}

describe("expense cadence", () => {
    it.each(["create", "update"] as const)("the %s form offers what the database stores", (form) => {
        const { values, initial } = cadenceField(expenses.forms[form].values);
        expect([...values].sort()).toEqual([...SAVED_CADENCES].sort());
        expect(values).toContain(initial);
    });

    it.each([
        ["expenses", Expense.schema.paths.cadence],
        ["applied expenses", AppliedExpense.schema.paths.cadence],
        ["expense templates", ExpenseTemplate.schema.paths.cadence],
    ])("%s keep every saved value and accept no other", (_name, path) => {
        const accepted = readProperty(readProperty(path, "options"), "enum");
        expect(accepted).toEqual(expect.arrayContaining(SAVED_CADENCES));
        expect(accepted).toHaveLength(SAVED_CADENCES.length);
    });
});
