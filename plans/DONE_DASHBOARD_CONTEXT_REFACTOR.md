# Refactor DashboardDataContextProvider — Incremental Modularization Plan

## Context

`packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` is a 732-line monolithic React context provider that mixes 7 concerns: data fetching, request deduplication, race condition prevention, multi-tier caching, cache invalidation, scope/tenant management, and config management. It uses a single `isLoading` boolean (no per-category status), has no error states exposed to consumers, uses `any` types everywhere, and has ~15 `console.log` debugging statements in production code. There is no bulk fetch mechanism — page loads trigger N individual API calls.

**Goal:** Decompose into focused, testable modules over 6 phases. Each phase is independently deployable and **testable with unit tests**. The context value shape stays identical throughout — zero consumer changes required until they opt into new APIs.

**Existing state:** A previous race-condition fix (inflight `Set` → `Map<string, Promise>`) is implemented but has pending cleanup (see `Dashboard_Context_State_Machine.md`).

---

## Testing Infrastructure Setup (Phase 0 — prerequisite)

The `@moix197/dashboard` package currently has **no tests and no vitest config**. Before Phase 1, set up the testing foundation.

### Files to create
- `packages/base-dashboard/vitest.config.ts` — follows existing pattern from `packages/helpers/vitest.config.ts`
- `packages/base-dashboard/src/__tests__/` directory

### Files to modify
- `packages/base-dashboard/package.json` — add `vitest` to devDependencies, update `"test"` script to `"vitest run"`

### Config
```typescript
// vitest.config.ts
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    globals: true,
    environment: "jsdom", // needed for React hooks
    include: ["src/__tests__/**/*.test.ts"],
    coverage: { provider: "v8", reportsDirectory: "coverage" },
  },
});
```

### Testing pattern
All extracted hooks and utils are **pure logic or use DI mocks** — no real API calls, no real React rendering needed for most tests. For hooks that use React state/refs, use `@testing-library/react-hooks` (`renderHook`). For pure functions (cache keys, status reducer), use plain unit tests.

### Verification
- `cd packages/base-dashboard && npx vitest run` exits cleanly (0 tests, 0 failures)

---

## Phase 1: Type Foundation
**Risk: Minimal | No runtime changes**

Add TypeScript types for the entire context surface. No logic changes — purely additive.

### Files to create
- `packages/base-dashboard/src/types/dashboard.types.ts` — `DashboardContextValue`, `FetchResult<T>`, `DashboardConfig`, `DashboardProps`, `CacheKey`
- `packages/base-dashboard/src/types/status.types.ts` — `CategoryStatus` discriminated union + transition types

### Files to modify
- `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` — replace `createContext<any>(null)` with typed context, type function signatures

### Status state machine design
```typescript
// status.types.ts
export type CategoryStatus =
  | { phase: "idle" }
  | { phase: "loading"; startedAt: number }
  | { phase: "success"; updatedAt: number }
  | { phase: "error"; error: string; failedAt: number };

// Valid transitions (enforced in Phase 3):
// idle     → loading
// loading  → success | error
// success  → loading  (refetch)
// error    → loading  (retry)
// any      → idle     (invalidate/scope change)
```

### Backward compatibility
`[category: string]: any` on the interface preserves the dynamic spread pattern. All existing consumers work unchanged.

### Tests — `src/__tests__/types.test.ts`
Type-only phase — tests are compile-time assertions, not runtime. But we add a smoke test that validates the status type exhaustiveness:

```typescript
describe("CategoryStatus", () => {
  it("covers all phases in exhaustive switch", () => {
    const phases: CategoryStatus["phase"][] = ["idle", "loading", "success", "error"];
    expect(phases).toHaveLength(4);
  });
});
```

### Verification
- `tsc --noEmit` passes
- `npx vitest run` passes
- Dashboard loads normally, no runtime errors

---

## Phase 2: Extract Cache + Inflight Management
**Risk: Low | Pure extraction, no behavioral change**

Pull out the two most self-contained concerns into dedicated hooks.

### Files to create
- `packages/base-dashboard/src/utils/cacheKeys.ts` — deterministic cache key builder (fixes current JSON.stringify order-sensitivity)
- `packages/base-dashboard/src/hooks/useCacheManager.ts` — encapsulates `dataByCategory`, `systemDataByCategory`, `filteredDataCacheRef`, `dataByCategoryRef`, `cacheVersion`, and all cache CRUD operations
- `packages/base-dashboard/src/hooks/useInflightManager.ts` — encapsulates `inflightRef`, `inflightSystemRef`, `lastReqIdRef`, `lastSystemReqIdRef`

