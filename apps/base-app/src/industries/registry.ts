/**
 * The one industry registration list: the product's
 * (`packages/product/settings.ts`), so its first one is the default for a new
 * workspace, then core's. Adding an industry: one import between
 * the `@industry-imports` markers and one element of `industryList` between
 * the `@industry-list` markers (README "Industry registry").
 *
 * Client-safe: everything reachable from here must pass the import-graph
 * guard in `__tests__/industryRegistry.test.ts` (no roles, models, mongoose,
 * `@moix197/db`, server-helpers, `configs.ts` or `tenants.ts`).
 */
import { settings } from "@moix197/product";
import { buildIndustryRegistry, LEGACY_INDUSTRY_KEYS, type IndustryDefinition } from "./_core/defineIndustry";
import { buildProductIndustries } from "./_core/productIndustries";
// @industry-imports:start
import gyms from "./gyms/industry";
import system from "./system/industry";
// @industry-imports:end

const industryList = [
    // @industry-list:start
    gyms,
    system,
    // @industry-list:end
] as const;

const allIndustries: readonly IndustryDefinition[] = [...buildProductIndustries(settings.industries), ...industryList];

export const industryRegistry = buildIndustryRegistry(allIndustries);

/** Core's industries. A product's keys are plain strings. */
export type IndustryKey = (typeof industryList)[number]["key"];
export type LegacyIndustryKey = (typeof LEGACY_INDUSTRY_KEYS)[number];

export { LEGACY_INDUSTRY_KEYS };
