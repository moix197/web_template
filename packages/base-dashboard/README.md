# @moix197/dashboard

Dashboard provider, hooks, and UI shells for the config-driven Next.js monorepo. Exposes `DashboardDataContainer` / `DashboardDataContext` and the primary data-access hook `useDashboardData`. All dashboard data fetching in the platform flows through this package — consumers must never issue raw `fetch()` calls for dashboard categories.

## Testing

Tests live in `src/__tests__/**/*.test.{ts,tsx}` and run under Vitest with a jsdom environment (for React hook and component tests).

### Run

```bash
# from repo root
npm run test --workspace=@moix197/dashboard

# or from the package dir
cd packages/base-dashboard
npx vitest run
npx vitest        # watch mode
```

`turbo run test` at the repo root also picks up this package's `test` script automatically.

### Config

`packages/base-dashboard/vitest.config.ts` enables `globals: true`, `environment: "jsdom"`, and collects `src/__tests__/**/*.test.ts` + `*.test.tsx`. V8 coverage reports are written to `coverage/`.

### Hook tests with `renderHook`

React hooks in this package are covered with `@testing-library/react`'s `renderHook`. Example pattern using the `useCacheManager` hook introduced in Phase 3:

```typescript
import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";

// @moix197/base-ui transitively imports @moix197/validation which is not
// resolvable under vitest. Stubbing `mergeObjects` (the only symbol the
// SUT uses from the barrel) keeps the test hermetic.
vi.mock("@moix197/base-ui", () => ({
    mergeObjects: (a: any, b: any) => ({ ...a, ...b }),
}));

import { useCacheManager } from "../hooks/useCacheManager";

describe("useCacheManager", () => {
    it("seeds dataByCategory from the configured categories", () => {
        const { result } = renderHook(() =>
            useCacheManager([{ name: "tasks", config: {} }], "tenant-1"),
        );
        expect(result.current.dataByCategory).toEqual({ tasks: null });
    });
});
```

### Dev dependencies

- `vitest` — test runner
- `jsdom` — DOM implementation for React hook/component tests
- `@testing-library/react` — `renderHook`, `render`
- `@testing-library/jest-dom` — custom DOM matchers (opt-in per test)

## API / Available Methods & Components

This section is populated incrementally by the dashboard-context refactor plan (`plans/refactor-dashboard-data-context-provider.md`). Phase 2 introduces the typed context value; Phase 3 extracts the cache and inflight primitives; Phase 4 adds per-category status; Phase 5 extracts scope and tenant management (below); Phase 6 extracts the shared auth/fetcher layer used by `/api/getData` and `/api/getBulkData`; Phase 7 adds `useBulkFetch` + the `bulkFetch` context method; Phase 8 extracts `useDataFetcher` and collapses the provider to a ~190-line composition with a double-guard on every cache-write path.

Current public exports:

- `DashboardDataContainer` — provider component
- `DashboardDataContext` — context object (use `useDashboardData` for consumption)
- `useDashboardData` — primary category data hook
- `useWidgetData` — widget-scoped wrapper over `useDashboardData` returning `WidgetState` = `{ status: "loading" } | { status: "loaded"; data } | { status: "empty" } | { status: "error"; error }`. The `"error"` variant is returned when the underlying fetch fails — detected by subscribing to `ctx.getCategoryStatus(key)` internally so network failures that never write to the cache still surface as errors instead of leaving the widget in a permanent spinner
- `useRelatedItemsData` — related-items resolver; returns the two group-scoped data maps plus `isLoadingMainRelated` / `isLoadingRegularTab` flags and `mainRelatedError` / `regularTabError` strings. Errors are group-isolated — a rejection in the main-related group never spills into the regular-tab group (see the dedicated section below)
- `useBulkFetch` — fires a single POST to `/api/getBulkData` for any uncached, non-inflight categories and writes results into the same cache slots used by `getAllItems` / `getSystemItems` (Phase 7)
- `ctx.bulkFetch(requests)` — identical behavior exposed on the context value; preferred when consumers already have the context in scope
- `useCategoryStatus(category, filters?, variant?)` — consumer hook that returns the current `CategoryStatus` (`idle | loading | success | error | invalidated`) for a category without requiring callers to construct cache keys or read `tenantId` manually

### Bulk fetch — `/api/getBulkData` + `useBulkFetch` (Phase 7)

**Use when:** a page or tab mounts and needs N categories at once. Replaces N calls to `/api/getData` with a single POST, reducing page-load fan-out to one round-trip.

**Request:**

