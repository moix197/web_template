// ---------------------------------------------------------------------------
// CategoryConfig Meta-Schema — authoritative contract for config categories
// ---------------------------------------------------------------------------
// Grounded in the empirical survey of all 41 CategoryConfig objects enumerated
// by the config loader (2026-06-13). "Enumerated by the loader" means the union
// of `basicConfigs` and `dashboardConfig` in
// apps/base-app/src/data/config/configs.ts — NOT the raw `config/*.ts` file
// listing. The listing additionally contains the `configs.ts` barrel, three
// `home_*` HomeConfig objects, an `aiEmailConfig` pipeline-tuning object, and a
// commented-out `paymentMethods` import; none of those are live CategoryConfig
// objects and are excluded. The metaSchemaGuard test reuses this exact filter.
//
// This is the source of truth; the TypeScript `CategoryConfig` type in
// apps/base-app/src/types/configs.ts is intentionally loose and is NOT
// the contract. When this file and that type disagree, this file wins.
//
// `usedByCount` reflects TOP-LEVEL usage across those 41 configs only. A
// documented key may legitimately have usedByCount 0 if it is a valid platform
// key not currently used at the top level of any enumerated config (see
// `afterUpdate`, currently used only nested inside customActions). The guard
// test allowlists such keys via KNOWN_TOP_LEVEL_ZERO_USE.
// ---------------------------------------------------------------------------

export type Tier =
    | "core"
    | "presentation"
    | "lifecycle"
    | "ui-extensions"
    | "access-control"
    | "rare";

export interface MetaSchemaKey {
    name: string;
    type: "object" | "array" | "boolean" | "string" | "number";
    tier: Tier;
    required: boolean;
    description: string;
    usedByCount: number;
    exampleConfigs: string[];
    subKeys?: MetaSchemaSubKey[];
}

export interface MetaSchemaSubKey {
    name: string;
    type: "string" | "number" | "boolean" | "object" | "array" | "component" | "any";
    required: boolean;
    description: string;
    usedByCount: number;
}

export interface HookTypeEnum {
    phase: string;
    types: Array<{
        name: string;
        count: number;
        exampleConfigs: string[];
    }>;
}

export interface RegistrationTouchpoint {
    id: string;
    filePath: string;
    description: string;
    required: boolean;
    grepPattern: (category: string) => string;
    fixSuggestion: (category: string) => string;
}

export interface CategoryConfigMetaSchema {
    version: string;
    surveyDate: string;
    totalCategoryConfigs: number;
    tiers: Tier[];
    keys: MetaSchemaKey[];
    hookTypeEnums: HookTypeEnum[];
    registrationTouchpoints: RegistrationTouchpoint[];
}

// ---------------------------------------------------------------------------
// Top-level keys — organized by tier
// ---------------------------------------------------------------------------

const coreKeys: MetaSchemaKey[] = [
    {
        name: "data",
        type: "object",
        tier: "core",
        required: true,
        description:
            "Core metadata for the category: name, labels, icon, navigation placement, and scoping. Always present.",
        usedByCount: 41,
        exampleConfigs: ["addons", "weddings", "contacts"],
        subKeys: [
            { name: "name", type: "string", required: true, description: "Unique category identifier (matches filename)", usedByCount: 41 },
            { name: "singularName", type: "string", required: true, description: "UI label, singular form", usedByCount: 41 },
            { name: "pluralName", type: "string", required: true, description: "UI label, plural form", usedByCount: 41 },
            { name: "icon", type: "component", required: false, description: "React icon component (stubbed as () => null in MCP)", usedByCount: 30 },
            { name: "scope", type: "string", required: false, description: "Scope context: 'all' | 'related' | 'userOnly'", usedByCount: 13 },
            { name: "hideFromNav", type: "boolean", required: false, description: "Hide from sidebar navigation", usedByCount: 28 },
            { name: "navOrder", type: "number", required: false, description: "Navigation sort order", usedByCount: 11 },
            { name: "navParent", type: "string", required: false, description: "Parent nav group key", usedByCount: 12 },
            { name: "navParentDef", type: "object", required: false, description: "Inline parent nav definition (label, icon, navOrder)", usedByCount: 7 },
            { name: "model", type: "string", required: false, description: "Alternate model name when config name differs from model name", usedByCount: 10 },
            { name: "configName", type: "string", required: false, description: "Alternate config name (used by discardedEmails)", usedByCount: 1 },
            { name: "menuPosition", type: "string", required: false, description: "Menu position override", usedByCount: 1 },
            { name: "scopeField", type: "string", required: false, description: "Field to use for scoping (e.g. notifications -> recipientId)", usedByCount: 1 },
        ],
    },
];

