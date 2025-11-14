"use client";
import { useEffect, useState } from "react";
import { RelatedItem } from "../types/navigation";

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
    currentItem: any,
    tenantSlug: string,
    context: any
): { items: RelatedItem[]; isLoading: boolean } {
    const [relatedItems, setRelatedItems] = useState<RelatedItem[]>([]);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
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
                            ? foreignKeyValue?._id
                            : foreignKeyValue;

                    if (!parentId) {
                        // No parent ID found
                        setRelatedItems([]);
                        setIsLoading(false);
                        return;
                    }

                    console.log("[useRelatedItems] Looking for parent:", {
                        parentCategory: parentRel.category,
                        parentId,
                        foreignKey: parentRel.foreignKey,
                        parentKey: parentRel.parentKey || "_id",
                    });

                    // Fetch parent item
                    if (paletteConfig.showParent) {
                        const parentKey = parentRel.parentKey || "_id";
                        const parentItems = await context.getAllItems(
                            parentRel.category,
                            { [parentKey]: parentId }
                        );

                        console.log("[useRelatedItems] Parent fetch result:", parentItems);

                        const parentItem = parentItems?.[0];

                        if (parentItem) {
                            const parentConfig = context.config[parentRel.category];
                            items.push({
                                id: parentItem._id,
                                title:
                                    parentItem[
                                        parentConfig?.data?.titleField || "title"
                                    ] ||
                                    parentItem.name ||
                                    "Untitled",
                                category: parentRel.category,
                                path: `/dashboard/${tenantSlug}/${parentRel.category}/${parentItem._id}`,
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
                                console.log(
                                    "[useRelatedItems] Fetching siblings for:",
                                    {
                                        category: currentCategory,
                                        filter: {
                                            [parentRel.foreignKey]: parentId,
                                        },
                                    }
                                );

                                const siblings = await context.getAllItems(
                                    currentCategory,
                                    { [parentRel.foreignKey]: parentId }
                                );

                                console.log(
                                    "[useRelatedItems] Siblings fetch result:",
                                    siblings
                                );

                                const maxSiblings = paletteConfig.maxSiblings || 5;
                                const filteredSiblings = (siblings || [])
                                    .filter(
                                        (item: any) => item._id !== currentItem._id
                                    )
                                    .slice(0, maxSiblings);

                                filteredSiblings.forEach((sibling: any) => {
                                    items.push({
                                        id: sibling._id,
                                        title:
                                            sibling[
                                                categoryConfig?.data?.titleField ||
                                                    "title"
                                            ] ||
                                            sibling.name ||
                                            "Untitled",
                                        category: currentCategory,
                                        path: `/dashboard/${tenantSlug}/${currentCategory}/${sibling._id}`,
                                        icon: categoryConfig?.data?.icon,
                                        relationshipType: "sibling",
                                        metadata: {
                                            parentTitle:
                                                parentItem[
                                                    parentConfig?.data
                                                        ?.titleField || "title"
                                                ] || parentItem.name,
                                        },
                                    });
                                });
                            }
                        }
                    }
                }
                // SCENARIO 2: Item has NO parent (e.g., Project) - show all siblings
                else if (paletteConfig.showSiblings) {
                    console.log(
                        "[useRelatedItems] No parent relationship - fetching all siblings:",
                        {
                            category: currentCategory,
                        }
                    );

                    // Fetch all items in the same category (siblings)
                    const allSiblings = await context.getAllItems(currentCategory);

                    console.log(
                        "[useRelatedItems] All siblings fetch result:",
                        allSiblings
                    );

                    const maxSiblings = paletteConfig.maxSiblings || 5;
                    const filteredSiblings = (allSiblings || [])
                        .filter((item: any) => item._id !== currentItem._id)
                        .slice(0, maxSiblings);

                    filteredSiblings.forEach((sibling: any) => {
                        items.push({
                            id: sibling._id,
                            title:
                                sibling[
                                    categoryConfig?.data?.titleField || "title"
                                ] ||
                                sibling.name ||
                                "Untitled",
                            category: currentCategory,
                            path: `/dashboard/${tenantSlug}/${currentCategory}/${sibling._id}`,
                            icon: categoryConfig?.data?.icon,
                            relationshipType: "sibling",
                        });
                    });
                }

                console.log("[useRelatedItems] Final items:", items);
                setRelatedItems(items);
            } catch (error) {
                console.error("[useRelatedItems] Error fetching related items:", error);
                setRelatedItems([]);
            } finally {
                setIsLoading(false);
            }
        }

        fetchRelatedItems();
    }, [currentCategory, currentItem?._id, tenantSlug, context]);

    return { items: relatedItems, isLoading };
}
