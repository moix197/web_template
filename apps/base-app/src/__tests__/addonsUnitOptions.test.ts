/**
 * An addon saved with a create-form `unit` must stay valid in the update form:
 * a select validates against its static options, so the two lists must agree.
 */
import { describe, it, expect } from "vitest";
import addons from "@/data/config/addons";

type FieldLike = { name?: unknown; options?: unknown; defaultValue?: unknown };

function unitOptionValues(fields: readonly FieldLike[] | undefined): unknown[] {
    const unit = fields?.find((field) => field.name === "unit");
    return Array.isArray(unit?.options) ? unit.options.map((option: { value?: unknown }) => option.value) : [];
}

describe("addons unit options", () => {
    it("the update form accepts every unit the create form can store", () => {
        const createUnits = unitOptionValues(addons.forms.create.values);
        expect(createUnits).toContain("month");
        expect(unitOptionValues(addons.forms.update.values)).toEqual(createUnits);
    });

    it.each(["create", "update"] as const)("the %s form starts with one of its own units", (form) => {
        const fields: readonly FieldLike[] = addons.forms[form].values;
        expect(unitOptionValues(fields)).toContain(fields.find((field) => field.name === "unit")?.defaultValue);
    });
});