```typescript
POST /api/getBulkData
{
  activeTenantId: string;                       // must match the session tenant
  requests: Array<{
    category: string;                           // "tasks", "projects", "system.plans", ...
    filters?: string;                           // JSON-stringified filter object
    data?: string;                              // JSON-stringified extra data
    parentCategory?: string;
    parentItemId?: string;
  }>;
}
```

**Response:**

```typescript
{
  err: false;
  result: {
    results: Record<string, {
      value: unknown[];
      allowed: boolean;
      error?: string;                           // "Not authorized" for permission errors
    }>;
  };
}
```

**Security invariants** (enforced by `apps/base-app/src/app/api/getBulkData/route.ts`):

- `requireUserWithRole` is invoked **once** at the top of the handler — the session-resolved `userTenant.tenantId` is the authoritative tenantId for all per-category fetches. Category-level permissions are enforced per-request inside `fetchCategoryData` (Phase 6).
- `body.activeTenantId` must equal the session tenantId. Mismatch throws `Forbidden` — blocks cross-tenant leaks from a tampered client.
- `requests.length > 20` throws — prevents enumeration attacks.
- Per-category permission failures are normalized to `"Not authorized"` in the response so raw error messages from auth helpers never leak.
- `Promise.allSettled` — a single category's failure never blocks the others.
- `system.*` categories are routed to `fetchSystemCategory` (exported from `/api/global/data/route.ts`) — the same allow-list (`plans`, `paymentMethods`, `merchantAccounts`) and `SYSTEM_TENANT_ID` scope used by `GET /api/global/data`. A bulk entry for `system.plans` returns identical rows to a single-category `getSystemItems("plans")` call. Any `system.<notAllowed>` entry surfaces a per-category error without affecting the rest of the batch.

**Frontend behavior:**

- `useBulkFetch({ activeTenantId, cacheManager, statusManager, inflightManager })` returns `(requests) => Promise<void>`.
- For each request, the hook: (1) checks `cacheManager.getCachedData(category, filters)` — skips if present; (2) checks `inflightManager.isInflight(key)` — skips if a single-category fetch is already running; (3) dispatches `FETCH_START` to `statusManager` for the remainder.
- One POST is fired with the surviving requests.
- On success, results are written via `setCategoryData` (unfiltered), `setFilteredData` (filtered), or `setSystemCategoryData` (system.*) — matching the cache slots `getAllItems` / `getSystemItems` use — then `FETCH_SUCCESS` is dispatched per category.
- On error, `FETCH_ERROR` is dispatched per category with the normalized message; cache is never written.
- Cache keys come from the shared `buildCacheKey` utility so a single-category fetch after `bulkFetch` sees the populated cache and short-circuits.

### Consumer hook — `useCategoryStatus` (Phase 2 — migration plan)

**Use when:** a consumer needs to disambiguate "loading" from "errored" for a category fetch, or gate UI on the fetch lifecycle phase (e.g. redirect only on `phase === "success"` + item-not-found, not on network error).

**Signature:**

```typescript
function useCategoryStatus(
    category: string,
    filters?: Record<string, unknown> | null,
    variant?: string,
): CategoryStatus;
```

The returned `CategoryStatus` is a discriminated union (`{ phase: "idle" } | { phase: "loading"; startedAt; reqId } | { phase: "success"; updatedAt } | { phase: "error"; error; failedAt } | { phase: "invalidated" }`) — switch on `.phase` to narrow the variant.

**Parameters:**

- `category` — the config category name (e.g. `"tasks"`, `"system.plans"`).
- `filters` — **must be the exact same filter object passed to `useDashboardData` for the same category**. Key equality depends on matching field names and values. A mismatch returns `idle` forever because the hook reads a different cache slot than the one the fetcher writes to. The utility normalizes `undefined` and `null` identically to `"none"`.
- `variant` — optional segment used by endpoints that return a different shape for the same category (e.g. `"assigned"`). Omit for standard fetches. The `bulkFetch` path does not support the `assigned` variant.

**Example — disambiguate loading from error:**

```typescript
import { useCategoryStatus } from "@moix197/dashboard";

function TasksView() {
    const status = useCategoryStatus("tasks");
    if (status.phase === "loading" || status.phase === "idle") return <Loader />;
    if (status.phase === "error") return <ErrorBanner message={status.error} />;
    // phase === "success" | "invalidated" — render list
    return <TasksList />;
}
```

**Why a public hook and not `ctx.getCategoryStatus` directly:** `ctx.getCategoryStatus(key)` requires the full cache key produced by `buildCacheKey(category, tenantId, filters, variant?)`. Consumers know `category` and `filters` but not `tenantId`, and must not hand-roll keys — the format is an internal detail that changes between refactor phases. `buildCacheKey` is intentionally **not** exported from the barrel. This hook reads `activeTenantId` from context and constructs the key internally.

