/**
 * What this app adds to core that the browser needs too. Nothing secret:
 * server-only settings go in `server.ts`.
 */
import type { ProductSettings } from "@moix197/helpers";
import { servicesExtras } from "./services/extras";
import { servicesIndustry } from "./services/industry";

export const settings: ProductSettings = {
    industries: [servicesIndustry],
    extras: servicesExtras,
    categoryChanges: {
        contacts: {
            addFields: [{ name: "company", label: { en: "Company", es: "Empresa" }, type: "text", validation: "textAllowEmptyString" }],
        },
    },
    routes: { "visits/count": "none" },
};