### What moves where

**`useCacheManager` encapsulates:**
- State: `dataByCategory`, `systemDataByCategory`, `cacheVersion`
- Refs: `dataByCategoryRef`, `filteredDataCacheRef`
- Functions: `setCategoryData`, `setSystemCategoryData`, `incrementCacheVersion`, `getCachedData`, `updateFrontData`, `attachItemToFrontData`, `removeItemFromFrontData`, `clearCategoryCache`, `updateFilteredCachesForItem`
- Returns: `{ dataByCategory, systemDataByCategory, cacheVersion, ...methods }`

**`useInflightManager` encapsulates:**
- Refs: `inflightRef`, `inflightSystemRef`, `lastReqIdRef`, `lastSystemReqIdRef`
- Exposes: `deduplicateOrRun(key, asyncFn)`, `nextRequestId(category)`, `isCurrentRequest(category, id)`, `clearInflight(keyPrefix)`

**`cacheKeys.ts`:**
- `buildCacheKey(category, tenantId, filters, variant?)` — sorts filter keys for stable serialization
- Replaces all inline `JSON.stringify(mergedFilters)` key building

### Files to modify
- `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` — replace inline cache/inflight code with hook calls. Provider calls `useCacheManager()` and `useInflightManager()` internally.

### Backward compatibility
Context value assembled identically from hook returns. No consumer sees any difference.

### Tests

**`src/__tests__/cacheKeys.test.ts`** — pure function, easy to test:
```typescript
describe("buildCacheKey", () => {
  it("produces deterministic key regardless of filter property order", () => {
    const a = buildCacheKey("tasks", "t1", { status: "active", priority: "high" });
    const b = buildCacheKey("tasks", "t1", { priority: "high", status: "active" });
    expect(a).toBe(b);
  });
  it("differentiates assigned variant from regular", () => {
    const regular = buildCacheKey("tasks", "t1", null);
    const assigned = buildCacheKey("tasks", "t1", null, "assigned");
    expect(regular).not.toBe(assigned);
  });
  it("handles null/empty filters", () => {
    const a = buildCacheKey("tasks", "t1", null);
    const b = buildCacheKey("tasks", "t1", {});
    expect(a).toBe(b);
  });
});
```

**`src/__tests__/useCacheManager.test.ts`** — uses `renderHook` from `@testing-library/react`:
```typescript
describe("useCacheManager", () => {
  it("initializes categories from config", () => { ... });
  it("setCategoryData updates dataByCategory", () => { ... });
  it("updateFrontData patches existing item by _id", () => { ... });
  it("updateFrontData also patches matching items in filtered caches", () => { ... });
  it("attachItemToFrontData prepends item and clears filtered caches for category", () => { ... });
  it("removeItemFromFrontData removes from main and filtered caches", () => { ... });
  it("clearCategoryCache resets main cache to null and clears filtered entries", () => { ... });
  it("getCachedData returns from main cache when no filter", () => { ... });
  it("getCachedData returns from filtered cache when filter provided", () => { ... });
  it("incrementCacheVersion triggers re-render", () => { ... });
});
```

**`src/__tests__/useInflightManager.test.ts`** — uses `renderHook`:
```typescript
describe("useInflightManager", () => {
  it("deduplicateOrRun returns existing Promise for same key", async () => {
    // Two calls with same key → same Promise object
  });
  it("deduplicateOrRun cleans up key after Promise resolves", async () => { ... });
  it("deduplicateOrRun cleans up key after Promise rejects", async () => { ... });
  it("nextRequestId increments per category independently", () => { ... });
  it("isCurrentRequest returns false for stale request IDs", () => { ... });
});
```

### Verification
- `npx vitest run` — all cache and inflight tests pass
- Manual: navigate to a category, navigate away, navigate back — data loads from cache
- Manual: rapid filter changes — Network tab shows single request per unique filter set

---

## Phase 3: Per-Category Status State Machine
**Risk: Medium-Low | Actually fixes the global isLoading bug**

Replace the single `isLoading` boolean with per-category status tracking. This fixes a real bug: concurrent requests for different categories incorrectly clear each other's loading state.

### Files to create
- `packages/base-dashboard/src/hooks/useCategoryStatus.ts`

