import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mergeObjects } from "@moix197/base-ui";
import type {
    CacheKey,
    CachedCategoryValue,
    DashboardCategoryEntry,
    DashboardFilters,
    DashboardItem,
    ReceivedCategoryConfigs,
} from "../types/dashboard.types";
import { buildCacheKey as buildCacheKeyPure } from "../utils/cacheKeys";
import type { SeededList } from "../providers/dashboardSeed";

export type CacheManager = ReturnType<typeof useCacheManager>;

/**
 * Category name -> cache slot (exported for the fetchers' cache reads). Reads of a category that was never seeded
 * return `undefined`.
 */
export type CategoryCache = Partial<Record<string, CachedCategoryValue>>;

/** Rows a slot updater receives (`undefined` for an unseeded category). */
type CurrentRows = CachedCategoryValue | undefined;

/** Computes a slot's next value from its current one (as a `setState` updater). */
type CacheSlotUpdater = (current: CurrentRows) => CachedCategoryValue;

/** A new slot value, or an updater of the current one. */
type CacheSlotUpdate = CachedCategoryValue | CacheSlotUpdater;

// Encapsulates every piece of cache state previously held directly on the
// provider: the main `dataByCategory` map, the system map, the filtered
// cache Map-of-Maps (keyed by `buildCacheKey`), and the cache-version
// counter used to force consumer re-renders on non-identity mutations.
//
// Behavior is identity-preserving with the pre-extraction provider:
// `setCategoryData` still updates `dataByCategoryRef` synchronously so
// reads inside the same tick see the latest value, and
// `updateFilteredCachesForItem` patches items found by `_id` without any
// filter-matching logic (matching existing behavior — not the aspirational
// insert/remove behavior).
export function useCacheManager(
    categories: DashboardCategoryEntry[],
    activeTenantId: string | undefined,
    seededLists: readonly SeededList[] = NO_LISTS,
) {
    // Seeded lists only set the initial state; later renders ignore them.
    const [dataByCategory, setDataByCategory] = useState<CategoryCache>(() =>
        collectSeededSlots(seededLists, "tenant"),
    );
    const [systemDataByCategory, setSystemDataByCategory] =
        useState<CategoryCache>(() => collectSeededSlots(seededLists, "system"));
    const [cacheVersion, setCacheVersion] = useState(0);

    // Synchronous mirror of `dataByCategory` read by the fetcher before the
    // state update has committed. Writes happen inside `setCategoryData`.
    const dataByCategoryRef = useRef<CategoryCache>(dataByCategory);

    // Keyed by `buildCacheKey(category, tenantId, filters, variant?)`. Stores
    // filtered/variant results. The main cache above stores only unfiltered
    // arrays.
    const filteredDataCacheRef = useRef<Map<string, DashboardItem[]>>(
        new Map(),
    );

    // Item-identity-aware cache index. Keyed by
    // `${activeTenantId}::${category}::_id::${_id}` or
    // `${activeTenantId}::${category}::seqId::${seqId}`. Both keys for the
    // same item point to the same reference. System categories are NOT
    // indexed — system data has no tenant scoping and no dashboard flow
    // navigates it by item identity.
    const itemIndexRef = useRef<Map<string, DashboardItem>>(new Map());

    const categoryNames = useMemo(
        () => categories.map((c) => c.name),
        [categories],
    );
    const catKey = useMemo(() => categoryNames.join("|"), [categoryNames]);

    // Seed / reshape `dataByCategory` when the categories list changes.
    useEffect(() => {
        setDataByCategory((prev) => {
            const prevKeys = Object.keys(prev);
            if (arraysHaveSameMembers(prevKeys, categoryNames)) return prev;
            const next: CategoryCache = {};
            for (const name of categoryNames) next[name] = prev[name] ?? null;
            dataByCategoryRef.current = next;
            return next;
        });
    }, [catKey]);

    const configObject = useMemo(
        () =>
            categories.reduce<Record<string, unknown>>((acc, cat) => {
                acc[cat.name] = cat.config;
                return acc;
            }, {}) satisfies ReceivedCategoryConfigs,
        [categories],
    );

    const buildCacheKey = useCallback(
        (
            category: string,
            filters: Record<string, unknown> | null | undefined,
            variant?: string,
        ): CacheKey => buildCacheKeyPure(category, activeTenantId, filters, variant),
        [activeTenantId],
    );

    // Composite-key builders for the item index. Kept inside the hook so
    // they close over `activeTenantId` — tenant switches produce distinct
    // keys automatically. Identity is stable per tenant so consumers that
    // depend on these callbacks don't churn on cache mutations.
    const buildIdKey = useCallback(
        (category: string, id: string) =>
            `${activeTenantId}::${category}::_id::${id}`,
        [activeTenantId],
    );
    const buildSeqIdKey = useCallback(
        (category: string, seqId: string | number) =>
            `${activeTenantId}::${category}::seqId::${seqId}`,
        [activeTenantId],
    );

    const setCategoryData = useCallback((category: string, valueOrFn: CacheSlotUpdate) => {
        setDataByCategory((prev) => {
            const currentValue = prev[category];
            const nextValue = resolveSlotUpdate(valueOrFn, currentValue);
            if (currentValue === nextValue) return prev;
            const newState = { ...prev, [category]: nextValue };
            dataByCategoryRef.current = newState;
            return newState;
        });
    }, []);

    const setSystemCategoryData = useCallback(
        (category: string, valueOrFn: CacheSlotUpdate) => {
            setSystemDataByCategory((prev) => {
                const currentValue = prev[category];
                const nextValue = resolveSlotUpdate(valueOrFn, currentValue);
                if (currentValue === nextValue) return prev;
                return { ...prev, [category]: nextValue };
            });
        },
        [],
    );

    const incrementCacheVersion = useCallback(() => {
        setCacheVersion((v) => v + 1);
    }, []);

    const setFilteredData = useCallback((key: CacheKey, value: DashboardItem[]) => {
        filteredDataCacheRef.current.set(key, value);
    }, []);

    const getFilteredData = useCallback((key: CacheKey) => {
        return filteredDataCacheRef.current.get(key);
    }, []);

    const hasFilteredData = useCallback((key: CacheKey) => {
        return filteredDataCacheRef.current.has(key);
    }, []);

    // Reads from the synchronous ref mirror (updated inside `setCategoryData`
    // and the category-reshape effect). Reading from the ref instead of the
    // reactive `dataByCategory` state keeps this callback's identity stable
    // across cache writes — otherwise every `setCategoryData` would churn
    // `cacheManager` identity, which cascades into `ctx.bulkFetch` re-creation
    // and re-fires consumer `useEffect`s every time the cache mutates.
    const getCachedData = useCallback(
        (category: string, filter: DashboardFilters | null = null) => {
            const hasFilters = filter && Object.keys(filter).length > 0;
            if (!hasFilters) {
                return dataByCategoryRef.current[category] || null;
            }
            const key = buildCacheKeyPure(category, activeTenantId, filter);
            return filteredDataCacheRef.current.get(key) || null;
        },
        [activeTenantId],
    );

    // Write-through indexer. Safe to call with an empty array or an array
    // containing items without `_id` (those are silently skipped). seqId is
    // only registered when truthy and not the empty string. Last-write-wins
    // on seqId collision — two items sharing a seqId in the same
    // (tenant, category) is a data-integrity bug; emit a dev-only warning
    // and overwrite silently in production.
    const putItems = useCallback(
        (category: string, items: readonly DashboardItem[] | null | undefined): void => {
            if (!category || !Array.isArray(items) || items.length === 0) return;
            // Array.isArray narrows to any[]; restore the declared element type.
            const rows: readonly DashboardItem[] = items;
            for (const item of rows) {
                if (!item || !item._id) continue;
                const idKey = buildIdKey(category, String(item._id));
                itemIndexRef.current.set(idKey, item);
                const seqId = item.seqId;
                if (seqId != null && seqId !== "") {
                    const seqKey = buildSeqIdKey(category, String(seqId));
                    if (process.env.NODE_ENV !== "production") {
                        const existing = itemIndexRef.current.get(seqKey);
                        if (
                            existing !== undefined &&
                            String(existing._id) !== String(item._id)
                        ) {
                            console.warn(
                                `[useCacheManager] seqId collision in "${category}": items "${existing?._id}" and "${item._id}" share seqId "${seqId}". Last-write-wins.`,
                            );
                        }
                    }
                    itemIndexRef.current.set(seqKey, item);
                }
            }
        },
        [buildIdKey, buildSeqIdKey],
    );

    const isSeededRef = useRef(false);
    if (!isSeededRef.current) {
        isSeededRef.current = true;
        for (const { category, filters, rows } of seededLists) {
            if (isSystemCategory(category)) continue;
            if (hasKeys(filters)) {
                filteredDataCacheRef.current.set(buildCacheKey(category, filters), rows);
            }
            putItems(category, rows);
        }
    }

    // Synchronous read. Tries `_id` key first, then `seqId` key. Returns
    // undefined on miss. The `_id`-first order is deliberate: it makes the
    // `_id` key authoritative when an `_id` string happens to collide with
    // a different item's `seqId` in the same (tenant, category).
    const getItem = useCallback(
        (category: string, identifier: string): DashboardItem | undefined => {
            if (!category || identifier == null || identifier === "") return undefined;
            const id = String(identifier);
            const byId = itemIndexRef.current.get(buildIdKey(category, id));
            if (byId !== undefined) return byId;
            return itemIndexRef.current.get(buildSeqIdKey(category, id));
        },
        [buildIdKey, buildSeqIdKey],
    );

    // Internal: remove every index entry in the given category (both
    // `_id::` and `seqId::` prefixes). O(n) over the map; acceptable for
    // realistic cache sizes (~100s of items per category worst case).
    // Not exposed on the return object — only `clearCategoryCache` uses
    // this today.
    const clearIndexForCategory = useCallback(
        (category: string): void => {
            if (!category) return;
            const idPrefix = `${activeTenantId}::${category}::_id::`;
            const seqPrefix = `${activeTenantId}::${category}::seqId::`;
            const keysToDelete: string[] = [];
            itemIndexRef.current.forEach((_, key) => {
                if (key.startsWith(idPrefix) || key.startsWith(seqPrefix)) {
                    keysToDelete.push(key);
                }
            });
            for (const key of keysToDelete) {
                itemIndexRef.current.delete(key);
            }
        },
        [activeTenantId],
    );

    const updateFilteredCachesForItem = useCallback(
        (category: string, id: string, data: DashboardItem) => {
            const keysToUpdate = collectFilteredKeys(
                filteredDataCacheRef.current,
                category,
            );
            for (const key of keysToUpdate) {
                const cachedArray = filteredDataCacheRef.current.get(key);
                if (!Array.isArray(cachedArray)) continue;
                const idx = cachedArray.findIndex(
                    (item: DashboardItem) => item._id == id,
                );
                if (idx === -1) continue;
                const updatedArray = [...cachedArray];
                updatedArray[idx] = mergeObjects(updatedArray[idx] ?? {}, data);
                filteredDataCacheRef.current.set(key, updatedArray);
            }
        },
        [],
    );

    const updateFrontData = useCallback(
        (category: string, id: string, data: DashboardItem, isError: boolean) => {
            if (isError) return;
            updateFilteredCachesForItem(category, id, data);
            // A page can show a record whose list was never loaded.
            const indexed = itemIndexRef.current.get(buildIdKey(category, String(id)));
            if (indexed) putItems(category, [mergeObjects(indexed, data)]);
            setCategoryData(category, (list: CurrentRows) => {
                if (!list) return null; // not loaded: a stored list would pass for the whole one
                const idx = list.findIndex((it: DashboardItem) => it._id == id);
                if (idx === -1) return [...list];
                const next = list.slice();
                const oldItem = next[idx];
                const merged = mergeObjects(oldItem ?? {}, data);
                next[idx] = merged;
                // Keep the item index in sync with the merged reference.
                // If seqId changed (rare; defensive), drop the stale
                // seqId slot before re-indexing so a lookup by the old
                // seqId can no longer return this item. Mutating the
                // index inside the updater is safe — it's an imperative
                // side channel, same pattern as `dataByCategoryRef`
                // above.
                if (
                    oldItem?.seqId != null &&
                    oldItem.seqId !== "" &&
                    oldItem.seqId !== merged?.seqId
                ) {
                    itemIndexRef.current.delete(
                        buildSeqIdKey(category, String(oldItem.seqId)),
                    );
                }
                putItems(category, [merged]);
                return next;
            });
            incrementCacheVersion();
        },
        [
            setCategoryData,
            updateFilteredCachesForItem,
            incrementCacheVersion,
            putItems,
            buildIdKey,
            buildSeqIdKey,
        ],
    );

    const attachItemToFrontData = useCallback(
        (category: string, id: string, data: DashboardItem, isError: boolean) => {
            if (isError) return;
            const keysToDelete = collectFilteredKeys(
                filteredDataCacheRef.current,
                category,
            );
            for (const key of keysToDelete) {
                filteredDataCacheRef.current.delete(key);
            }
            const newItem = { ...data, _id: id };
            setCategoryData(category, (list: CurrentRows) =>
                list ? [newItem, ...list] : null,
            );
            putItems(category, [newItem]);
            incrementCacheVersion();
        },
        [setCategoryData, incrementCacheVersion, putItems],
    );

    const removeItemFromFrontData = useCallback(
        (category: string, id: string, isError: boolean) => {
            if (isError) return;
            const keysToUpdate = collectFilteredKeys(
                filteredDataCacheRef.current,
                category,
            );
            for (const key of keysToUpdate) {
                const cachedArray = filteredDataCacheRef.current.get(key);
                if (!Array.isArray(cachedArray)) continue;
                const filtered = cachedArray.filter(
                    (item: DashboardItem) => item._id !== id,
                );
                if (filtered.length !== cachedArray.length) {
                    filteredDataCacheRef.current.set(key, filtered);
                }
            }
            setCategoryData(category, (list: CurrentRows) =>
                list ? list.filter((item: DashboardItem) => item._id !== id) : null,
            );
            // Drop the item from the identity index so the synchronous
            // detail-page fast-path in `useDashboardData` does not serve
            // the deleted record on its next effect re-fire (which the
            // cacheVersion bump below will trigger). Look the existing
            // entry up by `_id` first to recover the paired `seqId`
            // slot — callers don't pass it.
            if (category && id != null && id !== "") {
                const idKey = buildIdKey(category, String(id));
                const existing = itemIndexRef.current.get(idKey);
                itemIndexRef.current.delete(idKey);
                if (
                    existing &&
                    existing.seqId != null &&
                    existing.seqId !== ""
                ) {
                    itemIndexRef.current.delete(
                        buildSeqIdKey(category, String(existing.seqId)),
                    );
                }
            }
            incrementCacheVersion();
        },
        [setCategoryData, incrementCacheVersion, buildIdKey, buildSeqIdKey],
    );

    // Returns the filtered-cache keys that were removed. Requests under way are
    // the provider's concern (it also abandons them, see its wrapper).
    const clearCategoryCache = useCallback(
        (category: string): string[] => {
            const keysToDelete = collectFilteredKeys(
                filteredDataCacheRef.current,
                category,
            );
            for (const key of keysToDelete) {
                filteredDataCacheRef.current.delete(key);
            }
            clearIndexForCategory(category);
            setCategoryData(category, null);
            incrementCacheVersion();
            return keysToDelete;
        },
        [setCategoryData, incrementCacheVersion, clearIndexForCategory],
    );

    // Scope-change cleanup — used today by the provider's scope effect and
    // in Phase 5 will be driven by `useScopeManager`. Atomically clears the
    // filtered cache and resets non-preserved categories in a single
    // state update to preserve batching semantics.
    const resetOnScopeChange = useCallback(
        (preserved: readonly string[]) => {
            // Item-index keys are namespaced by `activeTenantId`, so a
            // tenant switch can never produce a *false* cross-tenant
            // hit. We still nuke the whole index here to (a) prevent
            // unbounded memory growth across many tenant switches in a
            // long-lived SPA session and (b) avoid serving a stale
            // entry from a prior visit to a tenant before its list
            // refetch repopulates the index. `dataByCategory` for
            // preserved categories survives below; the first read will
            // miss the index, fall through to the slice path, and
            // re-index on the next fetcher write.
            itemIndexRef.current.clear();
            filteredDataCacheRef.current.clear();
            const preserveSet = new Set(preserved);
            setDataByCategory((prev) => {
                let changed = false;
                const next: CategoryCache = {};
                for (const name of categoryNames) {
                    const keep = preserveSet.has(name);
                    const desired = keep ? (prev[name] ?? null) : null;
                    if (prev[name] !== desired) changed = true;
                    next[name] = desired;
                }
                if (!changed) return prev;
                dataByCategoryRef.current = next;
                return next;
            });
        },
        [categoryNames],
    );

    // Stable identity — only changes when the reactive state fields actually
    // change. Without this, every render produces a fresh manager object and
    // every `useCallback([...cacheManager])` downstream (notably `bulkFetch`)
    // churns, re-firing consumer effects on every render.
    return useMemo(
        () => ({
            // State (reactive)
            dataByCategory,
            systemDataByCategory,
            cacheVersion,
            configObject,
            // Synchronous ref (used by fetchers to read latest inside same tick)
            dataByCategoryRef,
            // Key building
            buildCacheKey,
            // Cache primitives
            setCategoryData,
            setSystemCategoryData,
            incrementCacheVersion,
            setFilteredData,
            getFilteredData,
            hasFilteredData,
            getCachedData,
            // Mutation helpers (consumed by context value)
            updateFrontData,
            attachItemToFrontData,
            removeItemFromFrontData,
            clearCategoryCache,
            updateFilteredCachesForItem,
            // Item-identity-aware index
            putItems,
            getItem,
            // Scope-change cleanup
            resetOnScopeChange,
        }),
        [
            dataByCategory,
            systemDataByCategory,
            cacheVersion,
            configObject,
            buildCacheKey,
            setCategoryData,
            setSystemCategoryData,
            incrementCacheVersion,
            setFilteredData,
            getFilteredData,
            hasFilteredData,
            getCachedData,
            updateFrontData,
            attachItemToFrontData,
            removeItemFromFrontData,
            clearCategoryCache,
            updateFilteredCachesForItem,
            putItems,
            getItem,
            resetOnScopeChange,
        ],
    );
}