const presentationKeys: MetaSchemaKey[] = [
    {
        name: "forms",
        type: "object",
        tier: "presentation",
        required: false,
        description:
            "Form definitions for read/create/update views. Missing only in configs that are table-only (e.g. expensesModels).",
        usedByCount: 40,
        exampleConfigs: ["addons", "contacts", "plans"],
        subKeys: [
            { name: "read", type: "object", required: false, description: "Read-only display fields", usedByCount: 36 },
            { name: "create", type: "object", required: false, description: "Create form fields + validation", usedByCount: 32 },
            { name: "update", type: "object", required: false, description: "Update form fields + validation", usedByCount: 37 },
            { name: "new", type: "object", required: false, description: "Create-form variant keyed 'new' instead of 'create' (legacy alias used by transactions).", usedByCount: 1 },
            { name: "defaultValues", type: "object", required: false, description: "Default values for form fields", usedByCount: 4 },
            { name: "readFull", type: "object", required: false, description: "Extended read view (admin variant)", usedByCount: 1 },
            { name: "headerActions", type: "array", required: false, description: "Action descriptors rendered as a dropdown in a form section header (forms.update.headerActions; same descriptor shape as related[].customActions).", usedByCount: 1 },
        ],
    },
    {
        name: "itemsTable",
        type: "object",
        tier: "presentation",
        required: false,
        description:
            "Table/list display configuration. Missing only in configs that are form-only (e.g. fileSystem).",
        usedByCount: 37,
        exampleConfigs: ["addons", "contacts", "invoices"],
        subKeys: [
            { name: "values", type: "array", required: true, description: "Column definitions array", usedByCount: 37 },
            { name: "indexValueName", type: "string", required: false, description: "Index column label", usedByCount: 7 },
            { name: "displayMode", type: "string", required: false, description: "Display mode: 'list', 'timeline', etc.", usedByCount: 6 },
            { name: "allowDisplayModeToggle", type: "boolean", required: false, description: "Allow user to switch display modes", usedByCount: 6 },
            { name: "groupBy", type: "string", required: false, description: "Group rows by this field", usedByCount: 1 },
            { name: "groupOrder", type: "array", required: false, description: "Sort order for groups", usedByCount: 1 },
            { name: "allowGroupToggle", type: "boolean", required: false, description: "Allow user to toggle grouping", usedByCount: 1 },
            { name: "customActions", type: "array", required: false, description: "Custom row/toolbar actions", usedByCount: 3 },
            { name: "initialLimit", type: "number", required: false, description: "Initial row limit", usedByCount: 1 },
            { name: "highlight", type: "array", required: false, description: "Row highlight rules", usedByCount: 1 },
            { name: "pageSize", type: "number", required: false, description: "URL-driven server pagination page size. When set, dashboard category page renders Prev/Next controls and forwards _limit/_offset to the API. Orthogonal to initialLimit (client-side slice in TableHover). Set to a positive integer (e.g. 25); falsy values are ignored.", usedByCount: 4 },
        ],
    },
];