### Related-items resolver — `useRelatedItemsData` (Phase 4)

**Use when:** a detail-page layout renders items from multiple related categories at once — `showAtMain` / `showAtMainTop` items alongside the active regular tab.

**Signature:**

```typescript
function useRelatedItemsData(
    params: UseRelatedItemsDataParams,
): UseRelatedItemsDataReturn;
```

**Return type:**

| Field | Type | Meaning |
|---|---|---|
| `mainRelatedData` | `Record<string, any[]>` | Per-category arrays for items flagged `showAtMain` / `showAtMainTop`. Loaded only while `activeTab === "general"`. |
| `regularTabData` | `Record<string, any[]>` | Per-category arrays for the currently active regular tab. Accumulates as the user visits tabs — not wiped on tab switch. |
| `isLoadingMainRelated` | `boolean` | `true` while the main-related group is fetching; reset in the `finally` block so a rejection still clears the flag. |
| `isLoadingRegularTab` | `boolean` | Same for the regular-tab group. |
| `shouldLoadNested` | `(item) => boolean` | Helper used by recursive consumers to decide whether a nested `RelatedItemWithList` should fetch its own related items (respects `maxDepth` and the circular-reference guard). |
| `mainRelatedError` | `string \| null` | Error message if the `Promise.all` over the main-related group rejects. `null` on the happy path; reset to `null` at the start of every fetch so a subsequent success clears a prior error. |
| `regularTabError` | `string \| null` | Same for the regular-tab fetch. |

**Group-level isolation:** the two groups run in independent `useEffect`s with independent `try/catch/finally` wrappers. A rejection in the main-related group populates `mainRelatedError` but never sets `regularTabError`, and vice versa. The main-related group uses `Promise.all`, so a single item's rejection fails the whole main-related group — partial results are unreliable so the group-level error is surfaced instead of a half-populated `mainRelatedData` map.

### Internal hooks (Phase 3 / 4 / 5 / 8 — not exported from the package barrel)

Phases 3–5 extracted the cache, request-deduplication, per-category status, and scope/tenant primitives into four focused hooks used by the provider. Phase 8 adds `useDataFetcher`, which owns the three data fetchers and the preload-system-categories effect. All five are intentionally **not** exported from `@moix197/dashboard` — the context value is still the sole public contract.

- `useCacheManager(categories, activeTenantId)` — owns `dataByCategory`, `systemDataByCategory`, the filtered-cache `Map`, `cacheVersion`, and the synchronous `dataByCategoryRef` mirror. Exposes `setCategoryData`, `setSystemCategoryData`, `setFilteredData` / `getFilteredData` / `hasFilteredData`, `getCachedData`, `updateFrontData`, `attachItemToFrontData`, `removeItemFromFrontData`, `updateFilteredCachesForItem`, `clearCategoryCache` (returns the list of cleared filtered-cache keys so the caller can also clear their inflight entries), and the scope-change helper `resetOnScopeChange(preserved)` consumed by `useScopeManager`.
- `useInflightManager()` — owns the regular and system inflight `Map`s plus the per-category `lastReqId` counters used by the race-condition guards. Exposes `deduplicateOrRun(key, fn, scope?)`, `nextRequestId(category, scope?)`, `isCurrentRequest(category, id, scope?)`, `clearInflight(category?)` (resets `lastReqId` for the cleared category so the race-guard starts fresh), and `clearInflightKey(key)` for single-key eviction driven by `clearCategoryCache`. `clearInflightKey` is intentionally cross-scope — regular and system cache keys use distinct namespaces so a delete against the other map is a safe no-op.
- `useCategoryStatusManager()` — owns the per-cache-key `Map<string, CategoryStatus>` that drives the context's `isLoading` and the additive `getCategoryStatus` consumer API. Exposes `getStatus(key)` (returns `{ phase: "idle" }` for unknown keys), `dispatch(key, action)` (applies the pure `getNextState` reducer — invalid transitions such as stale-reqId `FETCH_SUCCESS` or `FETCH_SUCCESS` against an `invalidated` phase are silently dropped), `isAnyLoading()`, and `resetAll()` (wipes the map — consumed by `useScopeManager`). `getNextState` is exported alongside the hook for pure-function testing. The consumer-facing `useCategoryStatus` hook above is the public counterpart — it reads from this manager via `ctx.getCategoryStatus` without exposing `buildCacheKey` or `tenantId` to callers.
- `useScopeManager({ scopeKey, activeTenantId, userId, categoryNames, preserveCategories, cacheManager, statusManager, inflightManager, onTenantsReady? })` — owns scope-change cleanup and the `activeUserTenant` side-effect. On every `scopeKey` transition it runs three calls **in order**: (1) `inflightManager.clearInflight()` abandons all in-flight requests for the prior scope, (2) `cacheManager.resetOnScopeChange(preserveCategories)` drops non-preserved category data while preserving `users` / `tenants`, (3) `statusManager.resetAll()` resets the status map. Step (1) must run first — without it, a response for the old tenant can arrive after the switch and write data into the new tenant's cache (cross-tenant leak, not just a correctness issue). Returns `{ activeUserTenant }`; the hook fetches it from `/api/getData` whenever `userId + activeTenantId` change, dedupes same-pair rerenders via an internal ref, and clears the state when either input goes undefined. `onTenantsReady` fires once per `scopeKey` when the `tenants` category's data is present.
- `useDataFetcher({ activeTenantId, preserveCategories, preloadSystemCategories, cacheManager, inflightManager, statusManager })` — owns the three data fetchers (`getAllItems`, `getSystemItems`, `getAssignedItems`) and the preload-system-categories effect that fires once per `preloadSystemCategories` change. Each fetcher delegates to an out-of-component helper (`fetchSystemCategory`, `runGetAllFetch`, `runAssignedFetch`) so the `useCallback` body stays declarative and the pure helpers can be unit-tested in isolation. Reads the stable `buildCacheKey` from `useCacheManager` so dedup keys match `useBulkFetch` exactly.

