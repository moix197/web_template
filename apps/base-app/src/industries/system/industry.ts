// Relative imports: the MCP server `require`s configs.ts at runtime without the `@/` alias.
import { defineIndustry } from "../_core/defineIndustry";
import books from "../../data/config/books";
import homeSystem from "../../data/config/home_system";

export default defineIndustry({
    key: "system",
    label: { en: "System", es: "Sistema" },
    visibility: "internal",
    roles: "custom",
    categories: { books },
    home: homeSystem,
    navCategories: ["addons", "invoices"],
});
