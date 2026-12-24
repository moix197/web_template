/**
 * File text for a scaffolded POC industry (`new:industry`). Pure functions:
 * no file system, no registry access. The generated entry imports configs and
 * the home config only; seed and custom code are never imported by it.
 */

export interface IndustryFile {
    /** Path relative to `industries/<key>/`, forward slashes. */
    readonly relPath: string;
    readonly content: string;
}

const lit = (value: string): string => JSON.stringify(value);

export function itemsCategoryKey(key: string): string {
    return `${key}_items`;
}

export function activitiesCategoryKey(key: string): string {
    return `${key}_activities`;
}

export function industryTs(key: string, label: string): string {
    const items = itemsCategoryKey(key);
    const activities = activitiesCategoryKey(key);
    return `// Relative imports: the MCP server \`require\`s the registry at runtime without the \`@/\` alias.
// Never import \`seed/\` or \`custom/\` from here (registry import-graph guard).
import { defineIndustry } from "../_core/defineIndustry";
import ${items} from "./config/${items}";
import ${activities} from "./config/${activities}";
import home from "./home";

export default defineIndustry({
    key: ${lit(key)},
    label: { en: ${lit(label)}, es: ${lit(label)} },
    visibility: "internal",
    roles: "standard",
    categories: { ${items}, ${activities} },
    generatedModels: [${lit(items)}, ${lit(activities)}],
    home,
    features: { billing: false, payments: false, aiEmail: false, gmail: false, files: false, realtime: false },
    branding: { appName: ${lit(label)} },
});
`;
}

export function itemsConfigTs(key: string, label: string): string {
    const items = itemsCategoryKey(key);
    return `import { defineCategoryConfig, LifecycleStatusValues } from "@moix197/helpers";

const fields = [
    { name: "name", type: "text", validation: "text" },
    {
        name: "status",
        type: "select",
        validation: "text",
        options: LifecycleStatusValues.map((value) => ({ value, name: value })),
    },
    { name: "notes", type: "textarea", validation: "text", required: false },
    { name: "amount", type: "number", validation: "number", required: false },
    { name: "active", type: "checkbox", validation: "boolean", required: false },
] as const;

const readValues = [...fields.map(({ name }) => ({ name })), { name: "seqId" }];

const ${items} = defineCategoryConfig({
    data: {
        name: ${lit(items)},
        singularName: { en: ${lit(`${label} item`)}, es: ${lit(`${label} elemento`)} },
        pluralName: { en: ${lit(`${label} items`)}, es: ${lit(`${label} elementos`)} },
    },
    itemsTable: {
        values: [
            { key: "name", label: { en: "Name", es: "Nombre" }, value: "name" },
            { key: "status", label: { en: "Status", es: "Estado" }, value: "status" },
            { key: "amount", label: { en: "Amount", es: "Monto" }, value: "amount" },
        ],
    },
    forms: {
        create: { values: fields },
        update: { values: fields },
        read: { values: readValues },
    },
});

export default ${items};
`;
}

export function activitiesConfigTs(key: string, label: string): string {
    const items = itemsCategoryKey(key);
    const activities = activitiesCategoryKey(key);
    return `import { defineCategoryConfig } from "@moix197/helpers";

const fields = [
    { name: "itemId", type: "searchableSelect", validation: "objectId", options: ${lit(items)} },
    { name: "title", type: "text", validation: "text" },
    { name: "dueDate", type: "date", validation: "date", required: false },
    { name: "done", type: "checkbox", validation: "boolean", required: false },
] as const;

const readValues = [...fields.map(({ name }) => ({ name })), { name: "seqId" }];

const ${activities} = defineCategoryConfig({
    data: {
        name: ${lit(activities)},
        singularName: { en: ${lit(`${label} activity`)}, es: ${lit(`${label} actividad`)} },
        pluralName: { en: ${lit(`${label} activities`)}, es: ${lit(`${label} actividades`)} },
    },
    itemsTable: {
        values: [
            { key: "title", label: { en: "Title", es: "Título" }, value: "title" },
            { key: "dueDate", label: { en: "Due date", es: "Vence" }, value: "dueDate" },
            { key: "done", label: { en: "Done", es: "Hecho" }, value: "done" },
        ],
    },
    forms: {
        create: { values: fields },
        update: { values: fields },
        read: { values: readValues },
    },
});

export default ${activities};
`;
}

