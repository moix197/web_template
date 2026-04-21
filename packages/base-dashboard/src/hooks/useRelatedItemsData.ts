import { useEffect, useState, useMemo, useContext } from "react";
import { getByPath } from "@moix197/helpers";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";

export interface UseRelatedItemsDataParams {
    relatedItems: any[];
    parentCategory: string;
    parentItemId: string | null;
    parentItemData: any;
    activeTab?: string;
    depth?: number;
    maxDepth?: number;
    visitedCategories?: string[];
}

export interface UseRelatedItemsDataReturn {
    mainRelatedData: Record<string, any[]>;
    regularTabData: Record<string, any[]>;
    isLoadingMainRelated: boolean;
    isLoadingRegularTab: boolean;
    shouldLoadNested: (item: any) => boolean;
    mainRelatedError: string | null;
    regularTabError: string | null;
}

/**
 * Determines if a related item should load nested related items
 * Skip special layouts that handle their own data
 */
function shouldSkipNestedLoading(item: any): boolean {
    // Skip if has custom component (FileListDisplay, SelectionGrid, etc.)
    if (item.customComponent) return true;

    // Skip if part of a render group
    if (item.partOfGroup) return true;

    // Skip if is a render group trigger
    if (item.renderGroup) return true;

    // Skip if is a special list input
    if (item.showListInput) return true;

    // Skip if is array list
    if (item.showAsArrayList) return true;

    return false;
}

/**
 * Reusable hook for fetching related items data
 * Supports nested related items with circular reference prevention
 */
export function useRelatedItemsData({
    relatedItems,
    parentCategory,
    parentItemId,
    parentItemData,
    activeTab = "general",
    depth = 0,
    maxDepth = 2,
    visitedCategories = [],
}: UseRelatedItemsDataParams): UseRelatedItemsDataReturn {
    const { getAllItems, cacheVersion } = useContext(DashboardDataContext);

    const [mainRelatedData, setMainRelatedData] = useState<
        Record<string, any[]>
    >({});
    const [regularTabData, setRegularTabData] = useState<Record<string, any[]>>(
        {}
    );
    const [isLoadingMainRelated, setIsLoadingMainRelated] = useState(false);
    const [isLoadingRegularTab, setIsLoadingRegularTab] = useState(false);
    const [mainRelatedError, setMainRelatedError] = useState<string | null>(
        null
    );
    const [regularTabError, setRegularTabError] = useState<string | null>(null);

    // Filter items by position
    const showAtMainItems = useMemo(
        () =>
            relatedItems.filter(
                (item: any) => item.showAtMain || item.showAtMainTop
            ),
        [relatedItems]
    );

    const regularTabItems = useMemo(
        () =>
            relatedItems.filter(
                (item: any) => !item.showAtMain && !item.showAtMainTop
            ),
        [relatedItems]
    );

    // Load data for showAtMain/showAtMainTop items
    useEffect(() => {
        if (!parentItemId || showAtMainItems.length === 0) {
            setIsLoadingMainRelated(false);
            return;
        }

        if (activeTab !== "general") {
            setIsLoadingMainRelated(false);
            return;
        }

        const loadMainRelatedData = async () => {
            setIsLoadingMainRelated(true);
            setMainRelatedError(null);
            try {
                const result: Record<string, any> = {};

                // One item rejection inside Promise.all fails the whole group —
                // partial results are unreliable, so surface the group-level
                // error instead of keeping a stale / partial mainRelatedData.
                await Promise.all(
                    showAtMainItems.map(async (item: any) => {
                        const filter = {
                            [item.relatedValue]:
                                getByPath(parentItemData, item?.passedValue) ||
                                parentItemId,
                            ...(item?.aditionalDataForFetching
                                ? item?.aditionalDataForFetching
                                : {}),
                        };
                        const fetchResult = await getAllItems(
                            item.name,
                            filter,
                            null,
                            {
                                parentCategory: parentCategory,
                                parentItemId: parentItemId,
                            }
                        );

                        result[item.name] = fetchResult?.data || [];
                    })
                );

                setMainRelatedData(result);
            } catch (err) {
                setMainRelatedError(
                    err instanceof Error ? err.message : String(err)
                );
            } finally {
                setIsLoadingMainRelated(false);
            }
        };

        loadMainRelatedData();
    }, [
        parentItemId,
        activeTab,
        getAllItems,
        showAtMainItems,
        cacheVersion,
        parentCategory,
        parentItemData,
    ]);

    // Load data for regular tabs (only for active tab)
    useEffect(() => {
        if (
            !parentItemId ||
            activeTab === "general" ||
            regularTabItems.length === 0
        ) {
            setIsLoadingRegularTab(false);
            return;
        }

        const activeTabItem = regularTabItems.find(
            (item: any) => item.name === activeTab
        );

        if (!activeTabItem) {
            setIsLoadingRegularTab(false);
            return;
        }

        const loadTabData = async () => {
            setIsLoadingRegularTab(true);
            setRegularTabError(null);
            try {
                const filter = {
                    [activeTabItem.relatedValue]:
                        parentItemData[activeTabItem?.passedValue] ||
                        parentItemId,
                    ...(activeTabItem?.aditionalDataForFetching
                        ? activeTabItem?.aditionalDataForFetching
                        : {}),
                };
                const fetchResult = await getAllItems(
                    activeTabItem.name,
                    filter,
                    null,
                    {
                        parentCategory: parentCategory,
                        parentItemId: parentItemId,
                    }
                );

                setRegularTabData((prev) => ({
                    ...prev,
                    [activeTabItem.name]: fetchResult?.data || [],
                }));
            } catch (err) {
                setRegularTabError(
                    err instanceof Error ? err.message : String(err)
                );
            } finally {
                setIsLoadingRegularTab(false);
            }
        };

        loadTabData();
    }, [
        parentItemId,
        activeTab,
        getAllItems,
        regularTabItems,
        cacheVersion,
        parentCategory,
        parentItemData,
    ]);

    /**
     * Helper function to determine if nested items should be loaded
     * Prevents circular references and respects max depth
     */
    const shouldLoadNested = (item: any): boolean => {
        // Skip special layouts
        if (shouldSkipNestedLoading(item)) return false;

        // Skip if max depth reached
        if (depth >= maxDepth) return false;

        // Skip if would create circular reference
        const newVisitedCategories = [...visitedCategories, parentCategory];
        if (newVisitedCategories.includes(item.name)) return false;

        return true;
    };

    return {
        mainRelatedData,
        regularTabData,
        isLoadingMainRelated,
        isLoadingRegularTab,
        shouldLoadNested,
        mainRelatedError,
        regularTabError,
    };
}
