/**
 * An addon saved with a create-form `unit` must stay valid in the update form:
 * a select validates against its static options, so the two lists must agree.
 */
import { describe, it, expect } from "vitest";
import addons from "@/data/config/addons";

type FieldLike = { name?: unknown; options?: unknown };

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
});
