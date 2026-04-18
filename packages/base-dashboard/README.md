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

This section is populated incrementally by the dashboard-context refactor plan (`plans/refactor-dashboard-data-context-provider.md`). Phase 2 introduces the typed context value; Phase 3 extracts the cache and inflight primitives; Phase 4 adds per-category status; Phase 5 extracts scope and tenant management (below); Phases 6–8 add bulk-fetch, the data fetcher, and the `bulkFetch` / `getCategoryStatus` public APIs.

Current public exports:

- `DashboardDataContainer` — provider component
- `DashboardDataContext` — context object (use `useDashboardData` for consumption)
- `useDashboardData` — primary category data hook
- `useWidgetData` — widget-scoped wrapper over `useDashboardData`
- `useRelatedItemsData` — related-items resolver
- `useBulkFetch` — fires a single POST to `/api/getBulkData` for any uncached, non-inflight categories and writes results into the same cache slots used by `getAllItems` / `getSystemItems` (Phase 7)
- `ctx.bulkFetch(requests)` — identical behavior exposed on the context value; preferred when consumers already have the context in scope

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

### Internal hooks (Phase 3 / 4 / 5 — not exported from the package barrel)

Phases 3–5 extracted the cache, request-deduplication, per-category status, and scope/tenant primitives into four focused hooks used by the provider. They are intentionally **not** exported from `@moix197/dashboard` — the context value is still the sole public contract.

- `useCacheManager(categories, activeTenantId)` — owns `dataByCategory`, `systemDataByCategory`, the filtered-cache `Map`, `cacheVersion`, and the synchronous `dataByCategoryRef` mirror. Exposes `setCategoryData`, `setSystemCategoryData`, `setFilteredData` / `getFilteredData` / `hasFilteredData`, `getCachedData`, `updateFrontData`, `attachItemToFrontData`, `removeItemFromFrontData`, `updateFilteredCachesForItem`, `clearCategoryCache` (returns the list of cleared filtered-cache keys so the caller can also clear their inflight entries), and the scope-change helper `resetOnScopeChange(preserved)` consumed by `useScopeManager`.
- `useInflightManager()` — owns the regular and system inflight `Map`s plus the per-category `lastReqId` counters used by the race-condition guards. Exposes `deduplicateOrRun(key, fn, scope?)`, `nextRequestId(category, scope?)`, `isCurrentRequest(category, id, scope?)`, `clearInflight(category?)` (resets `lastReqId` for the cleared category so the race-guard starts fresh), and `clearInflightKey(key)` for single-key eviction driven by `clearCategoryCache`. `clearInflightKey` is intentionally cross-scope — regular and system cache keys use distinct namespaces so a delete against the other map is a safe no-op.
- `useCategoryStatus()` — owns the per-cache-key `Map<string, CategoryStatus>` that drives the context's `isLoading` and the additive `getCategoryStatus` consumer API. Exposes `getStatus(key)` (returns `{ phase: "idle" }` for unknown keys), `dispatch(key, action)` (applies the pure `getNextState` reducer — invalid transitions such as stale-reqId `FETCH_SUCCESS` or `FETCH_SUCCESS` against an `invalidated` phase are silently dropped), `isAnyLoading()`, and `resetAll()` (wipes the map — consumed by `useScopeManager`). `getNextState` is exported alongside the hook for pure-function testing.
- `useScopeManager({ scopeKey, activeTenantId, userId, categoryNames, preserveCategories, cacheManager, statusManager, inflightManager, onTenantsReady? })` — owns scope-change cleanup and the `activeUserTenant` side-effect. On every `scopeKey` transition it runs three calls **in order**: (1) `inflightManager.clearInflight()` abandons all in-flight requests for the prior scope, (2) `cacheManager.resetOnScopeChange(preserveCategories)` drops non-preserved category data while preserving `users` / `tenants`, (3) `statusManager.resetAll()` resets the status map. Step (1) must run first — without it, a response for the old tenant can arrive after the switch and write data into the new tenant's cache (cross-tenant leak, not just a correctness issue). Returns `{ activeUserTenant }`; the hook fetches it from `/api/getData` whenever `userId + activeTenantId` change, dedupes same-pair rerenders via an internal ref, and clears the state when either input goes undefined. `onTenantsReady` fires once per `scopeKey` when the `tenants` category's data is present.

#### Architecture — scope-change cleanup ordering

The provider composes these four hooks; `useScopeManager` is the cross-cutting coordinator that wires the security invariant on scope transitions:

```
scopeKey change detected
  ├─ inflightManager.clearInflight()        (1) abandon old-scope requests
  ├─ cacheManager.resetOnScopeChange(...)   (2) drop non-preserved data
  └─ statusManager.resetAll()               (3) reset status map
```

The ordering is an explicit test assertion (`useScopeManager.test.ts` → "cross-scope safety"). Phase 8 adds a matching `isCurrentRequest()` double-guard on the fetcher's cache-write path so stale responses resolving after step (1) are also dropped at write time.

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
