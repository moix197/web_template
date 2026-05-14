"use client";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { useContext, useMemo, useState, useCallback, useEffect } from "react";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { FaCalendarDay } from "@react-icons/all-files/fa/FaCalendarDay";
import { FaUsers } from "@react-icons/all-files/fa/FaUsers";
import { FaUser } from "@react-icons/all-files/fa/FaUser";
import { useDashboardData } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import type { BulkFetchRequest } from "@moix197/dashboard";
import InputSelectSearchable from "@moix197/forms/src/components/InputSelectSearchable";
import { CategoryPageHeader, DataFilter } from "@moix197/base-ui";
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
    parsePageOffset,
    previousOffset,
    shouldShowPagerControls,
} from "@moix197/helpers";
import { useNotificationActions } from "@moix197/notifications";

// Shallow-equal for plain string-keyed objects. Used to short-circuit
// state writes when the URL-derived value is identical to current state,
// preventing a render/URL-sync feedback loop with DataFilter.
type DateFilter = "all" | "upcoming" | "past";

const isDateFilter = (v: string | null | undefined): v is DateFilter =>
    v === "all" || v === "upcoming" || v === "past";

const dateFilterLabel: Record<DateFilter, string> = {
    all: "All",
    upcoming: "Upcoming",
    past: "Past",
};

function shallowEqualRecord(
    a: Record<string, any>,
    b: Record<string, any>,
): boolean {
    const ak = Object.keys(a);
    const bk = Object.keys(b);
    if (ak.length !== bk.length) return false;
    for (const k of ak) {
        if (a[k] !== b[k]) return false;
    }
    return true;
}

