import { useEffect, useState, useMemo, useContext } from "react";
import { getByPathStrict, readPropertyStrict } from "@moix197/helpers";
import type { RelatedSectionDef } from "@moix197/helpers";
import type { DashboardItem } from "../types/dashboard.types";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { useLastRows } from "./useLastRows";

/** Related category name -> its fetched rows (`FetchResult.data`). */
export type RelatedDataByCategory = Partial<Record<string, DashboardItem[]>>;

export interface UseRelatedItemsDataParams {
    relatedItems: readonly RelatedSectionDef[];
    parentCategory: string;
    parentItemId: string | null;
    /** The parent record (server JSON) the `passedValue` filters read from. */
    parentItemData: unknown;
    activeTab?: string;
    depth?: number;
    maxDepth?: number;
    visitedCategories?: string[];
}

export interface UseRelatedItemsDataReturn {
    mainRelatedData: RelatedDataByCategory;
    regularTabData: RelatedDataByCategory;
    isLoadingMainRelated: boolean;
    isLoadingRegularTab: boolean;
    shouldLoadNested: (item: RelatedSectionDef) => boolean;
    mainRelatedError: string | null;
    regularTabError: string | null;
}

/**
 * Determines if a related item should load nested related items
 * Skip special layouts that handle their own data
 */
function shouldSkipNestedLoading(item: RelatedSectionDef): boolean {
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
    const orLastRows = useLastRows();

    const [mainRelatedData, setMainRelatedData] =
        useState<RelatedDataByCategory>({});
    const [regularTabData, setRegularTabData] =
        useState<RelatedDataByCategory>({});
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
                (item) => item.showAtMain || item.showAtMainTop
            ),
        [relatedItems]
    );

    const regularTabItems = useMemo(
        () =>
            relatedItems.filter(
                (item) => !item.showAtMain && !item.showAtMainTop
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

        // A replaced load answers with old rows, or none: only the latest one counts.
        let cancelled = false;
        const loadMainRelatedData = async () => {
            setIsLoadingMainRelated(true);
            setMainRelatedError(null);
            try {
                const result: RelatedDataByCategory = {};

                // One item rejection inside Promise.all fails the whole group —
                // partial results are unreliable, so surface the group-level
                // error instead of keeping a stale / partial mainRelatedData.
                await Promise.all(
                    showAtMainItems.map(async (item) => {
                        const filter = {
                            // `String(undefined)` keys mirror the computed key
                            // a missing `relatedValue` produces.
                            [String(item.relatedValue)]:
                                (item?.passedValue === undefined
                                    ? undefined
                                    : getByPathStrict(
                                          parentItemData,
                                          item.passedValue,
                                      )) || parentItemId,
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

                        result[item.name] = orLastRows(item.name, parentItemId, fetchResult?.data);
                    })
                );

                if (cancelled) return;
                setMainRelatedData(result);
            } catch (err) {
                if (cancelled) return;
                setMainRelatedError(
                    err instanceof Error ? err.message : String(err)
                );
            } finally {
                if (!cancelled) setIsLoadingMainRelated(false);
            }
        };

        loadMainRelatedData();
        return () => {
            cancelled = true;
        };
    }, [
        parentItemId,
        activeTab,
        getAllItems,
        showAtMainItems,
        cacheVersion,
        parentCategory,
        parentItemData,
        orLastRows,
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
            (item) => item.name === activeTab
        );

        if (!activeTabItem) {
            setIsLoadingRegularTab(false);
            return;
        }

        let cancelled = false;
        const loadTabData = async () => {
            setIsLoadingRegularTab(true);
            setRegularTabError(null);
            try {
                const filter = {
                    [String(activeTabItem.relatedValue)]:
                        readPropertyStrict(
                            parentItemData,
                            String(activeTabItem?.passedValue),
                        ) || parentItemId,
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

                if (cancelled) return;
                const rows = orLastRows(activeTabItem.name, parentItemId, fetchResult?.data);
                setRegularTabData((prev) => ({
                    ...prev,
                    [activeTabItem.name]: rows,
                }));
            } catch (err) {
                if (cancelled) return;
                setRegularTabError(
                    err instanceof Error ? err.message : String(err)
                );
            } finally {
                if (!cancelled) setIsLoadingRegularTab(false);
            }
        };

        loadTabData();
        return () => {
            cancelled = true;
        };
    }, [
        parentItemId,
        activeTab,
        getAllItems,
        regularTabItems,
        cacheVersion,
        parentCategory,
        parentItemData,
        orLastRows,
    ]);

    /**
     * Helper function to determine if nested items should be loaded
     * Prevents circular references and respects max depth
     */
    const shouldLoadNested = (item: RelatedSectionDef): boolean => {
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
