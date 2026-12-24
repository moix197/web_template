/**
 * What an industry declares. Core's own industries (`apps/base-app/src/industries`)
 * and the product's (`@moix197/product`) use the same shape. Type-only.
 */
import type { CategoryConfigMap, ConfigLiteralMap, ConfigText, LocalizedText } from "./config";

/**
 * - `billing`: platform billing (subscriptions, checkout and invoices in the system tenant).
 * - `payments`: the workspace's own customer payments (rows carry the workspace `tenantId`).
 */
export type IndustryFeature = "billing" | "payments" | "aiEmail" | "gmail" | "files" | "realtime";

/** May be widened later (e.g. `"hidden"`), never narrowed. */
export type IndustryVisibility = "public" | "internal";

/** `custom`: hand-written set in `data/roles/registry.ts`; `standard`: the generated preset. */
export type IndustryRoleSource = "custom" | "standard";

/** Dashboard widget of an industry home page. */
export interface DashboardWidget {
    type: "stats" | "recent" | "upcoming";
    layout?: {
        className?: string; // Tailwind classes like "col-span-1 md:col-span-2 lg:col-span-3"
    };
    props: {
        /** Plain text, or one per language. */
        title: ConfigText;
        category: string;
        statType?: "count" | "sum" | "average";
        field?: string;
        icon?: string;
        limit?: number;
        dateField?: string;
        displayFields?: Array<{ key: string; label: ConfigText; type?: string }>;
        linkPattern?: string;
        /** Item filter; `{userTenantId}`-style placeholders are resolved at read time. */
        filters?: ConfigLiteralMap;
    };
}

export interface HomeConfig {
    dashboardWidgets: {
        [role: string]: DashboardWidget[];
    };
}

/** Dashboard name, logo and colour of an industry's workspaces. */
export interface IndustryBranding {
    readonly appName?: string;
    /** Site-relative path, e.g. `/brands/acme.svg`. */
    readonly logo?: string;
    /** Hex colour: `#rgb`, `#rrggbb` or `#rrggbbaa`. */
    readonly primaryColor?: string;
}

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