const lifecycleKeys: MetaSchemaKey[] = [
    {
        name: "beforeDelete",
        type: "array",
        tier: "lifecycle",
        required: false,
        description: "Validation-only hooks run by /api/delete (runBeforeDeleteHooks) against the tenant-scoped item before it is deleted. Throw to abort. Used for validateMembershipChange.",
        usedByCount: 1,
        exampleConfigs: ["userTenants"],
    },
    {
        name: "beforeNew",
        type: "array",
        tier: "lifecycle",
        required: false,
        description: "Hooks that run before creating a new item. Most common: addValue for injecting tenantId/createdBy.",
        usedByCount: 27,
        exampleConfigs: ["addons", "aiContexts", "applied_addons"],
    },
    {
        name: "afterNew",
        type: "array",
        tier: "lifecycle",
        required: false,
        description: "Hooks that run after creating a new item. Used for side effects: creating related items, sending notifications, scheduling jobs.",
        usedByCount: 14,
        exampleConfigs: ["applied_addons", "applied_plans", "interests"],
    },
    {
        name: "afterUpdate",
        type: "array",
        tier: "lifecycle",
        required: false,
        description:
            "Hooks that run after updating an item. Valid platform lifecycle phase, but currently used ONLY nested inside customActions/customActionHooks (e.g. aiEmailDrafts, applied_deliverables, shoot_sessions) — NOT at the top level of any enumerated config. Top-level usedByCount is therefore 0; allowlisted via KNOWN_TOP_LEVEL_ZERO_USE in the guard test.",
        usedByCount: 0,
        exampleConfigs: ["aiEmailDrafts", "applied_deliverables", "shoot_sessions"],
    },
    {
        name: "afterDelete",
        type: "array",
        tier: "lifecycle",
        required: false,
        description: "Hooks that run after deleting an item. deleteItem cascades run inside the delete transaction; every other hook (broadcastRefetch, disconnectRealtimeUser) runs after commit via runAfterDeleteHooks.",
        usedByCount: 11,
        exampleConfigs: ["applied_addons", "comments", "interests"],
    },
    {
        name: "beforeUpdate",
        type: "array",
        tier: "lifecycle",
        required: false,
        description:
            "Hooks that run before updating an item (addValue, status transition / membership / currency validation, ensureSingleDefault). Valid platform lifecycle phase, but read ONLY from forms.update.beforeUpdate by /api/update: no enumerated config declares it at the top level (CategoryConfig has no top-level beforeUpdate). Top-level usedByCount is therefore 0; allowlisted via KNOWN_TOP_LEVEL_ZERO_USE in the guard test.",
        usedByCount: 0,
        exampleConfigs: ["filterPresets", "merchantAccount", "aiEmailDrafts"],
    },
];

const uiExtensionKeys: MetaSchemaKey[] = [
    {
        name: "postCreationBehavior",
        type: "object",
        tier: "ui-extensions",
        required: false,
        description: "Controls UI behavior after item creation: redirect, toast, form clearing, delay.",
        usedByCount: 7,
        exampleConfigs: ["addons", "contacts", "deliverables"],
    },
    {
        name: "preventNewItemFromCategoryPage",
        type: "boolean",
        tier: "ui-extensions",
        required: false,
        description: "When true, hides the 'New' button on the category list page. Used for items created from parent context only.",
        usedByCount: 7,
        exampleConfigs: ["aiContexts", "emailIntegrations", "queueJobHistory"],
    },
    {
        name: "views",
        type: "object",
        tier: "ui-extensions",
        required: false,
        description: "Enables view toggle (e.g. list vs. board) on the category page.",
        usedByCount: 4,
        exampleConfigs: ["shoot_sessions", "videography_projects", "wedding_videography_tasks"],
    },
    {
        name: "defaultFilters",
        type: "object",
        tier: "ui-extensions",
        required: false,
        description: "Default filter state applied on first load of the category page.",
        usedByCount: 2,
        exampleConfigs: ["discardedEmails", "incomingEmails"],
    },
    {
        name: "commandPaletteConfig",
        type: "object",
        tier: "ui-extensions",
        required: false,
        description: "Command palette behavior: parent relationship, search scoping.",
        usedByCount: 2,
        exampleConfigs: ["wedding_videography_tasks", "weddings"],
    },
    {
        name: "filters",
        type: "object",
        tier: "ui-extensions",
        required: false,
        description: "Filter configuration for the category list page.",
        usedByCount: 3,
        exampleConfigs: ["videography_projects", "wedding_videography_tasks", "weddings"],
    },
    {
        name: "statusColors",
        type: "object",
        tier: "ui-extensions",
        required: false,
        description: "Maps status string values to display colors.",
        usedByCount: 1,
        exampleConfigs: ["invoices"],
    },
    {
        name: "allowCreateInBulk",
        type: "boolean",
        tier: "ui-extensions",
        required: false,
        description:
            "When true, enables bulk creation UI for this category (multi-item create form + /api/bulkCreate endpoint).",
        usedByCount: 2,
        exampleConfigs: ["contacts", "plans"],
    },
    {
        name: "optimisticUpdate",
        type: "object",
        tier: "ui-extensions",
        required: false,
        description:
            "Enables config-driven optimistic updates for the category. When enabled, the UI patches the cache immediately on mutation, calls the API in the background, and reverts on failure.",
        usedByCount: 2,
        exampleConfigs: ["filterPresets", "userPreferences"],
        subKeys: [
            { name: "enabled", type: "boolean", required: true, description: "Whether optimistic updates are active for this category", usedByCount: 2 },
            { name: "retryOnError", type: "boolean", required: true, description: "When true, the error toast includes a retry action button", usedByCount: 2 },
            { name: "debounceMs", type: "number", required: true, description: "Milliseconds to debounce before dispatching the API call (e.g. 300)", usedByCount: 2 },
        ],
    },
    {
        name: "broadcastOnUpdate",
        type: "boolean",
        tier: "ui-extensions",
        required: false,
        description:
            "When false, suppresses websocket broadcasts on create/update/delete — for private per-user categories like userPreferences.",
        usedByCount: 1,
        exampleConfigs: ["userPreferences"],
    },
];

