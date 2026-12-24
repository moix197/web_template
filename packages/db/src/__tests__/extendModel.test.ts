import { afterEach, describe, expect, it, vi } from "vitest";
import mongoose, { Schema } from "mongoose";
import type { FieldDef } from "@moix197/helpers";
import { addFieldsToModel } from "../../index";

const NAME = "ExtendModelSample";
const nickname: FieldDef = { name: "nickname", type: "text", validation: "text" };

function sample() {
    const schema = new Schema({ tenantId: { type: Schema.Types.ObjectId, required: true }, title: String, address: { city: String } });
    const hook = vi.fn();
    schema.pre("validate", hook);
    schema.index({ tenantId: 1, title: 1 });
    schema.virtual("shout").get(() => "x");
    return { model: mongoose.model(NAME, schema, "extendModelSamples"), hook };
}

afterEach(() => mongoose.deleteModel(NAME));

describe("addFieldsToModel", () => {
    it("stores the field and keeps core's rules, hooks, indexes and collection", async () => {
        const { model, hook } = sample();
        const extended = addFieldsToModel(model, "samples", [nickname, { name: "visits", type: "number", validation: "number" }]);
        const row = new extended({ title: "a", nickname: "Bo", visits: "3", other: 1 });
        expect(row.toObject()).toMatchObject({ title: "a", nickname: "Bo", visits: 3 });
        expect(row.toObject()).not.toHaveProperty("other");
        await expect(row.validate()).rejects.toThrow(/tenantId/);
        expect(hook).toHaveBeenCalled();
        expect(extended.schema.indexes()).toEqual(model.schema.indexes());
        expect(extended.collection.collectionName).toBe("extendModelSamples");
        expect(mongoose.models[NAME]).toBe(extended);
    });

    it("is the same model the second time (another server bundle)", () => {
        const extended = addFieldsToModel(sample().model, "samples", [nickname]);
        expect(addFieldsToModel(extended, "samples", [nickname])).toBe(extended);
    });

    it("refuses the same name with another type, from a category stored in the same model", () => {
        const extended = addFieldsToModel(sample().model, "samples", [nickname]);
        expect(() => addFieldsToModel(extended, "otherSamples", [{ name: "nickname", type: "number", validation: "number" }])).toThrow(/"otherSamples" adds "nickname" with another type/);
        expect(addFieldsToModel(extended, "otherSamples", [{ ...nickname, type: "textarea" }])).toBe(extended);
    });

    it.each(["title", "address", "shout", "save", "_id"])("refuses the name %s, which the model already uses", (name) => {
        const { model } = sample();
        expect(() => addFieldsToModel(model, "samples", [{ ...nickname, name }])).toThrow(`already uses the name "${name}"`);
        expect(mongoose.models[NAME]).toBe(model);
    });
});
