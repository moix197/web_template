/**
 * Last Tenant Slug Helper
 * Manages user-specific storage of the last visited tenant slug
 * Includes backward-compatible migration from legacy global key
 */

import { setLocalStorage, getLocalStorage } from "./utils";

const LEGACY_KEY = "lastTenantSlug";

/**
 * Generates user-specific localStorage key
 */
function getUserKey(userId: string): string {
    return `lastTenantSlug_${userId}`;
}

/**
 * Gets the last tenant slug for a specific user
 * Includes migration from legacy global key
 *
 * @param userId - The user's ID (session.user.id)
 * @returns The last tenant slug or null
 */
export function getUserLastTenantSlug(
    userId: string | null | undefined
): string | null {
    if (!userId) return null;

    // Try user-specific key first
    const userKey = getUserKey(userId);
    const userSlug = getLocalStorage<string>(userKey);

    if (userSlug) {
        return userSlug;
    }

    // Migration: Check legacy key
    const legacySlug = getLocalStorage<string>(LEGACY_KEY);
    if (legacySlug) {
        // Migrate to user-specific key
        setLocalStorage(userKey, legacySlug);

        // Clean up legacy key
        if (typeof window !== "undefined") {
            try {
                window.localStorage.removeItem(LEGACY_KEY);
            } catch (e) {
                console.error("Failed to remove legacy lastTenantSlug key:", e);
            }
        }

        return legacySlug;
    }

    return null;
}

/**
 * Sets the last tenant slug for a specific user
 *
 * @param userId - The user's ID (session.user.id)
 * @param slug - The tenant slug to save
 * @returns boolean - true if successful
 */
export function setUserLastTenantSlug(
    userId: string | null | undefined,
    slug: string
): boolean {
    if (!userId || !slug) return false;

    return setLocalStorage(getUserKey(userId), slug);
}

/**
 * Clears the last tenant slug for a specific user
 * Useful for logout scenarios
 *
 * @param userId - The user's ID
 */
export function clearUserLastTenantSlug(
    userId: string | null | undefined
): void {
    if (!userId) return;

    if (typeof window === "undefined") return;

    try {
        window.localStorage.removeItem(getUserKey(userId));
    } catch (e) {
        console.error("Failed to clear user lastTenantSlug:", e);
    }
}

/**
 * Clears all legacy lastTenantSlug keys (migration cleanup)
 * Can be called during app initialization or as a maintenance task
 */
export function clearLegacyTenantSlugKey(): void {
    if (typeof window === "undefined") return;

    try {
        window.localStorage.removeItem(LEGACY_KEY);
    } catch (e) {
        console.error("Failed to clear legacy lastTenantSlug:", e);
    }
}
