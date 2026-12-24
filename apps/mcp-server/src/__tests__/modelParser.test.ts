import { readdirSync, readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { getModelSchema, listModelNames } from "../loaders/modelParser";

const MODELS_DIR = resolve(__dirname, "../../../base-app/src/data/models");

/** Every `model("X", ...)` / `mongoose.model("X", ...)` name declared in the models folder. */
function declaredModelNames(): string[] {
    return readdirSync(MODELS_DIR)
        .filter((f) => f.endsWith(".ts") && f !== "models.ts")
        .flatMap((f) => [...readFileSync(resolve(MODELS_DIR, f), "utf8").matchAll(/\bmodel(?:<\w+>)?\(\s*"(\w+)"/g)])
        .flatMap((match) => match[1] ?? []);
}

describe("model schema parser", () => {
    it("finds every declared model, with fields", async () => {
        const declared = declaredModelNames();
        expect(declared.length).toBeGreaterThan(30);
        // The app's own models come on top
        expect(await listModelNames()).toEqual(expect.arrayContaining(declared));
        for (const name of declared) {
            expect((await getModelSchema(name))?.fields, name).not.toEqual([]);
        }
    });

    it.each([
        ["User", "account"],
        ["Invoice", "amountDue"],
        ["Payment", "tenantId"],
        // Its sub-document schemas are declared first.
        ["Contact", "tenantId"],
    ])("reads the fields of %s", async (name, field) => {
        const schema = await getModelSchema(name);
        expect(schema?.fields.map((f) => f.name)).toContain(field);
    });
});
