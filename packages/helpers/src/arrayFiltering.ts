import { getByPathStrict } from "./utils";
import { callToString } from "./propertyAccess";
import type { DataRecord } from "./types/dataTypes";
import type { ModelRegistry } from "./types/modelTypes";

/**
 * Configuration for filtering nested arrays in related items
 */
export interface ArrayFilterConfig {
	/** Array field name to filter (e.g., "segments") */
	arrayField: string;

	/** ID field name within array items (e.g., "_id") */
	arrayIdField: string;

	/** Strategy for finding allowed IDs */
	strategy: "meta" | "relationship" | "field";

	/** Source field path for meta/field strategy (e.g., "meta.segmentId") */
	sourceField?: string;

	/** Relationship configuration for relationship strategy */
	relationshipConfig?: {
		/** Source entity type (e.g., "tasks") */
		from: string;
		/** Target entity type (e.g., "segments") */
		to: string;
		/** Relationship type (e.g., "created_from") */
		rel: string;
	};

	/** Fallback behavior if no reference found (default: "show_all") */
	fallbackBehavior?: "show_all" | "show_none";
}

/**
 * Filter nested array fields in related items based on parent item references
 *
 * Generic helper that works for ANY category filtering arrays.
 * Supports three strategies:
 * - "meta": Look up ID from parent item's meta field
 * - "field": Look up ID from parent item's direct field
 * - "relationship": Query relationships collection
 *
 * @param relatedData - Array of related items to filter
 * @param filterConfig - Configuration for filtering
 * @param parentItem - Parent item that contains the reference
 * @param models - Database models for querying relationships
 * @returns Filtered related data with arrays filtered to only allowed items
 *
 * @example
 * ```typescript
 * // Filter wedding segments to show only the segment a task was created from
 * const filteredWeddings = await filterNestedArrays(
 *   weddings,
 *   {
 *     arrayField: "segments",
 *     arrayIdField: "_id",
 *     strategy: "meta",
 *     sourceField: "meta.segmentId",
 *     fallbackBehavior: "show_all"
 *   },
 *   task,
 *   models
 * );
 * ```
 */
export async function filterNestedArrays<TItem extends DataRecord>(
	relatedData: TItem[],
	filterConfig: ArrayFilterConfig,
	parentItem: DataRecord,
	models: ModelRegistry | null | undefined
): Promise<TItem[]> {
	try {
		// 1. Get allowed array item IDs based on strategy
		const allowedIds = await getAllowedArrayItemIds(
			filterConfig,
			parentItem,
			models
		);

		// 2. If no IDs found, apply fallback behavior
		if (!allowedIds || allowedIds.length === 0) {
			const fallback = filterConfig.fallbackBehavior || "show_all";

			if (fallback === "show_none") {
				// Filter out all array items
				return relatedData.map((item) => {
					if (item[filterConfig.arrayField]) {
						setField(item, filterConfig.arrayField, []);
					}
					return item;
				});
			}

			// Default: show_all - return data unchanged
			return relatedData;
		}

		// 3. Filter each related item's array to only include allowed IDs
		return relatedData.map((item) => {
			const arrayValue = item[filterConfig.arrayField];
			if (!arrayValue) return item;
			// A truthy non-array has no .filter: fail like the direct call did.
			if (!Array.isArray(arrayValue)) {
				throw new TypeError(`${filterConfig.arrayField}.filter is not a function`);
			}

			// Filter array to only include items with IDs in allowedIds
			setField(
				item,
				filterConfig.arrayField,
				arrayValue.filter((arrayItem: unknown) => {
					const itemId = getByPathStrict(arrayItem, filterConfig.arrayIdField);
					if (!itemId) return false;

					// Convert both to strings for comparison (handles ObjectId)
					const itemIdStr = callToString(itemId);
					return allowedIds.includes(itemIdStr);
				})
			);

			return item;
		});
	} catch (error) {
		console.error("[arrayFiltering] Error filtering nested arrays:", error);
		// On error, return data unchanged (fail safe)
		return relatedData;
	}
}

/**
 * Get allowed array item IDs based on strategy
 *
 * @internal
 */
async function getAllowedArrayItemIds(
	filterConfig: ArrayFilterConfig,
	parentItem: DataRecord,
	models: ModelRegistry | null | undefined
): Promise<string[]> {
	try {
		switch (filterConfig.strategy) {
			case "meta":
			case "field": {
				// Get ID from meta field or direct field
				if (!filterConfig.sourceField) {
					console.warn(
						`[arrayFiltering] sourceField required for ${filterConfig.strategy} strategy`
					);
					return [];
				}

				const sourceValue = getByPathStrict(parentItem, filterConfig.sourceField);
				if (!sourceValue) {
					return [];
				}

				// Handle both single value and array of values
				if (Array.isArray(sourceValue)) {
					return sourceValue.map((v: unknown) => callToString(v));
				}

				return [callToString(sourceValue)];
			}

			case "relationship": {
				// Query relationships collection
				if (!filterConfig.relationshipConfig) {
					console.warn(
						"[arrayFiltering] relationshipConfig required for relationship strategy"
					);
					return [];
				}

				const { from, to, rel } = filterConfig.relationshipConfig;

				if (!models?.relationships) {
					console.warn(
						"[arrayFiltering] relationships model not found in models"
					);
					return [];
				}

				// Query relationships
				const relationships = await models.relationships.find({
					"from.kind": from,
					"from.id": parentItem._id,
					"to.kind": to,
					rel: rel,
				});

				// Extract target IDs
				return relationships.map((r) => r.to.id.toString());
			}

			default:
				console.warn(
					`[arrayFiltering] Unknown strategy: ${filterConfig.strategy}`
				);
				return [];
		}
	} catch (error) {
		console.error(
			"[arrayFiltering] Error getting allowed array item IDs:",
			error
		);
		return [];
	}
}

/** Writes a config-named field on a fetched item (in place, as before). */
function setField(item: DataRecord, field: string, value: unknown[]): void {
	item[field] = value;
}