const accessControlKeys: MetaSchemaKey[] = [
    {
        name: "access",
        type: "object",
        tier: "access-control",
        required: false,
        description: "Granular RBAC overrides at system or tenant level.",
        usedByCount: 3,
        exampleConfigs: ["invoices", "plans", "users"],
    },
    {
        name: "visibility",
        type: "object",
        tier: "access-control",
        required: false,
        description: "Role-based visibility rules that filter items by ownership or assignment.",
        usedByCount: 4,
        exampleConfigs: ["shoot_sessions", "videography_projects", "weddings"],
    },
    {
        name: "accessMirroring",
        type: "object",
        tier: "access-control",
        required: false,
        description: "Cascade access grants from a parent item to its children (e.g. project -> tasks).",
        usedByCount: 4,
        exampleConfigs: ["videography_projects", "wedding_videography_tasks", "weddings"],
    },
    {
        name: "disableBulkUpdate",
        type: "boolean",
        tier: "access-control",
        required: false,
        description: "Reject /api/bulkUpdate for this category (assertBulkUpdateAllowed); items can only be changed one at a time.",
        usedByCount: 1,
        exampleConfigs: ["userTenants"],
    },
    {
        name: "preventDelete",
        type: "boolean",
        tier: "access-control",
        required: false,
        description: "Reject /api/delete for this category whatever the role's permissions, \"*\" included; for records that must be kept.",
        usedByCount: 4,
        exampleConfigs: ["invoices", "transactions", "userActivity"],
    },
    {
        name: "requireMembershipToUpdate",
        type: "boolean",
        tier: "access-control",
        required: false,
        description: "Require the user to be a member of the item (via an assignment field) to update it.",
        usedByCount: 1,
        exampleConfigs: ["wedding_videography_tasks"],
    },
    {
        name: "skipRoleCheckForCreate",
        type: "boolean",
        tier: "access-control",
        required: false,
        description: "Allow any authenticated user to create items regardless of role permissions.",
        usedByCount: 1,
        exampleConfigs: ["tenants"],
    },
    {
        name: "requiresActiveTenant",
        type: "boolean",
        tier: "access-control",
        required: false,
        description: "When false, the category can be created without a pre-existing active tenant (bootstrap categories only). Absent or true = tenant-scoped (default).",
        usedByCount: 3,
        exampleConfigs: ["tenants", "users", "userTenants"],
    },
];

