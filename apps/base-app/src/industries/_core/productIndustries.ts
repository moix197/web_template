/**
 * The product's industries (`packages/product/settings.ts`) as registry entries.
 * Client-safe, like the registry that imports it.
 *
 * A product category always has its own collection and always goes through the
 * role checks: it can never be a second door to a core category's records.
 */
import type { CategoryConfig, ProductIndustry } from "@moix197/helpers";
import type { IndustryDefinition } from "./defineIndustry";

const CATEGORY_KEY_PATTERN = /^[a-z][A-Za-z0-9_]*$/;
/** `/api/getData` answers it from the role registry, without a permission check. */
const RESERVED_CATEGORY_KEYS: readonly string[] = ["roles"];

function categoryProblem(key: string, config: CategoryConfig): string | null {
    if (!CATEGORY_KEY_PATTERN.test(key)) return "the key must be letters, digits and _, starting with a lowercase letter";
    if (RESERVED_CATEGORY_KEYS.includes(key)) return "the key is reserved";
    if (config.data.model !== undefined && config.data.model !== key) return `data.model must be unset or "${key}"`;
    if (config.data.name !== key && config.data.model !== key) return `data.name must be "${key}", or data.model set to "${key}"`;
    if (!CATEGORY_KEY_PATTERN.test(config.data.name)) return "data.name must be letters, digits and _, starting with a lowercase letter";
    if (config.skipRoleCheckForCreate) return "skipRoleCheckForCreate is not allowed: every action needs a role that grants it";
    if (config.requiresActiveTenant === false) return "requiresActiveTenant: false is not allowed: its items belong to a workspace";
    return null;
}

function toIndustryDefinition(industry: ProductIndustry): IndustryDefinition {
    for (const [key, config] of Object.entries(industry.categories)) {
        const problem = config && categoryProblem(key, config);
        if (problem) throw new Error(`packages/product/settings.ts, industry "${industry.key}", category "${key}": ${problem}`);
    }
    return {
        visibility: "public",
        ...industry,
        generatedModels: Object.keys(industry.categories),
        roles: "standard",
    };
}

export function buildProductIndustries(industries: readonly ProductIndustry[] = []): IndustryDefinition[] {
    return industries.map(toIndustryDefinition);
}
