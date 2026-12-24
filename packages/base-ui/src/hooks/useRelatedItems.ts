"use client";
import { useEffect, useState } from "react";
import { isRecord } from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";
import type { PaletteDashboardContext, RelatedItem } from "../types/navigation";
import { pickText } from "../utils/pickText";

/**
 * Hook to detect and fetch related items based on explicit config relationships
 * Finds parent item and sibling items for the current page
 *
 * @param currentCategory - Current category (e.g., "tasks")
 * @param currentItem - Current item data
 * @param tenantSlug - Current tenant slug for building URLs
 * @param context - DashboardDataContext (must have getAllItems and config)
 * @returns Object with related items array and loading state
 */
export function useRelatedItems(
    currentCategory: string,
    currentItem: DataRecord | null | undefined,
    tenantSlug: string,
    context: PaletteDashboardContext | null | undefined
): { items: RelatedItem[]; isLoading: boolean } {
    const [relatedItems, setRelatedItems] = useState<RelatedItem[]>([]);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
        // A replaced load answers with old rows, or none: only the latest one counts.
        let cancelled = false;
        async function fetchRelatedItems() {
            if (
                !currentItem ||
                !context?.config ||
                !currentCategory ||
                !context?.getAllItems
            ) {
                setRelatedItems([]);
                setIsLoading(false);
                return;
            }

            const categoryConfig = context.config[currentCategory];
            if (!categoryConfig) {
                setRelatedItems([]);
                setIsLoading(false);
                return;
            }

            // Get Command Palette config (unified navigation + relationship config)
            const paletteConfig = categoryConfig.commandPaletteConfig || {
                enabled: true,
                showParent: true,
                showSiblings: true,
                maxSiblings: 5,
            };

            if (!paletteConfig.enabled) {
                setRelatedItems([]);
                setIsLoading(false);
                return;
            }

            // Get parent relationship (optional - may not exist for top-level items)
            const parentRel = paletteConfig.parentRelationship;

            setIsLoading(true);
            const items: RelatedItem[] = [];

            try {
                // SCENARIO 1: Item HAS parent relationship (e.g., Task → Project)
                if (parentRel) {
                    // Get the foreign key value from current item
                    const foreignKeyValue = currentItem[parentRel.foreignKey];

                    // Handle both object references and string IDs
                    const parentId =
                        typeof foreignKeyValue === "object"
                            ? isRecord(foreignKeyValue)
                                ? foreignKeyValue._id
                                : undefined
                            : foreignKeyValue;

                    if (!parentId) {
                        // No parent ID found
                        setRelatedItems([]);
                        setIsLoading(false);
                        return;
                    }

                    // Fetch parent item
                    if (paletteConfig.showParent) {
                        const parentKey = parentRel.parentKey || "_id";
                        const parentResult = await context.getAllItems(
                            parentRel.category,
                            { [parentKey]: parentId }
                        );

                        const parentItem = parentResult?.data?.[0];

                        if (parentItem) {
                            const parentConfig =
                                context.config[parentRel.category];
                            items.push({
                                id: String(parentItem._id),
                                title:
                                    pickText(
                                        parentItem[
                                            parentConfig?.data?.titleField ||
                                                "title"
                                        ],
                                        parentItem.name,
                                    ) ?? "Untitled",
                                category: parentRel.category,
                                path: `/dashboard/${tenantSlug}/${parentRel.category}/${parentItem.seqId ?? parentItem._id}`,
                                icon: parentConfig?.data?.icon,
                                relationshipType: "parent",
                                metadata: {
                                    parentTitle:
                                        parentConfig?.data?.singularName ||
                                        parentRel.category,
                                },
                            });

                            // Fetch siblings (other items with same parent)
                            if (paletteConfig.showSiblings) {
                                const siblingsResult = await context.getAllItems(
                                    currentCategory,
                                    { [parentRel.foreignKey]: parentId }
                                );
                                const data = siblingsResult?.data;

                                const maxSiblings =
                                    paletteConfig.maxSiblings || 5;
                                const filteredSiblings = (data || [])
                                    .filter(
                                        (item) =>
                                            item._id !== currentItem._id
                                    )
                                    .slice(0, maxSiblings);

                                filteredSiblings.forEach((sibling) => {
                                    items.push({
                                        id: String(sibling._id),
                                        title:
                                            pickText(
                                                sibling[
                                                    categoryConfig?.data
                                                        ?.titleField || "title"
                                                ],
                                                sibling.name,
                                            ) ?? "Untitled",
                                        category: currentCategory,
                                        path: `/dashboard/${tenantSlug}/${currentCategory}/${sibling.seqId ?? sibling._id}`,
                                        icon: categoryConfig?.data?.icon,
                                        relationshipType: "sibling",
                                        metadata: {
                                            parentTitle: pickText(
                                                parentItem[
                                                    parentConfig?.data
                                                        ?.titleField || "title"
                                                ],
                                                parentItem.name,
                                            ),
                                        },
                                    });
                                });
                            }
                        }
                    }
                }
                // SCENARIO 2: Item has NO parent (e.g., Project) - show all siblings
                else if (paletteConfig.showSiblings) {
                    // Fetch all items in the same category (siblings)
                    const allResult = await context.getAllItems(currentCategory);
                    const data = allResult?.data;

                    const maxSiblings = paletteConfig.maxSiblings || 5;
                    const filteredSiblings = (data || [])
                        .filter((item) => item._id !== currentItem._id)
                        .slice(0, maxSiblings);

                    filteredSiblings.forEach((sibling) => {
                        items.push({
                            id: String(sibling._id),
                            title:
                                pickText(
                                    sibling[
                                        categoryConfig?.data?.titleField || "title"
                                    ],
                                    sibling.name,
                                ) ?? "Untitled",
                            category: currentCategory,
                            path: `/dashboard/${tenantSlug}/${currentCategory}/${sibling.seqId ?? sibling._id}`,
                            icon: categoryConfig?.data?.icon,
                            relationshipType: "sibling",
                        });
                    });
                }

                if (!cancelled) setRelatedItems(items);
            } catch (error) {
                if (cancelled) return;
                console.error(
                    "[useRelatedItems] Error fetching related items:",
                    error
                );
                setRelatedItems([]);
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        }

        fetchRelatedItems();
        return () => {
            cancelled = true;
        };
    }, [currentCategory, currentItem?._id, tenantSlug, context]);

    return { items: relatedItems, isLoading };
}
