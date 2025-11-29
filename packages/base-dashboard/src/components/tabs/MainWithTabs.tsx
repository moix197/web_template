import { Tabs, TabItem, TabsProps, type TabsRef } from "flowbite-react";
import { CustomTabStyles } from "../../types/flowbite";
import {
    useEffect,
    useState,
    ReactNode,
    memo,
    useRef,
    useContext,
    useCallback,
} from "react";
import { ArrayList } from "@moix197/dashboard";
import { RelatedItemWithList } from "../lists/RelatedItemWithList";
import { GeneralTab } from "./GeneralTab";
import Link from "next/link";
import {
    useNavigationPrefetch,
    isTouchDevice,
    prefetchDashboardData,
    prefetchRelatedItems,
} from "@moix197/helpers";
import { DashboardDataContext } from "../../providers/DashboardDataContextProvider";

//prettier-ignore
const theme = {
	"base": "flex flex-col gap-0",
	"tablist": {
	  "base": "flex text-center",
	  "variant": {
		"default": "flex-wrap border-b-0 mb-2 border-gray-200 dark:border-gray-700",
		"underline": "-mb-px flex-wrap border-b-0  border-gray-200 dark:border-gray-700",
		"pills": "flex-wrap space-x-2 text-sm font-medium text-gray-500 dark:text-gray-400",
		"fullWidth": "w-full flex flex-row flex-wrap gap-1 outline-none border-none  rounded-none text-sm font-medium shadow dark:divide-gray-700 dark:text-gray-400",
		"fullWidthSmall": "w-full flex flex-row flex-wrap gap-1 px-0 md:px-20 mt-0 pt-0 outline-none border-none rounded-none text-sm font-medium shadow dark:divide-gray-700 dark:text-gray-400"
	  },
	  "tabitem": {
		"base": "!cursor-pointer !border-r-0 border-b-1   text-md flex-1 flex items-center justify-center rounded-t-lg p-0 font-medium first:ml-0 focus:outline-none disabled:cursor-not-allowed disabled:text-gray-400 disabled:dark:text-gray-500",
		"variant": {
		  "default": {
			"base": "rounded-t-lg ",
			"active": {
			  "on": "bg-gray-100 text-cyan-600 dark:text-cyan-400",
			  "off": "text-gray-500 hover:bg-gray-50 hover:text-gray-600 dark:text-gray-400 dark:hover:bg-primary dark:hover:text-gray-300"
			}
		  },
		  "hiddenHeader":{
			"base": "hidden",
			"active": {
							  "on": "hidden",
			  "off": "hidden"
			}
		  },
		  "underline": {
			"base": "rounded-t-lg",
			"active": {
			  "on": "active rounded-t-lg border-b-2 border-cyan-600 text-cyan-600 dark:border-cyan-500 dark:text-cyan-500",
			  "off": "border-b-0 border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-600 dark:text-gray-400 dark:hover:text-gray-300"
			}
		  },
		  "pills": {
			"base": "",
			"active": {
			  "on": "rounded-lg bg-cyan-600 text-secondary",
			  "off": "rounded-lg hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-primary dark:hover:text-secondary"
			}
		  },
		  "fullWidth": {
			"base": "ml-0 py-4 px-3 flex w-full first:ml-0 uppercase ring-0  border-b-2 !border-gray-600",
			"active": {
			  "on": "!ring-0 rounded-none bg-thirdDark text-secondary dark:bg-gray-700 dark:text-secondary",
			  "off": "!ring-0 rounded-none bg-primary hover:bg-gray-700  dark:bg-primary dark:hover:bg-gray-700 dark:hover:text-secondary"
			}
		  },
		  "fullWidthSmall": {
			"base": "h-10 text-xs md:text-md ml-0 flex w-full first:ml-0 uppercase ring-0 border-b-2 !border-gray-600",
			"active": {
			  "on": " !ring-0 rounded-none bg-thirdDark p-4 text-secondary dark:bg-gray-700 dark:text-secondary",
			  "off": "!ring-0 rounded-none bg-primary hover:bg-gray-700  dark:bg-primary dark:hover:bg-gray-700 dark:hover:text-secondary"
			}
		  }
		},
		"icon": "mr-2 h-5 w-5"
	  }
	},
	"tabitemcontainer": {
	  "base": "",
	  "variant": {
		"default": "",
		"underline": "",
		"pills": "",
		"fullWidth": "",
		"fullWidthSmall": "px-0 sm:px-20"
	  }
	},
	"tabpanel": "py-0"
  }

