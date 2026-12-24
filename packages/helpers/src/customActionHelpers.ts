import { getByPathStrict } from "./utils";
import type { UserTenantContext } from "./types/authContext";

/** One `disableCondition` entry of a custom action config. */
export interface CustomActionDisableCondition {
    type: string;
    category: string;
    /** related-item field -> value path ("_id", "userTenant._id", or a static value) */
    matchFields: Record<string, string>;
}

/** `Array.isArray` that also narrows readonly arrays (config literals are readonly). */
function isConditionList(
    value: CustomActionDisableCondition | readonly CustomActionDisableCondition[],
): value is readonly CustomActionDisableCondition[] {
    return Array.isArray(value);
}

/** The custom action config fields `shouldDisableAction` reads. */
export interface CustomActionDisableConfig {
    disableCondition?: CustomActionDisableCondition | readonly CustomActionDisableCondition[];
}

/**
 * Determines if a custom action button should be disabled based on config-driven conditions
 *
 * @param action - The custom action configuration object
 * @param currentItem - The current item being rendered (e.g., a task)
 * @param relatedDataByCategory - Related data loaded from other categories (e.g., { interests: [...] })
 * @param userTenant - The current user's tenant object
 * @returns true if the action should be disabled, false otherwise
 */
export function shouldDisableAction(
    action: CustomActionDisableConfig,
    currentItem: unknown,
    relatedDataByCategory: Readonly<Partial<Record<string, readonly unknown[]>>>,
    userTenant: UserTenantContext | null | undefined,
): boolean {
    if (!action.disableCondition) return false;

    // Backward compatible: support single object or array of conditions
    const conditions = isConditionList(action.disableCondition)
        ? action.disableCondition
        : [action.disableCondition];

    // Disable if ANY condition matches (OR logic)
    return conditions.some((condition) => {
        const { type, category, matchFields } = condition;

        if (type === "existsInCategory") {
            const relatedItems = relatedDataByCategory[category] || [];

            console.log("relatedItems", relatedDataByCategory);
            // Check if any item in the related category matches all field conditions
            return relatedItems.some((relatedItem) => {
                return Object.entries(matchFields).every(
                    ([fieldName, valuePath]) => {
                        const expectedValue = resolveValuePath(
                            valuePath,
                            currentItem,
                            userTenant,
                        );

                        const actualValue = getByPathStrict(relatedItem, fieldName);
                        return actualValue === expectedValue;
                    },
                );
            });
        }

        return false;
    });
}

/**
 * Resolves a value path from config, supporting:
 * - Static values: "tasks" → "tasks"
 * - Item fields: "_id" → currentItem._id
 * - User fields: "userTenant._id" → userTenant._id
 * - Nested paths: "user.email" → currentItem.user.email
 *
 * @param path - The path string from config
 * @param item - The current item
 * @param userTenant - The user tenant object
 * @returns The resolved value
 */
function resolveValuePath(
    path: string,
    item: unknown,
    userTenant: UserTenantContext | null | undefined
): unknown {
    // If it refers to userTenant, get from userTenant object
    if (path.startsWith("userTenant.")) {
        return getByPathStrict(userTenant, path.replace("userTenant.", ""));
    }

    // If it's a path to item field (contains . or _id), get from current item
    if (path.includes(".") || path === "_id") {
        return getByPathStrict(item, path);
    }

    // Otherwise it's a static value, return as-is
    return path;
}

/**
 * Configuration for mapping values when creating items from custom actions
 */
export interface CustomActionValueMapping {
    keyForNewItem: string; // Target field in new item
    staticValue?: unknown; // Static value to assign
    keyToGetValueFrom?: string; // Source field path to copy from
    dynamicVariablesValue?: string; // Template string with {field} placeholders
    useDataFromParent?: boolean; // Get value from parent data instead of item data
}

/**
 * Convert valuesToUseForNewItem config format to buildValuesFromConfig format
 * This allows reusing the existing buildValuesFromConfig infrastructure - stays DRY!
 *
 * @param valuesToUseForNewItem - Array of value mappings from config
 * @param parentData - Parent item data (e.g., a visit for its segments)
 * @param itemData - Current item data (e.g., segment)
 * @returns Object with insertedItemValues and staticValues for buildValuesFromConfig
 *
 * @example
 * ```typescript
 * const config = [
 *   { keyForNewItem: "scope", staticValue: "projects" },
 *   { keyForNewItem: "scopeId", keyToGetValueFrom: "scopeId", useDataFromParent: true },
 *   { keyForNewItem: "title", dynamicVariablesValue: "{couple.partnerA} and {couple.partnerB}" }
 * ];
 *
 * const { insertedItemValues, staticValues } = convertCustomActionConfig(
 *   config, parentData, itemData
 * );
 * // insertedItemValues: { "scopeId": "scopeId", "title": "{couple.partnerA} and {couple.partnerB}" }
 * // staticValues: { "scope": "projects" }
 * ```
 */
export function convertCustomActionConfig(
    valuesToUseForNewItem: readonly CustomActionValueMapping[],
    parentData: unknown,
    itemData: unknown,
): {
    insertedItemValues: Record<string, string>;
    staticValues: Record<string, unknown>;
} {
    const insertedItemValues: Record<string, string> = {};
    const staticValues: Record<string, unknown> = {};

    for (const mapping of valuesToUseForNewItem) {
        if (mapping.staticValue !== undefined) {
            // Static values go to staticValues
            staticValues[mapping.keyForNewItem] = mapping.staticValue;
        } else if (mapping.dynamicVariablesValue) {
            // Dynamic templates use interpolation syntax
            // buildValuesFromConfig will handle the interpolation
            insertedItemValues[mapping.keyForNewItem] =
                mapping.dynamicVariablesValue;
        } else if (mapping.keyToGetValueFrom) {
            // Field path - buildValuesFromConfig will use getByPath
            insertedItemValues[mapping.keyForNewItem] =
                mapping.keyToGetValueFrom;
        }
    }

    return { insertedItemValues, staticValues };
}
