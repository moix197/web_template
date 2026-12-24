import { UserFacingError } from "@moix197/next-server";

/**
 * The config of a category somebody wants to write to; 404 when the workspace
 * has none. The answer never says whether another industry has the category:
 * one that is only hidden here looks exactly like one that does not exist.
 */
export function requireCategoryConfig<TConfig>(
    configs: Readonly<Record<string, TConfig | undefined>>,
    category: string,
): TConfig {
    const config = Object.hasOwn(configs, category) ? configs[category] : undefined;
    if (!config) {
        throw new UserFacingError({ key: "errors.categoryNotFound", statusCode: 404 });
    }
    return config;
}
