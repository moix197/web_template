"use client";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import {
    useContext,
    useMemo,
    useState,
    useCallback,
    useEffect,
    useRef,
} from "react";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { useDashboardData } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import { ListSkeleton, TitleXl, DataFilter } from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import { TableHover } from "@moix197/base-ui";
import { useTenantData } from "@moix197/workspaces";
import { setLocalStorage, getLocalStorage } from "@moix197/helpers";

const CategoryPage = () => {
    const { category } = useParams() as {
        category: string;
    };
    const searchParams = useSearchParams();
    const router = useRouter();

    const { config, isLoading, activeUserTenant, ...ctx } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();

    // Extract userTenantId early so it's available for localStorage keys
    const userTenantId = activeUserTenant?._id;

    const categoryConfig = useMemo(
        () => config?.[category],
        [config, category]
    );

    // LocalStorage keys for persistence (tenant-specific and category-specific)
    const viewStorageKey = `tenant_${activeTenant?._id}_category_view_${category}`;
    const filtersStorageKey = `tenant_${activeTenant?._id}_category_filters_${category}`;
    const sortingStorageKey = `tenant_${activeTenant?._id}_category_sorting_${category}`;
    const defaultPresetKey = `tenant_${activeTenant?._id}_user_${userTenantId}_category_${category}_defaultPreset`;

    // Initialize view from URL (priority) or localStorage (fallback)
    const getInitialView = useCallback(() => {
        const urlView = searchParams.get("view");
        if (urlView) return urlView;

        // Fallback to localStorage
        return getLocalStorage<string>(viewStorageKey, "all");
    }, [searchParams, viewStorageKey]);

    // Initialize filters from URL (priority) or localStorage (fallback)
    const getInitialFilters = useCallback(() => {
        // Priority 1: Read from URL params
        const urlFilters: Record<string, any> = {};
        searchParams.forEach((value, key) => {
            if (key !== "view") {
                // Exclude view param
                urlFilters[key] = value;
            }
        });

        // If URL has filter params, use them
        if (Object.keys(urlFilters).length > 0) {
            return urlFilters;
        }

        // Priority 2: Fallback to localStorage
        return getLocalStorage<Record<string, any>>(filtersStorageKey, {});
    }, [searchParams, filtersStorageKey]);

    // State management
    const [currentView, setCurrentView] = useState(getInitialView());
    const [filters, setFilters] = useState<Record<string, any>>(
        getInitialFilters()
    );
    const [sortField, setSortField] = useState<string>("");
    const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
    const [data, setData] = useState<any[] | null>(null);
    const [assignedData, setAssignedData] = useState<any[] | null>(null);

    // Ref to prevent URL sync from restoring filters when actively clearing
    const isClearingFiltersRef = useRef(false);

    // Sync view with URL changes
    useEffect(() => {
        const urlView = searchParams.get("view");
        if (urlView && urlView !== currentView) {
            setCurrentView(urlView);
            setLocalStorage(viewStorageKey, urlView);
        }
    }, [searchParams, currentView, viewStorageKey]);

    // Load default preset on mount if no URL filters are present
    useEffect(() => {
        // Only run once on mount
        const hasUrlFilters = Array.from(searchParams.keys()).some(
            key => key !== "view" && key !== "_sort" && key !== "_order"
        );

        // If URL already has filters, don't override with default preset
        if (hasUrlFilters) return;

        // Check for default preset
        const defaultPresetId = getLocalStorage<string>(defaultPresetKey, null);
        if (!defaultPresetId) return;

        // Load presets from dashboard data context
        // We need to wait for presets to be loaded via useDashboardData in PresetManager
        // For now, we'll load from a cached preset in localStorage if available
        const cachedPresetKey = `tenant_${activeTenant?._id}_user_${userTenantId}_category_${category}_preset_${defaultPresetId}`;
        const cachedPreset = getLocalStorage<any>(cachedPresetKey, null);

        if (cachedPreset) {
            // Apply cached default preset
            setFilters(cachedPreset.filters || {});
            setSortField(cachedPreset.sortField || "");
            setSortOrder(cachedPreset.sortOrder || "asc");

            // Update URL to reflect default preset
            const params = new URLSearchParams();

            // Add filters
            Object.keys(cachedPreset.filters || {}).forEach((key) => {
                const value = cachedPreset.filters[key];
                if (value && value.toString().trim() !== "") {
                    params.set(key, value);
                }
            });

            // Add sorting if present
            if (cachedPreset.sortField) {
                params.set("_sort", cachedPreset.sortField);
                params.set("_order", cachedPreset.sortOrder || "asc");
            }

            const queryString = params.toString();
            if (queryString) {
                router.replace(`?${queryString}`, { scroll: false });
            }
        }
    }, []); // Empty deps - only run once on mount

    // Sync filters and sorting from URL changes (handles browser back/forward, shared links)
    // NOTE: Only depends on searchParams, NOT filters, to avoid circular updates
    useEffect(() => {
        // Skip sync if we're actively clearing filters
        if (isClearingFiltersRef.current) {
            isClearingFiltersRef.current = false;
            return;
        }

        const urlFilters: Record<string, any> = {};
        let urlSortField = "";
        let urlSortOrder: "asc" | "desc" = "asc";

        searchParams.forEach((value, key) => {
            if (key === "_sort") {
                urlSortField = value;
            } else if (key === "_order") {
                urlSortOrder = value === "desc" ? "desc" : "asc";
            } else if (key !== "view") {
                urlFilters[key] = value;
            }
        });

        // Compare URL filters with current state
        const urlFilterString = JSON.stringify(urlFilters);
        const currentFilterString = JSON.stringify(filters);

        // Only update if URL actually differs from current state
        if (urlFilterString !== currentFilterString) {
            setFilters(urlFilters);
            setLocalStorage(filtersStorageKey, urlFilters);
        }

        // Update sorting if different
        if (urlSortField !== sortField || urlSortOrder !== sortOrder) {
            setSortField(urlSortField);
            setSortOrder(urlSortOrder);
        }
    }, [searchParams, filtersStorageKey, filters, sortField, sortOrder]);

    // Generate filter fields from table configuration (before any conditional returns)
    const filterFields = useMemo(() => {
        if (!categoryConfig?.itemsTable?.values) return [];

        return categoryConfig.itemsTable.values
            .filter(
                (field: any) =>
                    field.type !== "isActive" && field.type !== "quickMenu"
            )
            .map((field: any) => ({
                name: field.value,
                label: field.key || field.label || field.value,
                type: "text",
                validation: "text",
                placeholder: `Filter by ${field.key || field.value}...`,
            }));
    }, [categoryConfig]);

    // Generate sortable fields list (all non-quickMenu fields)
    const sortableFields = useMemo(() => {
        if (!categoryConfig?.itemsTable?.values) return [];

        return categoryConfig.itemsTable.values
            .filter((field: any) => field.type !== "quickMenu")
            .map((field: any) => field.value);
    }, [categoryConfig]);

    // Merge sorting into filters for API calls
    const filtersWithSorting = useMemo(() => {
        const merged = { ...filters };
        if (sortField) {
            merged._sort = sortField;
            merged._order = sortOrder;
        }
        return merged;
    }, [filters, sortField, sortOrder]);

    // Extract categories needed for disable conditions (similar to MainWithTabs pattern)
    const categoriesToLoad = useMemo(() => {
        if (!categoryConfig?.itemsTable?.customActions) return [];

        const categories = new Set<string>();
        categoryConfig.itemsTable.customActions.forEach((action: any) => {
            if (action.disableCondition?.category) {
                categories.add(action.disableCondition.category);
            }
        });

        return Array.from(categories);
    }, [categoryConfig]);

    // Pre-allocate 3 stable slots for disable condition categories
    // This allows us to use hooks without violating Rules of Hooks
    // (dynamic .map() breaks React, but fixed slots work)
    const cat0 = categoriesToLoad[0] || null;
    const cat1 = categoriesToLoad[1] || null;
    const cat2 = categoriesToLoad[2] || null;

    const [data0, setData0] = useState<any[] | null>(null);
    const [data1, setData1] = useState<any[] | null>(null);
    const [data2, setData2] = useState<any[] | null>(null);

    // Always call 3 hooks (stable - no Rules of Hooks violation)
    // useDashboardData handles empty string gracefully, provides real-time updates
    useDashboardData(cat0 || "", setData0, false, null, {});
    useDashboardData(cat1 || "", setData1, false, null, {});
    useDashboardData(cat2 || "", setData2, false, null, {});

    // Combine into object format for shouldDisableAction helper
    const relatedDataByCategory = useMemo(() => {
        const result: Record<string, any[]> = {};
        if (cat0) result[cat0] = data0 || [];
        if (cat1) result[cat1] = data1 || [];
        if (cat2) result[cat2] = data2 || [];
        return result;
    }, [cat0, cat1, cat2, data0, data1, data2]);

    // Simple data setter - accepts all updates (filtered or realtime)
    const handleSetData = useCallback((newData: any) => {
        setData(newData);
    }, []);

    // All useCallback hooks must be before conditional returns
    const handleFiltersChange = useCallback(
        (newFilters: Record<string, any>) => {
            setFilters(newFilters);
            // Persist filters to localStorage
            setLocalStorage(filtersStorageKey, newFilters);

            // Also save current sorting to localStorage
            if (sortField) {
                setLocalStorage(sortingStorageKey, { field: sortField, order: sortOrder });
            }

            // Update URL with new filters
            const params = new URLSearchParams(searchParams.toString());

            // Preserve current sorting
            const currentSort = params.get("_sort");
            const currentOrder = params.get("_order");

            // Remove all existing filter params (keep view)
            Array.from(params.keys()).forEach((key) => {
                if (key !== "view") params.delete(key);
            });

            // Re-add sorting if it existed
            if (currentSort) {
                params.set("_sort", currentSort);
                params.set("_order", currentOrder || "asc");
            }

            // Add new filter params (only non-empty values)
            Object.keys(newFilters).forEach((key) => {
                const value = newFilters[key];
                if (value && value.toString().trim() !== "") {
                    params.set(key, value);
                }
            });

            router.push(`?${params.toString()}`, { scroll: false });
        },
        [filtersStorageKey, sortingStorageKey, searchParams, router, sortField, sortOrder]
    );

    const handleClearFilters = useCallback(() => {
        // Set flag to prevent URL sync effect from restoring filters
        isClearingFiltersRef.current = true;

        setFilters({});
        setSortField("");
        setSortOrder("asc");
        // Clear from localStorage
        setLocalStorage(filtersStorageKey, {});
        setLocalStorage(sortingStorageKey, { field: "", order: "asc" });

        // Remove all filter params from URL (keep view)
        const params = new URLSearchParams(searchParams.toString());
        Array.from(params.keys()).forEach((key) => {
            if (key !== "view") params.delete(key);
        });
        router.push(`?${params.toString()}`, { scroll: false });
    }, [filtersStorageKey, sortingStorageKey, searchParams, router]);

    // Handle sort changes
    const handleSortChange = useCallback(
        (field: string, order: "asc" | "desc") => {
            setSortField(field);
            setSortOrder(order);

            // Save sorting to localStorage
            setLocalStorage(sortingStorageKey, { field, order });

            // Update URL with sorting
            const params = new URLSearchParams(searchParams.toString());
            params.set("_sort", field);
            params.set("_order", order);
            router.push(`?${params.toString()}`, { scroll: false });
        },
        [searchParams, router, sortingStorageKey]
    );

    // Handle preset loading
    const handleLoadPreset = useCallback(
        (preset: any) => {
            setFilters(preset.filters || {});
            setSortField(preset.sortField || "");
            setSortOrder(preset.sortOrder || "asc");

            // Update localStorage for filters
            setLocalStorage(filtersStorageKey, preset.filters || {});

            // Update localStorage for sorting
            setLocalStorage(sortingStorageKey, {
                field: preset.sortField || "",
                order: preset.sortOrder || "asc"
            });

            // If this is the default preset, store its ID
            if (preset.isDefault) {
                setLocalStorage(defaultPresetKey, preset._id);
            }

            // Update URL
            const params = new URLSearchParams(searchParams.toString());

            // Clear existing filters (keep view)
            Array.from(params.keys()).forEach((key) => {
                if (key !== "view") params.delete(key);
            });

            // Add preset filters
            Object.keys(preset.filters || {}).forEach((key) => {
                const value = preset.filters[key];
                if (value && value.toString().trim() !== "") {
                    params.set(key, value);
                }
            });

            // Add sorting if present
            if (preset.sortField) {
                params.set("_sort", preset.sortField);
                params.set("_order", preset.sortOrder || "asc");
            }

            router.push(`?${params.toString()}`, { scroll: false });
        },
        [filtersStorageKey, sortingStorageKey, defaultPresetKey, searchParams, router]
    );

    // Handle view changes with localStorage persistence
    const handleViewChange = useCallback(
        (view: string) => {
            setCurrentView(view);
            setLocalStorage(viewStorageKey, view);
            router.push(`?view=${view}`);
        },
        [router, viewStorageKey]
    );

    // Fetch assigned items when in "assigned" view or filters change
    useEffect(() => {
        if (
            !categoryConfig ||
            currentView !== "assigned" ||
            !categoryConfig?.views?.enabled
        )
            return;

        const fetchAssigned = async () => {
            const filtersWithSort = { ...filters };
            if (sortField) {
                filtersWithSort._sort = sortField;
                filtersWithSort._order = sortOrder;
            }
            const result = await ctx.getAssignedItems(
                category,
                filtersWithSort
            );
            setAssignedData(result || []);
        };

        fetchAssigned();
    }, [
        currentView,
        category,
        categoryConfig,
        ctx.getAssignedItems,
        ctx.cacheVersion,
        filters,
        sortField,
        sortOrder,
    ]);

    // Use filters in dashboard data hook (only for "all" view)
    useDashboardData(
        categoryConfig && currentView === "all" ? category : "",
        handleSetData,
        false,
        null,
        filtersWithSorting // Pass filters merged with sorting params
    );

    // Determine which data to display
    const displayData = currentView === "assigned" ? assignedData : data;

    if (!config || !categoryConfig) return <div>There&apos;s nothing here</div>;

    const Icon = config[category]?.data?.icon;

    return (
        <>
            <div>
                <div className="flex justify-between items-center mb-8">
                    <div className="flex items-center uppercase gap-2">
                        <div className="animate-pop">
                            {Icon && <Icon size={25} />}
                        </div>
                        <TitleXl>{config[category]?.data?.pluralName}</TitleXl>
                    </div>
                    {category != "usersData" &&
                        config[category]?.forms?.new?.length > 0 &&
                        config[category]?.perm?.create && (
                            <div className="text-center flex justify-end">
                                <SolidButton
                                    className="!w-full md:!w-auto self-end"
                                    href={`/dashboard/${
                                        activeTenant?.slug &&
                                        activeTenant?.slug + "/"
                                    }${category}/new`}
                                >
                                    <span className="flex justify-center items-center">
                                        <span className="mr-2">
                                            Create new{" "}
                                            {
                                                config[category]?.data
                                                    ?.singularName
                                            }
                                        </span>{" "}
                                        <FaPlus className="w-4 h-4"></FaPlus>
                                    </span>
                                </SolidButton>
                            </div>
                        )}
                </div>

                {/* View Toggle and Filter Section */}
                {/* View Toggle Buttons */}

                {/* Filter Component - Available for both views */}
                <div>
                    {filterFields.length > 0 && (
                        <DataFilter
                            fields={filterFields}
                            onFiltersChange={handleFiltersChange}
                            onClearFilters={handleClearFilters}
                            className="mb-4"
                            initialFilters={filters}
                            presetManager={
                                userTenantId
                                    ? {
                                          category,
                                          currentFilters: filters,
                                          currentSort: {
                                              field: sortField,
                                              order: sortOrder,
                                          },
                                          onLoadPreset: handleLoadPreset,
                                          userTenantId,
                                          activeTenant,
                                      }
                                    : undefined
                            }
                        >
                            <div className="flex gap-2 items-center flex-wrap">
                                {/* View Toggle */}
                                {categoryConfig?.views?.enabled && (
                                    <>
                                        <SolidButton
                                            size={"xs"}
                                            color={`${
                                                currentView !== "assigned"
                                                    ? "third"
                                                    : "gray"
                                            }`}
                                            onClick={() =>
                                                handleViewChange("all")
                                            }
                                        >
                                            All{" "}
                                            {config[category]?.data?.pluralName}
                                        </SolidButton>
                                        <SolidButton
                                            size={"xs"}
                                            color={`${
                                                currentView == "assigned"
                                                    ? "third"
                                                    : "gray"
                                            }`}
                                            onClick={() =>
                                                handleViewChange("assigned")
                                            }
                                        >
                                            My{" "}
                                            {config[category]?.data?.pluralName}
                                        </SolidButton>
                                    </>
                                )}
                            </div>
                        </DataFilter>
                    )}
                </div>

                {!isLoading ? (
                    <TableHover
                        data={displayData}
                        valuesToUse={config[category]?.itemsTable?.values}
                        category={category}
                        config={config}
                        customActions={
                            config[category]?.itemsTable?.customActions
                        }
                        itemUrl={`/dashboard${
                            activeTenant?.slug && "/" + activeTenant?.slug
                        }/${category}/`}
                        activeTenantId={activeTenant?._id}
                        relatedDataByCategory={relatedDataByCategory}
                        sortableFields={sortableFields}
                        currentSortField={sortField}
                        currentSortOrder={sortOrder}
                        onSortChange={handleSortChange}
                    ></TableHover>
                ) : (
                    <ListSkeleton></ListSkeleton>
                )}
            </div>
        </>
    );
};

export default CategoryPage;
