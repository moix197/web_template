import { describe, it, expect } from "vitest";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "../utils/validations";

function makeCommentConfigs() {
    const values = [{ name: "body", validation: "richText" }];
    return { comments: { forms: { new: { values }, update: { values } } } };
}

describe("richText fields are sanitized on write", () => {
    it("removes javascript: links that the blocklist lets through", () => {
        const configs = makeCommentConfigs();
        const out = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs,
            category: "comments",
            values: { body: '<p>hi <a href="javascript:alert(1)">x</a></p>' },
            validFields: configs.comments.forms.new.values,
            valueType: "new",
        });
        expect(out.body).not.toMatch(/javascript:/i);
        expect(out.body).toContain("<p>hi");
    });

    it("removes slash-separated event handlers", () => {
        const configs = makeCommentConfigs();
        const out = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs,
            category: "comments",
            values: { body: '<img src="x"/onerror=alert(1)>' },
            validFields: configs.comments.forms.update.values,
            valueType: "update",
        });
        expect(out.body).not.toMatch(/onerror/i);
    });
});
