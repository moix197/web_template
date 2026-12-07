/**
 * Config Cache Helper
 * Manages caching of filtered dashboard configs in SessionStorage
 * to eliminate loading screens on tenant switches
 */

interface CachedConfigData {
    timestamp: number;
    tenantSlug: string;
    userId: string;
    configs: Record<string, unknown>;
}

/**
 * Generates cache key for SessionStorage
 */
function getCacheKey(tenantSlug: string, userId: string): string {
    return `dashboard_configs_${tenantSlug}_${userId}`;
}

/**
 * Retrieves cached configs from SessionStorage
 * Returns null if cache doesn't exist or is invalid
 */
export function getCachedConfigs(
    tenantSlug: string,
    userId: string
): Record<string, unknown> | null {
    if (typeof window === "undefined") return null;

    const cacheKey = getCacheKey(tenantSlug, userId);
    const cached = sessionStorage.getItem(cacheKey);

    if (!cached) return null;

    try {
        const data = JSON.parse(cached) as CachedConfigData;

        // Validate structure
        if (
            data.tenantSlug !== tenantSlug ||
            data.userId !== userId ||
            !data.configs
        ) {
            sessionStorage.removeItem(cacheKey);
            return null;
        }

        return data.configs;
    } catch (error) {
        console.error("Failed to parse cached configs:", error);
        sessionStorage.removeItem(cacheKey);
        return null;
    }
}

/**
 * Stores configs in SessionStorage
 */
export function setCachedConfigs(
    tenantSlug: string,
    userId: string,
    configs: Record<string, unknown>
): void {
    if (typeof window === "undefined") return;

    const cacheKey = getCacheKey(tenantSlug, userId);

    const data: CachedConfigData = {
        timestamp: Date.now(),
        tenantSlug,
        userId,
        configs,
    };

    try {
        sessionStorage.setItem(cacheKey, JSON.stringify(data));
    } catch (error) {
        console.error("Failed to cache configs:", error);
    }
}

/**
 * Clears cached configs for a specific tenant + user
 * Useful for manual cache invalidation
 */
export function clearCachedConfigs(
    tenantSlug: string,
    userId: string
): void {
    if (typeof window === "undefined") return;

    const cacheKey = getCacheKey(tenantSlug, userId);
    sessionStorage.removeItem(cacheKey);
}

/**
 * Clears ALL cached configs (useful for logout or debugging)
 */
export function clearAllCachedConfigs(): void {
    if (typeof window === "undefined") return;

    const keysToRemove: string[] = [];

    // Find all dashboard config cache keys
    for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith("dashboard_configs_")) {
            keysToRemove.push(key);
        }
    }

    // Remove them
    keysToRemove.forEach((key) => sessionStorage.removeItem(key));
}
