import { Tabs, TabItem, type TabsRef } from "@moix197/base-ui";
import { ReactNode, memo, useContext, useCallback } from "react";
import { useRouter } from "next/navigation";
import { ArrayList, prefetchItemBundle } from "@moix197/dashboard";
import { RelatedItemWithList } from "../lists/RelatedItemWithList";
import { GeneralTab } from "./GeneralTab";
import Link from "next/link";
import {
    useNavigationPrefetch,
    isTouchDevice,
    prefetchDashboardData,
    prefetchRelatedItems,
    readProperty,
    readPropertyStrict,
} from "@moix197/helpers";
import { DashboardDataContext } from "../../providers/DashboardDataContextProvider";
import { shouldSuppressWhenNested } from "./relatedItemVisibility";
import type { ArrayListValues } from "../lists/ArrayList";
import type { RelatedDataByCategory } from "../../hooks/useRelatedItemsData";
import type { UpdateCbFn } from "../../types/updateCb";
import type {
    DashboardConfigMap,
    DashboardFieldListSection,
    DashboardRelatedSection,
    RelatedItemsByPosition,
    RelatedSectionWithValues,
} from "../../types/sections.types";

/** `relatedItemsAry` as callers pass it: the app sends `[]` when there are no related sections. */
type RelatedItemsInput = RelatedItemsByPosition | readonly never[];

function isEmptyRelatedList(
    value: RelatedItemsInput,
): value is readonly never[] {
    return Array.isArray(value);
}

/**
 * `config[name]?.perm` gates a related section: rendered only when the
 * viewer can read it from the parent or on its own.
 */
function canReadRelated(
    config: DashboardConfigMap,
    name: string,
    parentCategory: string,
): boolean {
    const perm = config[name]?.perm;
    return Boolean(perm && (perm[parentCategory]?.read || perm[name]?.read));
}

/** The heading of a related section: its own title or label, else the category's name. */
function readSectionTitle(
    item: DashboardRelatedSection,
    config: DashboardConfigMap,
): string {
    return (
        item.sectionTitle ||
        item.label ||
        config[item.name]?.data?.pluralName ||
        item.name
    );
}

interface MainWithTabsProps {
    children?: ReactNode;
    variant?: string;
    className?: string;
    /** The record (or, for a nested list section, its rows). */
    existingValues: ArrayListValues;
    category: string;
    parentCategory: string;
    config: DashboardConfigMap;
    updateCb: UpdateCbFn;
    activeTenant?: unknown;
    activeTenantId: string;
    relatedItemsAry: RelatedItemsInput;
    arrayListItems?: readonly DashboardFieldListSection[];
    mainRelatedData?: RelatedDataByCategory;
    regularTabData?: RelatedDataByCategory;
    activeTab?: string;
    tenantSlug: string;
    /** Id of the record (`undefined` while none is loaded). */
    itemId: string | undefined;
    isLoadingMainRelated?: boolean;
    isLoadingRegularTab?: boolean;
    parentHasOwnTab?: boolean;
    useUrlNavigation?: boolean; // If true (default), uses Link for navigation; if false, uses onClick
    onTabChange?: (tabName: string) => void; // Callback for tab changes when useUrlNavigation is false
    depth?: number; // Current nesting depth for nested items
    maxDepth?: number; // Maximum nesting depth
    visitedCategories?: string[]; // Track visited categories for circular ref prevention
}