#### Architecture — scope-change cleanup ordering

The provider composes these five hooks; `useScopeManager` is the cross-cutting coordinator that wires the security invariant on scope transitions:

```
scopeKey change detected
  ├─ inflightManager.clearInflight()        (1) abandon old-scope requests
  ├─ cacheManager.resetOnScopeChange(...)   (2) drop non-preserved data
  └─ statusManager.resetAll()               (3) reset status map
```

The ordering is an explicit test assertion (`useScopeManager.test.ts` → "cross-scope safety"). Phase 8 adds a matching `isCurrentRequest()` double-guard on the fetcher's cache-write path so stale responses resolving after step (1) are also dropped at write time.

#### Thin provider composition (Phase 8)

The provider file `src/providers/DashboardDataContextProvider.tsx` is **190 lines** of pure composition — it owns no fetch, cache, or status state of its own. It wires the five hooks into a single stable context value:

```
DashboardDataContainer(props)
  ├─ cacheManager     = useCacheManager(config.categories, activeTenantId)
  ├─ inflightManager  = useInflightManager()
  ├─ statusManager    = useCategoryStatusManager()
  ├─ useScopeManager({ scopeKey, ..., cacheManager, statusManager, inflightManager })
  │     → { activeUserTenant }
  ├─ useDataFetcher({ activeTenantId, ..., cacheManager, inflightManager, statusManager })
  │     → { getAllItems, getSystemItems, getAssignedItems }
  ├─ useBulkFetch({ activeTenantId, cacheManager, statusManager, inflightManager })
  │     → bulkFetch
  ├─ clearCategoryCache = useCallback(wraps cacheManager.clearCategoryCache,
  │                       also evicts matching inflight keys)
  ├─ isLoading = statusManager.isAnyLoading()    // boolean primitive, NOT a ref
  └─ ctxValue  = useMemo(shape from CONTEXT_SHAPE_SNAPSHOT, [explicit deps])
```

Implementation invariants enforced at this boundary (see `CONTEXT_SHAPE_SNAPSHOT` at the top of the provider file):

- **`isLoading` is derived as a boolean primitive before `useMemo`.** Passing `statusManager.isAnyLoading` as a function reference in the dep array would pin the memo (identity never changes) and the context value would not recompute when loading flips.
- **Every function placed in the ctx value is `useCallback`-wrapped in its origin hook** with explicit deps, and every callback appears by name in the provider's memo dep array. Zero `[/* deps */]` placeholders anywhere in the composition.
- **`clearCategoryCache` is wrapped at the provider layer**, not in `useCacheManager`. The provider's wrapper evicts matching inflight-map entries after the cache clear so a re-issued fetch doesn't dedupe against the stale inflight promise (pre-extraction "clear then refetch" behavior preserved).

#### Double-guard pattern (Phase 8)

`useDataFetcher` applies a two-stage guard to every cache-write path so a stale response resolving after a scope change or `INVALIDATE` dispatch can never write into the wrong cache slot.