const rareKeys: MetaSchemaKey[] = [
    {
        name: "createAction",
        type: "object",
        tier: "rare",
        required: false,
        description: "Replaces the default create flow with a custom action (e.g. OAuth connect button).",
        usedByCount: 1,
        exampleConfigs: ["emailIntegrations"],
    },
    {
        name: "dataSource",
        type: "object",
        tier: "rare",
        required: false,
        description: "Per-action custom API endpoint overrides. Keys: getAll, create, update, delete — each a string URL starting with /api/. Omitted keys fall back to platform defaults.",
        usedByCount: 3,
        exampleConfigs: ["invites", "queueJobHistory", "userActivity"],
        subKeys: [
            { name: "getAll", type: "string", required: false, description: "Custom URL for fetching all items (replaces /api/getData)", usedByCount: 2 },
            { name: "create", type: "string", required: false, description: "Custom URL for creating items (replaces /api/create)", usedByCount: 1 },
            { name: "update", type: "string", required: false, description: "Custom URL for updating items (replaces /api/update)", usedByCount: 0 },
            { name: "delete", type: "string", required: false, description: "Custom URL for deleting items (replaces /api/delete)", usedByCount: 0 },
        ],
    },
    {
        name: "pdfExtraction",
        type: "object",
        tier: "rare",
        required: false,
        description: "PDF field extraction configuration with pattern matching rules.",
        usedByCount: 1,
        exampleConfigs: ["videography_projects"],
    },
    {
        name: "afterPdfExtraction",
        type: "array",
        tier: "rare",
        required: false,
        description: "Lifecycle hooks triggered after PDF extraction completes.",
        usedByCount: 1,
        exampleConfigs: ["videography_projects"],
    },
    {
        name: "customActionHooks",
        type: "object",
        tier: "rare",
        required: false,
        description: "Custom button action handlers for table row or detail page actions.",
        usedByCount: 1,
        exampleConfigs: ["wedding_videography_tasks"],
    },
];

// ---------------------------------------------------------------------------
// Hook type enumerations — validated by validate_config
// ---------------------------------------------------------------------------

export const hookTypeEnums: HookTypeEnum[] = [
    {
        phase: "beforeNew",
        types: [
            { name: "addValue", count: 26, exampleConfigs: ["addons", "aiContexts", "contacts"] },
            { name: "preventDuplicateCreate", count: 3, exampleConfigs: ["aiContexts", "interests"] },
            { name: "validateItemsLimit", count: 1, exampleConfigs: ["filterPresets"] },
            { name: "validateProviderCurrencyConstraint", count: 1, exampleConfigs: ["merchantAccount"] },
        ],
    },
    {
        phase: "afterNew",
        types: [
            { name: "newItem", count: 10, exampleConfigs: ["applied_addons", "applied_plans"] },
            { name: "sendNotification", count: 5, exampleConfigs: ["comments", "interests"] },
            { name: "updateItem", count: 3, exampleConfigs: ["applied_plans", "videography_projects"] },
            { name: "addValue", count: 2, exampleConfigs: ["interests", "memberships"] },
            { name: "newItemsFromArray", count: 1, exampleConfigs: ["applied_plans"] },
            { name: "scheduleJob", count: 1, exampleConfigs: ["incomingEmails"] },
            { name: "broadcastRefetch", count: 1, exampleConfigs: ["memberships"] },
            { name: "sendEmail", count: 1, exampleConfigs: ["interests"] },
        ],
    },
    {
        phase: "beforeUpdate",
        types: [
            // Nested in forms.update.beforeUpdate (count 0 at top level).
            { name: "ensureSingleDefault", count: 0, exampleConfigs: ["filterPresets"] },
            // Nested in forms.update.beforeUpdate (count 0 at top level).
            { name: "validateProviderCurrencyConstraint", count: 0, exampleConfigs: ["merchantAccount"] },
            // Valid hook type; currently only nested inside customActions (count 0 at top level).
            { name: "validateStatusTransition", count: 0, exampleConfigs: ["applied_deliverables", "aiEmailDrafts"] },
            // Nested in forms.update.beforeUpdate (count 0 at top level).
            { name: "validateMembershipChange", count: 0, exampleConfigs: ["userTenants"] },
            // Nested in forms.update.beforeUpdate: per-key cap (consumeRateLimit), 429 when exceeded.
            { name: "rateLimit", count: 0, exampleConfigs: ["aiEmailDrafts"] },
        ],
    },
    {
        phase: "beforeDelete",
        types: [
            { name: "validateMembershipChange", count: 1, exampleConfigs: ["userTenants"] },
        ],
    },
    {
        phase: "afterUpdate",
        types: [
            // No enumerated config uses afterUpdate at the top level (top-level usedByCount 0);
            // afterUpdate hooks currently live only nested inside customActions. These hook
            // types remain documented so validate_config still recognises them when present.
            { name: "updateItem", count: 0, exampleConfigs: ["aiEmailDrafts", "applied_deliverables"] },
            { name: "broadcastRefetch", count: 0, exampleConfigs: ["aiEmailDrafts", "shoot_sessions"] },
            { name: "scheduleJob", count: 0, exampleConfigs: ["aiEmailDrafts"] },
            { name: "atomicVersionCreate", count: 0, exampleConfigs: ["applied_deliverables"] },
            // Nested in forms.update.afterUpdate: post-commit POST /disconnect to the realtime server.
            { name: "disconnectRealtimeUser", count: 0, exampleConfigs: ["userTenants"] },
        ],
    },
    {
        phase: "afterDelete",
        types: [
            { name: "deleteItem", count: 9, exampleConfigs: ["applied_addons", "comments", "interests"] },
            { name: "broadcastRefetch", count: 1, exampleConfigs: ["memberships"] },
            { name: "disconnectRealtimeUser", count: 3, exampleConfigs: ["users", "userTenants", "tenants"] },
        ],
    },
];

