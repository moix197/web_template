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

interface FilterOptions {
    userRole: string;
    industry: string;
    registry: any; // industryRoleRegistry - server-side only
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

    // If user has no read, update, or create permissions, hide category
    if (!hasCategoryUpdate && !hasCategoryRead && !hasCategoryCreate) {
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
                    }
                  : categoryConfig.forms.update,
          }
        : categoryConfig.forms;

    categoryConfig.perm = {
        create: hasCategoryCreate,
        read: hasCategoryRead,
        update: hasCategoryUpdate,
        delete: hasCategoryDelete,
    };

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