interface MainWithTabsProps extends Omit<TabsProps, "children"> {
    children?: ReactNode;
    variant?: CustomTabStyles;
    className?: string;
    existingValues: any;
    category: string;
    parentCategory: string;
    config: any;
    updateCb: any;
    activeTenant?: any;
    activeTenantId: string;
    relatedItemsAry: any;
    arrayListItems: any[];
    mainRelatedData?: any;
    regularTabData?: any;
    activeTab?: string;
    tenantSlug: string;
    itemId: string;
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
    mainRelatedData = [],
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
    const tabsRef = useRef<TabsRef>(null);
    const isProgrammaticChange = useRef(false);
    const { getAllItems } = useContext(DashboardDataContext);
    const prefetchRoute = useNavigationPrefetch();
    const isTouch = isTouchDevice();

    // Data prefetch handler for hover

    const handleItemPrefetch = (category: string, itemId: string) => {
        if (!category || !itemId) return;

        // Prefetch main item data
        prefetchDashboardData(getAllItems, {
            category,
            itemId,
        });

        // Prefetch related items that will be shown on detail page
        // This includes items with showAtMain: true or showAtMainTop: true
        prefetchRelatedItems(getAllItems, category, itemId, config);
    };

    const relatedItemsDataMainTop =
        relatedItemsAry?.showAtMainTop?.map((item: any) => ({
            ...item,
            values: mainRelatedData[item.name] || [],
        })) || [];

    const relatedItemsDataMain =
        relatedItemsAry?.showAtMain?.map((item: any) => ({
            ...item,
            values: mainRelatedData[item.name] || [],
        })) || [];

