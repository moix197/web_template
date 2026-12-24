/**
 * What this app adds to core that the browser needs too. Nothing secret:
 * server-only settings go in `server.ts`.
 */
import type { ProductSettings } from "@moix197/helpers";
import { weddingsExtras } from "./weddings/extras";
import { weddingsIndustry } from "./weddings/industry";

export const settings: ProductSettings = {
    industries: [weddingsIndustry],
    extras: weddingsExtras,
    categoryChanges: {
        memberships: {
            formFields: {
                update: {
                    role: {
                        addOptions: [
                            { value: "lead_videographer", name: { en: "Lead Videographer", es: "Videógrafo Principal" } },
                            { value: "videographer", name: { en: "Videographer", es: "Videógrafo" } },
                        ],
                    },
                },
            },
        },
        relationships: {
            formFields: {
                create: {
                    "from.kind": { placeholder: { en: "e.g., tasks, projects, weddings", es: "ej.: tasks, projects, weddings" } },
                    "to.kind": { placeholder: { en: "e.g., projects, weddings", es: "ej.: projects, weddings" } },
                },
            },
        },
    },
};
