import type { ProductIndustry } from "@moix197/helpers";
import videography_projects from "./config/videography_projects";
import wedding_videography_tasks from "./config/wedding_videography_tasks";
import weddings from "./config/weddings";
import interests from "./config/interests";
import deliverables from "./config/deliverables";
import applied_deliverables from "./config/applied_deliverables";
import shoot_sessions from "./config/shoot_sessions";
import homeWeddings from "./home";

export const weddingsIndustry = {
    key: "weddings",
    label: { en: "Weddings", es: "Bodas" },
    visibility: "public",
    roles: "custom",
    categories: {
        projects: videography_projects,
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
} satisfies ProductIndustry;
