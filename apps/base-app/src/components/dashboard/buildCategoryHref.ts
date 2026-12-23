import { buildUrlParamsFromStorage, type UrlParamSpecMap } from "@moix197/dashboard";
import { getLocalStorage } from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";

/** A filter preset as the preset manager caches it in localStorage (read back as stored). */
type StoredPreset = {
  filters?: DataRecord;
  sortField?: string;
  sortOrder?: string;
};

/** The stored text as is: `buildUrlParamsFromStorage` parses it itself, by the kind of each param. */
function readStoredText(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // storage blocked by the browser
  }
}

/** A category's link, with its saved filters and sorting once `canReadStorage` (after hydration). */
export function buildCategoryHref(
  tenantSlug: string | undefined,
  category: string,
  tenantId: string | undefined,
  userTenantId: string | undefined,
  canReadStorage: boolean,
): string {
  if (!tenantSlug || !tenantId || !canReadStorage) return `/dashboard/${tenantSlug}/${category}`;

  const params = new URLSearchParams();

  // dateFilter is a top-level toggle (sibling of view), independent of
  // default preset. Read once and append below to whichever URL we
  // build, so sidebar nav arrives with the correct URL on first paint —
  // same affordance as view/filters/sort.
  const dateFilterStorageKey = `tenant_${tenantId}_category_dateFilter_${category}`;
  const savedDateFilter = getLocalStorage<string>(dateFilterStorageKey, "all");
  const appendDateFilterIfSet = (p: URLSearchParams) => {
    if (savedDateFilter && savedDateFilter !== "all") {
      p.set("dateFilter", savedDateFilter);
    }
  };

  // Check for default preset first
  const defaultPresetKey = `tenant_${tenantId}_user_${userTenantId}_category_${category}_defaultPreset`;
  const defaultPresetId = getLocalStorage<string>(defaultPresetKey, null);

  if (defaultPresetId && userTenantId) {
    // Load default preset from cache
    const cachedPresetKey = `tenant_${tenantId}_user_${userTenantId}_category_${category}_preset_${defaultPresetId}`;
    const cachedPreset = getLocalStorage<StoredPreset>(cachedPresetKey, null);

    if (cachedPreset) {
      // Use default preset's filters and sorting
      Object.keys(cachedPreset.filters || {}).forEach((key) => {
        const value = cachedPreset.filters?.[key];
        // Stored filter values are JSON scalars; String() reads them as toString() / set() did.
        if (value && String(value).trim() !== "") {
          params.set(key, String(value));
        }
      });

      if (cachedPreset.sortField) {
        params.set("_sort", cachedPreset.sortField);
        params.set("_order", cachedPreset.sortOrder || "asc");
      }

      appendDateFilterIfSet(params);

      const queryString = params.toString();
      return `/dashboard/${tenantSlug}/${category}${
        queryString ? `?${queryString}` : ""
      }`;
    }
  }

  // No default preset — use last saved filters and sorting.
  // Build the same spec the category page uses so we read the same storage keys
  // in the same order, with the same per-kind parsing rules as useUrlState's
  // hydration logic (via buildUrlParamsFromStorage).
  const categorySpec: UrlParamSpecMap = {
    filters: {
      kind: "record",
      reserved: ["view", "dateFilter", "_sort", "_order", "_limit", "_offset"],
      localStorage: { key: `tenant_${tenantId}_category_filters_${category}` },
    },
    _sort: {
      kind: "string",
      default: "",
      localStorage: { key: `tenant_${tenantId}_category_sortField_${category}` },
    },
    _order: {
      kind: "enum",
      values: ["asc", "desc"],
      default: "asc",
      localStorage: { key: `tenant_${tenantId}_category_sortOrder_${category}` },
    },
    view: {
      kind: "string",
      default: "all",
      localStorage: { key: `tenant_${tenantId}_category_view_${category}` },
    },
  };

  const storedParams = buildUrlParamsFromStorage(categorySpec, readStoredText);

  storedParams.forEach((value, key) => {
    params.set(key, value);
  });

  appendDateFilterIfSet(params);

  const queryString = params.toString();
  return `/dashboard/${tenantSlug}/${category}${
    queryString ? `?${queryString}` : ""
  }`;
}
