import { afterAll, expect, it, vi } from "vitest";
import type { ProductSettings } from "@moix197/helpers";

// A field added to a wedding category, whose stored model has another name than the category

const moodboard = { name: "moodboard", label: { en: "Moodboard", es: "Moodboard" }, type: "text", validation: "text" } as const;
const settings = { categoryChanges: { videography_projects: { addFields: [moodboard] } } } satisfies ProductSettings;
vi.mock("@moix197/product", async (importActual) => ({ ...(await importActual<object>()), settings }));
vi.mock("@moix197/product/server", () => ({ serverSettings: {} }));

afterAll(() => vi.resetModules());

it("an added field reaches the projects of weddings and their stored model, and no other category", async () => {
    const { basicConfigs, getConfigByCategory } = await import("@/data/config/configs");
    const { basicModels } = await import("@/data/models/models");
    const project = getConfigByCategory("weddings").projects!;
    expect(project.forms?.update?.values?.at(-1)).toMatchObject({ name: "moodboard" });
    expect(getConfigByCategory("weddings").tasks).toBe(basicConfigs.wedding_videography_tasks);
    expect(project.data.model).toBe("projects");
    expect(basicModels.projects.schema.path("moodboard")).toBeDefined();
});
