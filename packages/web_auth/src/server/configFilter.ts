/**
 * Server-side config filtering utilities
 * Filters configs based on user role permissions from registry
 * NEVER expose registry to client - this runs server-side only
 */

import {
    getFieldWhitelist,
    expandPermissions,
    getCategoryPermissions,
} from "./helpers";
import { getAuthConfig } from "../../config";

interface FilterOptions {
    userRole: string;
    industry: string;
    registry: any; // industryRoleRegistry - server-side only
}

/**
 * Scope-based permission map
 * Format: { scopeName: { create: boolean, read: boolean, update: boolean, delete: boolean } }
 *
 * Examples:
 * - Category-level: { comments: { create: true, read: false, ... } }
 * - Scope-based: { tasks: { create: true, read: true, ... }, projects: { create: false, ... } }
 * - Both: { comments: { create: true, ... }, tasks: { read: true, ... } }
 */
type ScopedPermissions = Record<string, {
    create: boolean;
    read: boolean;
    update: boolean;
    delete: boolean;
}>;

/**
 * Build scope-aware permission map for an action
 * ALWAYS returns an object mapping scopes to boolean permissions
 *
 * @returns Object like { categoryName: true } or { tasks: true, projects: false }
 *
 * Examples:
 * - User has "comments:create" → { comments: true }
 * - User has scope-based { tasks: ["*"] } → { tasks: true }
 * - User has BOTH → { comments: true, tasks: true }
 */
function getScopeAwarePermission(
    industry: string,
    roleKey: string,
    category: string,
    action: "read" | "update" | "create" | "delete",
    hasCategoryPermission: boolean
): Record<string, boolean> {
    const permissions: Record<string, boolean> = {};

    // 1. Add category-level permission (category itself as scope)
    if (hasCategoryPermission) {
        permissions[category] = true;
    }

    // 2. Check for scope-based field permissions
    const config = getAuthConfig();
    const tpl = config.industryRoleRegistry[industry]?.[roleKey];

    if (tpl?.fieldPermissions?.[category]?.[action]) {
        const fields = tpl.fieldPermissions[category][action];

        // Check if it's scope-based (object format)
        if (!Array.isArray(fields) && typeof fields === "object") {
            // Build scope map: { tasks: true, projects: false }
            for (const [scope, scopeFields] of Object.entries(fields)) {
                // Has permission if scope has any fields (including wildcard)
                const hasAccess = Array.isArray(scopeFields) && scopeFields.length > 0;

                // Merge with existing (use OR logic - having either grants access)
                permissions[scope] = permissions[scope] || hasAccess;
            }
        }
    }

    return permissions;
}

/**
 * Check if user has permission to access a related category within a parent scope
 *
 * @param relatedCategory - Name of the related category (e.g., "comments")
 * @param parentCategory - Current parent category scope (e.g., "tasks")
 * @param action - Action to check ("read", "create", "update", "delete")
 * @param industry - User's industry
 * @param userRole - User's role
 * @returns true if user has permission, false otherwise
 */
function hasRelatedItemPermission(
    relatedCategory: string,
    parentCategory: string,
    action: "read" | "create" | "update" | "delete",
    industry: string,
    userRole: string
): boolean {
    const config = getAuthConfig();
    const tpl = config.industryRoleRegistry[industry]?.[userRole];

    if (!tpl) return false;

    // Check category-level permission first (e.g., "comments:read")
    const permissions = expandPermissions(industry, userRole);
    const categoryPerms = getCategoryPermissions(permissions, relatedCategory);

    if (categoryPerms[action]) {
        return true; // Has category-level permission
    }

    // Check scope-based field permissions
    const fieldPerms = tpl.fieldPermissions?.[relatedCategory]?.[action];
    if (!fieldPerms) return false;

    // If it's an object (scope-based), check if parent scope has permission
    if (!Array.isArray(fieldPerms) && typeof fieldPerms === "object") {
        const scopeFields = fieldPerms[parentCategory];
        return Array.isArray(scopeFields) && scopeFields.length > 0;
    }

    // If it's an array, user has permission (not scope-specific)
    return Array.isArray(fieldPerms) && fieldPerms.length > 0;
}

/**
 * Filters a single category config based on user's role permissions
 * Returns config with only allowed fields for read/update/create actions
 */