const NO_LISTS: readonly SeededList[] = [];

function isSystemCategory(category: string): boolean {
    return category.startsWith("system.");
}

function hasKeys(filters: DashboardFilters | null | undefined): boolean {
    return !!filters && Object.keys(filters).length > 0;
}

/** The unfiltered seeded lists of one scope, by the name their slot has. */
function collectSeededSlots(
    lists: readonly SeededList[],
    scope: "tenant" | "system",
): CategoryCache {
    const slots: CategoryCache = {};
    for (const { category, filters, rows } of lists) {
        const isSystem = isSystemCategory(category);
        if (hasKeys(filters) || isSystem !== (scope === "system")) continue;
        slots[isSystem ? category.slice("system.".length) : category] = rows;
    }
    return slots;
}

function resolveSlotUpdate(
    update: CacheSlotUpdate,
    current: CurrentRows,
): CachedCategoryValue {
    return typeof update === "function" ? update(current) : update;
}

function collectFilteredKeys(
    cache: ReadonlyMap<string, DashboardItem[]>,
    category: string,
): string[] {
    const prefix = `${category}::`;
    const out: string[] = [];
    cache.forEach((_, key) => {
        if (key.startsWith(prefix)) out.push(key);
    });
    return out;
}

function arraysHaveSameMembers(a: string[], b: string[]) {
    if (a.length !== b.length) return false;
    const sa = new Set(a);
    for (const x of b) if (!sa.has(x)) return false;
    return true;
}