### Status hook design
```typescript
// Uses a Map<string, CategoryStatus> internally
// Transitions enforced by reducer — invalid transitions are no-ops
export function useCategoryStatus() {
  return {
    getStatus: (key: string) => CategoryStatus,
    dispatch: (key: string, action: StatusAction) => void,
    isAnyLoading: () => boolean,  // derives old isLoading
  };
}

type StatusAction =
  | { type: "FETCH_START" }
  | { type: "FETCH_SUCCESS" }
  | { type: "FETCH_ERROR"; error: string }
  | { type: "INVALIDATE" };
```

### Files to modify
- `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx`:
  - Remove `isLoading` state
  - Call `statusManager.dispatch(key, { type: "FETCH_START" })` where `setIsLoading(true)` was
  - Call `statusManager.dispatch(key, { type: "FETCH_SUCCESS" })` where `setIsLoading(false)` was in success path
  - Call `statusManager.dispatch(key, { type: "FETCH_ERROR", error })` on error paths
  - Derive `isLoading: statusManager.isAnyLoading()` in context value
  - Add `getCategoryStatus: statusManager.getStatus` to context value (new opt-in API)
- `packages/base-dashboard/src/hooks/useWidgetData.ts` — can optionally use `getCategoryStatus` instead of inferring from data nullness (non-breaking improvement)

### Also in this phase
- Remove all `console.log` debugging statements (lines 427-429, 452-454, 465, 483, 497-500, 526-530, 550-552, 570) or gate behind `process.env.NODE_ENV === "development"`

### Backward compatibility
`isLoading` in context value derived from `isAnyLoading()` — same boolean, same behavior (actually better — no false negatives from concurrent requests). `getCategoryStatus` is additive.

### Tests — `src/__tests__/useCategoryStatus.test.ts`

The status reducer is pure logic — most testable piece of the refactor:

```typescript
describe("statusReducer", () => {
  it("idle → loading on FETCH_START", () => {
    const result = statusReducer({ phase: "idle" }, { type: "FETCH_START" });
    expect(result.phase).toBe("loading");
    expect(result).toHaveProperty("startedAt");
  });
  it("loading → success on FETCH_SUCCESS", () => { ... });
  it("loading → error on FETCH_ERROR", () => {
    const result = statusReducer(
      { phase: "loading", startedAt: 1000 },
      { type: "FETCH_ERROR", error: "Network error" }
    );
    expect(result).toEqual({ phase: "error", error: "Network error", failedAt: expect.any(Number) });
  });
  it("ignores FETCH_SUCCESS when not loading (stale response)", () => {
    const state: CategoryStatus = { phase: "success", updatedAt: 1000 };
    expect(statusReducer(state, { type: "FETCH_SUCCESS" })).toBe(state); // same ref
  });
  it("success → loading on FETCH_START (refetch)", () => { ... });
  it("error → loading on FETCH_START (retry)", () => { ... });
  it("any → idle on INVALIDATE", () => { ... });
});

describe("useCategoryStatus", () => {
  it("getStatus returns idle for unknown keys", () => { ... });
  it("isAnyLoading returns true when at least one category is loading", () => { ... });
  it("isAnyLoading returns false when all categories are success/error/idle", () => { ... });
  it("dispatch transitions status correctly", () => { ... });
});
```

### Verification
- `npx vitest run` — all status tests pass
- Manual: navigate to dashboard — `isLoading` behavior unchanged
- Manual: open two different category pages in quick succession — verify no loading flicker
- Check browser console — no more `[Context]` log spam in production mode

---

## Phase 4: Extract Scope and Tenant Management
**Risk: Medium | Scope clearing interacts with multiple state pieces**

Pull scope-change logic and activeUserTenant lifecycle into a dedicated hook.

### Files to create
- `packages/base-dashboard/src/hooks/useScopeManager.ts`

### What moves
- Effect at lines 97-120 (scope change → clear non-preserved categories)
- Effect at lines 610-661 (activeUserTenant fetch)
- Effect at lines 595-601 (onTenantsReady callback)
- Refs: `activeUserTenantFetchedRef`, `emittedTenantsForKeyRef`
- State: `activeUserTenant`

