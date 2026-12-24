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

## API / Available Methods & Components

### `GeneralTab` — generic form-section header-actions capability

`GeneralTab` supports a config-driven dropdown of action buttons rendered inside a form section's `SectionBorder` header via the `headerContent` ReactNode slot.

#### How it works

When `config[category].forms.update.headerActions` is a non-empty array **and** `existingValues._id` is truthy, `GeneralTab` renders a `<QuickMenuWithIcons>` element and passes it as `headerContent` to `<PersistentSection>`, which forwards it to `SectionBorder`. The action descriptors use the same shape as `related[].customActions` — `showWhen`, `actionType`, `fieldToUpdate`, `confirmModal`, etc.

#### Config opt-in (zero component changes)

```ts
// In any config file — e.g., apps/base-app/src/data/config/widgets.ts
forms: {
    update: {
        headerActions: [
            {
                actionType: "updateField",
                title: "Approve",
                icon: "FaCheck",
                fieldToUpdate: "status",
                newValue: "approved",
                showWhen: { field: "status", in: ["pending", "reviewing"] },
            },
        ],
        values: [ ... ],
    },
},
```

Adding header actions to any future config requires **only a config edit** — zero changes to `GeneralTab`, `PersistentSection`, `SectionBorder`, or any shared component.

#### When headerContent is undefined (zero regression for existing categories)

`headerContent` is only set when ALL three conditions hold:
1. `config[category].forms.update.headerActions` is a non-empty array
2. `existingValues._id` is truthy (record exists)
3. At least one action passes its `showWhen` predicate

When any condition is false, `headerContent` is `undefined` and `PersistentSection` renders the section header without any dropdown — identical to today's behavior for every existing category.

#### New prop on `GeneralTab`

```ts
relatedDataByCategory?: Record<string, any>;
// Passed to QuickMenuWithIcons for disable-state evaluation. Defaults to {}.
```

#### Layer distinction

The config key is `headerActions` (mirrors `customActions` terminology). At render time it surfaces via `SectionBorder`'s `headerContent: React.ReactNode` slot — NOT the `headerActions: HeaderAction[]` slot, which accepts a flat array incompatible with a dropdown.

---

### Related lists without live updates

`ArrayList` and `RelatedItemWithList` do not depend on live updates (`NEXT_PUBLIC_REALTIME_DRIVER=none`) to show the person's own work: an added or deleted row shows at once, a changed one when its form closes. The exception is a row changed in place with `showListInput` or `renderGroup`, which no core category uses: it shows after the page is opened again. They clear the cache of the category for that. Do not clear it while a form is open: the list reloads and closes the form.

---

### `RelatedItemWithList` — inline embed: `customActions` row + pending/empty state

When a related entry is rendered in the inline (non-ArrayList) path (`showAsArrayList` absent or `false`), `RelatedItemWithList` now:

1. **Pending/empty state** — if `existingValues` is `null`/`undefined` (no record yet), renders a `<DraftPendingIndicator status={null} />` ("No draft yet") instead of the form. If `existingValues.status` is one of the AI pipeline statuses (`pending`, `classifying`, `building_context`, `generating`, `validating`, `regenerating`), renders `<DraftPendingIndicator status={...} />` ("Draft generating…") instead of the form.

2. **Action bar** — once `existingValues` exists and the status is terminal/actionable (outside the pipeline list), a `<CustomActionButtons>` row is rendered above the form when `customActions` is non-empty.

**Prop:**

```ts
customActions?: any[];  // action definitions from the relatedItem config entry
```

`MainWithTabs` automatically passes `item.customActions || []` down to every `<RelatedItemWithList>` it renders (showAtMainTop, showAtMain, and regular-tab loops).

**`DraftPendingIndicator` component** (`packages/base-dashboard/src/components/lists/DraftPendingIndicator.tsx`):

```tsx
interface DraftPendingIndicatorProps {
    status: string | null;
    locale?: "en" | "es"; // defaults to "en"
}
```

Renders a small inline banner with a spinner when `status` is non-null, or a dashed-border placeholder when `status` is null. Tailwind only.

### `buildUrlParamsFromStorage` — pure spec→localStorage→URLSearchParams mapper

**Use when:** you need to build a `URLSearchParams` from localStorage values described by a `UrlParamSpecMap` spec *outside* of a React component — for example, in a server-side layout that constructs sidebar navigation hrefs before any route mounts.

**Why a separate helper:** `useUrlState` owns hydration *inside* a mounted component (via `useEffect` + `router.replace`). Code that constructs hrefs for many sidebar entries ahead of mount cannot use the hook (it is React-instance-bound). This helper is the single source of truth for the spec→storage→URL-param mapping that both the hook's hydration and the sidebar layout consume.

**Signature:**

```typescript
function buildUrlParamsFromStorage(
    spec: UrlParamSpecMap,
    getStorageValue: (key: string) => string | null,
): URLSearchParams
```

**Parameters:**

- `spec` — the same `UrlParamSpecMap` object passed to `useUrlState`. Only entries with a `localStorage` config are read.
- `getStorageValue` — injected storage accessor. No global `window.localStorage` access — the caller decides the implementation:
  - In `useUrlState`: `(key) => window.localStorage.getItem(key)`
  - In the app's `buildCategoryHref`: the same read, returning `null` when the browser blocks storage
  - It must return the stored text **unparsed**. `getLocalStorage` parses it, so a `record` would be skipped without an error.

