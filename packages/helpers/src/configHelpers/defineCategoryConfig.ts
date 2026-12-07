/**
 * Identity helper for declaring a category config (finding A5). Type-only:
 * returns its argument unchanged.
 *
 * - The literal is checked against `CategoryConfig`, including unknown /
 *   misplaced keys at any depth: the error names the offending paths
 *   (`unknownConfigKeys`), so a typo is a compile error.
 * - The returned type keeps literals (`const` inference): field names,
 *   hook `type`s, ... (`ConfigFieldName<typeof config>`), with readonly arrays.
 *
 * Safe in client and server code (no imports at runtime).
 */
import type { CategoryConfig, RejectExtraKeys } from "../types/config/categoryConfigTypes";

export function defineCategoryConfig<const TConfig extends CategoryConfig>(
    config: TConfig & NoInfer<RejectExtraKeys<TConfig, CategoryConfig>>,
): TConfig {
    return config;
}
