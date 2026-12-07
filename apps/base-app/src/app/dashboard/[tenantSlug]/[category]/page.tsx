"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useContext, useMemo, useState, useCallback, useEffect } from "react";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { FaCalendarDay } from "@react-icons/all-files/fa/FaCalendarDay";
import { FaUsers } from "@react-icons/all-files/fa/FaUsers";
import { FaUser } from "@react-icons/all-files/fa/FaUser";
import { useDashboardData } from "@moix197/dashboard";
import { useTenantTimezone } from "@moix197/dashboard";
import { useUrlState } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import type {
    BulkFetchRequest,
    DashboardItem,
    ResolvedClientCategoryConfig,
} from "@moix197/dashboard";
import InputSelectSearchable from "@moix197/forms/src/components/InputSelectSearchable";
import { CategoryPageHeader, DataFilter, columnDef } from "@moix197/base-ui";
import type { FilterPreset } from "@moix197/base-ui/src/components/filters/PresetManager";
import { SolidButton } from "@moix197/base-ui";
import { TableHover } from "@moix197/base-ui";
import {
    DropdownMenu,
    DropdownMenuTrigger,
    DropdownMenuContent,
    DropdownMenuItem,
} from "@moix197/base-ui";
import { useTenantData } from "@moix197/workspaces";
import {
    setLocalStorage,
    getLocalStorage,
    previousOffset,
    shouldShowPagerControls,
} from "@moix197/helpers";
import { useNotificationActions } from "@moix197/notifications";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";

type DateFilter = "all" | "upcoming" | "past";

/** A preset cached in localStorage by the preset manager (read back as stored). */
type StoredPreset = Partial<Pick<FilterPreset, "filters" | "sortField" | "sortOrder">>;

type CreateAction = NonNullable<ResolvedClientCategoryConfig["createAction"]>;

/** The create-action endpoint's JSON (an `apiHandler` envelope). */
interface CreateActionResponse {
    err?: boolean;
    message?: string;
    data?: Readonly<Record<string, unknown>>;
}

/**
 * `categoryConfig.perm[category].create`. The server adds `perm` to every
 * config it lets the role see; like the direct read, a config without it throws.
 */
function readCreatePermission(
    categoryConfig: ResolvedClientCategoryConfig,
    category: string,
): boolean | undefined {
    const perm = categoryConfig.perm;
    if (perm === undefined) {
        throw new TypeError(`Cannot read properties of undefined (reading '${category}')`);
    }
    return perm[category]?.create;
}

