/**
 * Data Scope Security Layer
 *
 * Provides category-level data filtering to ensure users only see data they should access.
 * This is different from visibility (row-level) and permissions (operation-level).
 *
 * Scope Types:
 * - undefined/null: User-scoped (default) - only current user's data
 * - "all": Tenant-wide - all users in tenant see all data
 *
 * Security Rules:
 * - Roles with `globalVisibility` for the category see all its data (except `scope: "userOnly"`)
 * - User-scoped categories force filter by userTenantId (cannot be bypassed from frontend)
 * - Tenant-wide categories show all tenant data (respecting visibility rules)
 */

import { roleHasGlobalVisibilityForCategory } from "./roleHelpers";
import { readProperty } from "./propertyAccess";
import { readSessionRole } from "./sessionRole";
import type { MongoFilter } from "./types/dataTypes";
import type { IdLike } from "./types/dataTypes";
import type { UserTenantContext } from "./types/authContext";

/** The membership, defensively allowing a missing `_id` (fails closed below). */
export type DataScopeUserTenant = Omit<UserTenantContext, "_id"> & {
    _id?: IdLike | null;
};

/**
 * Builds user-scoped filter for categories that store user-specific data
 *
 * @param category - Category key, as `globalVisibility` lists it (`data.name` may differ from it)
 * @param categoryConfig - The category config from data/config
 * @param userTenant - Current user's userTenant object
 * @param userToken - Current user's auth token
 * @param existingFilters - Filters from frontend (may contain malicious userTenantId)
 * @returns Filter object with enforced userTenantId, or original filters if tenant-wide
 * @throws When the category is user-scoped and `userTenant._id` is missing
 *
 * @example
 * // User-scoped category (interests)
 * const filters = buildDataScopeFilter(
 *   "interests",
 *   interestsConfig,  // data.scope is undefined
 *   userTenant,
 *   userToken,
 *   { someFilter: "value" }
 * );
 * // Returns: { someFilter: "value", userTenantId: currentUser._id }
 *
 * @example
 * // Tenant-wide category (tasks)
 * const filters = buildDataScopeFilter(
 *   "tasks",
 *   tasksConfig,  // data.scope is "all"
 *   userTenant,
 *   userToken,
 *   { status: "pending" }
 * );
 * // Returns: { status: "pending" } (unchanged)
 *
 * @example
 * // Owner accessing user-scoped data
 * const filters = buildDataScopeFilter(
 *   "interests",
 *   interestsConfig,  // user-scoped
 *   { role: "owner", _id: "user123" },
 *   userToken,
 *   {}
 * );
 * // Returns: {} (owner sees all)
 */
export function buildDataScopeFilter(
    category: string,
    categoryConfig: unknown, // opaque category config; reads `data.scope` / `data.scopeField`
    userTenant: DataScopeUserTenant | null | undefined,
    userToken: unknown, // verified session token (SessionRoleContext)
    existingFilters: MongoFilter = {}
): MongoFilter {
    const dataConfig = readProperty(categoryConfig, "data");
    const dataScope = readProperty(dataConfig, "scope");

    const seesAllItems = roleHasGlobalVisibilityForCategory(
        userTenant?.role,
        userTenant?.tenantId?.industry || "system",
        category,
        readSessionRole(userToken)
    );

    // If scope is explicitly "all" or the role sees the whole category, return filters as-is
    if (dataScope === "all" || (seesAllItems && dataScope !== "userOnly")) {
        return existingFilters;
    }

    // If scope is "related", return filters unchanged
    // Parent membership check will happen in visibility layer
    if (dataScope === "related") {
        return existingFilters;
    }

    // Default: user-scoped (secure by default)
    // Override any frontend filter for userTenantId with actual current user
    // This prevents malicious users from accessing other users' data
    if (!userTenant?._id) {
        // Fail closed: without a membership we can't scope, and `{}` would match everything.
        throw new Error("A workspace membership is required to access this data");
    }

    // Use custom scope field if specified, otherwise default to userTenantId
    const scopeFieldName = String(readProperty(dataConfig, "scopeField") || "userTenantId");

    const userScopedFilter = {
        ...existingFilters,
        [scopeFieldName]: userTenant._id, // Force current user (CANNOT be bypassed)
    };

    return userScopedFilter;
}
