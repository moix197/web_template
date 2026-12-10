/**
 * Industry registry core: the entry type, its identity helper and the pure
 * builders/checks the registration list (`industries/registry.ts`) and
 * `data/config/configs.ts` use.
 *
 * Client-safe: type-only imports, no roles, models or server code (the
 * import-graph guard in `__tests__/industryRegistry.test.ts` enforces it).
 *
 * Adding a field later: declare it optional on `IndustryDefinition` and
 * resolve its default in a `resolve<Field>(entry)` helper here. Existing
 * entries are never edited for it.
 */
import type { CategoryConfig, CategoryConfigMap, LocalizedText, RejectExtraKeys } from "@moix197/helpers";
import type { HomeConfig } from "@/types/configs";
import type { IndustryBranding } from "./branding";
import { INDUSTRY_FEATURES, type IndustryFeature } from "./features";

/** May be widened later (e.g. `"hidden"`), never narrowed. */
export type IndustryVisibility = "public" | "internal";

/** `custom`: hand-written set in `data/roles/registry.ts`; `standard`: the generated preset. */
export type IndustryRoleSource = "custom" | "standard";

export interface IndustryDefinition {
    /** Stored as `Tenant.industry`. Matches `INDUSTRY_KEY_PATTERN`. */
    readonly key: string;
    readonly label: LocalizedText;
    readonly visibility: IndustryVisibility;
    readonly roles: IndustryRoleSource;
    /** Category key -> config, overlaid on the common categories. Keys are global. */
    readonly categories: CategoryConfigMap;
    /** Dashboard nav categories; defaults to the keys of `categories`. */
    readonly navCategories?: readonly string[];
    readonly home?: HomeConfig;
    /** Feature flags (`_core/features.ts`); an omitted key means on. Resolve with `resolveFeatures`. */
    readonly features?: Readonly<Partial<Record<IndustryFeature, boolean>>>;
    /** Dashboard name, logo and colour for this industry's workspaces. Resolve with `resolveBranding` (`_core/branding.ts`). */
    readonly branding?: IndustryBranding;
    /**
     * Keys of `categories` whose Mongoose model is generated from the config
     * (`buildGeneratedModels`, `@moix197/db`) instead of a hand-written file.
     * Each config must have `data.name` equal to the key and no other `data.model`.
     */
    readonly generatedModels?: readonly string[];
}

/** One category whose model `data/models/models.ts` generates (same shape as `GeneratedModelSpec`, `@moix197/db`). */
export interface GeneratedCategorySpec {
    readonly industry: string;
    readonly category: string;
    readonly config: CategoryConfig;
}

/** The entry's enabled features: every feature not explicitly set to `false`. */
export function resolveFeatures(entry: IndustryDefinition): ReadonlySet<IndustryFeature> {
    return new Set(INDUSTRY_FEATURES.filter((feature) => entry.features?.[feature] !== false));
}

/** Stored tenant values with no registry entry; they resolve to the common configs only. */
export const LEGACY_INDUSTRY_KEYS = ["lovebooks", "custom"] as const;

export const INDUSTRY_KEY_PATTERN = /^[a-z][a-z0-9_]*$/;

const RESERVED_INDUSTRY_KEYS: readonly string[] = ["common", ...LEGACY_INDUSTRY_KEYS];

/** Category configs and the home config are checked by their own types (`defineCategoryConfig`, `HomeConfig`). */
type ShallowChecked<T> = Omit<T, "categories" | "home">;

/**
 * Identity helper for an industry entry. Unknown fields are a compile error
 * (`unknownConfigKeys` names them), and literals are kept (`key` stays a
 * string literal, so `IndustryKey` is a union).
 */
export function defineIndustry<const T extends IndustryDefinition>(
    entry: T & NoInfer<RejectExtraKeys<ShallowChecked<T>, ShallowChecked<IndustryDefinition>>>,
): T {
    return entry;
}

export interface IndustryRegistry<TEntry extends IndustryDefinition = IndustryDefinition> {
    readonly list: readonly TEntry[];
    /** A lookup may miss (legacy / unknown stored values). */
    readonly byKey: Readonly<Partial<Record<string, TEntry>>>;
    readonly keys: readonly TEntry["key"][];
    /** Same shape as `IndustryConfigRegistry` minus `common` (spread into `dashboardConfig`). */
    readonly categoriesByIndustry: Readonly<Record<string, CategoryConfigMap>>;
    readonly homeByIndustry: Readonly<Partial<Record<string, HomeConfig>>>;
    /** Every entry's `generatedModels`, in registration order. */
    readonly generatedModelSpecs: readonly GeneratedCategorySpec[];
}

function registryError(reason: string): Error {
    return new Error(`Industry registry: ${reason}`);
}

function assertValidIndustryKey(key: string, seen: ReadonlySet<string>): void {
    if (!INDUSTRY_KEY_PATTERN.test(key)) {
        throw registryError(`key "${key}" must match ${INDUSTRY_KEY_PATTERN}`);
    }
    if (RESERVED_INDUSTRY_KEYS.includes(key)) {
        throw registryError(`key "${key}" is reserved ("common" and legacy industry keys cannot be entries)`);
    }
    if (seen.has(key)) throw registryError(`duplicate key "${key}"`);
}