const MainWithTabs = memo(function MainWithTabs({
    children,
    variant = "default",
    className = "",
    existingValues,
    category,
    parentCategory = "",
    config,
    updateCb,
    activeTenant,
    activeTenantId,
    relatedItemsAry = {},
    mainRelatedData = {},
    regularTabData = {},
    activeTab = "general",
    arrayListItems = [],
    parentHasOwnTab,
    tenantSlug,
    itemId,
    isLoadingMainRelated = false,
    isLoadingRegularTab = false,
    useUrlNavigation = true,
    onTabChange,
    depth = 0,
    maxDepth = 2,
    visitedCategories = [],
    ...props
}: MainWithTabsProps) {
    // Use pre-loaded data from props (no hooks violation)
    const router = useRouter();
    const { getAllItems, bulkFetch } = useContext(DashboardDataContext);
    const prefetchRoute = useNavigationPrefetch();
    const isTouch = isTouchDevice();

    const relatedGroups: RelatedItemsByPosition = isEmptyRelatedList(
        relatedItemsAry,
    )
        ? {}
        : relatedItemsAry;

    // Use seqId for URLs (canonical), keep itemId (_id) for data operations
    const urlItemId = readProperty(existingValues, "seqId") || itemId;

    // Data prefetch handler for hover. Passes the full `existingValues`
    // object (not just `itemId`) so `prefetchItemBundle` can resolve any
    // `passedValue`-dependent related entries at hover time.
    const handleItemPrefetch = (category: string) => {
        if (!category || !readProperty(existingValues, "_id")) return;
        prefetchItemBundle(bulkFetch, {
            category,
            item: existingValues,
            config,
        });
    };

    const relatedItemsDataMainTop: RelatedSectionWithValues[] =
        relatedGroups?.showAtMainTop?.map((item) => ({
            ...item,
            values: mainRelatedData[item.name] || [],
        })) || [];

    const relatedItemsDataMain: RelatedSectionWithValues[] =
        relatedGroups?.showAtMain?.map((item) => ({
            ...item,
            values: mainRelatedData[item.name] || [],
        })) || [];

    // Reusable tab prefetch handler - DRY principle
    const handleTabPrefetch = useCallback(
        async (tabHref: string, tempItem: DashboardRelatedSection) => {
            // Prefetch Next.js route
            prefetchRoute(tabHref);

            // Get data for this specific tab
            const tabData = regularTabData[tempItem.name];
            const isArrayList = tempItem.showAsArrayList === true;

            if (isArrayList) {
                // Array list tab - prefetch the list with filters
                const filters = {
                    [String(tempItem.relatedValue)]:
                        readPropertyStrict(
                            existingValues,
                            String(tempItem?.passedValue),
                        ) || itemId,
                    ...(tempItem?.aditionalDataForFetching || {}),
                };

                prefetchDashboardData(getAllItems, {
                    category: tempItem.name,
                    filters: filters,
                });
            } else {
                // Single item tab - prefetch item and its related items
                const singleItem = tabData?.[0];
                const singleItemId = singleItem?._id;

                if (singleItemId) {
                    // Case 1: Data already loaded - use specific item ID (most efficient)
                    prefetchDashboardData(getAllItems, {
                        category: tempItem.name,
                        itemId: singleItemId,
                    });

                    // Prefetch related items (e.g., repair → memberships, fileSystem)
                    prefetchRelatedItems(
                        getAllItems,
                        tempItem.name,
                        singleItemId,
                        config,
                    );
                } else {
                    // Case 2: Data not loaded yet - fetch main item first, then related items
                    const filters = {
                        [String(tempItem.relatedValue)]:
                            readPropertyStrict(
                                existingValues,
                                String(tempItem?.passedValue),
                            ) || itemId,
                        ...(tempItem?.aditionalDataForFetching || {}),
                    };

                    // Clean chaining using only helper functions
                    // Await ensures main item loads before prefetching related items
                    const data = await prefetchDashboardData(getAllItems, {
                        category: tempItem.name,
                        filters: filters,
                    });

                    // Now prefetch related items with the loaded data
                    if (data?.[0]?._id) {
                        prefetchRelatedItems(
                            getAllItems,
                            tempItem.name,
                            data[0]._id,
                            config,
                        );
                    }
                }
            }
        },
        [
            prefetchRoute,
            regularTabData,
            existingValues,
            itemId,
            getAllItems,
            config,
        ],
    );

    const getAdditionalFormValues = () => {
        // Return only the main category form values
        // Related items with showAtMain: true will have their own separate GeneralTab sections
        return config[category]?.forms?.update?.["values"] || [];
    };

    // Calculate which tab value should be active based on activeTab prop
    const calculateActiveTabValue = (): string => {
        if (!activeTab || activeTab === "general") return "0";

        // Check if it's a regular tab
        const regularTabIndex = relatedGroups?.regular?.findIndex(
            (item) => item.name === activeTab,
        );

        if (regularTabIndex !== undefined && regularTabIndex >= 0) {
            // Regular tabs come after general (0) + arrayListItems
            return String(1 + (arrayListItems?.length || 0) + regularTabIndex);
        }

        return "0"; // Default to general if not found
    };

    const activeTabValue = calculateActiveTabValue();

    // Handle tab change from user interaction
    const handleTabChange = (value: string) => {
        const tabIndex = parseInt(value, 10);

        // Determine tab name from index
        let newTabName = "general";

        if (tabIndex === 0) {
            newTabName = "general";
        } else {
            const arrayListCount = arrayListItems?.length || 0;

            if (tabIndex > arrayListCount) {
                // Regular tab
                const regularTabIndex = tabIndex - 1 - arrayListCount;
                const regularTab = relatedGroups?.regular?.[regularTabIndex];
                if (regularTab) {
                    newTabName = regularTab.name;
                }
            }
            // If tabIndex <= arrayListCount, it's an array list tab - keep general for now
        }

        // Update URL
        const newPath = `/dashboard/${tenantSlug}/${category}/${urlItemId}${
            newTabName === "general" ? "" : `/${newTabName}`
        }`;

        router.push(newPath);
    };

    return (
        <Tabs
            aria-label="Tabs with underline"
            variant={
                arrayListItems.length == 0 &&
                relatedGroups?.regular?.length == 0
                    ? "hiddenHeader"
                    : variant
            }
            className={`w-full ${className}`}
            value={activeTabValue}
            onValueChange={handleTabChange}
            {...props}
        >
            <TabItem
                asChild={useUrlNavigation}
                title={
                    useUrlNavigation ? (
                        <Link
                            href={`/dashboard/${tenantSlug}/${category}/${urlItemId}`}
                            scroll={false}
                            onMouseEnter={
                                !isTouch
                                    ? () => {
                                          const href = `/dashboard/${tenantSlug}/${category}/${urlItemId}`;
                                          prefetchRoute(href);
                                          handleItemPrefetch(category);
                                      }
                                    : undefined
                            }
                            onTouchStart={
                                isTouch
                                    ? () => {
                                          const href = `/dashboard/${tenantSlug}/${category}/${urlItemId}`;
                                          prefetchRoute(href);
                                          handleItemPrefetch(category);
                                      }
                                    : undefined
                            }
                        >
                            General
                        </Link>
                    ) : (
                        <span
                            onClick={() => onTabChange?.("general")}
                            className="cursor-pointer w-full h-full p-4 block"
                        >
                            General
                        </span>
                    )
                }
            >
                {relatedItemsDataMainTop?.length > 0 &&
                    relatedItemsDataMainTop.map((item, index: number) => {
                        if (
                            shouldSuppressWhenNested(item, parentHasOwnTab) ||
                            !canReadRelated(config, item?.name, category)
                        )
                            return;
                        return (
                            <div key={`showAtMainTop_${item.name}_${index}`}>
                                <RelatedItemWithList
                                    sectionTitle={readSectionTitle(
                                        item,
                                        config,
                                    )}
                                    existingValues={
                                        item?.showAsArrayList
                                            ? item?.values
                                            : item?.values[0]
                                    }
                                    category={item?.name}
                                    parentCategory={category}
                                    itemId={item?.values[0]?._id}
                                    updateCb={updateCb}
                                    config={config}
                                    relatedItemsAry={
                                        config[item.name]?.forms?.update
                                            ?.related || []
                                    }
                                    arrayListItems={
                                        config[item.name]?.forms?.update
                                            ?.arrayList || []
                                    }
                                    relatedItem={item}
                                    parentId={itemId}
                                    activeTenantId={activeTenantId}
                                    tenantSlug={tenantSlug}
                                    isLoading={isLoadingMainRelated}
                                    allRelatedItems={relatedItemsDataMainTop}
                                    depth={depth}
                                    maxDepth={maxDepth}
                                    visitedCategories={visitedCategories}
                                    activeTab="general"
                                ></RelatedItemWithList>
                            </div>
                        );
                    })}
                <GeneralTab
                    existingValues={existingValues}
                    activationToggle={
                        config[category]?.forms?.update
                            ?.hasSepareteActivationToggle
                    }
                    formValues={getAdditionalFormValues()}
                    activationList={
                        config[category]?.forms?.update?.["activationLists"]
                    }
                    fieldList={
                        config[category]?.forms?.update?.["fieldList"] || []
                    }
                    parentCategory={parentCategory}
                    category={category}
                    config={config}
                    updateCb={updateCb}
                    sourceConfig={category}
                    activeTenantId={activeTenantId}
                />

                {/* Render separate sections for showAtMain related items */}
                {relatedItemsDataMain?.length > 0 &&
                    relatedItemsDataMain.map((item, index: number) => {
                        if (
                            shouldSuppressWhenNested(item, parentHasOwnTab) ||
                            !canReadRelated(config, item?.name, category)
                        )
                            return;
                        return (
                            <div key={`showAtMain_${item.name}_${index}`}>
                                <RelatedItemWithList
                                    sectionTitle={readSectionTitle(
                                        item,
                                        config,
                                    )}
                                    existingValues={
                                        item?.showAsArrayList
                                            ? item?.values
                                            : item?.values[0]
                                    }
                                    category={item?.name}
                                    parentCategory={category}
                                    itemId={item?.values[0]?._id}
                                    updateCb={updateCb}
                                    config={config}
                                    relatedItemsAry={
                                        config[item.name]?.forms?.update
                                            ?.related || []
                                    }
                                    arrayListItems={
                                        config[item.name]?.forms?.update
                                            ?.arrayList || []
                                    }
                                    relatedItem={item}
                                    parentId={itemId}
                                    activeTenantId={activeTenantId}
                                    tenantSlug={tenantSlug}
                                    isLoading={isLoadingMainRelated}
                                    allRelatedItems={relatedItemsDataMain}
                                    depth={depth}
                                    maxDepth={maxDepth}
                                    visitedCategories={visitedCategories}
                                    activeTab="general"
                                ></RelatedItemWithList>
                            </div>
                        );
                    })}
            </TabItem>
            {arrayListItems?.map((item, index) => {
                return (
                    <TabItem
                        className="!w-full"
                        title={item.sectionTitle}
                        key={`$array_list_item_${index}`}
                    >
                        <ArrayList
                            //TODO PASS CONFIG FROM PARENT
                            arrayListItem={item}
                            parentCategory={parentCategory}
                            category={category}
                            sectionTitle={item.sectionTitle}
                            formValues={item.values}
                            existingValues={existingValues}
                            updateCb={updateCb}
                            useDrawerToUpdate={item.useDrawerToUpdate}
                            activeTenantId={activeTenantId}
                        ></ArrayList>
                    </TabItem>
                );
            })}

            {(relatedGroups?.regular?.length ?? 0) > 0 &&
                relatedGroups.regular?.map((tempItem, index: number) => {
                    if (
                        shouldSuppressWhenNested(tempItem, parentHasOwnTab) ||
                        config[tempItem?.name]?.data?.hasNoPermissions
                    )
                        return;

                    // Get pre-loaded data for this tab from regularTabData
                    const item: RelatedSectionWithValues = {
                        ...tempItem,
                        values: regularTabData[tempItem.name] || [],
                    };

                    const tabHref = `/dashboard/${tenantSlug}/${category}/${urlItemId}/${tempItem.name}`;

                    return (
                        <TabItem
                            className="!w-full"
                            asChild={useUrlNavigation}
                            title={
                                useUrlNavigation ? (
                                    <Link
                                        href={tabHref}
                                        scroll={false}
                                        onMouseEnter={
                                            !isTouch
                                                ? () =>
                                                      handleTabPrefetch(
                                                          tabHref,
                                                          tempItem,
                                                      )
                                                : undefined
                                        }
                                        onTouchStart={
                                            isTouch
                                                ? () =>
                                                      handleTabPrefetch(
                                                          tabHref,
                                                          tempItem,
                                                      )
                                                : undefined
                                        }
                                    >
                                        {item.sectionTitle ||
                                            config[item?.name]?.data
                                                ?.pluralName}
                                    </Link>
                                ) : (
                                    <span
                                        onClick={() =>
                                            onTabChange?.(tempItem.name)
                                        }
                                        className="cursor-pointer w-full h-full p-4 block"
                                    >
                                        {config[item?.name]?.data?.pluralName}
                                    </span>
                                )
                            }
                            key={`related_item${item.name}_${index}`}
                        >
                            <div className="w-full flex justify-between items-center">
                                <RelatedItemWithList
                                    sectionTitle={readSectionTitle(
                                        item,
                                        config,
                                    )}
                                    existingValues={
                                        item?.showAsArrayList
                                            ? item?.values
                                            : item?.values[0]
                                    }
                                    category={item?.name}
                                    parentCategory={category}
                                    itemId={item?.values[0]?._id}
                                    updateCb={updateCb}
                                    config={config}
                                    relatedItemsAry={
                                        config[item.name]?.forms?.update
                                            ?.related || []
                                    }
                                    arrayListItems={
                                        config[item.name]?.forms?.update
                                            ?.arrayList || []
                                    }
                                    relatedItem={item}
                                    parentId={itemId}
                                    activeTenantId={activeTenantId}
                                    tenantSlug={tenantSlug}
                                    isLoading={isLoadingRegularTab}
                                    itemUrl={
                                        activeTenant
                                            ? `/dashboard/${String(readProperty(activeTenant, "slug"))}/${item?.name}/`
                                            : ""
                                    }
                                    depth={depth}
                                    hasOwnTab={true}
                                    maxDepth={maxDepth}
                                    visitedCategories={visitedCategories}
                                    activeTab="general"
                                ></RelatedItemWithList>
                            </div>
                        </TabItem>
                    );
                })}
        </Tabs>
    );
});

export { MainWithTabs };
