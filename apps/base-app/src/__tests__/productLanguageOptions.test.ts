import { expect, it, vi } from "vitest";
import tenants from "@/data/config/tenants";
import userPreferences from "@/data/config/userPreferences";
import Tenants from "@/data/models/Tenants.model";

vi.mock("@moix197/product", async (importActual) => ({
    ...(await importActual<object>()),
    settings: { languages: { fr: { name: "Français", texts: { "common.save": "Enregistrer" } } } },
}));

interface Field {
    name: string;
    options?: unknown;
}
const optionsOf = (fields: readonly unknown[] | undefined, name: string) => (fields as Field[]).find((field) => field.name === name)?.options;

it("a product language can be chosen by a person and by a workspace, after core's two", () => {
    const french = { value: "fr", name: { en: "Français", es: "Français" } };
    for (const form of [userPreferences.forms.create, userPreferences.forms.update]) {
        const options = optionsOf(form.values, "preferences.locale") as unknown[];
        expect(options).toHaveLength(3);
        expect(options.at(-1)).toEqual(french);
    }
    expect((optionsOf(tenants.forms?.create?.values, "language") as unknown[]).at(-1)).toEqual(french);
    expect(Tenants.schema.path("language").options.enum).toEqual(["en", "es", "fr"]);
});