export function homeTs(key: string): string {
    const items = itemsCategoryKey(key);
    const activities = activitiesCategoryKey(key);
    return `import type { HomeConfig } from "../../types/configs";

/** Dashboard home: every standard role (owner, member, viewer) can read both categories. */
const widgets: HomeConfig["dashboardWidgets"][string] = [
    {
        type: "stats",
        props: { title: { en: "Total items", es: "Total de elementos" }, category: ${lit(items)}, statType: "count" },
    },
    {
        type: "recent",
        props: {
            title: { en: "Recent activities", es: "Actividades recientes" },
            category: ${lit(activities)},
            limit: 5,
            displayFields: [
                { key: "title", label: { en: "Title", es: "Título" } },
                { key: "dueDate", label: { en: "Due date", es: "Vence" } },
            ],
            linkPattern: "/dashboard/{tenantSlug}/${activities}/{_id}",
        },
    },
];

const home: HomeConfig = {
    dashboardWidgets: { owner: widgets, member: widgets, viewer: widgets },
};

export default home;
`;
}

export function seedDemoTs(key: string): string {
    const items = itemsCategoryKey(key);
    const activities = activitiesCategoryKey(key);
    return `import { defineDemoSeed } from "../../_seed/defineDemoSeed";

// Loaded only by \`npm run seed:demo -- ${key} --tenant <slug>\`. Never import this file from industry.ts.
export default defineDemoSeed({
    items: [
        {
            category: ${lit(items)},
            ref: "first",
            matchOn: ["name"],
            data: { name: "Sample item one", status: "active", notes: "Demo data", amount: 120, active: true },
        },
        {
            category: ${lit(items)},
            ref: "second",
            matchOn: ["name"],
            data: { name: "Sample item two", status: "paused", amount: 80, active: true },
        },
        {
            category: ${lit(items)},
            matchOn: ["name"],
            data: { name: "Sample item three", status: "inactive", amount: 0, active: false },
        },
        {
            category: ${lit(activities)},
            matchOn: ["title"],
            refs: { itemId: "first" },
            data: { title: "Call the client", dueDate: "2026-01-15", done: false },
        },
        {
            category: ${lit(activities)},
            matchOn: ["title"],
            refs: { itemId: "second" },
            data: { title: "Send the proposal", dueDate: "2026-01-22", done: true },
        },
    ],
});
`;
}

export function customReadmeMd(key: string): string {
    return `# ${key}: client-only code

Configs and lifecycle hooks come first (\`../config/\`). Only when a config cannot express a need, add code here.

- Hooks, components and server code for this client live under \`custom/\`.
- Never import anything from \`custom/\` or \`../seed/\` in \`../industry.ts\` (registry import-graph guard).
- A custom route is a thin \`apps/base-app/src/app/...\` page that re-exports from here (Next routing requires it). List every such file below.

## Files outside this folder that point here

_None yet._
`;
}

export function buildIndustryFiles(key: string, label: string): IndustryFile[] {
    return [
        { relPath: "industry.ts", content: industryTs(key, label) },
        { relPath: `config/${itemsCategoryKey(key)}.ts`, content: itemsConfigTs(key, label) },
        { relPath: `config/${activitiesCategoryKey(key)}.ts`, content: activitiesConfigTs(key, label) },
        { relPath: "home.ts", content: homeTs(key) },
        { relPath: "seed/demo.ts", content: seedDemoTs(key) },
        { relPath: "custom/README.md", content: customReadmeMd(key) },
    ];
}
