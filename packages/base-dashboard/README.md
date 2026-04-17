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

React hooks in this package are covered with `@testing-library/react`'s `renderHook`. Illustrative pattern (the `useCacheManager` hook referenced below is introduced in Phase 3 of the dashboard-context refactor — substitute any existing hook to run a snippet today):

```typescript
import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useCacheManager } from "../hooks/useCacheManager"; // Phase 3 artifact

describe("useCacheManager", () => {
    it("initializes categories from config", () => {
        const { result } = renderHook(() =>
            useCacheManager([{ name: "tasks", config: {} }]),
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

This section is populated incrementally by the dashboard-context refactor plan (`plans/refactor-dashboard-data-context-provider.md`). Phase 2 introduces the typed context value; Phases 3–8 add extracted hooks (`useCacheManager`, `useInflightManager`, `useCategoryStatus`, `useScopeManager`, `useBulkFetch`, `useDataFetcher`) and the `bulkFetch` / `getCategoryStatus` public APIs.

Current public exports:

- `DashboardDataContainer` — provider component
- `DashboardDataContext` — context object (use `useDashboardData` for consumption)
- `useDashboardData` — primary category data hook
- `useWidgetData` — widget-scoped wrapper over `useDashboardData`
- `useRelatedItemsData` — related-items resolver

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
| `CategoryStatus` | Per-category fetch lifecycle as a discriminated union: `idle \| loading \| success \| error \| invalidated`. **Not** a business status — fetch lifecycle only. Lives in `status.types.ts`, not `@moix197/helpers/statusTypes.ts`. Wired into the runtime in Phase 4. |
| `StatusAction` | Action union dispatched against `CategoryStatus`: `FETCH_START \| FETCH_SUCCESS \| FETCH_ERROR \| INVALIDATE \| SCOPE_RESET`. Wired in Phase 4. |

The context default uses a non-null assertion (`null as unknown as DashboardContextValue`) so consumer destructuring (`const { config, getAllItems } = useContext(DashboardDataContext)`) keeps the same ergonomics it had under the prior `any` typing. Runtime behavior is unchanged — `useDashboardData` still throws when the context is missing.