**Parsing rules (mirrors `useUrlState`'s mount-time hydration exactly):**

| `kind` | Rule |
|---|---|
| `"string"` / `"enum"` | `JSON.parse(raw)` to unwrap the JSON-encoded primitive, then emit the raw value (`"all"`, not `'"all"'`). Legacy non-JSON values fall back to the raw string |
| `"int"` | `parseInt(raw, 10)`; skip on `NaN` (works for both JSON-encoded `5` and legacy `5` — identical strings) |
| `"record"` | `JSON.parse(raw)`; each entry becomes a top-level URL param; `reserved` keys and empty-string values are excluded; skip on malformed JSON |

**Consumer example — sidebar href builder:**

```typescript
import { buildUrlParamsFromStorage } from "@moix197/dashboard";

const categorySpec = {
    filters: { kind: "record" as const, reserved: ["_sort", "_order", "_offset"], localStorage: { key: `tenant_${tenantId}_category_filters_${category}` } },
    _sort:   { kind: "string" as const, default: "", localStorage: { key: `tenant_${tenantId}_category_sortField_${category}` } },
    _order:  { kind: "enum"   as const, values: ["asc", "desc"], default: "asc", localStorage: { key: `tenant_${tenantId}_category_sortOrder_${category}` } },
};

const params = buildUrlParamsFromStorage(
    categorySpec,
    (key) => window.localStorage.getItem(key),
);
// params is a URLSearchParams ready to append to a href
const href = `/dashboard/${slug}/${category}${params.size ? `?${params}` : ""}`;
```

#### localStorage encoding contract

`useUrlState` and `buildUrlParamsFromStorage` share a single encoding convention with `getLocalStorage` / `setLocalStorage` in `@moix197/helpers`:

- **All values are JSON-encoded in localStorage.** `useUrlState`'s write-back calls `JSON.stringify(value)` for every kind — a string `"all"` is stored as `'"all"'`, an int `5` as `'5'`, a record as `'{...}'`. There is no raw-primitive write path (the prior dual convention — objects stringified, primitives stored raw — caused `JSON.parse` errors on read and is gone).
- **The clear-sentinel is `""`.** When a value is `null` / `undefined`, the writer stores an empty string (NOT `JSON.stringify(null)`, which would produce `"null"`). The reader's `raw === ""` guard treats an empty string as an absent key, so a cleared param emits no URL param and round-trips back to its default.
- **`buildUrlParamsFromStorage` unwraps primitives back to raw before building `URLSearchParams`.** The `string` / `enum` branch `JSON.parse`s the stored value so the URL query string stays raw-primitive — `view=all`, never `view=%22all%22` or `view="all"`. Legacy raw values (written before this convention, e.g. `all` with no quotes) fail `JSON.parse` and fall through to the raw string via an inner `try/catch`, so existing browser state degrades gracefully with no console output.
- **`getLocalStorage` is the sole JSON-parse entry point for reads** (in `useUrlState` hydration and `layout.tsx` href building). It returns the `defaultValue` silently on any parse failure — no new parse utility is introduced anywhere.

Net invariant: localStorage is consistently JSON-encoded for every value type; the URL query string is byte-identical to a raw-primitive encoding.

---

### `useDeferredCommit` — local draft buffer with explicit commit (Phase 2.5)

**Use when:** a UI component needs a local in-progress edit buffer that is committed to the parent explicitly (e.g. a filter panel where the user types and then clicks "Search"). Prevents input flicker caused by controlled inputs being reset to the URL-derived value on every keystroke.

**Pattern:** local `useState` initialized from `externalValue`; a `useEffect` re-syncs the draft whenever `externalValue` changes (external resets win — preset loads, `clearFilters`, deep-link hydration all propagate through). `commit()` fires `onCommit(draft)` once. No timers, no refs — Strict-Mode safe.

**Signature:**

```typescript
function useDeferredCommit<T>(
    externalValue: T,
    onCommit: (value: T) => void,
): { draft: T; setDraft: (value: T) => void; commit: () => void };
```

**Parameters:**

- `externalValue` — the authoritative value from the parent (e.g. `url.values.filters`). Must be a stable reference across renders when the value hasn't changed (use `useMemo` or capture outside the render callback).
- `onCommit` — called with the full draft when `commit()` is invoked (e.g. Search button click, Enter key).

**Returns:**

| Field | Type | Description |
|-------|------|-------------|
| `draft` | `T` | The in-progress local value. Inputs read from this. |
| `setDraft` | `(value: T) => void` | Update the local draft without touching the URL. |
| `commit` | `() => void` | Fire `onCommit(draft)` — the parent handles the URL write. |

**External-reset behavior:** if `externalValue` changes (e.g. a preset is loaded, `clearFilters` empties the URL, or a deep-link hydrates the page), the draft is automatically re-synced to the new value. Uncommitted local changes are discarded — the external value wins.

**Important:** always capture `externalValue` as a stable reference outside the `renderHook`/component callback. Re-creating the object on every render causes the sync `useEffect` to fire on every render (infinite loop). In production, `url.values.filters` is derived from `useMemo` inside `useUrlState` and is therefore referentially stable when the URL params haven't changed.

**Example:**

```tsx
// DataFilter uses this internally:
const { draft, setDraft, commit } = useDeferredCommit(filters, onApply);

// Inputs read from draft — no URL write on keystroke:
<InputText value={draft[field.name] || ""} setValue={(v) => setDraft({ ...draft, [field.name]: v })} />

// Commit on Search button or Enter key:
<SolidButton onClick={commit}>Search</SolidButton>
```

---

### `useUrlState` — declarative URL-as-source-of-truth state (Phase 7.5a)

**Use when:** a page needs to manage a set of URL query-string params as the single source of truth for filter, sort, pagination, and view state — with per-param debouncing, `resetOnChange` cascades, and optional localStorage hydration / write-back.

**Signature:**

```typescript
function useUrlState<Spec extends UrlParamSpecMap>(
    spec: Spec,
): UseUrlStateReturn<Spec>;
```

**Spec format — `UrlParamSpecMap`:**

Each key in the spec object describes one managed URL parameter:

```typescript
interface UrlParamSpec {
    kind: "string" | "enum" | "int" | "record";
    urlKey?: string;           // URL query-string key; defaults to the spec key
    default?: any;             // Returned when the URL key is absent or invalid
    values?: string[];         // For kind "enum": allowed values
    min?: number;              // For kind "int": inclusive minimum
    optional?: boolean;        // For kind "int": return undefined (not default) when absent
    reserved?: string[];       // For kind "record": keys excluded from the returned record
    resetOnChange?: string[];  // Spec keys to reset to their default on any write to this param
    debounce?: number;         // Milliseconds to debounce writes (only respected by setFilter)
    localStorage?: {
        key: string;           // window.localStorage key for hydration and write-back
    };
}
```

**Return type — `UseUrlStateReturn<Spec>`:**

| Field | Type | Description |
|---|---|---|
| `values` | `ValuesFromSpec<Spec>` | Derived values from the current URL, keyed by spec key |
| `hasAnyManagedParam` | `boolean` | `true` when ANY managed param is present in the URL; use to gate default-preset auto-load |
| `set(key, value)` | `void` | Immediately set one named param (no debounce); applies `resetOnChange` cascades |
| `setFilter(name, value)` | `void` | Set a single field on the record-kind param; debounced if the param has `debounce: N`; empty string removes the key from the URL entirely |
| `clearFilters()` | `void` | Immediately clear all record/filter params; applies `resetOnChange` cascades |
| `applyBulk(updates)` | `void` | Write multiple params in one `router.replace`; cancels any pending debounced write |

**Empty-string semantics:** `setFilter(name, "")` removes the URL key entirely — it does NOT set the key to `""`. This is the canonical way to clear an individual filter field.

**localStorage behavior:**
- **Hydration (once on mount):** if ANY managed param is present in the URL at mount time, localStorage is skipped entirely. Otherwise, each param with a `localStorage` config is read from storage and written to the URL in one `router.replace`.
- **Write-back:** every successful `setUrlParams` also persists updated params that have a `localStorage` config to their configured storage keys.

**Minimal consumer example:**

```typescript
import { useUrlState } from "@moix197/dashboard";

const url = useUrlState({
    filters: {
        kind: "record",
        reserved: ["_limit", "_offset", "_sort", "_order", "view", "dateFilter"],
        default: {},
        resetOnChange: ["_offset"],
        debounce: 500,
        localStorage: { key: `tenant_${tenantId}_filters_${category}` },
    },
    sort:   { kind: "string", urlKey: "_sort",  default: "", resetOnChange: ["_offset"] },
    order:  { kind: "enum",   urlKey: "_order", values: ["asc", "desc"], default: "asc", resetOnChange: ["_offset"] },
    view:   { kind: "string", default: "all",   localStorage: { key: `tenant_${tenantId}_view_${category}` } },
    _offset: { kind: "int", default: 0, min: 0 },
});

// Read
console.log(url.values.filters);   // Record<string, any> from URL
console.log(url.values._offset);   // number
console.log(url.hasAnyManagedParam); // boolean — use to gate preset auto-load

// Write — immediate
url.set("sort", "createdAt");       // router.replace: ?_sort=createdAt&_offset=0
url.applyBulk({ filters: { status: "active" }, sort: "title" });

// Write — debounced (500ms), cancels pending timer on each call
url.setFilter("status", "active");  // scheduled; flushes as ?status=active&_offset=0
url.setFilter("status", "");        // removes "status" from the URL

// Clear
url.clearFilters();                 // immediate; removes all non-reserved filter keys
```



This section is populated incrementally by the dashboard-context refactor plan (`plans/refactor-dashboard-data-context-provider.md`). Phase 2 introduces the typed context value; Phase 3 extracts the cache and inflight primitives; Phase 4 adds per-category status; Phase 5 extracts scope and tenant management (below); Phase 6 extracts the shared auth/fetcher layer used by `/api/getData` and `/api/getBulkData`; Phase 7 adds `useBulkFetch` + the `bulkFetch` context method; Phase 8 extracts `useDataFetcher` and collapses the provider to a ~190-line composition with a double-guard on every cache-write path.

Current public exports:

- `DashboardDataContainer` — provider component
- `DashboardSeedContext` — optional `DashboardSeed` (`{ userId, tenantId, lists: SeededList[] }`, `SeededList` = `{ category, filters?, rows }`) read once when `DashboardDataContainer` mounts below it: those lists are in the cache on the first render (server rendering included) and are not fetched. Ignored for another user or tenant, and dropped on a workspace switch like any cached data
- `DashboardDataContext` — context object (use `useDashboardData` for consumption)
- `useDashboardData` — primary category data hook; `DashboardItemSelector` is the type of its `individualItem` argument (a string matches `_id` / `seqId`, a plain object matches its first key's value, `false` / `null` deliver the whole list)
- `WidgetSkeleton` — loading placeholder for widgets; props `variant: "list" | "stat" | "table"`, `rows?` (default 4 for `list`, 3 for `table`)
- `useAssignedItems(category, setData, filters?)` — the category's items assigned to the current user, or to `filters.memberId`; an empty `category` reads nothing. Refetches when the filters' content or `cacheVersion` changes; `setData` must keep its identity between renders. An answer that arrives after the category, filters or `setData` changed is ignored
- **Failed reads**: `ctx.getAllItems` / `getAssignedItems` / `getSystemItems` resolve with `undefined` when the request failed or a newer one replaced it, and `useDashboardData` / `useAssignedItems` then deliver nothing. The failure is in `useCategoryStatus`
- `useCategoryList(category, filters?, { assigned? })` — a list on screen: `{ rows, isCurrent, isPending, failed }`. A failed request is never an empty list: rows already loaded for the same filters stay (with `failed: true`), otherwise `rows` is `null`. While another sort or page loads, the previous rows stay with `isCurrent: false`
- `ListLoadError` — error banner (en/es) with a retry; `hasRows` when rows loaded earlier are still shown
- `ctx.retryFailedLists()` — asks again for the lists on screen whose last request failed; the others are answered from the cache
- `useWidgetData(category, filters?)` — `useCategoryList` as a widget state: `{ status: "loading" } | { status: "loaded"; data; refreshFailed } | { status: "empty"; refreshFailed } | { status: "error" }`
- `useLastRows` — returns `(category, parentId, rows) => rows`: when a read failed (`undefined`), the rows last read for the same parent stay instead of an empty list
- `useRecordLists` — for a page that saves lists kept inside a record: `getRows(recordId, record, name)` answers the rows to change (those saved last, or newer ones the page loaded since), `noteSaved` and `noteLoaded` keep it informed. Quick changes of two fields of one row are then both kept
- `findRow(rows, row, index, count?)` — where a row on the screen is in the saved rows (by `_id`), or `-1`: a row can move between seeing and saving
- `useRelatedItemsData` — related-items resolver; returns the two group-scoped data maps plus `isLoadingMainRelated` / `isLoadingRegularTab` flags and `mainRelatedError` / `regularTabError` strings. Errors are group-isolated — a rejection in the main-related group never spills into the regular-tab group (see the dedicated section below)
- `useBulkFetch` — fires a single POST to `/api/getBulkData` for any uncached, non-inflight categories and writes results into the same cache slots used by `getAllItems` / `getSystemItems` (Phase 7)
- `ctx.bulkFetch(requests)` — identical behavior exposed on the context value; preferred when consumers already have the context in scope
- `useCategoryStatus(category, filters?, variant?)` — consumer hook that returns the current `CategoryStatus` (`idle | loading | success | error | invalidated`) for a category without requiring callers to construct cache keys or read `tenantId` manually
- `prefetchItemBundle(bulkFetch, { category, item, config })` — fire-and-forget hover-prefetch helper that collapses a detail-page warm-up (main item + all `showAtMain` / `showAtMainTop` related entries, including `passedValue`-resolved ones) into a single `bulkFetch` POST. See the dedicated section below.
- `ctx.getItem(category, identifier)` — synchronous item-identity read against the cache-manager's item index (keyed by `_id` or `seqId` within a `(tenantId, category)` namespace). Returns the cached item or `undefined`. Consumed by `useDashboardData`'s detail-page fast path so a hover-warmed item renders without any additional network request.
- `useTenantTimezone()` — returns the active tenant's IANA timezone string, falling back to `"UTC"` when the tenant record is missing or carries no valid timezone. See the dedicated section below.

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
- `system.*` categories are routed to `fetchSystemCategory` (exported from `/api/global/data/systemCategories.ts`) — the same allow-list (`plans`, `paymentMethods`, `merchantAccounts`) and `SYSTEM_TENANT_ID` scope used by `GET /api/global/data`. A bulk entry for `system.plans` returns identical rows to a single-category `getSystemItems("plans")` call. Any `system.<notAllowed>` entry surfaces a per-category error without affecting the rest of the batch.

> **Status lifecycle parity (single-fetch ↔ bulk).** The single-fetch system path — `getSystemItems` → the client-side `fetchSystemCategory` in `useDataFetcher.ts` (distinct from the API-route helper above) — now dispatches the full `FETCH_START` → `FETCH_SUCCESS` / `FETCH_ERROR` lifecycle under the unscoped `system.<cat>` status key, exactly like the bulk path already does. It mirrors `runGetAllFetch`/`applyGetAllResponse`: capture the request id once, dispatch `FETCH_START` before the network call, and dispatch a **terminal** `FETCH_ERROR` on every early-return path (superseded request, `response.err`, or a thrown call) and `FETCH_SUCCESS` after `setSystemCategoryData`. Previously this path wrote no status at all, so a `system.*` category fetched outside a `bulkFetch` stayed stuck on `idle`/`loading`. Single and bulk system fetches are now consistent.

**Frontend behavior:**

- `useBulkFetch({ activeTenantId, cacheManager, statusManager, inflightManager })` returns `(requests) => Promise<void>`.
- For each request, the hook: (1) checks `cacheManager.getCachedData(category, filters)` — skips if present; (2) checks `inflightManager.isInflight(key)` — skips if a single-category fetch is already running, and otherwise **registers the key in the inflight map** via `inflightManager.deduplicateOrRun(key, () => masterPromise)` before the POST is awaited, so a sibling `getAllItems` / `getSystemItems` call for the same key fired in the same commit receives the bulk's pending promise instead of firing its own request; (3) dispatches `FETCH_START` to `statusManager` for the remainder.
- One POST is fired with the surviving requests; each surviving request is represented by its own per-category promise view registered in the inflight map, so each sibling fetcher lookup can resolve independently.
- On success, results are written via `setCategoryData` (unfiltered), `setFilteredData` (filtered), or `setSystemCategoryData` (system.*) — matching the cache slots `getAllItems` / `getSystemItems` use — then `FETCH_SUCCESS` is dispatched per category.
- On error, `FETCH_ERROR` is dispatched per category with the normalized message; cache is never written.
- Cache keys come from the shared `buildCacheKey` utility so a single-category fetch after `bulkFetch` sees the populated cache and short-circuits.

### Performance Patterns — Consumer-side `bulkFetch` pre-warm (Phase 5 — migration plan)

**Use when:** a page or component mounts and fires multiple parallel `useDashboardData` calls for sibling categories that share a tenant scope. A single `ctx.bulkFetch([...])` pre-warms the cache in one POST; the subsequent `useDashboardData` calls read from the warm cache with zero additional network requests.

**Consumer API:** call `bulkFetch` from `useContext(DashboardDataContext)` — not the barrel-exported `useBulkFetch(params)` (which is the internal provider-side factory that requires manager params and is not intended for consumer use).

```typescript
import { useContext, useEffect } from "react";
import { DashboardDataContext } from "@moix197/dashboard";
import type { BulkFetchRequest } from "@moix197/dashboard";

function MyPage({ activeTenantId, optionsCategory }) {
    const { bulkFetch } = useContext(DashboardDataContext);

    useEffect(() => {
        const requests: BulkFetchRequest[] = [
            { category: "system.merchantAccounts" },
            {
                category: "checkoutSessions",
                filters: { status: "pending", billToId: activeTenantId },
            },
        ];
        // Conditional-category guard — skip requests for absent props so the
        // bulk payload never contains a blank category name.
        if (optionsCategory) requests.push({ category: optionsCategory });
        bulkFetch(requests);
    }, [bulkFetch, activeTenantId, optionsCategory]);

    // Sibling useDashboardData calls read from the pre-warmed cache.
    useDashboardData("system.merchantAccounts", setMerchantAccounts, false, null);
    useDashboardData("checkoutSessions", setCheckoutSessions, false, null, {
        status: "pending",
        billToId: activeTenantId,
    });
    // ...
}
```

**Key-equality invariant:** every `bulkFetch` request must produce the same cache key the sibling `useDashboardData` call will read from. The filter object passed to `bulkFetch` must use identical field names and value sources. `buildCacheKey` is sort-stable (`{ a: 1, b: 2 }` and `{ b: 2, a: 1 }` share a slot), and empty objects / null / undefined filters all normalize to `"none"`. A mismatched filter shape produces a different key, the pre-warm misses, and the sibling call fires its own GET as if `bulkFetch` had not run.

**Unstable-filter-reference note:** if a filter object is a new literal on every parent render (common when filters come from props), serialize it in the `useEffect` dep array to prevent the effect from re-running on every render:

```typescript
const extraDataFiltersKey = JSON.stringify(
    componentProps.extraDataFilters ?? null,
);
useEffect(() => {
    // ... assemble requests using componentProps.extraDataFilters ...
    bulkFetch(requests);
    // eslint-disable-next-line react-hooks/exhaustive-deps
}, [bulkFetch, activeTenantId, extraDataFiltersKey]);
```

`bulkFetch` already deduplicates against the cache and the inflight map (a second call with an already-cached or in-flight key is a no-op), so no POST loop occurs even without serialization. Serialization prevents the redundant effect runs — a micro-optimization, not a correctness fix.

**Stable identity:** `ctx.bulkFetch` is `useCallback`-wrapped with `[activeTenantId]` as its only dependency — it reads `cacheManager`, `statusManager`, and `inflightManager` from latest-refs at call time, so cache writes (which mutate `dataByCategory` and bump `cacheVersion`) do not churn its identity. A consumer `useEffect(() => { ctx.bulkFetch([...]) }, [ctx.bulkFetch, ...])` is safe: the effect re-fires only on a real tenant switch, not on every cache mutation inside the current tenant.

**Same category twice:** the answer has one entry per category, so several filters of one category in one `bulkFetch` go out in separate POSTs; an identical request is sent once.

**Inflight-dedup guarantee:** a `getAllItems` / `getSystemItems` call for the same cache key that fires while the bulk POST is pending receives the bulk's pending promise via `inflightManager.deduplicateOrRun` instead of firing its own request. Sibling `useDashboardData` calls mounted in the same commit as the pre-warm `useEffect` therefore consume exactly zero additional GETs — the bulk POST is the only network round-trip.

**When to pre-warm vs leave alone:** pre-warming pays off when a page has 3+ unfiltered-or-predictably-filtered calls on mount. A 2-call page traded for one `useEffect` + dep array + conditional guards typically adds more complexity than the network saving justifies. Filtered calls whose filter values depend on other fetches (e.g. a layout that waits for a session tenant before fetching `userTenants` with `{ userId, tenantId }`) are structurally incompatible: an unfiltered bulk request produces `category::tenant::none` while the filtered sibling reads `category::tenant::{"tenantId":"...","userId":"..."}` — different cache slots entirely.

**Tenant-switch degradation:** `useScopeManager` clears the inflight map and status map on every scope change. A `bulkFetch` in flight when the user switches tenants has its result dropped by the stale-reqId guard; the pre-warm for the new tenant is lost, and child pages fetch individually on the first render after the switch. Accepted trade-off — the alternative (letting stale bulk results write into the new tenant's cache) is a cross-tenant leak.

**Assigned-variant exclusion:** `bulkFetch` does not support the `::assigned::` variant slot used by `getAssignedItems`. Any consumer that reads assigned-category data (e.g. `ctx.getAssignedItems(category, filters)`) must continue to call `getAssignedItems` directly — do not include assigned-variant fetches in the bulk request.

### Helpers — `prefetchItemBundle` (hover-prefetch bundling)

**Use when:** a list view needs a "hover to prefetch" affordance for a single item — the user hovers on a row, and the detail page's main item plus all of its `showAtMain` / `showAtMainTop` related entries need to land in the cache before the user actually clicks.

**Parent scope:** each related request carries `parentCategory: category, parentItemId: item._id` (same as `useRelatedItemsData`), so parent-scoped grants (e.g. tasks → comments for a technician) resolve on prefetch. A denied parent-scoped bulk entry is left uncached (status `invalidated`) instead of being cached as an empty list.

**What it does:** collapses what would otherwise be N parallel `getAllItems` GETs (one for the main item + one per `showAtMain` / `showAtMainTop` related entry) into a single POST to `/api/getBulkData`. For a category with ~6 related items this turns 7 round-trips into 1. Results are written into the same cache slots the detail page reads from, so the subsequent navigation renders with zero additional network requests for those entries.

**Signature:**

```typescript
import { prefetchItemBundle } from "@moix197/dashboard";

prefetchItemBundle(
    bulkFetch: BulkFetchFn,
    options: { category: string; item: any; config: any },
): void;
```

**Parameters:**

- `bulkFetch` — the `ctx.bulkFetch` function read from `DashboardDataContext`. Stable-identity across cache mutations (`useCallback` with `[activeTenantId]`), so it is safe to capture in a hover handler without thrashing.
- `options.category` — the list-row's config category (e.g. `"projects"`, `"visits"`).
- `options.item` — the **full list-row document**, not just `_id`. Used to (a) extract `_id` for the main-item request and (b) resolve `passedValue`-dependent related entries via `getByPath(item, r.passedValue)`.
- `options.config` — the dashboard `config` object (also read from `ctx`). The helper walks `config[category].forms.update.related` to enumerate related entries.

**Fire-and-forget semantics:**

The helper returns `void`, not `Promise<void>`. **Do not await it.** Hover handlers are not `async` and callers must not convert them to `async` to "properly" await this helper. The underlying `bulkFetch` Promise is intentionally discarded — `bulkFetch` itself already swallows per-entry errors and resolves cleanly on transport failure, so there is nothing useful to await. If a malformed config crashes the internal request builders, the helper logs via `console.error` and returns without firing any request (no partial bulk POST).

**`passedValue` resolution at hover time:**

Related entries that declare a `passedValue` are resolved against the list-row `item` via `getByPath(item, r.passedValue)`. The list row and the detail page's `parentItemData` are the same document in this codebase, so the resolved filter value matches the filter the detail page will build in `useRelatedItemsData` — cache keys align and the detail page reads from the warm cache with zero additional network requests for those entries.

**Projection-coupling caveat:** this assumes list queries return every field any `passedValue` references. If a category adds a list projection that drops a `passedValue`-referenced field, `getByPath` returns `undefined` (or empty string) and the helper **skips that entry** rather than falling back to `item._id`. Falling back would produce a cache key that doesn't match what the detail page computes from the full document, wasting the bulk slot. Missing a prefetch entry is strictly cheaper than a stored-but-never-read cache entry — the detail page still falls through to an individual `getAllItems` GET for the missed entry, no regression vs. not having the prefetch at all.

**`aditionalDataForFetching`:** the helper reads this field verbatim from the config. The name is a codebase typo — **do not correct it.** Correcting it would silently break every config that uses the field.

**Example callsite:**

```typescript
import { useContext } from "react";
import { DashboardDataContext, prefetchItemBundle } from "@moix197/dashboard";

function QuickMenu({ category, item }) {
    const { bulkFetch, config } = useContext(DashboardDataContext);

    const handleItemPrefetch = () => {
        if (!category || !item?._id) return;
        prefetchItemBundle(bulkFetch, { category, item, config });
    };

    return <button onMouseEnter={handleItemPrefetch} /* … */ />;
}
```

**Current callsites:** `packages/base-dashboard/src/components/tabs/MainWithTabs.tsx` (`handleItemPrefetch` — tab-link hover) and `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx` (`handleItemPrefetch` — edit-button hover). Cache writes also land in the item-identity-aware index described under `useCacheManager` below, so the detail page's synchronous `ctx.getItem` fast path reads them without firing any additional request.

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

**System categories (`system.*`) key the STATUS map on the unscoped `system.<cat>` form.** `system.*` data is global (not tenant-scoped) and lives in the `SYSTEM_TENANT_ID` scope, so its status is the same regardless of which tenant is active. `buildCacheKey` therefore returns the category verbatim for any `"system."`-prefixed category — `buildCacheKey("system.plans", tenantId, filters)` is just `"system.plans"`, with no `::<tenant>::<filter>` segment. Consumers still call the hook with the **full** prefix, `useCategoryStatus("system.plans")`, and it resolves the same `"system.plans"` key that both the bulk path (`useBulkFetch`) and the single-fetch path (`getSystemItems` → `fetchSystemCategory`) write to. This unscoped-key unification is what lets a `system.*` status actually transition out of `idle` — previously the reader built a tenant-scoped key that no writer ever matched, so the phase stayed `idle` forever (the bug behind the Subscription Plan tab's infinite spinner).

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

- `useCacheManager(categories, activeTenantId)` — owns `dataByCategory`, `systemDataByCategory`, the filtered-cache `Map`, the item-identity index `Map` (Phase 3.6), `cacheVersion`, and the synchronous `dataByCategoryRef` mirror. Exposes `setCategoryData`, `setSystemCategoryData`, `setFilteredData` / `getFilteredData` / `hasFilteredData`, `getCachedData`, `putItems` / `getItem` (see "Item-identity-aware cache index" below), `updateFrontData`, `attachItemToFrontData`, `removeItemFromFrontData`, `updateFilteredCachesForItem`, `clearCategoryCache` (returns the list of cleared filtered-cache keys), and the scope-change helper `resetOnScopeChange(preserved)` consumed by `useScopeManager`.
- `useInflightManager()` — owns the regular and system inflight `Map`s plus the id of the current request **per cache key**, used by the race-condition guards (per key, so quickly switching sort or page A → B → A does not outdate the shared request for A). Ids come from one counter that never restarts, so an abandoned request is never current again, not even after a workspace switch. Exposes `deduplicateOrRun(key, fn, scope?)`, `nextRequestId(key, scope?)`, `isCurrentRequest(key, id, scope?)`, `clearInflight(category?)`, `supersedeCategory(category)` (used by `clearCategoryCache`: abandons the category's tenant-scoped requests under way and returns their keys) and `markAnswered(category, id)` (false when a later request of the category answered first; the fetchers then leave the shared item index alone).
- `useCategoryStatusManager()` — owns the per-cache-key `Map<string, CategoryStatus>` that drives the context's `isLoading` and the additive `getCategoryStatus` consumer API. Exposes `getStatus(key)` (returns `{ phase: "idle" }` for unknown keys), `dispatch(key, action)` (applies the pure `getNextState` reducer — invalid transitions such as stale-reqId `FETCH_SUCCESS` or `FETCH_SUCCESS` against an `invalidated` phase are silently dropped), `isAnyLoading()`, and `resetAll()` (wipes the map — consumed by `useScopeManager`). `getNextState` is exported alongside the hook for pure-function testing. The consumer-facing `useCategoryStatus` hook above is the public counterpart — it reads from this manager via `ctx.getCategoryStatus` without exposing `buildCacheKey` or `tenantId` to callers.
- `useScopeManager({ scopeKey, activeTenantId, userId, categoryNames, preserveCategories, cacheManager, statusManager, inflightManager, onTenantsReady? })` — owns scope-change cleanup and the `activeUserTenant` side-effect. On every `scopeKey` transition, and when `activeTenantId` changes from one tenant to another (the app resolves it a render after the slug), it runs, in a layout effect so that it precedes the requests children make for the new scope, three calls **in order**: (1) `inflightManager.clearInflight()` abandons all in-flight requests for the prior scope, (2) `cacheManager.resetOnScopeChange(preserveCategories)` drops non-preserved category data while preserving `users` / `tenants`, (3) `statusManager.resetAll()` resets the status map. Step (1) must run first — without it, a response for the old tenant can arrive after the switch and write data into the new tenant's cache (cross-tenant leak, not just a correctness issue). Returns `{ activeUserTenant }`; the hook fetches it from `/api/getData` whenever `userId + activeTenantId` change, dedupes same-pair rerenders via an internal ref, and clears the state when either input goes undefined. `onTenantsReady` fires once per `scopeKey` when the `tenants` category's data is present.
- `useDataFetcher({ activeTenantId, preserveCategories, preloadSystemCategories, cacheManager, inflightManager, statusManager })` — owns the three data fetchers (`getAllItems`, `getSystemItems`, `getAssignedItems`) and the preload-system-categories effect that fires once per `preloadSystemCategories` change. Each fetcher delegates to an out-of-component helper (`fetchSystemCategory`, `runGetAllFetch`, `runAssignedFetch`) so the `useCallback` body stays declarative and the pure helpers can be unit-tested in isolation. Reads the stable `buildCacheKey` from `useCacheManager` so dedup keys match `useBulkFetch` exactly. Reads `configObject` from `cacheManager` to resolve per-category `dataSource` overrides via the pure helper `getDataSourceUrl(configObject, category, action)` — when a category config declares `dataSource.getAll`, `getAllItems` passes that URL to `runGetAllFetch` instead of the default `/api/getData`. System categories are unaffected (they exit through `getSystemItems` before `runGetAllFetch` is reached).

#### Item-identity-aware cache index (Phase 3.6)

`useCacheManager` maintains a second cache — an **item index** — alongside the filtered-cache `Map`. It exists so that a detail-page consumer can read a single item synchronously without walking a full list.

- **Keying:** each indexed item lives under a composite string key of the form `${activeTenantId}::${category}::_id::${_id}` and, when present, `${activeTenantId}::${category}::seqId::${seqId}`. Both keys point to the same item reference, so `ctx.getItem(category, "<_id>")` and `ctx.getItem(category, "<seqId>")` return the identical object. The prefixes prevent collision when an `_id` string happens to look like another item's `seqId`.
- **Scoping:** tenant + category + identifier is the full namespace. **System categories are not indexed** — they have no tenant scoping and no dashboard flow navigates them by identity. Cross-tenant leakage is impossible: the `activeTenantId` segment partitions the keyspace.
- **Write-through:** the three fetcher write paths (`useDataFetcher.applyGetAllResponse`, `useDataFetcher.applyAssignedResponse`, `useBulkFetch.writeResultToCache`) all call `cacheManager.putItems(category, items)` after the primary list/filter cache write, so every server round-trip that returns tenant-scoped items populates the index. `putItems` also runs on `attachItemToFrontData` (create) and `updateFrontData` (update) — the index stays coherent with the mutation paths.
- **Invalidation parity:** `removeItemFromFrontData` deletes both keys, `updateFrontData` re-indexes the merged item (and evicts the old `seqId` slot if `seqId` changed), `resetOnScopeChange` clears the entire index on tenant switch, and `clearCategoryCache` prefix-scans and drops the target category's entries only. A stale or deleted item cannot be served by `getItem`.
- **Consumer contract:** `ctx.getItem(category, identifier)` is the public read; `putItems` is internal (write sites already hold the `cacheManager` reference directly). `useDashboardData` consults `getItem` synchronously before the async `getAllItems` path when `individualItem` is a non-empty string with no filters/sorting — on hit it calls `setData(item)` and skips the fetch; on miss it falls through to the existing full-list + client-side-find path, preserving the pre-3.6 behavior as defense-in-depth. `prefetchItemBundle` is the primary write driver for this fast path via hover-prefetch.
- **Last-write-wins on `seqId` collision:** two items sharing a `seqId` within the same `(tenant, category)` is a data-integrity bug. In `NODE_ENV !== "production"` the collision is surfaced via `console.warn` (comparing by `_id` — re-indexing the same logical item with a fresh object from a refetch is NOT a collision); production stays silent. The later write overwrites the earlier one.

#### Architecture — scope-change cleanup ordering

The provider composes these five hooks; `useScopeManager` is the cross-cutting coordinator that wires the security invariant on scope transitions:

```
scopeKey or activeTenantId change detected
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
  │                       also abandons the category's requests)
  ├─ isLoading = statusManager.isAnyLoading()    // boolean primitive, NOT a ref
  └─ ctxValue  = useMemo(shape from CONTEXT_SHAPE_SNAPSHOT, [explicit deps])
```

Implementation invariants enforced at this boundary (see `CONTEXT_SHAPE_SNAPSHOT` at the top of the provider file):

- **`isLoading` is derived as a boolean primitive before `useMemo`.** Passing `statusManager.isAnyLoading` as a function reference in the dep array would pin the memo (identity never changes) and the context value would not recompute when loading flips.
- **Every function placed in the ctx value is `useCallback`-wrapped in its origin hook** with explicit deps, and every callback appears by name in the provider's memo dep array. Zero `[/* deps */]` placeholders anywhere in the composition.
- **`clearCategoryCache` is wrapped at the provider layer**, not in `useCacheManager`. The provider's wrapper also abandons the category's requests under way (`supersedeCategory`) and marks them `invalidated`: a re-issued fetch doesn't dedupe against them, and their older rows never fill the cache again.

#### Double-guard pattern (Phase 8)

`useDataFetcher` applies a two-stage guard to every cache-write path so a stale response resolving after a scope change or `INVALIDATE` dispatch can never write into the wrong cache slot.

- **Guard 1 — `useCategoryStatus` reducer** (added in Phase 4): `dispatch(key, { type: "FETCH_SUCCESS", reqId })` is silently dropped when the action's `reqId` does not match the current loading `reqId` or when the current phase is `invalidated`. Prevents a stale success from flipping the status machine back into `success`.
- **Guard 2 — explicit `isCurrentRequest()` check** (added in Phase 8, before every `setCategoryData` / `setSystemCategoryData` / `setFilteredData` call): compares the fetcher's captured `reqId` against the current request of its cache key in `inflightManager`. If superseded, the fetcher returns `{ data: [], metadata: { allowed: false } }` and dispatches `FETCH_ERROR{ error: "superseded" }` instead of writing. The matching error-path guard in the `catch` block blocks a stale rejection from dispatching `FETCH_ERROR` over the current request's state.

Guard 1 alone is insufficient: the reducer only blocks the status dispatch — it does not block the cache write. Guard 2 alone would leave the status machine in `loading` forever on stale responses. Both are required. Coverage: `__tests__/DashboardDataContainer.integration.test.tsx` → "stale response after scope change does NOT write to new-scope cache".

### Integration test — `DashboardDataContainer.integration.test.tsx`

Phase 8 adds the first full-provider integration test (`src/__tests__/DashboardDataContainer.integration.test.tsx`, 13 scenarios). It renders the real `DashboardDataContainer` with a test `useContext` consumer, mocks `@moix197/base-ui` at module scope (`getCall`, `postCall`, `mergeObjects`), and asserts on observable context behavior — cache hits, scope-change eviction, status transitions, concurrent fetches, the stale-response double-guard, `clearCategoryCache` → refetch, and `bulkFetch` integration. It is the contract test for the Phase 2 `CONTEXT_SHAPE_SNAPSHOT` — every key documented there is asserted present.

`packages/base-dashboard/vitest.config.ts` sets `esbuild: { jsx: "automatic" }` so JSX in the provider compiles under vitest without an explicit `import React` (the Next.js build uses the automatic runtime, and the provider source intentionally does not import React).

### `useUserPreferences` — sparse server-side box state (Phase 3 fix)

**Use when:** reading or writing the user's per-box collapsed/expanded state from the server document. Consumed directly by `DashboardWidgets` — do not call this hook from individual widget components.

**Signature:**

```typescript
function useUserPreferences(): {
    preferences: UserPreferences;
    isLoading: boolean;
    updatePreference: (patch: PreferencePatch) => Promise<void>;
}
```

**`isLoading`:** `true` while the initial fetch is still in flight (`data === null`). Once resolved, `isLoading` is always `false`.

**`updatePreference(patch: PreferencePatch)`:**

Accepts a `PreferencePatch` from `@moix197/helpers` — a superset of `BoxPatch` that handles both box-state toggles and scalar preferences (`theme`, `locale`):

```typescript
type PreferencePatch =
    | { path: string; value: unknown; unset?: never }  // set → store value at path
    | { path: string; unset: true;  value?: never }    // unset → remove key
```

Build box patches with `buildBoxPatch(sectionId, closed)`. Scalar
preference patches (theme / locale) come from the config-driven settings form
via `buildPreferencePatchFromFormData` — see the settings-page section below:

```typescript
import { buildBoxPatch } from "@moix197/helpers";

// User closes a box:
const patch = buildBoxPatch(sectionId, true);   // { path: "boxes.<id>", value: false }

// User opens a box:
const patch = buildBoxPatch(sectionId, false);  // { path: "boxes.<id>", unset: true }

// Scalar preference (theme / locale): { path: "theme", value: "dark" }
// produced by buildPreferencePatchFromFormData from the BasicForm cb.
```

**Behavior rules:**

| Condition | Result |
|---|---|
| `isLoading === true` | Call is silently dropped. Not queued. |
| `data.length === 0` + unset-patch | No-op — open is the implicit default, no document created. |
| `data.length === 0` + set-patch (`value: false`) | One POST `/api/create` with `boxes: { <id>: false }` and no extra keys. |
| `data.length > 0` + set-patch | `optimisticUpdate` → PATCH `/api/update`; key set to `false`. |
| `data.length > 0` + unset-patch | `optimisticUpdate` → PATCH `/api/update`; key removed from `boxes`. |

**Sparse storage contract:**

- Only **closed** boxes are ever stored. The value is always `false`; `true` is never written.
- **Open** state is implicit: a missing key = open. `getBoxState(preferences, boxId)` returns `true` (open) when the key is absent.
- Re-opening a box removes the key rather than writing `true`, keeping the document minimal.
- A new user opening boxes produces **zero API calls** — no document is created until the first close.

**DashboardWidgets wiring:**

```typescript
const onPersistState = useCallback(
    (sectionId: string, isOpen: boolean) => {
        // isOpen = new expanded state from SectionBorder's handleOpenChange.
        // closed = !isOpen → buildBoxPatch(sectionId, !isOpen).
        const patch: BoxPatch = buildBoxPatch(sectionId, !isOpen);
        updatePreference(patch);
    },
    [updatePreference],
);
```

---

### User Preferences settings page (config-driven)

**Page:** `apps/base-app/src/app/dashboard/[tenantSlug]/settings/preferences/page.tsx`.

The preferences settings page is **config-driven**. It renders `BasicForm`
(from `@moix197/forms`) with `operationType="update"`, sourcing its field
definitions from the locale-resolved `userPreferences` config
(`config.userPreferences.forms.update.values`, read from
`DashboardDataContext`). Theme and Locale are declared as nested `select`
fields (`preferences.theme`, `preferences.locale`) whose options live inline in
the config — the config is the single source of truth, so there are no
hardcoded `THEME_OPTIONS` / `LOCALE_OPTIONS` constants in the page.

**Per-field write path:** the form `cb` routes each per-field change through
`useUserPreferences().updatePreference`, using the
`buildPreferencePatchFromFormData` adapter (from `@moix197/helpers`) to
translate `BasicForm`'s per-field partial — a flat dot-path key for select
inputs, e.g. `{ "preferences.theme": "dark" }` — into a preferences-relative
`PreferencePatch` (`{ path: "theme", value: "dark" }`). Because the write
flows through the same `useDashboardData("userPreferences")` cache that
`ThemeSyncer` reads, theme/locale changes apply **live** (no reload).

```typescript
import { buildPreferencePatchFromFormData } from "@moix197/helpers";

// BasicForm cb receives a per-field partial keyed by the field's dot-path:
const cb = (formData: Record<string, unknown>) => {
    const patch = buildPreferencePatchFromFormData(formData);
    // { "preferences.theme": "dark" } → { path: "theme", value: "dark" }
    if (patch) updatePreference(patch);
};
```

**Caveat — nested `select` server-side validation is NOT enforced.** The
validation engine skips nested dot-path fields (a known platform gap), so
out-of-set values from a hand-crafted (non-UI) PATCH are not rejected. The UI
dropdown constrains input client-side, so the gap is not reachable through the
page itself. The engine fix is tracked as a follow-up plan (nested dot-path
config field validation).

---

### `PersistentSection` — DB-backed collapsible section

**Use when:** rendering a collapsible category-page box whose collapse state
should persist to the server `userPreferences` document (cross-device) instead
of localStorage. A thin wrapper over `SectionBorder` that owns the controlled-
persistence plumbing.

**Signature:**

```typescript
type PersistentSectionProps =
    Omit<SectionBorderProps, "getPersistedState" | "onPersistState" | "persistState">
    & { sectionId: string };   // required

function PersistentSection(props: PersistentSectionProps): JSX.Element
```

**Why no provider:** `PersistentSection` calls `useUserPreferences` directly.
That hook is backed by `useDashboardData`, whose in-flight dedup means a single
GET per tenant per session regardless of how many `PersistentSection`s render on
a page. No new context/provider is introduced.

**Globally-unique `sectionId` (required):** box state is stored in a **flat**
`boxes` map keyed by `sectionId` per user+tenant. Two `PersistentSection`s that
share a `sectionId` will share collapse state. Call sites must build a
collision-free composite key, e.g.:

- GeneralTab data box: `` `${parentCategory}_${category}` ``
- ArrayList outer box: `` `${parentCategory}_${category}_${sectionTitle.replace(/ /g, "_")}` ``
- ArrayList group box: `` `${parentCategory}_${category}_${sectionTitle.replace(/ /g, "_")}_${group.groupKey}` ``

**Sparse / default-open behaviour:** only closed boxes are stored
(`{ boxes.<id>: false }`); an absent key means open. Boxes therefore **default
open** — the sparse model cannot encode "default-closed and never toggled". A
consequence: terminal-status group boxes that previously auto-collapsed via
`defaultExpanded={!isTerminalStatus(...)}` now render open by default
(`defaultExpanded` is inert in controlled mode). Accepted trade-off.

**Loading guard:** writes are dropped while `useUserPreferences` reports
`isLoading` (the preferences doc has not resolved), preventing phantom creates
before any user interaction. The re-sync effect in `SectionBorder` corrects any
load-time default-open flicker once the doc arrives.

---

### `useTenantTimezone` — active-tenant IANA timezone (Phase 3)

**Use when:** a client component needs to render event datetimes in the active tenant's timezone — pass the returned string as the `tenantTz` prop to the base-ui table components (`TableHover`, `StackedList`, `TimelineList`), which format date cells via `formatInTenantTimezone` from `@moix197/helpers`.

**Signature:**

```typescript
function useTenantTimezone(): string;
```

**Returns:** the active tenant's IANA timezone string (e.g. `"America/New_York"`), resolved from the `activeTenant` context field via `resolveTenantTimezone` from `@moix197/helpers`. Falls back to `"UTC"` when the tenant record is missing or carries no valid timezone.

**Example:**

```tsx
import { useTenantTimezone } from "@moix197/dashboard";

function EventsTable({ data, valuesToUse }) {
    const tenantTz = useTenantTimezone();
    return <TableHover data={data} valuesToUse={valuesToUse} tenantTz={tenantTz} />;
}
```

`useTenantTimezone` reads the `activeTenant` field from `DashboardDataContext` — see the `DashboardContextValue` table below.

### Utilities

- `toAutoSaveResult(body: unknown): AutoSaveResult` — a `postCall` body as the value form save callbacks (`cb`) resolve with: `err` as a boolean, `message` when it is text, `data`; `undefined` for a body that is not an object.
- `utils/apiResponse.ts` (internal except `toAutoSaveResult`) — readers for `getCall` / `postCall` bodies (`unknown`): `readResponseError`, `readResponseResult`, `readRows` / `readListValue` (the single declared contract for list rows), `readListAllowed`.
- `useDashboardData<T>(category, setData: (value: T) => void, individualItem?, individualFilter?, filters?)` — `T` is the caller's declared row/list type (default `unknown`); the value is the cached JSON, not validated.

- `buildCacheKey(category, tenantId, filters, variant?)` (`src/utils/cacheKeys.ts`) — deterministic, sort-stable cache key. Filters with the same keys in any property order produce the same key, so semantically-equivalent requests share a dedup slot. The optional `variant` segment (e.g. `"assigned"`) partitions keys for endpoints that return a different shape for the same category/filters.

### Types (introduced in Phase 2)

All types are exported from `@moix197/dashboard` (re-exported from `src/providers/DashboardDataContextProvider`). They live in `src/types/dashboard.types.ts` and `src/types/status.types.ts`.

| Type | Purpose |
|---|---|
| `DashboardContextValue` | Snapshot of the value exposed by `DashboardDataContext.Provider`. Carries `activeTenant` (the resolved full active-tenant record — carries `timezone`, `language`, etc. — resolved from the tenants list + the active tenant id; `null` until the tenants category resolves), consumed by `useTenantTimezone()`. The dynamic per-category index signature is `readonly [category: string]: unknown` — **not** `any`. Two reasons: (a) the overall type no longer structurally matches React's canary `ServerContextJSONValue` union, which previously caused IDE `useContext` overload resolution to surface ghost "Property X does not exist on type 'ServerContextJSONValue'" diagnostics; (b) dynamic reads (`ctx[someCategory]`) now return `unknown`, forcing explicit narrowing (`Array.isArray(...)`) at the call site rather than silently returning `any`. Consumers that need a specific category's cached data should prefer the typed `getCachedData(category)` method — it is the only read path that remains fully typed. |
| `FetchResult<T = DashboardItem[]>` | Standard fetcher return shape: `{ data: T; metadata: { allowed: boolean } }`. |
| `DashboardItem` | A cached row: `Record<string, unknown> & { _id?: string }` (rows arrive as JSON; `_id` is the serialized id). Cache slots hold `DashboardItem[] \| null` (`CachedCategoryValue`). |
| `DashboardFilters` | Query values merged into a fetch (`Readonly<Record<string, unknown>>`). |
| `UserTenantRow` | `ctx.activeUserTenant`: the caller's `userTenants` row (`_id`, `userId`, `tenantId`, `role`, ...) or `null`. |
| `DashboardConfigMap` / `DashboardCategoryConfig` (`src/types/sections.types.ts`) | The context's `config` as the components read it: the role-filtered `ClientCategoryConfig` (helpers) after `resolveConfigLocales` (texts are strings), with `forms.update` sections typed as `DashboardRelatedSection` / `DashboardFieldListSection`. `ctx.config` itself is still typed loosely (`LooseClientConfigMap`) until the app reads are migrated. |
| `DashboardRelatedSection`, `DashboardFieldListSection`, `RelatedSectionWithValues`, `RelatedItemsByPosition`, `ArrayListSection` | Section props of `MainWithTabs`, `RelatedItemWithList`, `ArrayList`, `GeneralTab`. Their `itemsTable` (`ArrayListTable`) also satisfies the base-ui table props it is forwarded to. |
| `UpdateCbOptions` / `UpdateCbFn` | Update callback passed down the tabs: `{ data: DataRecord; category; itemId: unknown; arrayContext?; parentValues?: unknown; activeIndex? }` -> `Promise<unknown>`. |
| `DashboardConfig` | Shape of the `config` prop passed to `DashboardDataContainer`: `{ categories }`. |
| `DashboardCategoryEntry` | Element type of `DashboardConfig.categories`: `{ name: string; config: unknown }`. `config` is the role-filtered `ClientCategoryConfig` by contract, received as server JSON through `@moix197/workspaces` (which types it `unknown`); the provider reads the fields it needs one by one (`dataSource` in `getDataSourceUrl`, `optimisticUpdate` in `useOptimisticUpdate`). `ReceivedCategoryConfigs` is the resulting name -> config map (`cacheManager.configObject`). |
| `DataSourceMap` | Per-action custom API endpoint overrides: `{ getAll?: string; create?: string; update?: string; delete?: string }`. Placed on a category's config object as `dataSource?: DataSourceMap`. Any omitted key falls back to the platform default (`/api/getData` for `getAll`, `/api/create` for `create`). Values must start with `/api/` — the runtime guard in `useDataFetcher` (`getDataSourceUrl`) rejects non-conforming URLs with a `console.error` and falls back silently. Currently wired: `getAll` (in `useDataFetcher`) and `create` (in `RelatedItemWithList`). |
| `DashboardProps` | Full prop signature of `DashboardDataContainer`. |
| `ParentContext` | Optional `{ parentCategory?, parentItemId? }` argument to `getAllItems` for nested-array fetches. |
| `CacheKey` | String alias used by future cache/fetcher hooks. |
| `CategoryStatus` | Per-category fetch lifecycle as a discriminated union: `idle \| loading \| success \| error \| invalidated`. **Not** a business status — fetch lifecycle only. Lives in `status.types.ts`, not `@moix197/helpers/statusTypes.ts`. Wired into the runtime in Phase 4 via `useCategoryStatus` and exposed to consumers as `ctx.getCategoryStatus(key)`. |
| `StatusAction` | Action union dispatched against `CategoryStatus`: `FETCH_START \| FETCH_SUCCESS \| FETCH_ERROR \| INVALIDATE \| SCOPE_RESET`. Consumed by the pure `getNextState` reducer in `useCategoryStatus`. |

The context default uses an unchecked cast (`null as unknown as DashboardContextValue`) so consumer destructuring (`const { config, getAllItems } = useContext(DashboardDataContext)`) keeps the same ergonomics it had under the prior `any` typing. Runtime behavior is unchanged — `useDashboardData` still throws when the context is missing.

#### Config type changes

| Type | Change | Purpose |
|---|---|---|
| `ResolvedClientConfigMap` | Now exported; alias for `Readonly<Partial<Record<string, ResolvedClientCategoryConfig>>>` | The context's `config` value: category name → locale-resolved client config |
| `ResolvedClientCategoryConfig` | Now exported; type alias for `ResolvedConfigTexts<ClientCategoryConfig>` | A single category's resolved config (all `ConfigText` values are plain strings after `resolveConfigLocales`) |
| `LooseClientConfigMap` | Removed; no longer used | Previously typed `config` loosely until migration completed |
| `ForeignPropValue` | Removed; no longer used | Previously used by selection grid props |

#### `UpdateCbFn` type change

`UpdateCbFn` (the update callback passed to form tabs) now resolves with `Promise<AutoSaveResult>` (was previously `Promise<unknown>`). `AutoSaveResult` is imported from `@moix197/helpers` and represents either a standard API response shape or `undefined`.

#### `MainWithTabs` prop change

| Prop | Change |
|---|---|
| `arrayListItems` | Now optional (was always required); type remains `readonly DashboardFieldListSection[]` |

#### `DashboardWidgets` rendering change

A `title` and a `displayFields` label may be plain text or `{ en, es }` (`ConfigText`); `DashboardWidgets` picks the language and gives each widget a `sectionId` from the English title. Each widget type (`RecentItemsWidget`, `StatsWidget`, `UpcomingItemsWidget`) is now rendered with typed, interpolated props resolved from the config. Each switch case in `renderWidget` builds widget-specific typed props, so TypeScript catches missing or mistyped fields before runtime.

`StatsWidget` resolves its `icon` name through `getWidgetIcon` (`widgets/widgetIcons.ts`, an explicit map; add a name there to use another icon). A widget `linkPattern` keeps `{_id}` through the config-level interpolation; `UpcomingItemsWidget` fills `{field}` placeholders from each row, and `RecentItemsWidget` uses the pattern minus its trailing `{_id}` as the table's id-less link prefix.
