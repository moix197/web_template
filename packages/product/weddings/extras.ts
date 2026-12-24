import type { ProductExtras } from "@moix197/helpers";

/** What a plan includes, as sections of its form. Stored fields: `planFields.ts`. */
const planLists = [
    {
        name: "includedDeliverables",
        sectionTitle: { en: "Included Deliverables", es: "Entregables incluidos" },
        sectionTitleSingular: { en: "Deliverable", es: "Entregable" },
        useDrawerToUpdate: true,
        itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            values: [
                { key: "Name", value: "name" },
                { key: "Actions", value: "actions", type: "quickMenu" },
            ],
        },
        values: [
            {
                name: "deliverableId",
                label: { en: "Select Deliverable", es: "Selecciona un entregable" },
                type: "searchableSelect",
                validation: "text",
                keyToUseAsValue: "_id",
                keyToDisplay: "name",
                options: "deliverables",
                optionsFilter: { key: "status", value: "active" },
            },
            {
                name: "name",
                label: { en: "Deliverable Name", es: "Nombre del entregable" },
                type: "text",
                validation: "text",
            },
        ],
    },
    {
        name: "includedSessions",
        sectionTitle: { en: "Shoot Sessions", es: "Sesiones de fotos" },
        sectionTitleSingular: { en: "Shoot Session", es: "Sesion de fotos" },
        useDrawerToUpdate: true,
        itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            values: [
                { key: "Label", value: "label" },
                { key: "Kind", value: "kind" },
                { key: "Count", value: "count" },
                { key: "Actions", value: "actions", type: "quickMenu" },
            ],
        },
        values: [
            {
                name: "label",
                label: { en: "Day Label", es: "Etiqueta del dia" },
                type: "text",
                validation: "textAllowEmptyString",
                helperText: { en: "e.g. 'Wedding Day', 'Rehearsal Dinner'", es: "p. ej. 'Dia de la boda', 'Cena de ensayo'" },
            },
            {
                name: "kind",
                label: { en: "Day Kind", es: "Tipo de dia" },
                type: "select",
                validation: "text",
                options: [
                    { value: "full", name: { en: "Full", es: "Completo" } },
                    { value: "rehearsal", name: { en: "Rehearsal", es: "Ensayo" } },
                    { value: "prep", name: { en: "Prep", es: "Preparacion" } },
                    { value: "photoshoot", name: { en: "Photoshoot", es: "Sesion de fotos" } },
                    { value: "other", name: { en: "Other", es: "Otro" } },
                ],
            },
            {
                name: "count",
                label: { en: "How many", es: "Cuantos" },
                type: "number",
                validation: "number",
            },
        ],
    },
] satisfies ProductExtras["planLists"];

/** Plans, expenses and add-ons are sold on projects. The names are stored: never rename one. */
export const weddingsExtras: ProductExtras = {
    parents: ["projects"],
    planLists,
    // Each created item's own afterNew adds its filming or edit task. Its beforeNew does not run:
    // when shoot_sessions or applied_deliverables set more there, add it here too.
    planCreates: [
        {
            list: "includedSessions",
            category: "shoot_sessions",
            staticValues: { status: "pending" },
            entryValues: { kind: "kind", label: "label" },
            repeatBy: "count",
        },
        {
            list: "includedDeliverables",
            category: "applied_deliverables",
            staticValues: { status: "draft", currentVersion: 1, versions: [{ version: 1, status: "draft" }] },
            entryValues: { deliverableId: "deliverableId", deliverableName: "name" },
            keepAppliedBy: true,
        },
    ],
};
