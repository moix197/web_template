import type { ProductIndustry } from "@moix197/helpers";
import orders from "./config/orders";
import visits from "./config/visits";
import { servicesHome } from "./home";

/** The example industry: a business that takes orders and visits its customers. The key is stored with each workspace: never rename it. */
export const servicesIndustry = {
    key: "services",
    label: { en: "Services", es: "Servicios" },
    categories: { orders, visits },
    navCategories: ["orders", "visits", "addons", "applied_addons"],
    home: servicesHome,
} satisfies ProductIndustry;
