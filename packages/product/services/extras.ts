import type { ProductExtras } from "@moix197/helpers";

/** Plans, expenses and add-ons are sold on orders. A plan can include visits, created with the first plan of an order. */
export const servicesExtras: ProductExtras = {
    parents: ["orders"],
    planLists: [
        {
            name: "includedVisits",
            sectionTitle: { en: "Included visits", es: "Visitas incluidas" },
            sectionTitleSingular: { en: "Visit", es: "Visita" },
            useDrawerToUpdate: true,
            itemsTable: {
                values: [
                    { key: "Title", label: { en: "Title", es: "Título" }, value: "title" },
                    { key: "Times", label: { en: "How many", es: "Cuántas" }, value: "times" },
                    { key: "Actions", label: { en: "Actions", es: "Acciones" }, value: "actions", type: "quickMenu" },
                ],
            },
            values: [
                { name: "title", label: { en: "Title", es: "Título" }, type: "text", validation: "text" },
                { name: "times", label: { en: "How many", es: "Cuántas" }, type: "number", validation: "number" },
            ],
        },
    ],
    planCreates: [{ list: "includedVisits", category: "visits", staticValues: { status: "pending" }, entryValues: { title: "title" }, repeatBy: "times" }],
};