### Hook signature
```typescript
function useScopeManager(params: {
  scopeKey: string | undefined;
  activeTenantId: string | undefined;
  userId: string | undefined;
  categoryNames: string[];
  preserveCategories: readonly string[];
  cacheManager: ReturnType<typeof useCacheManager>;
  statusManager: ReturnType<typeof useCategoryStatus>;
  onTenantsReady?: (tenants: any, scopeKey?: string) => void;
}): {
  activeUserTenant: any;
}
```

### Files to modify
- `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` — remove scope/tenant effects and state, call `useScopeManager()`

### Backward compatibility
`activeUserTenant` in context value comes from hook return. Scope-clearing behavior identical.

### Tests — `src/__tests__/useScopeManager.test.ts`

Uses `renderHook` with DI-mocked `cacheManager` and `statusManager`:

```typescript
describe("useScopeManager", () => {
  it("clears non-preserved categories when scopeKey changes", () => {
    // Provide cacheManager mock, change scopeKey → verify cacheManager.clearCategories called
    // for non-preserved categories, not called for preserved ones
  });
  it("preserves 'users' and 'tenants' data on scope change", () => { ... });
  it("resets activeUserTenant to null on scope change", () => { ... });
  it("fetches activeUserTenant when userId and activeTenantId are set", () => {
    // Mock getCall to return userTenant data → verify activeUserTenant is set
  });
  it("skips refetch if same userId+activeTenantId combo already fetched", () => { ... });
  it("calls onTenantsReady once per scope when tenant data arrives", () => {
    // Provide onTenantsReady mock → verify called exactly once
  });
  it("does not call onTenantsReady again for same scopeKey", () => { ... });
});
```

### Verification
- `npx vitest run` — all scope tests pass
- Manual: switch between tenants — verify non-preserved categories clear, preserved ones retain data
- Manual: verify `activeUserTenant` populates correctly after tenant switch

---

## Phase 5: Bulk Fetch API
**Risk: Medium | New code, no regression risk to existing endpoints**

Add a backend endpoint and frontend hook for fetching multiple categories in a single round-trip.

### Backend — File to create
- `apps/base-app/src/app/api/getBulkData/route.ts`

### Backend design
```typescript
// POST /api/getBulkData
// Request body:
interface BulkDataRequest {
  requests: Array<{
    category: string;
    filters?: string; // JSON stringified
  }>;
  activeTenantId: string;
}

// Response:
interface BulkDataResponse {
  results: Record<string, {
    value: any[];
    allowed: boolean;
    error?: string;
  }>;
}
```

- Auth checked once (session), then per-category permissions checked individually
- Reuses `resolveAuth`, `resolveContext`, and fetcher logic from `getData/route.ts` — extract shared functions into `apps/base-app/src/app/api/getData/fetchers.ts` if needed
- Uses `Promise.allSettled` so one category failure doesn't block others
- System categories (prefixed `system.`) routed to system tenant logic

### Frontend — Files to create
- `packages/base-dashboard/src/hooks/useBulkFetch.ts`

### Frontend hook design
```typescript
function useBulkFetch(params: {
  activeTenantId: string | undefined;
  cacheManager: ReturnType<typeof useCacheManager>;
  statusManager: ReturnType<typeof useCategoryStatus>;
}) {
  return async (requests: Array<{ category: string; filters?: Record<string, any> }>) => {
    // 1. Check cache — only include uncached categories in request
    // 2. Set status to "loading" for each uncached category
    // 3. Single POST to /api/getBulkData
    // 4. Store each result in cache, update status to success/error
  };
}
```

### Usage example (page-load optimization)
```typescript
const bulkFetch = ctx.bulkFetch; // from context

useEffect(() => {
  bulkFetch([
    { category: "projects" },
    { category: "tasks", filters: { status: "active" } },
    { category: "system.plans" },
  ]);
}, []);
```

### Files to modify
- `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` — add `bulkFetch` to context value
- `packages/base-dashboard/index.ts` — export `useBulkFetch` if needed standalone

### Backward compatibility
Purely additive. Existing `getAllItems` calls unchanged. Pages opt into `bulkFetch` when ready.

### Tests

**Backend — `apps/base-app/src/__tests__/getBulkData.test.ts`** (or co-located with route):

```typescript
describe("POST /api/getBulkData", () => {
  it("returns data for multiple categories in single response", async () => {
    // Mock resolveAuth + fetchers → verify results record has all requested categories
  });
  it("checks per-category permissions independently", async () => {
    // User has read on "projects" but not "tasks" → projects succeeds, tasks returns allowed:false
  });
  it("one category failure does not block others (Promise.allSettled)", async () => {
    // Mock one fetcher to throw → other categories still return data
  });
  it("routes system.* categories to system tenant logic", async () => { ... });
  it("rejects unauthenticated requests", async () => { ... });
});
```