// ---------------------------------------------------------------------------
// Registration touchpoints — where every new config must be wired in
// ---------------------------------------------------------------------------

export const registrationTouchpoints: RegistrationTouchpoint[] = [
    {
        id: "configs",
        filePath: "apps/base-app/src/data/config/configs.ts",
        description: "Import + basicConfigs entry (industry configs are listed in the industry registry entry, not here)",
        required: true,
        grepPattern: (category) => category,
        fixSuggestion: (category) =>
            `Add \`import ${category}Config from "./${category}";\` at the top,\n` +
            `add \`${category}: ${category}Config,\` to basicConfigs.\n` +
            `Do NOT add it under dashboardConfig.<industry>: industry maps are spread from the industry registry and would overwrite such a key. ` +
            `Add an industry's category to its entry's \`categories\` instead (apps/base-app/src/industries/<key>/industry.ts).`,
    },
    {
        id: "models",
        filePath: "apps/base-app/src/data/models/models.ts",
        description: "Import + handWrittenModels entry (only if config introduces a new Mongo model)",
        required: false, // only when a new model is needed
        grepPattern: (category) => category,
        fixSuggestion: (category) =>
            `If this config uses a new model, add the model import and \`${category}: ${category}Model,\` to handWrittenModels.\n` +
            `If it shares an existing model, no change needed here.`,
    },
    {
        id: "industryRegistry",
        filePath: "apps/base-app/src/industries/registry.ts",
        description:
            "Industry registration list; the entry's `categories` (industries/<key>/industry.ts) holds the category, and nav, metadata and icons derive from it",
        required: true,
        // Only confirms the registry file exists: it lists entries, not categories, and the checker reads this one file.
        // Verifying an entry's `categories` needs configTools.ts support (follow-up).
        grepPattern: () => "industryList",
        fixSuggestion: (category) =>
            `Add \`${category}: ${category}Config,\` to \`categories\` of the industry's entry (apps/base-app/src/industries/<key>/industry.ts); ` +
            `a new industry is one import and one \`industryList\` element in apps/base-app/src/industries/registry.ts. ` +
            `Dashboard nav lists \`navCategories\` (default: all the entry's category keys); no DashboardContext.tsx edit is needed.`,
    },
    {
        id: "rbacRegistry",
        filePath: "apps/base-app/src/data/roles/registry.ts",
        description:
            "Category permissions on every role for relevant industries (required only for industries with `roles: \"custom\"`; `roles: \"standard\"` entries get the generated preset)",
        required: true,
        grepPattern: (category) => `${category}:`,
        fixSuggestion: (category) =>
            `Add \`"${category}:*"\` (or explicit action permissions like \`"${category}:read"\`, \`"${category}:create"\`) ` +
            `to each relevant role in the industry's role registry.`,
    },
];

// ---------------------------------------------------------------------------
// Assembled meta-schema
// ---------------------------------------------------------------------------

export const categoryConfigMetaSchema: CategoryConfigMetaSchema = {
    version: "1.1.0",
    surveyDate: "2026-06-13",
    totalCategoryConfigs: 40,
    tiers: ["core", "presentation", "lifecycle", "ui-extensions", "access-control", "rare"],
    keys: [
        ...coreKeys,
        ...presentationKeys,
        ...lifecycleKeys,
        ...uiExtensionKeys,
        ...accessControlKeys,
        ...rareKeys,
    ],
    hookTypeEnums,
    registrationTouchpoints,
};
