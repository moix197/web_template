/**
 * The one industry registration list. Adding an industry: one import between
 * the `@industry-imports` markers and one element of `industryList` between
 * the `@industry-list` markers (README "Industry registry").
 *
 * Client-safe: everything reachable from here must pass the import-graph
 * guard in `__tests__/industryRegistry.test.ts` (no roles, models, mongoose,
 * `@moix197/db`, server-helpers, `configs.ts` or `tenants.ts`).
 */
import { buildIndustryRegistry, LEGACY_INDUSTRY_KEYS } from "./_core/defineIndustry";
// @industry-imports:start
import weddings from "./weddings/industry";
import gyms from "./gyms/industry";
import system from "./system/industry";
// @industry-imports:end

const industryList = [
    // @industry-list:start
    weddings,
    gyms,
    system,
    // @industry-list:end
] as const;

export const industryRegistry = buildIndustryRegistry(industryList);

export type IndustryKey = (typeof industryList)[number]["key"];
export type LegacyIndustryKey = (typeof LEGACY_INDUSTRY_KEYS)[number];

export { LEGACY_INDUSTRY_KEYS };