**Frontend — `src/__tests__/useBulkFetch.test.ts`**:

```typescript
describe("useBulkFetch", () => {
  it("skips categories already in cache", async () => {
    // Pre-fill cache for "projects" → call bulkFetch(["projects", "tasks"])
    // Verify only "tasks" included in API call
  });
  it("sets status to loading for each uncached category", async () => { ... });
  it("stores results in cache and sets status to success", async () => { ... });
  it("sets status to error for failed categories without affecting others", async () => { ... });
  it("returns all results including cached ones", async () => { ... });
});
```

### Verification
- `npx vitest run` — all bulk fetch tests pass
- Manual: call `bulkFetch` with 3 categories — Network tab shows single POST request
- Manual: verify per-category status transitions: idle → loading → success

---

## Phase 6: Thin Provider Composition + Cleanup
**Risk: Medium | Wiring phase — any mistakes from earlier phases surface here**

The provider becomes a ~150-line shell that composes the extracted hooks.

### Files to modify
- `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` — rewrite as composition of hooks

### Target structure
```typescript
function DashboardDataContainer(props: DashboardProps) {
  const cacheManager = useCacheManager(props.config.categories);
  const inflightManager = useInflightManager();
  const statusManager = useCategoryStatus();
  const scopeManager = useScopeManager({ ...props, cacheManager, statusManager });

  const { getAllItems, getSystemItems, getAssignedItems } = useDataFetcher({
    ...props, cacheManager, inflightManager, statusManager,
  });

  const bulkFetch = useBulkFetch({ ...props, cacheManager, statusManager });

  const ctxValue = useMemo(() => ({
    ...cacheManager.dataByCategory,
    system: { ...cacheManager.systemDataByCategory },
    config: cacheManager.configObject,
    isLoading: statusManager.isAnyLoading(),
    cacheVersion: cacheManager.cacheVersion,
    activeUserTenant: scopeManager.activeUserTenant,
    getAllItems, getSystemItems, getAssignedItems,
    getCachedData: cacheManager.getCachedData,
    updateFrontData: cacheManager.updateFrontData,
    attachItemToFrontData: cacheManager.attachItemToFrontData,
    removeItemFromFrontData: cacheManager.removeItemFromFrontData,
    clearCategoryCache: cacheManager.clearCategoryCache,
    getCategoryStatus: statusManager.getStatus,
    bulkFetch,
  }), [/* deps */]);

  return <DashboardDataContext.Provider value={ctxValue}>{props.children}</DashboardDataContext.Provider>;
}
```

Note: `useDataFetcher` is created in this phase — it encapsulates the remaining `getAllItems`, `getSystemItems`, `getAssignedItems` logic and the preload-system-categories effect (the last pieces still inline in the provider after phases 2-5).

### Also in this phase
- Delete `DashboardDataContextProvider.backup.tsx` if it exists
- Update `Dashboard_Context_State_Machine.md` to reflect completed refactoring
- Update `packages/base-dashboard/README.md` with the new hook architecture

### Backward compatibility
Context value shape identical. All 46 consumer files work without changes. `DashboardDataContext` and `DashboardDataContainer` exports unchanged.

### Tests — `src/__tests__/DashboardDataContainer.integration.test.ts`

Integration test that validates the composed provider behaves identically to the original monolith:

```typescript
describe("DashboardDataContainer (integration)", () => {
  // Wrap provider with renderHook, mock getCall globally

  it("exposes all expected context keys", () => {
    // Render provider → verify context value has all required keys:
    // getAllItems, getSystemItems, getAssignedItems, getCachedData,
    // updateFrontData, attachItemToFrontData, removeItemFromFrontData,
    // clearCategoryCache, isLoading, cacheVersion, activeUserTenant,
    // config, system, getCategoryStatus, bulkFetch
  });

  it("getAllItems fetches and caches data", async () => {
    // Mock getCall → call getAllItems("projects") → verify data in context
  });

  it("getAllItems returns cached data on second call", async () => {
    // Call twice → verify getCall called only once
  });

  it("system.* categories route through getSystemItems", async () => {
    // Call getAllItems("system.plans") → verify /api/global/data called
  });

  it("updateFrontData patches item in context and filtered caches", async () => { ... });

  it("attachItemToFrontData prepends new item", async () => { ... });

  it("removeItemFromFrontData removes item from all caches", async () => { ... });

  it("scope change clears non-preserved categories", async () => { ... });

  it("getCategoryStatus returns correct phase after fetch lifecycle", async () => {
    // Call getAllItems → verify: idle → loading → success transitions
  });

  it("isLoading is true while any category is loading", async () => { ... });

  it("concurrent requests for different categories don't interfere", async () => {
    // Fetch projects and tasks simultaneously → verify both resolve independently
  });
});
```