function filterCategoryConfig(
    categoryName: string,
    categoryConfig: any,
    options: FilterOptions
): any {
    const { userRole, industry, registry } = options;

    // Calculate user permissions from registry (includes inherited permissions)
    const userPermissions = expandPermissions(industry, userRole);

    // Check all category-level CRUD permissions in single pass (optimized)
    const categoryPerms = getCategoryPermissions(userPermissions, categoryName);

    // Destructure for easier access
    const {
        read: hasCategoryRead,
        update: hasCategoryUpdate,
        create: hasCategoryCreate,
        delete: hasCategoryDelete,
    } = categoryPerms;

    // Build scope-aware permission maps for all actions
    const permRead = getScopeAwarePermission(industry, userRole, categoryName, "read", hasCategoryRead);
    const permUpdate = getScopeAwarePermission(industry, userRole, categoryName, "update", hasCategoryUpdate);
    const permCreate = getScopeAwarePermission(industry, userRole, categoryName, "create", hasCategoryCreate);
    const permDelete = getScopeAwarePermission(industry, userRole, categoryName, "delete", hasCategoryDelete);

    // Collect all unique scopes across all actions
    const allScopes = new Set<string>([
        ...Object.keys(permRead),
        ...Object.keys(permUpdate),
        ...Object.keys(permCreate),
        ...Object.keys(permDelete),
    ]);

    // Transpose to scope-first structure: { tasks: { create: true, read: true }, comments: { ... } }
    const scopedPermissions: ScopedPermissions = {};
    for (const scope of allScopes) {
        scopedPermissions[scope] = {
            create: permCreate[scope] || false,
            read: permRead[scope] || false,
            update: permUpdate[scope] || false,
            delete: permDelete[scope] || false,
        };
    }

    // Check if user has ANY permissions in ANY scope
    const hasAnyPermission = allScopes.size > 0;

    // Hide category only if user has NO permissions anywhere
    if (!hasAnyPermission) {
        return { data: { hideFromNav: true, hasNoPermissions: true } };
    }

    // Get registry field whitelist for READ (for table columns - doesn't need forms structure)
    const registryReadFields = getFieldWhitelist(
        industry,
        userRole,
        categoryName,
        "read"
    );

    // Get registry field whitelist for UPDATE (registry is source of truth)
    const registryUpdateFields = getFieldWhitelist(
        industry,
        userRole,
        categoryName,
        "update"
    );

    // Get registry field whitelist for CREATE
    const registryCreateFields = getFieldWhitelist(
        industry,
        userRole,
        categoryName,
        "create"
    );

    // Filter table columns using registry whitelist (doesn't need forms structure)
    const filteredItemsTable = categoryConfig.itemsTable
        ? {
              ...categoryConfig.itemsTable,
              values:
                  registryReadFields && !registryReadFields.has("*")
                      ? categoryConfig.itemsTable.values.filter(
                            (field: any) => {
                                // Auto-exclude UI-only columns (quickMenu = actions column)
                                if (field.type === "quickMenu") return true;

                                // Handle different table value formats:
                                // - String: "name"
                                // - Object with .name: { name: "title" }
                                // - Object with .value: { key: "name", value: "name", className: "..." }
                                const fieldName =
                                    typeof field === "string"
                                        ? field
                                        : field.value ||
                                          field.name ||
                                          field.key;
                                return registryReadFields.has(fieldName);
                            }
                        )
                      : categoryConfig.itemsTable.values, // No restrictions or wildcard
          }
        : categoryConfig.itemsTable;

    // Filter form fields

    const filteredForms = categoryConfig.forms
        ? {
              ...categoryConfig.forms,
              // Create form uses CREATE permissions from registry
              new:
                  registryCreateFields && !registryCreateFields.has("*")
                      ? categoryConfig.forms.create?.values?.filter(
                            (field: any) => {
                                const fieldName =
                                    typeof field === "string"
                                        ? field
                                        : field.name;
                                return registryCreateFields.has(fieldName);
                            }
                        )
                      : categoryConfig.forms.create?.values,
              // Update form uses registry READ permissions, marks non-UPDATE fields as read-only
              update: categoryConfig.forms.update
                  ? {
                        ...categoryConfig.forms.update,
                        values: (() => {
                            // Step 1: Filter by read permissions if field restrictions exist
                            let fields = categoryConfig.forms.update.values;
                            if (
                                registryReadFields &&
                                !registryReadFields.has("*")
                            ) {
                                fields = fields.filter((field: any) =>
                                    registryReadFields.has(field.name)
                                );
                            }

                            // Step 2: ALWAYS apply read-only logic (two-level check)
                            return fields.map((field: any) => {
                                // Two-level permission check:
                                // 1. Field-level (fieldPermissions) takes precedence if defined
                                // 2. Fall back to category-level (permissions array)
                                const isReadOnly =
                                    registryUpdateFields !== null
                                        ? !registryUpdateFields.has("*") &&
                                          !registryUpdateFields.has(field.name)
                                        : !hasCategoryUpdate;

                                if (isReadOnly) {
                                    return {
                                        ...field,
                                        disabled: true,
                                        readOnly: true,
                                        type: [
                                            "select",
                                            "searchableSelect",
                                            "multiSearchableSelect",
                                        ].includes(field.type)
                                            ? "text"
                                            : field.type,
                                    };
                                }
                                return field;
                            });
                        })(),
                        // Filter fieldList arrays (for nested field arrays)
                        fieldList: categoryConfig.forms.update.fieldList?.map(
                            (fl: any) => {
                                // Step 1: Filter by read permissions if field restrictions exist
                                let fields = fl.values;
                                if (
                                    registryReadFields &&
                                    !registryReadFields.has("*")
                                ) {
                                    fields = fields.filter((field: any) =>
                                        registryReadFields.has(field.name)
                                    );
                                }

                                // Step 2: ALWAYS apply read-only logic (two-level check)
                                const mappedFields = fields.map(
                                    (field: any) => {
                                        // Two-level permission check:
                                        // 1. Field-level (fieldPermissions) takes precedence if defined
                                        // 2. Fall back to category-level (permissions array)
                                        const isReadOnly =
                                            registryUpdateFields !== null
                                                ? !registryUpdateFields.has(
                                                      "*"
                                                  ) &&
                                                  !registryUpdateFields.has(
                                                      field.name
                                                  )
                                                : !hasCategoryUpdate;

                                        if (isReadOnly) {
                                            return {
                                                ...field,
                                                disabled: true,
                                                readOnly: true,
                                                type: [
                                                    "select",
                                                    "searchableSelect",
                                                    "multiSearchableSelect",
                                                ].includes(field.type)
                                                    ? "text"
                                                    : field.type,
                                            };
                                        }
                                        return field;
                                    }
                                );

                                return {
                                    ...fl,
                                    values: mappedFields,
                                };
                            }
                        ),
                        // Filter related items based on scope permissions
                        related: categoryConfig.forms.update.related
                            ?.filter((relatedItem: any) => {
                                // Check if user has permission to READ this related category in current scope
                                return hasRelatedItemPermission(
                                    relatedItem.name, // Related category (e.g., "comments")
                                    categoryName, // Parent category (e.g., "tasks")
                                    "read", // Related items need read permission
                                    industry,
                                    userRole
                                );
                            })
                            .map((relatedItem: any) => {
                                // If related item has an itemsTable, filter its values based on field permissions
                                if (relatedItem.itemsTable?.values) {
                                    // Get field whitelist for the RELATED category (not parent category)
                                    const relatedReadFields = getFieldWhitelist(
                                        industry,
                                        userRole,
                                        relatedItem.name, // e.g., "tasks", "comments", "applied_plans"
                                        "read"
                                    );

                                    // Filter table columns (same logic as top-level itemsTable - lines 211-236)
                                    const filteredValues =
                                        relatedReadFields &&
                                        !relatedReadFields.has("*")
                                            ? relatedItem.itemsTable.values.filter(
                                                  (field: any) => {
                                                      // Auto-include UI-only columns (quickMenu = actions column)
                                                      if (
                                                          field.type ===
                                                          "quickMenu"
                                                      )
                                                          return true;

                                                      // Handle different table value formats:
                                                      // - String: "name"
                                                      // - Object with .name: { name: "title" }
                                                      // - Object with .value: { key: "name", value: "name", className: "..." }
                                                      const fieldName =
                                                          typeof field ===
                                                          "string"
                                                              ? field
                                                              : field.value ||
                                                                field.name ||
                                                                field.key;
                                                      return relatedReadFields.has(
                                                          fieldName
                                                      );
                                                  }
                                              )
                                            : relatedItem.itemsTable.values; // No restrictions or wildcard

                                    return {
                                        ...relatedItem,
                                        itemsTable: {
                                            ...relatedItem.itemsTable,
                                            values: filteredValues,
                                        },
                                    };
                                }

                                // No itemsTable or no filtering needed
                                return relatedItem;
                            }),
                    }
                  : categoryConfig.forms.update,
          }
        : categoryConfig.forms;

    categoryConfig.perm = scopedPermissions;

    return {
        ...categoryConfig,
        itemsTable: filteredItemsTable,
        forms: filteredForms,
    };
}

/**
 * Filters all configs for a user based on their role
 * Main entry point for config filtering
 *
 * @param configs - Category configs object (e.g., from getConfigByCategory)
 * @param userRole - User's role key (e.g., "videographer", "owner")
 * @param industry - Industry key (e.g., "weddings", "gyms")
 * @param registry - industryRoleRegistry object (server-side only!)
 * @returns Filtered configs with only allowed fields
 */
export function filterConfigsForUser(
    configs: Record<string, any>,
    userRole: string,
    industry: string,
    registry: any
): Record<string, any> {
    const filtered: Record<string, any> = {};

    for (const [categoryName, categoryConfig] of Object.entries(configs)) {
        filtered[categoryName] = filterCategoryConfig(
            categoryName,
            categoryConfig,
            { userRole, industry, registry }
        );
    }

    return filtered;
}
