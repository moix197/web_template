// Relative imports: the MCP server `require`s configs.ts at runtime without the `@/` alias.
import { defineIndustry } from "../_core/defineIndustry";
import videography_projects from "../../data/config/videography_projects";
import wedding_videography_tasks from "../../data/config/wedding_videography_tasks";
import weddings from "../../data/config/weddings";
import interests from "../../data/config/interests";
import deliverables from "../../data/config/deliverables";
import applied_deliverables from "../../data/config/applied_deliverables";
import shoot_sessions from "../../data/config/shoot_sessions";
import homeWeddings from "../../data/config/home_weddings";

export default defineIndustry({
    key: "weddings",
    label: { en: "Weddings", es: "Bodas" },
    visibility: "public",
    roles: "custom",
    categories: {
        projects: videography_projects,
        // Intentional overlay of the common `tasks` key.
        tasks: wedding_videography_tasks,
        weddings,
        interests,
        deliverables,
        applied_deliverables,
        shoot_sessions,
    },
    home: homeWeddings,
    navCategories: [
        "projects",
        "weddings",
        "addons",
        "applied_addons",
        "tasks",
        "interests",
        "deliverables",
        "applied_deliverables",
        "shoot_sessions",
    ],
});