### Verification
- `npx vitest run` — all tests pass (unit + integration)
- Manual full regression: navigate all dashboard pages, create/edit/delete items, switch tenants
- Manual: WebSocket updates still work (RealtimeDashboardBridge calls cache mutation methods)
- Manual: prefetch utility still works (calls `getAllItems` with same signature)
- Manual: `useWidgetData` and `useRelatedItemsData` hooks work unchanged

---

## Phase Dependency Graph

```
Phase 1 (types) ──→ Phase 2 (cache + inflight) ──→ Phase 3 (status machine) ──┬──→ Phase 4 (scope)
                                                                                ├──→ Phase 5 (bulk fetch)
                                                                                └──→ Phase 6 (thin provider)
```
Phases 4 and 5 can run in parallel after Phase 3. Phase 6 comes last.

---

## Critical Files Reference

| File | Role |
|------|------|
| `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | The monolith being refactored |
| `packages/base-dashboard/src/hooks/useDashboardData.ts` | Main consumer hook (129 lines) |
| `packages/base-dashboard/src/hooks/useWidgetData.ts` | Widget hook with status pattern |
| `packages/base-dashboard/src/hooks/useRelatedItemsData.ts` | Parallel fetch hook |
| `apps/base-app/src/RealtimeDashboardBrige.tsx` | WebSocket bridge → cache mutations |
| `apps/base-app/src/DashboardContext.tsx` | Provider mount point |
| `apps/base-app/src/app/api/getData/route.ts` | Backend data endpoint (reuse for bulk) |
| `packages/helpers/src/prefetchDashboardData.ts` | Prefetch utility |

## Testing Summary

Each phase is gated by its tests passing before moving to the next.

| Phase | Test File(s) | Type | What's Validated |
|-------|-------------|------|-----------------|
| 0 | (infra setup) | — | `vitest run` exits cleanly |
| 1 | `types.test.ts` | Compile-time + smoke | Type exhaustiveness |
| 2 | `cacheKeys.test.ts`, `useCacheManager.test.ts`, `useInflightManager.test.ts` | Unit | Cache CRUD, key determinism, dedup, cleanup |
| 3 | `useCategoryStatus.test.ts` | Unit | All status transitions, invalid transition rejection, `isAnyLoading` derivation |
| 4 | `useScopeManager.test.ts` | Unit + DI mock | Scope clearing, preservation, activeUserTenant lifecycle, onTenantsReady |
| 5 | `useBulkFetch.test.ts`, `getBulkData.test.ts` | Unit + DI mock | Cache skip, per-category status, error isolation, backend permissions |
| 6 | `DashboardDataContainer.integration.test.ts` | Integration | Full provider contract: context shape, fetch→cache→status flow, concurrent requests |

**Test location:** `packages/base-dashboard/src/__tests__/`
**Runner:** `cd packages/base-dashboard && npx vitest run`
**Gate rule:** All tests from current + previous phases must pass before a phase is considered complete.

---

## End-State File Structure

```
packages/base-dashboard/src/
  types/
    dashboard.types.ts          -- Phase 1
    status.types.ts             -- Phase 1
  utils/
    cacheKeys.ts                -- Phase 2
  hooks/
    useCacheManager.ts          -- Phase 2
    useInflightManager.ts       -- Phase 2
    useCategoryStatus.ts        -- Phase 3
    useDataFetcher.ts           -- Phase 6
    useScopeManager.ts          -- Phase 4
    useBulkFetch.ts             -- Phase 5
    useDashboardData.ts         -- existing (minor updates in Phase 3)
    useWidgetData.ts            -- existing (optional update in Phase 3)
    useRelatedItemsData.ts      -- existing (unchanged)
  providers/
    DashboardDataContextProvider.tsx  -- ~150 lines (down from 732)
```
