// Relative imports: the MCP server `require`s configs.ts at runtime without the `@/` alias.
import { defineIndustry } from "../_core/defineIndustry";
import homeGyms from "../../data/config/home_gyms";

export default defineIndustry({
    key: "gyms",
    label: { en: "Gyms", es: "Gimnasios" },
    visibility: "public",
    roles: "custom",
    categories: {},
    home: homeGyms,
    navCategories: [],
});