/** The spec for one `generatedModels` item; throws unless the key names a category whose config uses that key as its model. */
function toGeneratedCategorySpec(entry: IndustryDefinition, category: string): GeneratedCategorySpec {
    const config = hasOwnKey(entry.categories, category) ? entry.categories[category] : undefined;
    if (!config) {
        throw registryError(`industry "${entry.key}" lists generated model "${category}", which is not a category of the entry`);
    }
    if (config.data.name !== category) {
        throw registryError(
            `industry "${entry.key}" generated model "${category}" has data.name "${config.data.name}" (must equal the key)`,
        );
    }
    if (config.data.model !== undefined && config.data.model !== category) {
        throw registryError(
            `industry "${entry.key}" generated model "${category}" has data.model "${config.data.model}" (must be unset or equal the key)`,
        );
    }
    return { industry: entry.key, category, config };
}

function collectGeneratedModelSpecs(entries: readonly IndustryDefinition[]): GeneratedCategorySpec[] {
    return entries.flatMap((entry) =>
        (entry.generatedModels ?? []).map((category) => toGeneratedCategorySpec(entry, category)),
    );
}

/** Validates the entries and derives the lookup maps (plain objects, in registration order). */
export function buildIndustryRegistry<const TEntry extends IndustryDefinition>(
    entries: readonly TEntry[],
): IndustryRegistry<TEntry> {
    const seen = new Set<string>();
    for (const entry of entries) {
        assertValidIndustryKey(entry.key, seen);
        seen.add(entry.key);
    }
    return {
        list: entries,
        byKey: Object.fromEntries(entries.map((entry) => [entry.key, entry])),
        keys: entries.map((entry) => entry.key),
        categoriesByIndustry: Object.fromEntries(entries.map((entry) => [entry.key, entry.categories])),
        homeByIndustry: Object.fromEntries(
            entries.flatMap((entry) => (entry.home ? [[entry.key, entry.home] as const] : [])),
        ),
        generatedModelSpecs: collectGeneratedModelSpecs(entries),
    };
}

function hasOwnKey(map: CategoryConfigMap, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(map, key);
}

/** `[categoryKey, config]` of every entry, skipping undefined values. */
function industryCategoryEntries(entry: IndustryDefinition): Array<[string, CategoryConfig]> {
    return Object.entries(entry.categories).flatMap(([key, config]) => (config ? [[key, config]] : []));
}

interface CategoryKeyCheckInput {
    readonly common: CategoryConfigMap;
    readonly basicConfigs: CategoryConfigMap;
    readonly registry: Pick<IndustryRegistry, "list">;
}

function assertNoBasicCollision(
    key: string,
    industry: string,
    config: CategoryConfig,
    input: CategoryKeyCheckInput,
    basicValues: ReadonlySet<CategoryConfig | undefined>,
): void {
    if (hasOwnKey(input.common, key)) {
        // (a) Only an overlay with an already-registered config (weddings `tasks`) may shadow a common key.
        if (!basicValues.has(config)) {
            throw new Error(`Category key "${key}" of industry "${industry}" collides with common category "${key}"`);
        }
        return;
    }
    // (c) A basicConfigs key must keep pointing at the same config.
    if (hasOwnKey(input.basicConfigs, key) && input.basicConfigs[key] !== config) {
        throw new Error(
            `Category key "${key}" of industry "${industry}" collides with basicConfigs category "${key}" (a different config object)`,
        );
    }
}

/**
 * Category keys are global (one config map per industry overlaid on common).
 * Throws, naming the key and both owners, when an industry key:
 * (a) shadows a common key with a config that is not a `basicConfigs` value;
 * (b) is declared by two industries with different config objects;
 * (c) reuses a `basicConfigs` key with a different config object.
 */
export function assertCategoryKeysUnique(input: CategoryKeyCheckInput): void {
    const basicValues = new Set(Object.values(input.basicConfigs));
    const owners = new Map<string, { industry: string; config: CategoryConfig }>();
    for (const entry of input.registry.list) {
        for (const [key, config] of industryCategoryEntries(entry)) {
            assertNoBasicCollision(key, entry.key, config, input, basicValues);
            const owner = owners.get(key);
            if (owner && owner.config !== config) {
                throw new Error(
                    `Category key "${key}" is declared by industries "${owner.industry}" and "${entry.key}" with different configs`,
                );
            }
            if (!owner) owners.set(key, { industry: entry.key, config });
        }
    }
}

/**
 * Industry category configs that `basicConfigs` does not hold yet: the key is
 * not a `basicConfigs` key and the object is not a `basicConfigs` value.
 * Empty for configs that `configs.ts` already lists.
 */
export function collectExtraIndustryConfigs(
    basicConfigs: CategoryConfigMap,
    registry: Pick<IndustryRegistry, "list">,
): Record<string, CategoryConfig> {
    const basicValues = new Set(Object.values(basicConfigs));
    const extras: Record<string, CategoryConfig> = {};
    for (const entry of registry.list) {
        for (const [key, config] of industryCategoryEntries(entry)) {
            if (!hasOwnKey(basicConfigs, key) && !basicValues.has(config)) extras[key] = config;
        }
    }
    return extras;
}