    // Reusable tab prefetch handler - DRY principle
    const handleTabPrefetch = useCallback(
        async (tabHref: string, tempItem: any) => {
            // Prefetch Next.js route
            prefetchRoute(tabHref);

            // Get data for this specific tab
            const tabData = regularTabData[tempItem.name];
            const isArrayList = tempItem.showAsArrayList === true;

            if (isArrayList) {
                // Array list tab - prefetch the list with filters
                const filters = {
                    [tempItem.relatedValue]:
                        existingValues[tempItem?.passedValue] || itemId,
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

                    // Prefetch related items (e.g., wedding → memberships, fileSystem)
                    prefetchRelatedItems(
                        getAllItems,
                        tempItem.name,
                        singleItemId,
                        config
                    );
                } else {
                    // Case 2: Data not loaded yet - fetch main item first, then related items
                    const filters = {
                        [tempItem.relatedValue]:
                            existingValues[tempItem?.passedValue] || itemId,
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
                            config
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
        ]
    );

    const getAdditionalFormValues = () => {
        // Return only the main category form values
        // Related items with showAtMain: true will have their own separate GeneralTab sections
        return config[category]?.forms?.update?.["values"] || [];
    };

    // Calculate which tab should be active based on activeTab prop
    const calculateActiveTabIndex = () => {
        if (!activeTab || activeTab === "general") return 0;

        // Check if it's a regular tab
        const regularTabIndex = relatedItemsAry?.regular?.findIndex(
            (item: any) => item.name === activeTab
        );

        if (regularTabIndex !== undefined && regularTabIndex >= 0) {
            // Regular tabs come after general (0) + arrayListItems
            return 1 + (arrayListItems?.length || 0) + regularTabIndex;
        }

        return 0; // Default to general if not found
    };

    const activeTabIndex = calculateActiveTabIndex();

    // Programmatically set active tab when activeTab prop changes
    useEffect(() => {
        if (tabsRef.current) {
            isProgrammaticChange.current = true;
            tabsRef.current.setActiveTab(activeTabIndex);
            // Reset flag after current execution to allow next user click
            setTimeout(() => {
                isProgrammaticChange.current = false;
            }, 0);
        }
    }, [activeTabIndex]);

    return (
        <Tabs
            theme={theme}
            aria-label="Tabs with underline"
            variant={
                arrayListItems.length == 0 &&
                relatedItemsAry?.regular?.length == 0
                    ? "hiddenHeader"
                    : variant
            }
            className={`!w-full ${className}`}
            ref={tabsRef}
            {...props}
        >
            <TabItem
                title={
                    useUrlNavigation ? (
                        <Link
                            href={`/dashboard/${tenantSlug}/${category}/${itemId}`}
                            scroll={false}
                            onMouseEnter={
                                !isTouch
                                    ? () => {
                                          const href = `/dashboard/${tenantSlug}/${category}/${itemId}`;
                                          prefetchRoute(href);
                                          handleItemPrefetch(category, itemId);
                                      }
                                    : undefined
                            }
                            onTouchStart={
                                isTouch
                                    ? () => {
                                          const href = `/dashboard/${tenantSlug}/${category}/${itemId}`;
                                          prefetchRoute(href);
                                          handleItemPrefetch(category, itemId);
                                      }
                                    : undefined
                            }
                            className="cursor-pointer w-full h-full p-4"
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
                    relatedItemsDataMainTop.map((item, index) => {
                        if (
                            (item.hideWhenNestedRelated && !parentHasOwnTab) ||
                            !config[item?.name]?.perm ||
                            (!config[item?.name]?.perm[category]?.read &&
                                !config[item?.name]?.perm[item?.name]?.read)
                        )
                            return;
                        return (
                            <div key={`showAtMainTop_${item.name}_${index}`}>
                                <RelatedItemWithList
                                    sectionTitle={
                                        item.sectionTitle || item.name
                                    }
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
                    relatedItemsDataMain.map((item, index) => {
                        if (
                            !config[item?.name]?.perm ||
                            (!config[item?.name]?.perm[category]?.read &&
                                !config[item?.name]?.perm[item?.name]?.read)
                        )
                            return;
                        return (
                            <div key={`showAtMain_${item.name}_${index}`}>
                                <RelatedItemWithList
                                    sectionTitle={
                                        item.sectionTitle || item.name
                                    }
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

            {relatedItemsAry?.regular?.length > 0 &&
                relatedItemsAry.regular.map((tempItem, index) => {
                    if (config[tempItem?.name]?.data?.hasNoPermissions) return;

                    // Get pre-loaded data for this tab from regularTabData
                    const item = {
                        ...tempItem,
                        values: regularTabData[tempItem.name] || [],
                    };

                    const tabHref = `/dashboard/${tenantSlug}/${category}/${itemId}/${tempItem.name}`;

                    return (
                        <TabItem
                            className="!w-full"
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
                                                          tempItem
                                                      )
                                                : undefined
                                        }
                                        onTouchStart={
                                            isTouch
                                                ? () =>
                                                      handleTabPrefetch(
                                                          tabHref,
                                                          tempItem
                                                      )
                                                : undefined
                                        }
                                        className="cursor-pointer w-full h-full p-4"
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
                                    sectionTitle={
                                        item.sectionTitle || item.name
                                    }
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
                                            ? `/dashboard/${
                                                  activeTenant?.slug &&
                                                  "/" + activeTenant?.slug
                                              }/${item?.name}/`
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
