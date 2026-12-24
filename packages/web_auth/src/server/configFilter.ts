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
import { getIndustryRoleRegistry } from "../../config";
import type { IndustryRoleRegistry } from "../types";

interface FilterOptions {
    userRole: string;
    industry: string;
    registry: IndustryRoleRegistry | null | undefined; // server-side only (unused: helpers read the configured registry)
}

/** A table column: a field name, or `{ key, value, name, type, ... }`. */
type TableColumn =
    | string
    | { readonly type?: unknown; readonly value?: unknown; readonly name?: unknown; readonly key?: unknown };

/** A form field definition. */
type FormFieldConfig = { readonly name: string; readonly type?: string };

type ItemsTableConfig = { readonly values: readonly TableColumn[] };

type FieldListConfig = { readonly values?: readonly FormFieldConfig[] };

type RelatedItemConfig = {
    name: string;
    readonly itemsTable?: { readonly values?: readonly TableColumn[] };
};

/** The parts of a category config the role filter reads and rewrites. */
export interface FilterableCategoryConfig {
    itemsTable?: ItemsTableConfig;
    forms?: {
        /** `[]` (invoices): its `.values` is `Array.prototype.values`, not a field list. */
        create?: { values?: ReadonlyArray<string | FormFieldConfig>; [key: string]: unknown } | readonly [];
        update?: {
            values?: readonly FormFieldConfig[];
            fieldList?: readonly FieldListConfig[];
            related?: readonly RelatedItemConfig[];
            [key: string]: unknown;
        };
        [key: string]: unknown;
    };
    perm?: ScopedPermissions;
    [key: string]: unknown;
}

/** Placeholder returned for categories the role has no permission in. */
export type HiddenCategoryConfig = {
    data: { hideFromNav: true; hasNoPermissions: true };
};

/** `whitelist.has(name)` for config-provided names (possibly not strings). */
function whitelistHas(whitelist: ReadonlySet<unknown>, name: unknown): boolean {
    return whitelist.has(name);
}

/** Column name: the string itself, else `value || name || key`. */
function tableColumnName(field: TableColumn): unknown {
    return typeof field === "string" ? field : field.value || field.name || field.key;
}

/**
 * A form's field list; a missing one throws the TypeError the direct
 * `values.filter(...)` / `values.map(...)` call did.
 */
function requireFields(
    fields: readonly FormFieldConfig[] | undefined,
    method: "filter" | "map"
): readonly FormFieldConfig[] {
    if (fields == null) {
        throw new TypeError(`Cannot read properties of ${fields} (reading '${method}')`);
    }
    return fields;
}

function isQuickMenuColumn(field: TableColumn): boolean {
    return typeof field !== "string" && field.type === "quickMenu";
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
    const tpl = getIndustryRoleRegistry()[industry]?.[roleKey];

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
    const tpl = getIndustryRoleRegistry()[industry]?.[userRole];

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
    categoryConfig: FilterableCategoryConfig,
    options: FilterOptions
): FilterableCategoryConfig | HiddenCategoryConfig {
    const { userRole, industry } = options;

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
                            (field) => {
                                // Auto-exclude UI-only columns (quickMenu = actions column)
                                if (isQuickMenuColumn(field)) return true;

                                // Handle different table value formats:
                                // - String: "name"
                                // - Object with .name: { name: "title" }
                                // - Object with .value: { key: "name", value: "name", className: "..." }
                                return whitelistHas(registryReadFields, tableColumnName(field));
                            }
                        )
                      : categoryConfig.itemsTable.values, // No restrictions or wildcard
          }
        : categoryConfig.itemsTable;

    // Filter form fields

    const createValues = categoryConfig.forms?.create?.values;
    const createFields: ReadonlyArray<string | FormFieldConfig> | undefined =
        Array.isArray(createValues) ? createValues : undefined;
    const filteredForms = categoryConfig.forms
        ? {
              ...categoryConfig.forms,
              // Create form uses CREATE permissions from registry
              new:
                  registryCreateFields && !registryCreateFields.has("*")
                      ? createFields?.filter(
                            (field) => {
                                const fieldName =
                                    typeof field === "string"
                                        ? field
                                        : field.name;
                                return registryCreateFields.has(fieldName);
                            }
                        )
                      : createValues,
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
                                fields = requireFields(fields, "filter").filter((field) =>
                                    registryReadFields.has(field.name)
                                );
                            }

                            // Step 2: ALWAYS apply read-only logic (two-level check)
                            return requireFields(fields, "map").map((field) => {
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
                                        ].includes(String(field.type))
                                            ? "text"
                                            : field.type,
                                    };
                                }
                                return field;
                            });
                        })(),
                        // Filter fieldList arrays (for nested field arrays)
                        fieldList: categoryConfig.forms.update.fieldList?.map(
                            (fl) => {
                                // Step 1: Filter by read permissions if field restrictions exist
                                let fields = fl.values;
                                if (
                                    registryReadFields &&
                                    !registryReadFields.has("*")
                                ) {
                                    fields = requireFields(fields, "filter").filter((field) =>
                                        registryReadFields.has(field.name)
                                    );
                                }

                                // Step 2: ALWAYS apply read-only logic (two-level check)
                                const mappedFields = requireFields(fields, "map").map(
                                    (field) => {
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
                                                ].includes(String(field.type))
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
                            ?.filter((relatedItem) => {
                                // Check if user has permission to READ this related category in current scope
                                return hasRelatedItemPermission(
                                    relatedItem.name, // Related category (e.g., "comments")
                                    categoryName, // Parent category (e.g., "tasks")
                                    "read", // Related items need read permission
                                    industry,
                                    userRole
                                );
                            })
                            .map((relatedItem) => {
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
                                                  (field) => {
                                                      // Auto-include UI-only columns (quickMenu = actions column)
                                                      if (isQuickMenuColumn(field))
                                                          return true;

                                                      // Handle different table value formats:
                                                      // - String: "name"
                                                      // - Object with .name: { name: "title" }
                                                      // - Object with .value: { key: "name", value: "name", className: "..." }
                                                      return whitelistHas(
                                                          relatedReadFields,
                                                          tableColumnName(field)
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
    configs: Readonly<Partial<Record<string, FilterableCategoryConfig>>>,
    userRole: string,
    industry: string,
    registry: IndustryRoleRegistry | null | undefined
): Record<string, FilterableCategoryConfig | HiddenCategoryConfig> {
    const filtered: Record<string, FilterableCategoryConfig | HiddenCategoryConfig> = {};

    for (const [categoryName, categoryConfig] of Object.entries(configs)) {
        // A registry holds no undefined entries; the map type allows misses on lookup.
        if (categoryConfig === undefined) continue;
        filtered[categoryName] = filterCategoryConfig(
            categoryName,
            categoryConfig,
            { userRole, industry, registry }
        );
    }

    return filtered;
}