function CreateActionButton({
    createAction,
    activeTenantId,
    singularName,
}: {
    createAction: {
        label: string;
        endpoint: string;
        responseAction: string;
        responseField: string;
    };
    activeTenantId?: string;
    singularName?: string;
}) {
    const [isLoading, setIsLoading] = useState(false);
    const { showNotification } = useNotificationActions();

    const handleClick = async () => {
        setIsLoading(true);
        try {
            const params = new URLSearchParams();
            if (activeTenantId) params.set("tenantId", activeTenantId);
            const response = await fetch(
                `${createAction.endpoint}?${params.toString()}`,
            );
            const result = await response.json();
            if (result.err) {
                showNotification(result);
            } else if (
                createAction.responseAction === "openInNewTab" &&
                result.data?.[createAction.responseField]
            ) {
                window.open(
                    result.data[createAction.responseField],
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
                    {createAction.label || `Create new ${singularName}`}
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
    const searchParams = useSearchParams();
    const router = useRouter();

    const { config, isLoading, activeUserTenant, bulkFetch, ...ctx } =
        useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();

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
            if (
                key !== "view" &&
                key !== "dateFilter" &&
                key !== "_limit" &&
                key !== "_offset"
            ) {
                // Exclude view + dateFilter (top-level toggles) and
                // _limit/_offset (URL-driven pagination tokens consumed by
                // `currentOffset` derivation + `filtersWithSorting`) so they
                // do not leak into user-facing filter state.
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

    // dateFilter is a top-level URL-driven quick-toggle, sibling of view —
    // not part of the regular `filters` bundle. Mirrors the view pattern
    // exactly: sidebar nav hrefs are pre-populated from localStorage by
    // `buildCategoryHref` in `app/dashboard/layout.tsx`, so the URL
    // arrives with `?dateFilter=…` on the first paint when applicable.
    // State is initialized from URL (priority) or localStorage (fallback);
    // the URL-sync effect only mirrors when the URL has an explicit valid
    // value (no "all" fallback that would clobber the persisted slot or
    // briefly flip state during a transition); the click handler sets
    // state synchronously and writes both localStorage and the URL.
    const getInitialDateFilter = useCallback((): DateFilter => {
        const urlValue = searchParams.get("dateFilter");
        if (isDateFilter(urlValue)) return urlValue;

        const stored = getLocalStorage<string>(dateFilterStorageKey, "all");
        return isDateFilter(stored) ? stored : "all";
    }, [searchParams, dateFilterStorageKey]);

    // State management
    const [currentView, setCurrentView] = useState(getInitialView());
    const [filters, setFilters] =
        useState<Record<string, any>>(getInitialFilters());
    const [dateFilter, setDateFilter] = useState<DateFilter>(
        getInitialDateFilter(),
    );
    const [sortField, setSortField] = useState<string>("");
    const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
    const [data, setData] = useState<any[] | null>(null);
    const [assignedData, setAssignedData] = useState<any[] | null>(null);
    const [teamMembers, setTeamMembers] = useState<any[]>([]);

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
            (key) =>
                key !== "view" &&
                key !== "_sort" &&
                key !== "_order" &&
                key !== "dateFilter" &&
                key !== "_limit" &&
                key !== "_offset",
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

    // Sync state from URL - URL is the single source of truth
    // This is the ONLY place where filters/sorting state is updated from URL
    useEffect(() => {
        const urlFilters: Record<string, any> = {};
        let urlSortField = "";
        let urlSortOrder: "asc" | "desc" = "asc";
        const rawDateFilter = searchParams.get("dateFilter");

        searchParams.forEach((value, key) => {
            if (key === "_sort") {
                urlSortField = value;
            } else if (key === "_order") {
                urlSortOrder = value === "desc" ? "desc" : "asc";
            } else if (
                key !== "view" &&
                key !== "dateFilter" &&
                key !== "_limit" &&
                key !== "_offset"
            ) {
                // _limit/_offset are URL-driven pagination tokens consumed
                // by `currentOffset` derivation + `filtersWithSorting`.
                // Excluded here so they do not leak into user-facing
                // filter state and trigger an extra URL write.
                urlFilters[key] = value;
            }
        });

        // Sync state from URL — only when values actually changed.
        // Unconditional setState would create new object identities every
        // time `searchParams` changes, which feeds DataFilter's prop->state
        // mirror effect and loops back into router.push.
        let didChange = false;
        setFilters((prev) => {
            if (shallowEqualRecord(prev, urlFilters)) return prev;
            didChange = true;
            return urlFilters;
        });
        setSortField((prev) => (prev === urlSortField ? prev : urlSortField));
        setSortOrder((prev) => (prev === urlSortOrder ? prev : urlSortOrder));

        // dateFilter: only mirror URL → state (and persist) when the URL
        // has a valid explicit param. Falling back to "all" on a null URL
        // would clobber the localStorage-initialized state in scenarios
        // where the URL is briefly empty — sidebar nav arrives with the
        // dateFilter param via `buildCategoryHref`, but a stale-closure
        // re-run of this effect, a manual address-bar edit that strips
        // the param, or a transient render between state setters could
        // otherwise let `useDashboardData` enter its `!hasFilters`
        // branch and surface the cached unfiltered slice (visible flash).
        // View's URL-sync at the top of this component follows the same
        // null-URL no-op pattern; the click handler at
        // `handleDateFilterChange` keeps state in sync for user clicks.
        if (isDateFilter(rawDateFilter)) {
            setDateFilter((prev) =>
                prev === rawDateFilter ? prev : rawDateFilter,
            );
            setLocalStorage(dateFilterStorageKey, rawDateFilter);
        }

        // Persist to localStorage only when something changed.
        if (didChange) {
            setLocalStorage(filtersStorageKey, urlFilters);
        }
        if (urlSortField) {
            setLocalStorage(sortingStorageKey, {
                field: urlSortField,
                order: urlSortOrder,
            });
        } else {
            setLocalStorage(sortingStorageKey, { field: "", order: "asc" });
        }
    }, [searchParams, filtersStorageKey, dateFilterStorageKey, sortingStorageKey]);

    // Generate filter fields from table configuration (before any conditional returns)
    const filterFields = useMemo(() => {
        if (!categoryConfig?.itemsTable?.values) return [];

        return categoryConfig.itemsTable.values
            .filter(
                (field: any) =>
                    field.type !== "isActive" && field.type !== "quickMenu",
            )
            .map((field: any) => ({
                name: field.value,
                label: field.key || field.label || field.value,
                type: field.type || "text",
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
    // collection load). `currentOffset` is derived from the `_offset` URL
    // param exactly like `_sort`/`_order` are derived today; refresh and
    // browser back/forward "just work" because page position lives in the
    // URL, not React state.
    const pageSize = categoryConfig?.itemsTable?.pageSize;
    const currentOffset = parsePageOffset(searchParams.get("_offset"));

    // Merge sorting and field type metadata into filters for API calls
    const filtersWithSorting = useMemo(() => {
        const merged = { ...filters };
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
        categoryConfig.itemsTable.customActions.forEach((action: any) => {
            if (action.disableCondition) {
                // Support both single object and array of conditions
                const conditions = Array.isArray(action.disableCondition)
                    ? action.disableCondition
                    : [action.disableCondition];
                conditions.forEach((condition: any) => {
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

    const [data0, setData0] = useState<any[] | null>(null);
    const [data1, setData1] = useState<any[] | null>(null);
    const [data2, setData2] = useState<any[] | null>(null);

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
        //{ tenantId: activeTenant?._id }
    );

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

    // Navigate to a new query string only when it semantically differs
    // from the current URL. Uses replace (not push) so filter/sort/view
    // changes don't pollute browser history. Both behaviors together
    // also break any residual router.push -> RSC refetch -> URL-sync
    // feedback cycles.
    //
    // The semantic comparison (sorted-entries equality, not raw-string
    // equality) skips a class of no-op rewrites: DataFilter's debounced
    // `onFiltersChange` fires once 500ms after mount with the URL-derived
    // `initialFilters`, and `handleFiltersChange` rebuilds the URL by
    // stripping every key except `view`/`dateFilter` and re-appending
    // filter params last — which moves them to the end of the query
    // string. Without this guard, every cold mount with non-empty
    // filters triggers a `router.replace`, which propagates a new
    // `searchParams` reference into every downstream effect (URL-sync,
    // view URL-sync, bulk-fetch eligibility) for a strictly identical
    // set of params, producing a visible network-tab "reload" without
    // any actual state change.
    const replaceIfChanged = useCallback(
        (params: URLSearchParams) => {
            const next = params.toString();
            if (next === searchParams.toString()) return;
            const nextSorted = new URLSearchParams(next);
            nextSorted.sort();
            const currentSorted = new URLSearchParams(searchParams.toString());
            currentSorted.sort();
            if (nextSorted.toString() === currentSorted.toString()) return;
            router.replace(next ? `?${next}` : "?", { scroll: false });
        },
        [router, searchParams],
    );

    // All useCallback hooks must be before conditional returns
    const handleFiltersChange = useCallback(
        (newFilters: Record<string, any>) => {
            // Only update URL - state will be synced from URL by effect
            const params = new URLSearchParams(searchParams.toString());

            // Preserve current sorting
            const currentSort = params.get("_sort");
            const currentOrder = params.get("_order");

            // Remove all existing filter params (keep view + dateFilter —
            // dateFilter is a top-level toggle, not part of DataFilter)
            Array.from(params.keys()).forEach((key) => {
                if (key !== "view" && key !== "dateFilter") params.delete(key);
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

            // Filter change always resets pagination to the first page.
            params.set("_offset", "0");

            replaceIfChanged(params);
        },
        [searchParams, replaceIfChanged],
    );

    const handleClearFilters = useCallback(() => {
        // Only update URL - state will be synced from URL by effect
        const params = new URLSearchParams(searchParams.toString());

        // Remove all filter and sort params from URL (keep view + dateFilter —
        // dateFilter is a top-level toggle; user clicks "All" segment to clear)
        Array.from(params.keys()).forEach((key) => {
            if (key !== "view" && key !== "dateFilter") params.delete(key);
        });

        replaceIfChanged(params);
    }, [searchParams, replaceIfChanged]);

    // Handle sort changes
    const handleSortChange = useCallback(
        (field: string, order: "asc" | "desc") => {
            // Only update URL - state will be synced from URL by effect
            const params = new URLSearchParams(searchParams.toString());
            params.set("_sort", field);
            params.set("_order", order);
            // Sort change always resets pagination to the first page.
            params.set("_offset", "0");
            replaceIfChanged(params);
        },
        [searchParams, replaceIfChanged],
    );

    // Handle preset loading
    const handleLoadPreset = useCallback(
        (preset: any) => {
            // Only update URL - state will be synced from URL by effect
            // If this is the default preset, store its ID
            if (preset.isDefault) {
                setLocalStorage(defaultPresetKey, preset._id);
            }

            // Build URL with preset filters and sorting
            const params = new URLSearchParams(searchParams.toString());

            // Clear existing filters and sorting (keep view + dateFilter —
            // presets only manage filters/sort, not the date quick-toggle)
            Array.from(params.keys()).forEach((key) => {
                if (key !== "view" && key !== "dateFilter") params.delete(key);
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

            replaceIfChanged(params);
        },
        [defaultPresetKey, searchParams, replaceIfChanged],
    );

    // Handle view changes with localStorage persistence
    const handleViewChange = useCallback(
        (view: string) => {
            setCurrentView(view);
            setLocalStorage(viewStorageKey, view);

            // Preserve existing filters and sorting when changing view
            const params = new URLSearchParams(searchParams.toString());
            params.set("view", view);

            replaceIfChanged(params);
        },
        [viewStorageKey, searchParams, replaceIfChanged],
    );

    // Handle date-filter quick-toggle. Sets state synchronously (mirrors
    // the `view` toggle pattern at `handleViewChange`) so the next render
    // already has the new value — the URL-sync effect's null-URL no-op
    // means it cannot mirror "all" back into state for the
    // delete-param case, so the handler must update state itself.
    // "all" removes the URL param entirely to keep URLs clean and to keep
    // the bulk-fetch eligibility check (which inspects filtersWithSorting
    // key count) on the unfiltered fast path.
    const handleDateFilterChange = useCallback(
        (next: DateFilter) => {
            setDateFilter(next);
            setLocalStorage(dateFilterStorageKey, next);

            const params = new URLSearchParams(searchParams.toString());
            if (next === "all") {
                params.delete("dateFilter");
            } else {
                params.set("dateFilter", next);
            }
            // Date-range change always resets pagination to the first page.
            params.set("_offset", "0");
            replaceIfChanged(params);
        },
        [dateFilterStorageKey, searchParams, replaceIfChanged],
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
            const { data } = await ctx.getAssignedItems(
                category,
                filtersWithSorting,
            );

            if (currentView === "assigned") {
                setAssignedData(data || []);
            } else {
                // "all" view with member filter
                setData(data || []);
            }
        };

        fetchAssigned();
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
            const params = new URLSearchParams(searchParams.toString());
            params.set(
                "_offset",
                String(previousOffset(currentOffset, pageSize)),
            );
            replaceIfChanged(params);
        }
    }, [pageSize, displayData, currentOffset, searchParams, replaceIfChanged]);

    if (!config || !categoryConfig) return <div>There&apos;s nothing here</div>;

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
                        config[category]?.createAction ? (
                            <CreateActionButton
                                createAction={config[category].createAction}
                                activeTenantId={activeTenant?._id}
                                singularName={config[category]?.data?.singularName}
                            />
                        ) : category !== "usersData" &&
                        config[category]?.forms?.create?.values?.length > 0 &&
                        config[category]?.perm[category]?.create &&
                        !config[category]?.preventNewItemFromCategoryPage ? (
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
                                        Create new{" "}
                                        {config[category]?.data?.singularName}
                                    </span>
                                    <FaPlus className="w-4 h-4" />
                                </span>
                            </SolidButton>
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
                            renderCustomFilters={(
                                handleFilterChange,
                                filters,
                            ) =>
                                allowMemberFilter && currentView === "all" ? (
                                    <div>
                                        <InputSelectSearchable
                                            value={filters.memberId || ""}
                                            setValue={(value) =>
                                                handleFilterChange(
                                                    "memberId",
                                                    value,
                                                )
                                            }
                                            name="memberId"
                                            label="Member"
                                            placeholder="All Members"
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
                                                        ? "Mine"
                                                        : "All"}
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
                    onSortChange={handleSortChange}
                    initialLimit={config[category]?.itemsTable?.initialLimit}
                ></TableHover>

                {/* URL-driven Prev/Next pagination — opt-in per category
                    via `itemsTable.pageSize`. `hasMore` is inferred from
                    response length: a short page is the last page. The
                    exact-multiple edge case (total === N * pageSize)
                    returns an empty page and is handled by the snap-back
                    useEffect above. Both controls write `_offset` via
                    `replaceIfChanged`; `currentOffset` re-derives from
                    the URL on the next render. Render is gated on
                    `showPagerControls` so single-page categories don't
                    show two greyed-out buttons. */}
                {showPagerControls ? (
                    <div className="flex justify-center gap-2 mt-4">
                        <SolidButton
                            className="w-auto"
                            disabled={currentOffset === 0}
                            onClick={() => {
                                const params = new URLSearchParams(
                                    searchParams.toString(),
                                );
                                params.set(
                                    "_offset",
                                    String(
                                        previousOffset(
                                            currentOffset,
                                            pageSize,
                                        ),
                                    ),
                                );
                                replaceIfChanged(params);
                            }}
                        >
                            Previous
                        </SolidButton>
                        <SolidButton
                            className="w-auto"
                            disabled={
                                !Array.isArray(displayData) ||
                                displayData.length < pageSize
                            }
                            onClick={() => {
                                const params = new URLSearchParams(
                                    searchParams.toString(),
                                );
                                params.set(
                                    "_offset",
                                    String(currentOffset + pageSize),
                                );
                                replaceIfChanged(params);
                            }}
                        >
                            Next
                        </SolidButton>
                    </div>
                ) : null}
            </div>
        </>
    );
};

export default CategoryPage;