function CreateActionButton({
    createAction,
    activeTenantId,
    singularName,
}: {
    createAction: CreateAction;
    activeTenantId?: string;
    singularName?: string;
}) {
    const [isLoading, setIsLoading] = useState(false);
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();

    const handleClick = async () => {
        setIsLoading(true);
        try {
            const params = new URLSearchParams();
            if (activeTenantId) params.set("tenantId", activeTenantId);
            const response = await fetch(
                `${createAction.endpoint}?${params.toString()}`,
            );
            const result: CreateActionResponse = await response.json();
            // An unset field reads the "undefined" key, as the bracket read did.
            const responseField = String(createAction.responseField);
            if (result.err) {
                showNotification(result);
            } else if (
                createAction.responseAction === "openInNewTab" &&
                result.data?.[responseField]
            ) {
                window.open(
                    String(result.data[responseField]),
                    "_blank",
                );
            }
        } catch {
            showNotification({
                err: true,
                message: "Error performing action",
            });
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <SolidButton
            className="w-full md:w-auto"
            onClick={handleClick}
            isLoading={isLoading}
        >
            <span className="flex justify-center items-center">
                <span className="mr-2">
                    {createAction.label || `${uiStrings.createNew[locale] ?? uiStrings.createNew.en} ${singularName}`}
                </span>
                <FaPlus className="w-4 h-4" />
            </span>
        </SolidButton>
    );
}

const CategoryPage = () => {
    const { category } = useParams() as {
        category: string;
    };
    const { config, isLoading, activeUserTenant, bulkFetch, ...ctx } =
        useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const { locale } = useLocale();
    const tenantTz = useTenantTimezone();

    const dateFilterLabel: Record<DateFilter, string> = {
        all: uiStrings.common.allItems[locale],
        upcoming: uiStrings.common.upcoming[locale],
        past: uiStrings.common.past[locale],
    };

    // Extract userTenantId early so it's available for localStorage keys
    const userTenantId = activeUserTenant?._id;

    const categoryConfig = useMemo(
        () => config?.[category],
        [config, category],
    );

    // LocalStorage keys for persistence (tenant-specific and category-specific)
    const viewStorageKey = `tenant_${activeTenant?._id}_category_view_${category}`;
    const dateFilterStorageKey = `tenant_${activeTenant?._id}_category_dateFilter_${category}`;
    const filtersStorageKey = `tenant_${activeTenant?._id}_category_filters_${category}`;
    const sortFieldStorageKey = `tenant_${activeTenant?._id}_category_sortField_${category}`;
    const sortOrderStorageKey = `tenant_${activeTenant?._id}_category_sortOrder_${category}`;
    const defaultPresetKey = `tenant_${activeTenant?._id}_user_${userTenantId}_category_${category}_defaultPreset`;

    // ---------------------------------------------------------------------------
    // URL state — single source of truth for all six managed params
    // ---------------------------------------------------------------------------
    const url = useUrlState({
        filters: {
            kind: "record",
            reserved: ["view", "dateFilter", "_sort", "_order", "_limit", "_offset"],
            resetOnChange: ["_offset"],
            localStorage: { key: filtersStorageKey },
        },
        _sort: {
            kind: "string",
            default: "",
            resetOnChange: ["_offset"],
            localStorage: { key: sortFieldStorageKey },
        },
        _order: {
            kind: "enum",
            values: ["asc", "desc"],
            default: "asc",
            resetOnChange: ["_offset"],
            localStorage: { key: sortOrderStorageKey },
        },
        dateFilter: {
            kind: "enum",
            values: ["all", "upcoming", "past"],
            default: "all",
            localStorage: { key: dateFilterStorageKey },
        },
        view: {
            kind: "string",
            default: "all",
            localStorage: { key: viewStorageKey },
        },
        _offset: {
            kind: "int",
            default: 0,
            min: 0,
            urlKey: "_offset",
        },
    });

    // Convenience aliases for readability
    const filters = url.values.filters;
    const sortField = url.values._sort;
    const sortOrder = url.values._order as "asc" | "desc";
    const dateFilter = url.values.dateFilter as DateFilter;
    const currentView = url.values.view;
    const currentOffset = url.values._offset;
    const { set: setUrlParam, applyBulk: applyUrlBulk } = url;

    // State for server-fetched data (not URL-derived)
    const [data, setData] = useState<DashboardItem[] | null>(null);
    const [assignedData, setAssignedData] = useState<DashboardItem[] | null>(null);
    const [teamMembers, setTeamMembers] = useState<DashboardItem[]>([]);

    // Load default preset on mount if no URL-managed params are present.
    // Uses `hasAnyManagedParam` from `useUrlState` so that ANY managed param
    // (including `_offset`, `view`, `sort`, `order`, `dateFilter`) causes the
    // preset to be skipped — preventing the original deep-link regression.
    useEffect(() => {
        if (url.hasAnyManagedParam) return;

        // Check for default preset
        const defaultPresetId = getLocalStorage<string>(defaultPresetKey, null);
        if (!defaultPresetId) return;

        const cachedPresetKey = `tenant_${activeTenant?._id}_user_${userTenantId}_category_${category}_preset_${defaultPresetId}`;
        const cachedPreset = getLocalStorage<StoredPreset>(cachedPresetKey, null);

        if (cachedPreset) {
            url.applyBulk({
                filters: cachedPreset.filters || {},
                _sort: cachedPreset.sortField || "",
                _order: cachedPreset.sortOrder || "asc",
            });
        }
    // Runs once on mount only: the preset is applied only when the page opens without managed URL params.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Generate filter fields from table configuration (before any conditional returns)
    const filterFields = useMemo<
        Array<{
            name: string;
            label: string | undefined;
            type: string;
            validation: string;
            placeholder: string;
        }>
    >(() => {
        if (!categoryConfig?.itemsTable?.values) return [];

        return categoryConfig.itemsTable.values
            .map(columnDef)
            .filter(
                (field) =>
                    field?.type !== "isActive" && field?.type !== "quickMenu",
            )
            .map((field) => ({
                // A bare-path column has no `value`; the filter keys "undefined" either way.
                name: String(field?.value),
                label: field?.label || field?.key || field?.value,
                type: field?.type || "text",
                validation: "text",
                placeholder: `${uiStrings.filterBy[locale] ?? uiStrings.filterBy.en} ${field?.key || field?.value}...`,
            }));
    }, [categoryConfig, locale]);

    // Generate sortable fields list (all non-quickMenu fields)
    const sortableFields = useMemo(() => {
        if (!categoryConfig?.itemsTable?.values) return [];

        return categoryConfig.itemsTable.values
            .map(columnDef)
            .filter((field) => field?.type !== "quickMenu")
            .map((field) => field?.value);
    }, [categoryConfig]);

    // Build field types map for non-text fields (used by backend for type-aware filtering)
    const fieldTypesMap = useMemo(() => {
        const types: Record<string, string> = {};
        filterFields.forEach((field: { name: string; type: string }) => {
            if (field.type && field.type !== "text") {
                types[field.name] = field.type;
            }
        });
        return Object.keys(types).length > 0 ? types : null;
    }, [filterFields]);

    // URL-driven pagination — opt-in via `itemsTable.pageSize`. `pageSize`
    // is undefined for non-paginated categories (existing behavior, full
    // collection load). `currentOffset` re-derives from the URL on every
    // render via `useUrlState`; refresh and browser back/forward "just work".
    const pageSize = categoryConfig?.itemsTable?.pageSize;

    // Merge sorting and field type metadata into filters for API calls
    const filtersWithSorting = useMemo(() => {
        const merged: Record<string, unknown> = { ...filters };
        if (sortField) {
            merged._sort = sortField;
            merged._order = sortOrder;
        }
        if (fieldTypesMap) {
            merged._fieldTypes = fieldTypesMap;
        }
        // _dateFilter is the server-side reserved token consumed by
        // parseFiltersAndSort. Only inject for non-"all" so an idle toggle
        // produces no key (preserves bulk-fetch eligibility / cache key).
        if (dateFilter !== "all") {
            merged._dateFilter = dateFilter;
        }
        // _limit/_offset are reserved tokens consumed by parseFiltersAndSort.
        // Only inject when the category opts in via `itemsTable.pageSize`,
        // so non-paginated categories keep their existing bulk-fetch
        // eligibility and cache key shape.
        if (pageSize) {
            merged._limit = String(pageSize);
            merged._offset = String(currentOffset);
        }
        return merged;
    }, [
        filters,
        sortField,
        sortOrder,
        fieldTypesMap,
        dateFilter,
        pageSize,
        currentOffset,
    ]);

    // Extract categories needed for disable conditions (similar to MainWithTabs pattern)
    // Supports both single object and array of disableCondition
    const categoriesToLoad = useMemo(() => {
        if (!categoryConfig?.itemsTable?.customActions) return [];

        const categories = new Set<string>();
        categoryConfig.itemsTable.customActions.forEach((action) => {
            if (action.disableCondition) {
                // Support both single object and array of conditions
                const conditions = Array.isArray(action.disableCondition)
                    ? action.disableCondition
                    : [action.disableCondition];
                conditions.forEach((condition) => {
                    if (condition?.category) {
                        categories.add(condition.category);
                    }
                });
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

    const [data0, setData0] = useState<DashboardItem[] | null>(null);
    const [data1, setData1] = useState<DashboardItem[] | null>(null);
    const [data2, setData2] = useState<DashboardItem[] | null>(null);

    const allowMemberFilter =
        categoryConfig?.filters?.allowFilterByMember === true;

    // Pre-warm the always-unfiltered sibling fetches (disable-condition
    // categories + team-members userTenants) in a single POST. The
    // useDashboardData calls below read the same cache slots on mount; this
    // effect MUST be declared before them so its inflight registrations land
    // first and the sibling getAllItems calls dedup against the bulk's entries
    // instead of firing their own GETs. Main category is included only when
    // the current render produces an unfiltered key that matches the bulk
    // request — otherwise the cache key differs and the pre-warm would be a
    // miss. bulkFetch is a no-op for already-cached or in-flight keys, so
    // re-running this effect on filter/view changes is safe. Pre-warm is lost
    // on tenant switch (stale reqId guard drops the result); child hooks
    // repopulate individually on the new tenant.
    const mainCategoryBulkEligible =
        !!categoryConfig &&
        currentView === "all" &&
        !filters.memberId &&
        Object.keys(filtersWithSorting).length === 0;
    useEffect(() => {
        const requests: BulkFetchRequest[] = [];
        if (cat0) requests.push({ category: cat0 });
        if (cat1) requests.push({ category: cat1 });
        if (cat2) requests.push({ category: cat2 });
        if (allowMemberFilter && activeTenant?._id) {
            requests.push({ category: "userTenants" });
        }
        if (mainCategoryBulkEligible) {
            requests.push({ category });
        }
        if (requests.length === 0) return;
        bulkFetch(requests);
    }, [
        bulkFetch,
        cat0,
        cat1,
        cat2,
        allowMemberFilter,
        activeTenant?._id,
        category,
        mainCategoryBulkEligible,
    ]);

    // Always call 3 hooks (stable - no Rules of Hooks violation)
    // useDashboardData handles empty string gracefully, provides real-time updates
    useDashboardData(cat0 || "", setData0, false, null, {});
    useDashboardData(cat1 || "", setData1, false, null, {});
    useDashboardData(cat2 || "", setData2, false, null, {});

    // Fetch team members if member filter is enabled
    useDashboardData(
        allowMemberFilter && activeTenant?._id ? "userTenants" : "",
        setTeamMembers,
        false,
        null,
        {},
    );

    // Combine into object format for shouldDisableAction helper
    const relatedDataByCategory = useMemo(() => {
        const result: Record<string, DashboardItem[]> = {};
        if (cat0) result[cat0] = data0 || [];
        if (cat1) result[cat1] = data1 || [];
        if (cat2) result[cat2] = data2 || [];
        return result;
    }, [cat0, cat1, cat2, data0, data1, data2]);

    // Simple data setter - accepts all updates (filtered or realtime)
    const handleSetData = useCallback((newData: DashboardItem[] | null) => {
        setData(newData);
    }, []);

    // Handle preset loading — delegates URL writes to url.applyBulk so
    // the single router.replace authority invariant is preserved.
    const handleLoadPreset = useCallback(
        (preset: FilterPreset) => {
            if (preset.isDefault) {
                setLocalStorage(defaultPresetKey, preset._id);
            }
            applyUrlBulk({
                filters: preset.filters || {},
                _sort: preset.sortField || "",
                _order: preset.sortOrder || "asc",
            });
        },
        [defaultPresetKey, applyUrlBulk],
    );

    // Handle view changes with localStorage persistence.
    // `url.set` handles the URL write and localStorage write-back (view has
    // a localStorage config in the spec).
    const handleViewChange = useCallback(
        (view: string) => {
            setUrlParam("view", view);
        },
        [setUrlParam],
    );

    // Handle date-filter quick-toggle. "all" removes the URL param entirely
    // to keep URLs clean and preserve bulk-fetch eligibility. The hook's
    // write layer removes keys whose value equals the empty/default string;
    // for enum params the "all" default is removed by passing "" which causes
    // the urlKey to be deleted (matching current behavior).
    // Note: setLocalStorage write-back is handled by useUrlState's setUrlParams
    // (dateFilter has a localStorage config), so no manual write is needed here.
    const handleDateFilterChange = useCallback(
        (next: DateFilter) => {
            if (next === "all") {
                setUrlParam("dateFilter", "");
            } else {
                setUrlParam("dateFilter", next);
            }
        },
        [setUrlParam],
    );

    // Fetch assigned items when in "assigned" view OR when filtering by member in "all" view
    useEffect(() => {
        if (!categoryConfig || !categoryConfig?.views?.enabled) return;

        // Use getAssignedItems if:
        // 1. In "assigned" view (current user's tasks), OR
        // 2. In "all" view with memberId filter (specific member's tasks)
        const useAssignedItems =
            currentView === "assigned" ||
            (currentView === "all" && filters.memberId);

        if (!useAssignedItems) return;

        const fetchAssigned = async () => {
            // Reuse filtersWithSorting (memoized at the top of the component) so
            // the assigned-items request carries the same _sort / _order /
            // _fieldTypes / _dateFilter bundle as the all-view request. This
            // makes the Upcoming/Past quick-filter take effect in the assigned
            // and member-filter branches too, not just the unfiltered all view.
            const data = (
                await ctx.getAssignedItems(category, filtersWithSorting)
            )?.data;

            if (currentView === "assigned") {
                setAssignedData(data || []);
            } else {
                // "all" view with member filter
                setData(data || []);
            }
        };

        fetchAssigned();
        // ctx is a fresh object each render (would refetch in a loop); ctx.getAssignedItems/cacheVersion are tracked, fieldTypesMap derives from categoryConfig
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        currentView,
        category,
        categoryConfig,
        ctx.getAssignedItems,
        ctx.cacheVersion,
        filtersWithSorting,
        filters.memberId,
    ]);

    // Use filters in dashboard data hook (only for "all" view WITHOUT member filter)
    // When memberId is present, we use getAssignedItems instead
    useDashboardData(
        categoryConfig && currentView === "all" && !filters.memberId
            ? category
            : "",
        handleSetData,
        false,
        null,
        filtersWithSorting, // Pass filters merged with sorting params
    );

    // Determine which data to display
    const displayData = currentView === "assigned" ? assignedData : data;

    // Hide-rule for the Prev/Next pager controls — see
    // `shouldShowPagerControls` in `@moix197/helpers/pagination` for the
    // full contract and unit tests.
    const showPagerControls = shouldShowPagerControls(
        pageSize,
        currentOffset,
        Array.isArray(displayData) ? displayData.length : null,
    );

    // Empty-response snap-back. When pagination is enabled and the user
    // lands on a page past the end of the collection (the exact-multiple
    // edge case, or a manually crafted URL with `_offset` beyond the
    // total), the request returns an empty array. Step back one page so
    // the user always sees data instead of a blank screen.
    useEffect(() => {
        if (!pageSize) return;
        if (
            Array.isArray(displayData) &&
            displayData.length === 0 &&
            currentOffset > 0
        ) {
            setUrlParam("_offset", previousOffset(currentOffset, pageSize));
        }
    }, [pageSize, displayData, currentOffset, setUrlParam]);

    if (!config || !categoryConfig) return <div>{uiStrings.common.nothingHere[locale]}</div>;

    const Icon = config[category]?.data?.icon;

    return (
        <>
            <div>
                <CategoryPageHeader
                    icon={Icon}
                    title={
                        config[category]?.data?.pluralName ||
                        config[category]?.data?.singularName
                    }
                    itemCount={displayData?.length}
                    action={
                        categoryConfig.createAction ? (
                            <CreateActionButton
                                createAction={categoryConfig.createAction}
                                activeTenantId={activeTenant?._id}
                                singularName={config[category]?.data?.singularName}
                            />
                        ) : category !== "usersData" &&
                        (categoryConfig.forms?.create?.values?.length ?? 0) > 0 &&
                        readCreatePermission(categoryConfig, category) &&
                        !config[category]?.preventNewItemFromCategoryPage ? (
                            config[category]?.allowCreateInBulk ? (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <SolidButton className="w-full md:w-auto">
                                            <span className="flex justify-center items-center">
                                                <span className="mr-2">
                                                    {interpolate(uiStrings.common.newPrefix[locale], { singularName: config[category]?.data?.singularName ?? "" })}
                                                </span>
                                                <FaPlus className="w-4 h-4" />
                                            </span>
                                        </SolidButton>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent
                                        align="end"
                                        className="bg-primary border-gray-hover"
                                    >
                                        <DropdownMenuItem asChild>
                                            <Link
                                                href={`/dashboard/${
                                                    activeTenant?.slug
                                                        ? activeTenant.slug + "/"
                                                        : ""
                                                }${category}/new`}
                                                className="cursor-pointer"
                                            >
                                                {uiStrings.singleItem[locale] ?? uiStrings.singleItem.en}
                                            </Link>
                                        </DropdownMenuItem>
                                        <DropdownMenuItem asChild>
                                            <Link
                                                href={`/dashboard/${
                                                    activeTenant?.slug
                                                        ? activeTenant.slug + "/"
                                                        : ""
                                                }${category}/bulk-create`}
                                                className="cursor-pointer"
                                            >
                                                {uiStrings.bulkCreate[locale] ?? uiStrings.bulkCreate.en}
                                            </Link>
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            ) : (
                                <SolidButton
                                    className="w-full md:w-auto"
                                    href={`/dashboard/${
                                        activeTenant?.slug
                                            ? activeTenant.slug + "/"
                                            : ""
                                    }${category}/new`}
                                >
                                    <span className="flex justify-center items-center">
                                        <span className="mr-2">
                                            {uiStrings.createNew[locale] ?? uiStrings.createNew.en}{" "}
                                            {config[category]?.data?.singularName}
                                        </span>
                                        <FaPlus className="w-4 h-4" />
                                    </span>
                                </SolidButton>
                            )
                        ) : undefined
                    }
                />

                {/* View Toggle and Filter Section */}
                {/* View Toggle Buttons */}

                {/* Filter Component - Available for both views */}
                <div>
                    {filterFields.length > 0 && (
                        <DataFilter
                            fields={filterFields}
                            filters={filters}
                            onApply={(f) => url.applyBulk({ filters: f })}
                            onClearFilters={() => url.clearFilters()}
                            isApplying={isLoading}
                            className="mb-4"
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
                            renderCustomFilters={(
                                handleFilterChange,
                                filters,
                            ) =>
                                allowMemberFilter && currentView === "all" ? (
                                    <div>
                                        <InputSelectSearchable
                                            value={typeof filters.memberId === "string" ? filters.memberId : ""}
                                            setValue={(value) =>
                                                handleFilterChange(
                                                    "memberId",
                                                    value,
                                                )
                                            }
                                            name="memberId"
                                            label={uiStrings.nav.memberFilter[locale]}
                                            placeholder={uiStrings.nav.allMembers[locale]}
                                            options={teamMembers}
                                            keyToUseAsValue="_id"
                                            keyToDisplay="display.name"
                                        />
                                    </div>
                                ) : null
                            }
                        >
                            <div className="flex gap-2 items-center flex-wrap">
                                {/* View toggle — single dropdown that switches
                                    between "all" and "assigned". Trigger icon
                                    + compact label change with the active view
                                    so the current state is visible at a glance.
                                    Menu items use the full pluralName for
                                    clarity when picking. */}
                                {categoryConfig?.views?.enabled && (
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <SolidButton size="xs">
                                                <span className="flex items-center">
                                                    {currentView ===
                                                    "assigned" ? (
                                                        <FaUser className="h-4 w-4 mr-2" />
                                                    ) : (
                                                        <FaUsers className="h-4 w-4 mr-2" />
                                                    )}
                                                    {currentView === "assigned"
                                                        ? uiStrings.common.mine[locale]
                                                        : uiStrings.common.allItems[locale]}
                                                </span>
                                            </SolidButton>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent
                                            align="start"
                                            className="bg-primary border-gray-hover"
                                        >
                                            <DropdownMenuItem
                                                onClick={() =>
                                                    handleViewChange("all")
                                                }
                                                className={`cursor-pointer ${
                                                    currentView === "all"
                                                        ? "bg-sidenav-active"
                                                        : ""
                                                }`}
                                            >
                                                <FaUsers className="h-4 w-4 mr-2" />
                                                All{" "}
                                                {
                                                    config[category]?.data
                                                        ?.pluralName
                                                }
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                onClick={() =>
                                                    handleViewChange(
                                                        "assigned",
                                                    )
                                                }
                                                className={`cursor-pointer ${
                                                    currentView === "assigned"
                                                        ? "bg-sidenav-active"
                                                        : ""
                                                }`}
                                            >
                                                <FaUser className="h-4 w-4 mr-2" />
                                                My{" "}
                                                {
                                                    config[category]?.data
                                                        ?.pluralName
                                                }
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                )}
                                {/* Upcoming/Past quick-filter — only rendered
                                    for categories that opted in via
                                    config.filters.upcoming.dateField. Built
                                    from raw DropdownMenu primitives + SolidButton
                                    so the trigger uses our standard button
                                    component (per CLAUDE.md SolidButton invariant)
                                    rather than DropdownButton's raw <button>. */}
                                {categoryConfig?.filters?.upcoming
                                    ?.dateField && (
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <SolidButton size="xs">
                                                <span className="flex items-center">
                                                    <FaCalendarDay className="h-4 w-4 mr-2" />
                                                    {dateFilterLabel[dateFilter]}
                                                </span>
                                            </SolidButton>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent
                                            align="end"
                                            className="bg-primary border-gray-hover"
                                        >
                                            {(
                                                Object.keys(
                                                    dateFilterLabel,
                                                ) as DateFilter[]
                                            ).map((value) => (
                                                <DropdownMenuItem
                                                    key={value}
                                                    onClick={() =>
                                                        handleDateFilterChange(
                                                            value,
                                                        )
                                                    }
                                                    className={`cursor-pointer ${
                                                        dateFilter === value
                                                            ? "bg-sidenav-active"
                                                            : ""
                                                    }`}
                                                >
                                                    {dateFilterLabel[value]}
                                                </DropdownMenuItem>
                                            ))}
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                )}
                            </div>
                        </DataFilter>
                    )}
                </div>

                <TableHover
                    data={displayData}
                    valuesToUse={config[category]?.itemsTable?.values}
                    category={category}
                    config={config}
                    customActions={config[category]?.itemsTable?.customActions}
                    itemUrl={`/dashboard${
                        activeTenant?.slug && "/" + activeTenant?.slug
                    }/${category}/`}
                    activeTenantId={activeTenant?._id}
                    relatedDataByCategory={relatedDataByCategory}
                    sortableFields={sortableFields}
                    currentSortField={sortField}
                    currentSortOrder={sortOrder}
                    isLoading={isLoading}
                    isRelated={false}
                    onSortChange={(field: string, order: "asc" | "desc") =>
                        url.applyBulk({ _sort: field, _order: order })
                    }
                    initialLimit={config[category]?.itemsTable?.initialLimit}
                    tenantTz={tenantTz}
                ></TableHover>

                {/* URL-driven Prev/Next pagination — opt-in per category
                    via `itemsTable.pageSize`. `hasMore` is inferred from
                    response length: a short page is the last page. The
                    exact-multiple edge case (total === N * pageSize)
                    returns an empty page and is handled by the snap-back
                    useEffect above. Both controls write `_offset` via
                    `url.set`; `currentOffset` re-derives from the URL on
                    the next render. Render is gated on `showPagerControls`
                    so single-page categories don't show two greyed-out
                    buttons. */}
                {/* showPagerControls implies a truthy pageSize; the check narrows it. */}
                {showPagerControls && pageSize ? (
                    <div className="flex justify-center gap-2 mt-4">
                        <SolidButton
                            className="w-auto"
                            disabled={currentOffset === 0}
                            onClick={() =>
                                url.set(
                                    "_offset",
                                    previousOffset(currentOffset, pageSize),
                                )
                            }
                        >
                            {uiStrings.common.previous[locale]}
                        </SolidButton>
                        <SolidButton
                            className="w-auto"
                            disabled={
                                !Array.isArray(displayData) ||
                                displayData.length < pageSize
                            }
                            onClick={() =>
                                url.set(
                                    "_offset",
                                    currentOffset + pageSize,
                                )
                            }
                        >
                            {uiStrings.common.next[locale]}
                        </SolidButton>
                    </div>
                ) : null}
            </div>
        </>
    );
};

export default CategoryPage;
