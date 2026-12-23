/**
 * Dashboard nav derivation: per-category client metadata and the nav buckets
 * `DashboardContext` hands to `TenantDataContainer`.
 *
 * Client-safe: type-only imports, no roles, models or server code.
 */
import type { CategoryConfigMap, ClientCategoryConfig, ConfigIcon, CustomActionDef, NavParentDef } from "@moix197/helpers";
import type { IndustryRegistry } from "./defineIndustry";

/** Non-serializable config parts the API cannot send, merged back in by category. */
export type ConfigMetadataEntry = {
    icon?: ConfigIcon;
    customActions?: readonly CustomActionDef[];
    navParentDef?: NavParentDef;
};

export type NavCategory = { name: string; config: ClientCategoryConfig };
export type NavBucket = { categories: NavCategory[] };

/** Categories every industry's nav shows (platform layer). */
export const COMMON_NAV_CATEGORIES: readonly string[] = [
    "users",
    "tenants",
    "userTenants",
    "invites",
    "payments",
    "transactions",
    "contacts",
    "plans",
    "applied_plans",
    "applied_expenses",
    "expenses",
    "merchantAccounts",
    "subscriptions",
    "memberships",
    "notifications",
    "filterPresets",
    "invoices",
    "fileSystem",
    "comments",
    "emailIntegrations",
    "incomingEmails",
    "aiEmailDrafts",
    "aiContexts",
    "discardedEmails",
    "queueJobHistory",
    "userActivity",
    "userPreferences",
];

/** Local actions are re-merged only when the API could not serialize them (a component-valued field). */
function hasFunctionValue(actions: readonly CustomActionDef[] | undefined): boolean {
    return !!actions?.some((action) => Object.values(action).some((value: unknown) => typeof value === "function"));
}

/**
 * `{ icon, navParentDef, customActions? }` per category, from the local
 * (unserialized) configs. `icon` and `customActions` are keyed by category
 * key; `navParentDef` by `data.configName || data.name` (a config may declare
 * a parent group under a different key than its category).
 */
export function buildConfigMetadata(configs: CategoryConfigMap): Record<string, ConfigMetadataEntry> {
    const metadata: Record<string, ConfigMetadataEntry> = {};
    const entries = Object.entries(configs).flatMap(([key, config]) => (config ? [[key, config] as const] : []));
    for (const [key, config] of entries) {
        const customActions = config.itemsTable?.customActions;
        metadata[key] = {
            icon: config.data?.icon,
            ...(hasFunctionValue(customActions) && { customActions }),
        };
    }
    for (const [, config] of entries) {
        const parentDef = config.data?.navParentDef;
        const key = config.data?.configName || config.data?.name;
        if (parentDef && key) metadata[key] = { ...metadata[key], navParentDef: parentDef };
    }
    return metadata;
}

function pickCategories(configs: Readonly<Record<string, ClientCategoryConfig>>, names: readonly string[]): NavBucket {
    return {
        categories: Object.entries(configs)
            .filter(([name]) => names.includes(name))
            .map(([name, config]) => ({ name, config })),
    };
}

/** `common` plus one bucket per registry industry (its `navCategories`, else all its category keys). */
export function buildConfigByTenant(
    enrichedConfigs: Readonly<Record<string, ClientCategoryConfig>>,
    registry: Pick<IndustryRegistry, "list">,
): Record<string, NavBucket> {
    const buckets: Record<string, NavBucket> = { common: pickCategories(enrichedConfigs, COMMON_NAV_CATEGORIES) };
    for (const entry of registry.list) {
        buckets[entry.key] = pickCategories(enrichedConfigs, entry.navCategories ?? Object.keys(entry.categories));
    }
    return buckets;
}

/** Empty `common` plus an empty bucket per registry industry. */
export function emptyConfigByTenant(registry: Pick<IndustryRegistry, "list">): Record<string, NavBucket> {
    const buckets: Record<string, NavBucket> = { common: { categories: [] } };
    for (const entry of registry.list) buckets[entry.key] = { categories: [] };
    return buckets;
}
