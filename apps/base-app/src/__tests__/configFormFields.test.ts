/** Create / update form fields of every registered config are real fields (no empty placeholders). */
import { describe, it, expect } from "vitest";
import { registeredConfigs } from "./registeredConfigs";


/** `[path, field]` of each entry of forms.create.values / forms.update.values. */
function formFields(): Array<[string, Record<string, unknown>]> {
    return Object.entries(registeredConfigs).flatMap(([industry, registry]) =>
        Object.entries(registry).flatMap(([category, config]) =>
            (["create", "update"] as const).flatMap((form) => {
                const def: unknown = config?.forms?.[form];
                const values = def && typeof def === "object" && "values" in def ? def.values : undefined;
                return Array.isArray(values)
                    ? values.map((field, index): [string, Record<string, unknown>] => [
                          `${industry}.${category}.forms.${form}.values[${index}]`,
                          { ...field },
                      ])
                    : [];
            }),
        ),
    );
}

describe("config form fields", () => {
    it("are checked for the common configs and each industry", () => {
        expect(Object.keys(registeredConfigs)).toEqual(expect.arrayContaining(["common", "system", "workshop", "kiosk"]));
        expect(registeredConfigs.workshop).toHaveProperty("repairs");
    });

    it("have a non-empty name, and a non-empty type / validation when set", () => {
        const bad = formFields()
            .filter(([, field]) => field.name === "" || field.type === "" || field.validation === "")
            .map(([path]) => path);
        expect(bad).toEqual([]);
    });
});