- **Guard 1 — `useCategoryStatus` reducer** (added in Phase 4): `dispatch(key, { type: "FETCH_SUCCESS", reqId })` is silently dropped when the action's `reqId` does not match the current loading `reqId` or when the current phase is `invalidated`. Prevents a stale success from flipping the status machine back into `success`.
- **Guard 2 — explicit `isCurrentRequest()` check** (added in Phase 8, before every `setCategoryData` / `setSystemCategoryData` / `setFilteredData` call): compares the fetcher's captured `reqId` against `inflightManager.lastReqId[category]`. If superseded, the fetcher returns `{ data: [], metadata: { allowed: false } }` and dispatches `FETCH_ERROR{ error: "superseded" }` instead of writing. The matching error-path guard in the `catch` block blocks a stale rejection from dispatching `FETCH_ERROR` over the current request's state.

Guard 1 alone is insufficient: the reducer only blocks the status dispatch — it does not block the cache write. Guard 2 alone would leave the status machine in `loading` forever on stale responses. Both are required. Coverage: `__tests__/DashboardDataContainer.integration.test.tsx` → "stale response after scope change does NOT write to new-scope cache".

### Integration test — `DashboardDataContainer.integration.test.tsx`

Phase 8 adds the first full-provider integration test (`src/__tests__/DashboardDataContainer.integration.test.tsx`, 13 scenarios). It renders the real `DashboardDataContainer` with a test `useContext` consumer, mocks `@moix197/base-ui` at module scope (`getCall`, `postCall`, `mergeObjects`), and asserts on observable context behavior — cache hits, scope-change eviction, status transitions, concurrent fetches, the stale-response double-guard, `clearCategoryCache` → refetch, and `bulkFetch` integration. It is the contract test for the Phase 2 `CONTEXT_SHAPE_SNAPSHOT` — every key documented there is asserted present.

`packages/base-dashboard/vitest.config.ts` sets `esbuild: { jsx: "automatic" }` so JSX in the provider compiles under vitest without an explicit `import React` (the Next.js build uses the automatic runtime, and the provider source intentionally does not import React).

### Utilities

- `buildCacheKey(category, tenantId, filters, variant?)` (`src/utils/cacheKeys.ts`) — deterministic, sort-stable cache key. Filters with the same keys in any property order produce the same key, so semantically-equivalent requests share a dedup slot. The optional `variant` segment (e.g. `"assigned"`) partitions keys for endpoints that return a different shape for the same category/filters.

### Types (introduced in Phase 2)

All types are exported from `@moix197/dashboard` (re-exported from `src/providers/DashboardDataContextProvider`). They live in `src/types/dashboard.types.ts` and `src/types/status.types.ts`.

| Type | Purpose |
|---|---|
| `DashboardContextValue` | Snapshot of the value exposed by `DashboardDataContext.Provider`. Preserves the dynamic `[category: string]: any` index signature so existing consumers keep working unchanged. |
| `FetchResult<T>` | Standard fetcher return shape: `{ data: T; metadata: { allowed: boolean } }`. |
| `DashboardConfig` | Shape of the `config` prop passed to `DashboardDataContainer`: `{ categories, apiEndpoints? }`. |
| `DashboardCategoryEntry` | Element type of `DashboardConfig.categories`: `{ name: string; config: any }`. |
| `DashboardProps` | Full prop signature of `DashboardDataContainer`. |
| `ParentContext` | Optional `{ parentCategory?, parentItemId? }` argument to `getAllItems` for nested-array fetches. |
| `CacheKey` | String alias used by future cache/fetcher hooks. |
| `CategoryStatus` | Per-category fetch lifecycle as a discriminated union: `idle \| loading \| success \| error \| invalidated`. **Not** a business status — fetch lifecycle only. Lives in `status.types.ts`, not `@moix197/helpers/statusTypes.ts`. Wired into the runtime in Phase 4 via `useCategoryStatus` and exposed to consumers as `ctx.getCategoryStatus(key)`. |
| `StatusAction` | Action union dispatched against `CategoryStatus`: `FETCH_START \| FETCH_SUCCESS \| FETCH_ERROR \| INVALIDATE \| SCOPE_RESET`. Consumed by the pure `getNextState` reducer in `useCategoryStatus`. |

The context default uses a non-null assertion (`null as unknown as DashboardContextValue`) so consumer destructuring (`const { config, getAllItems } = useContext(DashboardDataContext)`) keeps the same ergonomics it had under the prior `any` typing. Runtime behavior is unchanged — `useDashboardData` still throws when the context is missing.
