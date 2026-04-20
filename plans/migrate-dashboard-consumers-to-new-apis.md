# Plan: Migrate Dashboard Consumers to `getCategoryStatus` and `bulkFetch`

**Created:** 2026-04-20
**Branch:** `refactor/migrate-dashboard-consumers-to-new-apis`
**Status:** not started
**Parent plan:** `plans/refactor-dashboard-data-context-provider.md` (Phase 10)

---

## Context

Phases 1–9 of the dashboard refactor (branch `refactor/dashboard-data-context-provider`, commit
`8de105a`) delivered two additive APIs on `DashboardDataContext`:

1. **`getCategoryStatus(key: string) => CategoryStatus`** — a per-category fetch lifecycle
   discriminated union backed by the `useCategoryStatus` state machine. Consumers that currently
   infer loading/empty/error state from data nullness (`data === null`) can now read authoritative
   phase information instead of guessing.

2. **`bulkFetch([...]) => Promise<void>`** — a single HTTP POST to `/api/getBulkData` (cap: 20
   categories) that pre-warms the cache for many categories at once. Individual `useDashboardData`
   calls that follow a `bulkFetch` hit the warm cache with zero additional network requests.

Both APIs are **purely additive**. No existing consumer is forced to change. This plan defines the
opt-in migration: which consumers should migrate, in what order, and how to verify correctness at
each step.

### Why migrate at all?

| Problem today | Additive API that fixes it |
|---|---|
| `null` is overloaded as both "loading" and "errored" — UI cannot distinguish the two | `getCategoryStatus` → `phase: "loading"` vs `phase: "error"` |
| N individual `useDashboardData` calls on one page = N serial or parallel HTTP round-trips | `bulkFetch` collapses them into one POST |
| `useWidgetData` cannot distinguish "empty results" from "errored fetch" — consumers silently show empty UI on errors | `getCategoryStatus` fixes this distinction |
| `useRelatedItemsData` drops promise rejections silently (unhandled rejections at lines 105, 173) | Wiring status through the hook surfaces errors |
| Layouts that fire on every page mount trigger redundant per-category fetches for globally-shared data | `bulkFetch` in shared layouts pre-warms once |

---

## Design Decisions

### Decision 1 — Cache-key ergonomics for `getCategoryStatus`

`ctx.getCategoryStatus(key)` requires the same key that the cache uses internally:
`buildCacheKey(category, tenantId, filters, variant?)`. Consumers know their `category` and
`filters`, but they do not know `tenantId` and should not construct cache keys manually.

**Decision: expose a `useCategoryStatus(category, filters?)` hook wrapper in
`packages/base-dashboard/src/hooks/useCategoryStatus.ts`.**

Rationale:
- A hook wrapper reads `activeTenantId` from the context itself (already on `DashboardDataContext`
  via `activeUserTenant`), so callers never need to know the key format.
- It is a single call that returns a `CategoryStatus` directly — identical ergonomics to calling
  `useDashboardData`.
- An overloaded `getCategoryStatus({ category, filters })` on the context value would still
  require callers to import `activeTenantId` from somewhere or read it from context themselves.
  The hook wrapper encapsulates that entirely.
- The raw `getCategoryStatus(key: string)` remains on the context value for internal hook use
  (e.g. `useWidgetData`) where the key is already known.

**New public hook signature:**
```typescript
// packages/base-dashboard/src/hooks/useCategoryStatus.ts (additive export)
export function useCategoryStatusForCategory(
    category: string,
    filters?: Record<string, unknown> | null,
): CategoryStatus
```

The hook reads `activeTenantId` from `DashboardDataContext` and calls
`ctx.getCategoryStatus(buildCacheKey(category, activeTenantId, filters ?? null))`. It is exported
from `packages/base-dashboard/src/index.ts` as part of the public API.

Name rationale: `useCategoryStatus` is already used as the internal hook that backs the status
manager. The consumer-facing hook is `useCategoryStatusForCategory` to avoid the name collision.

### Decision 2 — `useWidgetData` backward compatibility

**Decision: preserve the `WidgetState` return type unchanged. Replace the internal inference
logic with `getCategoryStatus` lookup.**

The three widget call sites (`RecentItemsWidget.tsx`, `StatsWidget.tsx`, `UpcomingItemsWidget.tsx`)
need not change at all. `WidgetState` is a friendlier shape than `CategoryStatus` for widget
consumers (the `loaded` variant carries the typed `data: any[]`), and preserving it means zero
diff in the three call sites.

The internal flaw — `null` data maps to `loading` even when the fetch has errored — is fixed by
checking `getCategoryStatus` first: if the category status is `phase: "error"`, `useWidgetData`
returns `{ status: "error", error: status.error }` instead of `{ status: "loading" }`. This is
the only behavior change, and it is a bug fix.

### Decision 3 — `useRelatedItemsData` return shape

**Decision: additive optional error fields, not a breaking rewrite.**

Only two call sites consume this hook. Even so, adding optional error fields costs nothing in
call-site compatibility (TypeScript optional fields are backward-compatible) and avoids a risky
rewrite of a 226-line hook mid-plan. The new return shape adds:

```typescript
mainRelatedError: string | null;   // null = no error
regularTabError: string | null;
```

The two boolean loading flags (`isLoadingMainRelated`, `isLoadingRegularTab`) are retained as-is.
A full rewrite to two `CategoryStatus` objects is deferred for a future cleanup plan if call sites
grow beyond 5.

Additionally, the unhandled promise rejections at lines 105 and 173 are fixed in this plan by
wrapping the `Promise.all` callbacks in individual try/catch blocks.

The `shouldSkipNestedLoading` private function is extracted from the hook and de-duplicated with
`RelatedItemWithList.tsx:70-93` (which reimplements the same logic). Both sites import the shared
function from a new `packages/base-dashboard/src/utils/relatedItems.ts` utility.

### Decision 4 — Batching granularity

**Decision: per-consumer-family batches (not per-page, not one giant PR).**

The audit identified three consumer families:
- **Widget hooks** (`useWidgetData` + 3 widget components) — one batch
- **Layout pre-warming** (`dashboard/layout.tsx` + `[tenantSlug]/layout.tsx`) — one batch
- **Page-level bulk consumers** (pages with ≥3 calls) — one batch per page

Per-page batches risk being too small (the change is trivial, the review overhead dominates).
One giant PR risks making review impractical for a 24-site migration. Consumer-family batches
strike the right balance: each PR is independently reviewable, and within a family the changes
are structurally identical.

### Decision 5 — Layout pre-warming

**Decision: yes, shared layouts should issue a `bulkFetch` to pre-warm common categories.
Use a one-time guard so re-renders do not re-fire.**

`dashboard/layout.tsx` fires on every dashboard page mount. Pre-warming `userTenants` once at
the layout level means every child page gets that data from warm cache — zero extra round-trips.
The trade-off (low-traffic pages pay for data they do not use) is acceptable because `userTenants`
is used on nearly every dashboard page and is already fetched by those pages individually. The
net effect is one earlier fetch rather than additional fetches.

Implementation: a `useEffect(() => { bulkFetch([...]); }, [])` with an empty dep array fires once
per layout mount. `useBulkFetch` already skips categories in-flight or cached, so re-mounts from
hot-reload or Strict Mode double-invoke are safe.

### Decision 6 — Test coverage for `apps/base-app` consumers

**Decision: defer `apps/base-app` consumer tests to a future testing plan. This plan's test
scope is limited to `packages/base-dashboard`.**

`apps/base-app` gained a vitest config in Phase 6 of the parent plan, so the infrastructure
exists. However, adding tests for every page-level consumer in `apps/base-app` would more than
double the size of this plan with diminishing returns: the changes in `apps/base-app` are thin
wiring calls (`useEffect` + `bulkFetch`), not business logic. The meaningful contract surface —
`useBulkFetch` correctness, `useCategoryStatusForCategory` key construction, `useWidgetData` error
branch — is fully testable inside `packages/base-dashboard`. Page-level tests in `apps/base-app`
are a good follow-up but are explicitly out of scope here.

---

## Risk: low-medium overall

All changes are opt-in. The context value shape is unchanged. The only behavior changes are:
1. `useWidgetData` now returns `status: "error"` instead of `status: "loading"` on fetch errors
   (bug fix — widgets currently show a spinner forever on error).
2. `useRelatedItemsData` now catches previously-unhandled promise rejections.
3. Layout pre-warming fires one extra network POST on first load (single bulk fetch, then cached).

No consumer is forced to change. Rollback for any individual phase is a single `git revert` on
the phase's commit.

---

## Dependencies & Risks

| Risk | Mitigation |
|---|---|
| `useCategoryStatusForCategory` key must match `useDataFetcher`'s key exactly, or status reads return stale `idle` | Phase 2 includes a test that verifies key equality between `useCategoryStatusForCategory` and the internal fetcher for the same `(category, tenantId, filters)` tuple |
| `useWidgetData` error-branch change could expose previously-hidden errors in UI | The `WidgetState.error` variant already exists in the type; widget components already handle it (or will after Phase 3). The bug was silent; now it is visible. |
| Layout `bulkFetch` fires before `activeTenantId` is resolved (renders `undefined`) | `useBulkFetch` already skips when `activeTenantId` is undefined (from `packages/base-dashboard/src/hooks/useBulkFetch.ts`) — safe no-op |
| `shouldSkipNestedLoading` de-duplication changes behavior if the two implementations have diverged | Phase 5 requires a line-by-line diff of `useRelatedItemsData.ts:28-44` vs `RelatedItemWithList.tsx:70-93` before extraction |
| Consumer audit numbers may drift between research time (2026-04-19) and execution time | Phase 1 re-runs the audit script to confirm numbers before any code is written |
| `apps/base-app` vitest config uses module aliases (`@/`, `@moix197/`) — new test files must replicate the same alias pattern | Existing `apps/base-app/vitest.config.ts` (Phase 6) serves as the template; no new config needed |
| `bulkFetch` does not support the `assigned` variant — bulk callers that use `getAssignedItems` must NOT be migrated | Phase 1 audit script flags assigned-variant consumers; those are explicitly excluded from migration scope |
| Tenant switch while a `bulkFetch` is in flight — `useScopeManager` calls `statusManager.resetAll()` and `inflightManager.clearInflight()` on scope change; bulk results arriving after the reset will dispatch `FETCH_ERROR` (stale reqId guard) and be dropped. No cache corruption, but the pre-warm is lost for the new tenant. The layout `useEffect` will not re-fire automatically because its dep array is `[bulkFetch]` and `bulkFetch` identity is stable across tenant switches. | No fix required for this plan. The lost pre-warm means child pages fetch individually on the next tenant — acceptable degradation. Document with a comment at the Phase 5 `useEffect` call site. |

---

## Consumer Baseline (pre-migration, verified 2026-04-19)

Re-run at the start of Phase 1 execution to confirm these numbers are still accurate.

```bash
grep -rE "useDashboardData" apps/ packages/ \
  --include="*.tsx" --include="*.ts" \
  --exclude-dir=dist --exclude-dir=node_modules \
  --exclude-dir=base-dashboard \
  -l | wc -l
```

Expected: **11 files**, **24 call sites** (excluding `base-dashboard` internals, tests, dist).

---

## Phases

### Phase 0: Create worktree
**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**
- [ ] Confirm branch name (`refactor/migrate-dashboard-consumers-to-new-apis`) and base ref with the user
- [ ] Run `git-wt create refactor/migrate-dashboard-consumers-to-new-apis --from main --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Audit verification pass
**Risk:** none — read-only
**Success criteria:** Consumer counts confirmed; assigned-variant consumers identified and
excluded; bulk-fetch candidates ranked; all numbers match or updated in this plan document.
**Commit message:** `docs(plans): verify consumer audit baseline for migration plan`

**Why re-audit instead of trusting the research summary?**

The research was done at commit `8de105a`. Code changes between then and plan execution could
add or remove call sites. Phase 1 confirms the ground truth before any code is written so
subsequent phases operate on accurate numbers.

**Steps:**

- [ ] Run consumer audit and record results:
  ```bash
  # All useDashboardData call sites outside base-dashboard
  grep -rn "useDashboardData" apps/ packages/ \
    --include="*.tsx" --include="*.ts" \
    --exclude-dir=dist --exclude-dir=node_modules \
    --exclude-dir=base-dashboard \
    | grep -v "\.test\."
  ```
- [ ] Run assigned-variant audit (these must NOT be migrated to bulkFetch):
  ```bash
  grep -rn "getAssignedItems\|assigned.*true\|variant.*assigned" \
    apps/ packages/ \
    --include="*.tsx" --include="*.ts" \
    --exclude-dir=dist --exclude-dir=node_modules
  ```
- [ ] Confirm or update the two audit tables in the Context section of this plan
- [ ] Record final counts in this plan under "Consumer Baseline"
- [ ] Confirm `apps/base-app/vitest.config.ts` still exists and passes `npx vitest run` (from Phase 6 of parent plan)

**Verification:**
- [ ] Counts match within ±2 of research baseline (or updated here if they differ more)
- [ ] Assigned-variant consumers explicitly listed and annotated "excluded from bulk migration"
- [ ] No code files changed

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (steps, file table, success criteria, or assumptions updated as needed — do this in the same turn as the code change, not deferred)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `docs(plans): verify consumer audit baseline for migration plan`
- [ ] Phase marked complete

---

### Phase 2: Add `useCategoryStatusForCategory` hook
**Risk:** low — purely additive new export; no existing code changes
**Success criteria:** New hook exported from barrel; `tsc --noEmit` passes; unit tests cover key
equality with the internal fetcher.
**Commit message:** `feat(dashboard): add useCategoryStatusForCategory hook for consumer-facing status reads`

**What this phase delivers:**

A thin public hook that lets consumers call `useCategoryStatusForCategory("tasks", filters)`
instead of constructing cache keys manually. Internally it reads `activeTenantId` from context
and delegates to `ctx.getCategoryStatus(buildCacheKey(category, activeTenantId, filters))`.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useCategoryStatus.ts` | Add `useCategoryStatusForCategory` export (≤20 lines) |
| modify | `packages/base-dashboard/src/index.ts` | Export `useCategoryStatusForCategory` |
| modify | `packages/base-dashboard/src/__tests__/useCategoryStatus.test.ts` | Add tests for new hook |

**Implementation:**
```typescript
// packages/base-dashboard/src/hooks/useCategoryStatus.ts (additive)
import { useContext } from "react";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { buildCacheKey } from "../utils/cacheKeys";
import type { CategoryStatus } from "../types/status.types";

/**
 * Consumer-facing hook. Returns the current fetch lifecycle phase for a
 * category without requiring callers to construct cache keys or know tenantId.
 *
 * For internal hook use (where the key is already known), call
 * ctx.getCategoryStatus(key) directly.
 */
export function useCategoryStatusForCategory(
    category: string,
    filters?: Record<string, unknown> | null,
): CategoryStatus {
    const ctx = useContext(DashboardDataContext);
    const tenantId = ctx.activeUserTenant?.tenantId?._id ?? null;
    const key = buildCacheKey(category, tenantId, filters ?? null);
    return ctx.getCategoryStatus(key);
}
```

**New tests for `useCategoryStatus.test.ts`:**
```typescript
describe("useCategoryStatusForCategory", () => {
    it("returns idle when no fetch has started", () => { ... });
    it("key matches buildCacheKey(category, activeTenantId, filters)", () => { ... });
    it("returns loading phase while fetch is in progress", async () => { ... });
    it("returns success phase after fetch completes", async () => { ... });
    it("returns error phase when fetch fails", async () => { ... });
    it("handles undefined filters identically to null filters", () => { ... });
});
```

**Steps:**
- [ ] Add `useCategoryStatusForCategory` to `hooks/useCategoryStatus.ts`
- [ ] Export from `packages/base-dashboard/src/index.ts`
- [ ] Write 6 tests in `useCategoryStatus.test.ts`
- [ ] Run `cd packages/base-dashboard && npx vitest run`
- [ ] Run `tsc --noEmit` from repo root

**Verification:**
- [ ] `npx vitest run` passes — all existing tests + 6 new tests green
- [ ] `tsc --noEmit` passes (no new errors)
- [ ] `useCategoryStatusForCategory` exported from barrel — confirm with:
  ```bash
  grep "useCategoryStatusForCategory" packages/base-dashboard/src/index.ts
  ```
- [ ] Zero consumer files changed

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (steps, file table, success criteria, or assumptions updated as needed — do this in the same turn as the code change, not deferred)
- [ ] Documentation updated: `packages/base-dashboard/README.md` — add `useCategoryStatusForCategory` to API section
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(dashboard): add useCategoryStatusForCategory hook for consumer-facing status reads`
- [ ] Phase marked complete

---

### Phase 3: Migrate `useWidgetData` to `getCategoryStatus`
**Risk:** low-medium — only behavior change in this whole plan (bug fix: error now surfaces
instead of silent forever-spinner)
**Success criteria:** All three widget components render correctly in loading/empty/error/loaded
states; `WidgetState` shape unchanged; internal null-inference replaced by status lookup.
**Commit message:** `refactor(dashboard): wire useWidgetData error detection through getCategoryStatus`

**Phase coupling note:** Phase 3 is independent of Phase 2. `useWidgetData` reads
`getCategoryStatus` directly from `DashboardDataContext` (already present on the context value
since Phase 4 of the parent plan). It does NOT use `useCategoryStatusForCategory`. Phases 2 and
3 may be executed in either order. Phase 7 depends on Phase 2 (it uses
`useCategoryStatusForCategory` at all 8 consumer sites).

**What changes:**

`useWidgetData` currently infers state from data nullness:
- `data === null` → `{ status: "loading" }` (even when fetch has errored)
- `data.length === 0` → `{ status: "empty" }`
- `data.length > 0` → `{ status: "loaded", data }`

After this phase:
- If `getCategoryStatus` returns `phase: "error"` → `{ status: "error", error: status.error }`
- If `getCategoryStatus` returns `phase: "loading"` or `phase: "idle"` or `phase: "invalidated"`,
  and data is null → `{ status: "loading" }`
- Array-empty / array-populated logic unchanged

The `WidgetState` type gains nothing new — the `error` variant already exists in the type. The
only change is that it can now actually be returned.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useWidgetData.ts` | Replace null-inference with `getCategoryStatus` check; add `tenantId` read from context |
| create | `packages/base-dashboard/src/__tests__/useWidgetData.test.ts` | Unit tests for all four states including the new error branch |
| modify | `packages/base-dashboard/src/components/widgets/RecentItemsWidget.tsx` | Verify `status === "error"` branch renders (likely already handled or add fallback UI) |
| modify | `packages/base-dashboard/src/components/widgets/StatsWidget.tsx` | Same |
| modify | `packages/base-dashboard/src/components/widgets/UpcomingItemsWidget.tsx` | Same |

Note: widget component file changes may be no-ops if the components already handle
`status: "error"` — inspect each before editing. Annotate with "verified, no change needed" in
the file change table at execution time if unchanged.

**Critical wiring note — error branch must use a separate `useEffect`, not `handleData`:**

`handleData` is only invoked by `useDashboardData` when the cached data value changes. A fetch
that transitions `loading → error` without changing the cached data (e.g. a network failure on
an empty cache slot) will never re-invoke `handleData`. If the error branch is placed only inside
`handleData`, the widget will stay in the spinner state permanently on fetch errors.

The fix: read `getCategoryStatus` in a second `useEffect` that watches the category status
directly. The data callback handles `loaded`/`empty` transitions; the status effect handles the
`error` transition.

**Updated `useWidgetData` logic:**
```typescript
"use client";
import { useState, useCallback, useContext, useEffect } from "react";
import { useDashboardData } from "./useDashboardData";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { buildCacheKey } from "../utils/cacheKeys";

export function useWidgetData(
    category: string,
    filters?: Record<string, any>,
): WidgetState {
    const [state, setState] = useState<WidgetState>({ status: "loading" });
    const { getCategoryStatus, activeUserTenant } = useContext(DashboardDataContext);

    const handleData = useCallback((data: any) => {
        if (data === null || data === undefined) {
            setState((prev) =>
                prev.status === "loaded" || prev.status === "empty" ? prev : { status: "loading" }
            );
            return;
        }
        const items = Array.isArray(data) ? data : [data];
        setState(items.length === 0 ? { status: "empty" } : { status: "loaded", data: items });
    }, []);

    // Separate effect: watch for error phase transitions.
    // handleData only fires on data changes — it will NOT fire when a fetch
    // fails without touching the cached value, so we must subscribe here.
    useEffect(() => {
        const tenantId = activeUserTenant?.tenantId?._id ?? null;
        const key = buildCacheKey(category, tenantId, filters ?? null);
        const status = getCategoryStatus(key);
        if (status.phase === "error") {
            setState({ status: "error", error: status.error });
        }
    }, [category, filters, getCategoryStatus, activeUserTenant]);

    useDashboardData(category, handleData, false, null, filters ?? null);
    return state;
}
```

Keep the final implementation under 30 lines. The two responsibilities — data transitions and
error transitions — are deliberately split across `handleData` and the `useEffect`. Do not
merge them back into one place.

**Tests:**
```typescript
describe("useWidgetData", () => {
    it("returns loading initially", () => { ... });
    it("returns loaded when data array is non-empty", () => { ... });
    it("returns empty when data array is empty", () => { ... });
    it("returns error when getCategoryStatus phase is error (not loading)", async () => { ... });
    it("does not flicker to loading when data arrives after loaded (websocket reconnect)", () => { ... });
    it("error branch fires from useEffect even when handleData is never called (no data change)", async () => { ... });
});
```

**Steps:**
- [ ] Inspect `RecentItemsWidget.tsx`, `StatsWidget.tsx`, `UpcomingItemsWidget.tsx` — check if
  `status === "error"` branch is handled; add minimal error fallback UI if missing (a
  `<p>Failed to load</p>` inside the existing card shell is sufficient)
- [ ] Rewrite `useWidgetData.ts` body: `handleData` handles data transitions only; a separate
  `useEffect` watches `getCategoryStatus` for the error phase; keep total under 30 lines
- [ ] Create `__tests__/useWidgetData.test.ts` with 6 tests
- [ ] Run `cd packages/base-dashboard && npx vitest run`

**Verification:**
- [ ] `npx vitest run` passes — all existing tests + 6 new widget tests green
- [ ] Error branch test (`getCategoryStatus phase: "error"` → `status: "error"`) present and passing
- [ ] Test confirms error branch fires from `useEffect` even when `handleData` was never called (fetch errors before data arrives)
- [ ] Websocket-reconnect no-flicker test present and passing
- [ ] `WidgetState` type is unchanged (diff `useWidgetData.ts` type definition section)
- [ ] All three widget components handle `status: "error"` without crashing
- [ ] Manual: artificially trigger a fetch error (e.g. invalid category name) — widget shows
  error message instead of infinite spinner

**Phase review:**
- [ ] Code-reviewer agent has verified this phase (focus: error-branch correctness, no flicker regression)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (steps, file table, success criteria, or assumptions updated as needed — do this in the same turn as the code change, not deferred)
- [ ] Documentation updated: `packages/base-dashboard/README.md` — update `useWidgetData` description to note the new error phase behavior
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `refactor(dashboard): wire useWidgetData error detection through getCategoryStatus`
- [ ] Phase marked complete

---

### Phase 4: Fix `useRelatedItemsData` — error handling and `shouldSkipNestedLoading` dedup
**Risk:** low-medium — unhandled rejections are a real bug fix; `shouldSkipNestedLoading`
extraction changes import paths for two consumers
**Success criteria:** Promise rejections no longer unhandled; `mainRelatedError` / `regularTabError`
populated on failure; `shouldSkipNestedLoading` extracted to shared util; both call sites import
from the shared util; line-by-line diff of the extracted function matches both originals.
**Commit message:** `fix(dashboard): handle promise rejections and extract shouldSkipNestedLoading in useRelatedItemsData`

**What changes:**

1. `useRelatedItemsData.ts` lines 105 and 173: `Promise.all` / `await getAllItems` calls inside
   `loadMainRelatedData` and `loadTabData` are not wrapped in try/catch. A network failure or
   permission error causes an unhandled rejection. Fix: wrap each `async` function body in
   try/catch; on catch, set `mainRelatedError` or `regularTabError`.

2. `shouldSkipNestedLoading` at `useRelatedItemsData.ts:28-44` is duplicated in
   `RelatedItemWithList.tsx:70-93`. Extract to
   `packages/base-dashboard/src/utils/relatedItems.ts`.

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/utils/relatedItems.ts` | `shouldSkipNestedLoading(item): boolean` extracted function |
| modify | `packages/base-dashboard/src/hooks/useRelatedItemsData.ts` | Add try/catch to `loadMainRelatedData` + `loadTabData`; add `mainRelatedError`/`regularTabError` to return; import from shared util |
| modify | `packages/base-dashboard/src/types/dashboard.types.ts` | `UseRelatedItemsDataReturn` gains two optional error fields |
| modify | `packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx` | Import `shouldSkipNestedLoading` from shared util instead of local `useMemo` re-implementation |
| modify | `packages/forms/src/components/RelatedItemWithList.tsx` | Same — there are two `RelatedItemWithList.tsx` files; both must import from shared util (verify at execution time that the forms version also reimplements this logic) |

**Updated `UseRelatedItemsDataReturn`:**
```typescript
export interface UseRelatedItemsDataReturn {
    mainRelatedData: Record<string, any[]>;
    regularTabData: Record<string, any[]>;
    isLoadingMainRelated: boolean;
    isLoadingRegularTab: boolean;
    shouldLoadNested: (item: any) => boolean;
    // Additive — null means no error for that group
    mainRelatedError: string | null;
    regularTabError: string | null;
}
```

**Fix pattern for `loadMainRelatedData`:**
```typescript
const loadMainRelatedData = async () => {
    setIsLoadingMainRelated(true);
    setMainRelatedError(null);
    try {
        const result: Record<string, any> = {};
        await Promise.all(
            showAtMainItems.map(async (item: any) => {
                // ... existing filter / getAllItems call ...
                result[item.name] = fetchResult?.data || [];
            })
        );
        setMainRelatedData(result);
    } catch (err) {
        setMainRelatedError(String(err));
    } finally {
        setIsLoadingMainRelated(false);
    }
};
```

Apply the identical pattern to `loadTabData`.

**Per-item vs per-group rejection:** The outer `try/catch` wraps the entire `Promise.all`, so a
single item rejection within `showAtMainItems` will fail the entire `mainRelatedData` group (all
items in that batch, not just the failing one). This is intentional — partial results from a
broken `Promise.all` are unreliable, and returning a clean error is safer than silently omitting
the failed item. The group isolation guarantee is between `mainRelatedData` and `regularTabData`
(they are in separate `useEffect`s and separate try/catch blocks), not between individual items
within the same group.

**Prerequisite diff check:** Before extracting `shouldSkipNestedLoading`, diff
`useRelatedItemsData.ts:28-44` against BOTH `RelatedItemWithList` files:
- `packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx:70-93`
- `packages/forms/src/components/RelatedItemWithList.tsx` (check if it also reimplements the same logic)

The `base-dashboard` version is a `useMemo` (not a standalone function). The logic matches
`useRelatedItemsData.ts` — confirmed from the actual file. If any version has diverged, the
shared function must use the more conservative (skip-more) version and the discrepancy must be
documented in a code comment. This diff is a blocking requirement before extraction — do not
skip it.

**Steps:**
- [ ] Diff `shouldSkipNestedLoading` implementations in both files — record result in Phase review
- [ ] Create `packages/base-dashboard/src/utils/relatedItems.ts` with the extracted function
- [ ] Add error state + try/catch to both `loadMainRelatedData` and `loadTabData`
- [ ] Update `UseRelatedItemsDataReturn` with additive error fields
- [ ] Update both call sites to import from shared util
- [ ] Run `cd packages/base-dashboard && npx vitest run`
- [ ] Run `tsc --noEmit` from repo root

**Tests (add to existing or new `__tests__/useRelatedItemsData.test.ts`):**
```typescript
describe("useRelatedItemsData", () => {
    it("sets mainRelatedError when getAllItems rejects for a showAtMain item", async () => { ... });
    it("sets regularTabError when getAllItems rejects for the active tab item", async () => { ... });
    it("sets isLoadingMainRelated false after rejection (finally block)", async () => { ... });
    it("mainRelated error does not affect regularTab group (group-level isolation)", async () => { ... });
});
describe("shouldSkipNestedLoading", () => {
    it("returns true for items with customComponent", () => { ... });
    it("returns true for items with partOfGroup", () => { ... });
    it("returns false for plain related items", () => { ... });
});
```

**Verification:**
- [ ] `npx vitest run` passes — all tests including new `useRelatedItemsData` tests
- [ ] `mainRelatedError` / `regularTabError` present in `UseRelatedItemsDataReturn`
- [ ] No unhandled rejection: `loadMainRelatedData` and `loadTabData` both have try/catch/finally
- [ ] `shouldSkipNestedLoading` function definition appears exactly once in the codebase (in `utils/relatedItems.ts`) — all other occurrences are imports
- [ ] Both `RelatedItemWithList.tsx` files import from `@moix197/dashboard` utils (not local re-implementation)
- [ ] `shouldSkipNestedLoading` diff result recorded below this list at execution time
- [ ] `tsc --noEmit` passes with no new errors

**Phase review:**
- [ ] Code-reviewer agent has verified this phase (focus: try/catch scope, finally-block correctness, diff result)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (steps, file table, success criteria, or assumptions updated as needed — do this in the same turn as the code change, not deferred)
- [ ] Documentation updated: `packages/base-dashboard/README.md` — update `useRelatedItemsData` return-type table with new error fields; add `shouldSkipNestedLoading` to utils section
- [ ] Diff result of `shouldSkipNestedLoading`: _(fill in at execution time)_
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `fix(dashboard): handle promise rejections and extract shouldSkipNestedLoading in useRelatedItemsData`
- [ ] Phase marked complete

---

### Phase 5: `bulkFetch` adoption — shared layouts
**Risk:** medium — layouts fire on every page; a regression here affects all dashboard pages
**Success criteria:** `dashboard/layout.tsx` and `[tenantSlug]/layout.tsx` issue a single bulk
fetch on mount for their known categories; Network tab shows one POST to `/api/getBulkData`
per mount instead of N individual GETs; no existing `useDashboardData` calls removed.
**Commit message:** `perf(dashboard): pre-warm shared categories via bulkFetch in dashboard layouts`

**Rationale for layout pre-warming:**

`dashboard/layout.tsx` mounts on every dashboard page. It fetches `userTenants` individually.
Every child page then re-fetches `userTenants` again via its own `useDashboardData` call — but
those hits the warm cache, so there is no redundant network request after the first. The
improvement is: the layout's `bulkFetch` fires earlier in the render tree (before children mount)
and can bundle more categories into a single POST. By including `userTenants` plus the system
preload categories (`plans`, `merchantAccounts`) that `DashboardDataContainer` already pre-warms,
the layout can collapse what were previously separate sequential fetches.

**Pre-warming strategy:**

| Layout | Categories to bulk-fetch | Rationale |
|---|---|---|
| `dashboard/layout.tsx` | `["userTenants"]` | Cross-tenant nav relies on this everywhere |
| `[tenantSlug]/layout.tsx` | `["userTenants"]` | TopBar blocks on this; fires on every tenant page |

Only these conservatively-identified categories are included. Do not pre-warm speculative
categories that are only needed on specific pages — that would be over-fetching.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Add `useEffect` with `bulkFetch` inside `DashboardLayoutContent` — reads `bulkFetch` from context |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` | Same pattern inside `TenantLayout` |

Both `dashboard/layout.tsx` and `[tenantSlug]/layout.tsx` are already `"use client"` components
(confirmed from the actual files). Add the `useEffect` + `bulkFetch` directly inside the
existing client component — no prewarmer sub-component is needed.

**Implementation pattern (same for both layouts):**
```typescript
// Add to existing client component — no new file needed
import { useContext, useEffect } from "react";
import { DashboardDataContext } from "@moix197/dashboard";

// Inside component (reads activeTenantId from existing context or props):
const { bulkFetch } = useContext(DashboardDataContext);
const { activeTenant } = useTenantData(); // already imported in both layouts

useEffect(() => {
    // NOTE: bulkFetch is a no-op when activeTenantId is undefined (safe on initial mount).
    // Re-fires on tenant switch to pre-warm the new tenant's userTenants.
    // NOTE: pre-warm is NOT re-fired on tenant switch because bulkFetch identity is stable
    // and activeTenant._id change does not affect the dep array below.
    // See Dependencies & Risks table — this degradation is accepted for this plan.
    bulkFetch([{ category: "userTenants" }]);
}, [bulkFetch]); // bulkFetch is stable (useCallback in useBulkFetch)
```

**Before/after Network-tab measurements (record at execution time):**

| Layout | Before (N requests on first load) | After (N requests on first load) |
|---|---|---|
| `dashboard/layout.tsx` | _(fill in)_ | _(fill in)_ |
| `[tenantSlug]/layout.tsx` | _(fill in)_ | _(fill in)_ |

**Steps:**
- [ ] Add `useEffect` + `bulkFetch` directly inside `DashboardLayoutContent` in `dashboard/layout.tsx`
- [ ] Add `useEffect` + `bulkFetch` directly inside `TenantLayout` in `[tenantSlug]/layout.tsx`
- [ ] Run app in dev mode; open Network tab; record before numbers (before applying change)
- [ ] Apply change; record after numbers
- [ ] Verify no existing `useDashboardData` calls are removed from either layout
- [ ] Run `tsc --noEmit`

**Verification:**
- [ ] Network tab shows single POST to `/api/getBulkData` from layout on first navigation
- [ ] React DevTools: `userTenants` status shows `success` before child-page `useDashboardData`
  calls fire
- [ ] Before/after numbers recorded in the table above
- [ ] No existing `useDashboardData` calls removed or modified in either layout
- [ ] `bulkFetch` is called with `[{ category: "userTenants" }]` — not more categories than listed

**Phase review:**
- [ ] Code-reviewer agent has verified this phase (focus: Server/Client boundary, dep array correctness)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (steps, file table, success criteria, or assumptions updated as needed — do this in the same turn as the code change, not deferred)
- [ ] Documentation updated: `apps/base-app/README.md` — note that dashboard layouts pre-warm `userTenants` via `bulkFetch`
- [ ] Before/after Network-tab numbers recorded above
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `perf(dashboard): pre-warm shared categories via bulkFetch in dashboard layouts`
- [ ] Phase marked complete

---

### Phase 6: `bulkFetch` adoption — high-impact pages
**Risk:** low — additive `useEffect` on mount; does not replace any `useDashboardData` calls;
rollback is deleting the `useEffect`
**Success criteria:** Each migrated page issues one POST to `/api/getBulkData` on mount; warm
cache serves subsequent `useDashboardData` calls with zero additional GETs; before/after
request counts recorded.
**Commit message:** `perf(dashboard): adopt bulkFetch on high-impact pages to reduce waterfall fetches`

**Migration candidates (≥3 `useDashboardData` calls on mount):**

| File | Current call count | Categories to bulk-fetch |
|---|---|---|
| `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | 5 | dynamic category + 2 disable-condition categories + `userTenants` + main category — use the categories array from config, passed as props |
| `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` | 4 | `system.merchantAccounts`, `optionsCategory`, `extraDataCategory`, `checkoutSessions` |

**Near-candidates (2 calls — include if the change is trivially cheap):**

| File | Current call count | Decision |
|---|---|---|
| `apps/base-app/src/app/dashboard/[tenantSlug]/manage/page.tsx` | 2 | Include — `system.merchantAccounts` + one tenant category; cheap to bundle |
| `apps/base-app/src/app/dashboard/[tenantSlug]/test-paypal-payment/page.tsx` | 2 | Include — `system.plans` + `system.merchantAccounts`; always fetched together |
| `apps/base-app/src/app/dashboard/page.tsx` | 1 | Exclude — single call, no batching benefit |

**Implementation pattern (same for all pages):**
```typescript
// At top of component (or in a useEffect-only hook):
const { bulkFetch } = useContext(DashboardDataContext);
useEffect(() => {
    bulkFetch([
        { category: "system.merchantAccounts" },
        { category: "system.plans" },
        // ... other page-specific categories
    ]);
}, [bulkFetch]);
// Existing useDashboardData calls remain unchanged — they hit warm cache
```

**`[category]/page.tsx` special case:** this page's category list is dynamic (driven by config).
The bulk-fetch list must be assembled from the same config-derived arrays used in the existing
`useDashboardData` calls. Do not hardcode category names — read from the same source the page
already reads from.

**`SelectionGridRelatedWrapper.tsx` special case:** this is in `packages/base-ui`, not `apps/`.
It has 4 `useDashboardData` calls: `system.merchantAccounts` and `checkoutSessions` are
unconditional; `componentProps.optionsCategory` and `componentProps.extraDataCategory` are
conditional (only exist when the config provides them). The bulk-fetch payload must guard
explicitly:
```typescript
useEffect(() => {
    const requests: BulkFetchRequest[] = [
        { category: "system.merchantAccounts" },
        { category: "checkoutSessions", filters: { status: "pending", targetModel: "Subscription", billToId: activeTenantId } },
    ];
    if (componentProps.optionsCategory) {
        requests.push({ category: componentProps.optionsCategory });
    }
    if (componentProps.extraDataCategory) {
        requests.push({ category: componentProps.extraDataCategory, filters: componentProps.extraDataFilters || undefined });
    }
    bulkFetch(requests);
}, [bulkFetch, componentProps.optionsCategory, componentProps.extraDataCategory, componentProps.extraDataFilters, activeTenantId]);
```
Read `bulkFetch` and `activeTenantId` from the `DashboardDataContext`.

**Before/after Network-tab measurements (record at execution time for each page):**

| Page | Before (N category GETs) | After (N GETs + bulk POSTs) |
|---|---|---|
| `[tenantSlug]/[category]/page.tsx` | _(fill in)_ | _(fill in)_ |
| `SelectionGridRelatedWrapper.tsx` | _(fill in)_ | _(fill in)_ |
| `[tenantSlug]/manage/page.tsx` | _(fill in)_ | _(fill in)_ |
| `[tenantSlug]/test-paypal-payment/page.tsx` | _(fill in)_ | _(fill in)_ |

**Steps:**
- [ ] Migrate `[tenantSlug]/[category]/page.tsx` — add `useEffect` with dynamic category list
- [ ] Migrate `SelectionGridRelatedWrapper.tsx` — add `useEffect` using prop-derived category list
- [ ] Migrate `[tenantSlug]/manage/page.tsx`
- [ ] Migrate `[tenantSlug]/test-paypal-payment/page.tsx`
- [ ] For each page: record before numbers, apply change, record after numbers
- [ ] Verify zero `useDashboardData` calls removed or modified in any of the above files
- [ ] Run `tsc --noEmit`

**Verification:**
- [ ] Network tab for each migrated page: one POST to `/api/getBulkData` + zero additional GETs
  for categories included in the bulk request
- [ ] Before/after numbers recorded in the table above
- [ ] All existing `useDashboardData` calls remain in place (unchanged)
- [ ] `[category]/page.tsx` does not hardcode category names — uses config-derived source
- [ ] `SelectionGridRelatedWrapper.tsx` only bulk-fetches non-null prop categories
- [ ] `tsc --noEmit` passes

**Phase review:**
- [ ] Code-reviewer agent has verified this phase (focus: dynamic category list correctness, no removed useDashboardData calls)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (steps, file table, success criteria, or assumptions updated as needed — do this in the same turn as the code change, not deferred)
- [ ] Documentation updated: `packages/base-dashboard/README.md` — add `bulkFetch` usage example to the "Performance Patterns" section
- [ ] Before/after Network-tab numbers recorded above
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `perf(dashboard): adopt bulkFetch on high-impact pages to reduce waterfall fetches`
- [ ] Phase marked complete

---

### Phase 7: Migrate `getCategoryStatus` loading-signal consumers — package-level + layouts
**Risk:** low-medium — UI behavior change at 4 shared-surface sites; each narrows its loading
check from `data === null` to `status.phase === "loading"`. The old check silently treated
errors as loading; the new check exposes them. Shared surface = any regression here affects
multiple pages.
**Success criteria:** Sites 1–4 use `useCategoryStatusForCategory`; null-check guards replaced;
error states visible in UI instead of infinite spinner; both shared components and both layouts
compile and render correctly.
**Commit message:** `refactor(dashboard): migrate package-level and layout loading signals to useCategoryStatusForCategory`

**Phase coupling note:** Phase 7 depends on Phase 2 (it uses `useCategoryStatusForCategory`).
Sites 1–4 are grouped together because they are the shared-surface consumers (two package
components used across many pages, plus two layouts that mount on every dashboard page).
Page-level sites 5–8 are a separate commit in Phase 8 — isolated so a regression in one phase
does not block the other.

**Migration sites for this phase (sites 1–4):**

| # | File | Category | Guard to replace |
|---|---|---|---|
| 1 | `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx:47` | `system.merchantAccounts` | `options === null` → `LoadingCont` |
| 2 | `packages/forms/src/components/SimpleToggleList.tsx:27` | dynamic (`categoryName` prop) | list renders only if data populated |
| 3 | `apps/base-app/src/app/dashboard/layout.tsx:119` | `userTenants` | nav/header blocks on null |
| 4 | `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx:40` | `userTenants` | TopBar blocks on null |

**Migration pattern for each site:**

```typescript
// Before
if (data === null) return <LoadingCont />;

// After
const status = useCategoryStatusForCategory(category, filters);
if (status.phase === "loading" || status.phase === "idle") return <LoadingCont />;
if (status.phase === "error") return <ErrorDisplay message={status.error} />;
```

Note: `phase: "invalidated"` means the cache was cleared but a re-fetch is imminent. Treat it
the same as `"loading"` for UI purposes (show loading state).

**Error display:** use whatever error display pattern already exists in each file. If none exists,
a minimal fallback using existing UI primitives from `@moix197/base-ui` is sufficient. Do not
introduce new UI components for this plan.

**`SimpleToggleList.tsx` special case:** this component is in `packages/forms` and receives its
category via the `categoryName` prop (not `category` — confirmed from the actual file). It has
no filters. The `useCategoryStatusForCategory` call must use `categoryName` with no `filters`
argument: `useCategoryStatusForCategory(categoryName)`. Do not pass `filters` — the component
has no filter logic.

**Steps:**
- [ ] Migrate sites 1–2 (package-level: `SelectionGridRelatedWrapper`, `SimpleToggleList`)
- [ ] Migrate sites 3–4 (layouts: `dashboard/layout.tsx`, `[tenantSlug]/layout.tsx`)
- [ ] Run `tsc --noEmit` from repo root
- [ ] Manual test: navigate to pages that mount each migrated component and verify:
  - Loading spinner appears during fetch
  - Content appears after load
  - Error state appears if fetch fails (test by temporarily returning 500 from `/api/getData`)

**Verification:**
- [ ] All 4 sites use `useCategoryStatusForCategory` — confirmed by grep:
  ```bash
  grep -rn "useCategoryStatusForCategory" apps/ packages/ --include="*.tsx"
  ```
- [ ] Zero remaining `=== null` data guards at the 4 audited lines (grep those specific files)
- [ ] Error states render for all 4 sites (manual + code review)
- [ ] `tsc --noEmit` passes with no new errors
- [ ] `useDashboardData` call counts unchanged — no calls removed

**Phase review:**
- [ ] Code-reviewer agent has verified this phase (focus: invalidated → loading UI, shared-surface regression risk)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (steps, file table, success criteria, or assumptions updated as needed — do this in the same turn as the code change, not deferred)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `refactor(dashboard): migrate package-level and layout loading signals to useCategoryStatusForCategory`
- [ ] Phase marked complete

---

### Phase 8: Migrate `getCategoryStatus` loading-signal consumers — page-level
**Risk:** low-medium — UI behavior change at 4 page-level sites, including a redirect-logic
change on site 8 (previously redirected on any `null`, now only on confirmed not-found after
successful fetch).
**Success criteria:** Sites 5–8 use `useCategoryStatusForCategory`; null-check guards replaced;
site 8 redirect only fires on `success` + not-found (not on loading or error); error states
visible; all affected pages compile and render correctly.
**Commit message:** `refactor(dashboard): migrate page-level loading signals to useCategoryStatusForCategory`

**Phase coupling note:** Phase 8 depends on Phase 2 (uses `useCategoryStatusForCategory`).
Separated from Phase 7 because page-level migrations are self-contained — a regression in one
page does not affect the others or the shared surface.

**Migration sites for this phase (sites 5–8):**

| # | File | Category | Guard to replace |
|---|---|---|---|
| 5 | `apps/base-app/src/app/dashboard/[tenantSlug]/manage/page.tsx:32` | `system.merchantAccounts` | PayPal integration gated |
| 6 | `apps/base-app/src/app/dashboard/[tenantSlug]/test-paypal-payment/page.tsx:18,19` | `system.plans`, `system.merchantAccounts` | "Loading test data..." banner |
| 7 | `apps/base-app/src/app/dashboard/page.tsx:11` | `invites` | modal-show condition |
| 8 | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/[itemId]/[[...tab]]/page.tsx:41` | dynamic individual-item | redirect on `null` |

**Migration pattern:** same before/after code sample as Phase 7 — see that phase for the
template. `phase: "invalidated"` continues to map to `"loading"` for UI purposes.

**Site 8 special case (`[itemId]/[[...tab]]/page.tsx`):** the actual redirect logic (line 70) is:
```typescript
if (itemId && existingValues === null) {
    router.push(`/dashboard/${tenantSlug}/${category}`);
}
```
The initial state of `existingValues` is `{}` (empty object), not `null`. `useDashboardData`
sets it to `null` only when the item is not found in the loaded array. This means the redirect
already fires on "not found" — but it also fires if a fetch error leaves `existingValues` at
`null` without ever populating the array.

After migration: replace the `existingValues === null` guard with a status-aware check. Only
redirect when `status.phase === "success"` and the item is confirmed not found (i.e.
`existingValues === null` after a successful fetch). When `status.phase === "loading"` or
`"idle"`, show a loading UI. When `status.phase === "error"`, show an error state (do not
redirect).

This is a behavior change: previously errors caused a redirect; now they show an error message.
Verify both cases manually at execution time.

**Steps:**
- [ ] Migrate sites 5–7 (page-level, no redirect logic)
- [ ] Migrate site 8 (page-level with redirect logic — update redirect guard carefully)
- [ ] Run `tsc --noEmit` from repo root
- [ ] Manual test each migrated page:
  - Loading spinner appears during fetch
  - Content appears after load
  - Error state appears if fetch fails
  - Site 8: redirect does NOT fire on loading or error; redirect DOES fire when item is confirmed not-found after successful fetch

**Verification:**
- [ ] All 4 sites (5–8) use `useCategoryStatusForCategory`
- [ ] Zero remaining `=== null` data guards at the 4 audited lines
- [ ] Site 8 redirect logic updated (does not redirect on loading or error state)
- [ ] Error states render for all 4 sites (manual + code review)
- [ ] `tsc --noEmit` passes with no new errors
- [ ] `useDashboardData` call counts unchanged — no calls removed

**Phase review:**
- [ ] Code-reviewer agent has verified this phase (focus: site 8 redirect fix, invalidated → loading UI)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (steps, file table, success criteria, or assumptions updated as needed — do this in the same turn as the code change, not deferred)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `refactor(dashboard): migrate page-level loading signals to useCategoryStatusForCategory`
- [ ] Phase marked complete

---

### Phase 9: Final verification
**This phase runs after all other phases are complete.**
**Risk:** none — verification only; no code changes
**Overall success criteria:** All automated checks pass; consumer count matches baseline; manual
regression clean; no CLAUDE.md invariants violated; all phase checkboxes above are ticked.
**Commit message:** N/A — this phase produces no commit unless a defect is found and fixed.

**Steps:**
- [ ] Run full test suite:
  ```bash
  cd packages/base-dashboard && npx vitest run
  cd apps/base-app && npx vitest run
  ```
- [ ] Run `tsc --noEmit` from repo root (per-workspace):
  ```bash
  cd packages/base-dashboard && npx tsc --noEmit
  cd apps/base-app && npx tsc --noEmit
  ```
- [ ] Run consumer audit — compare to Phase 1 baseline:
  ```bash
  grep -rn "useDashboardData" apps/ packages/ \
    --include="*.tsx" --include="*.ts" \
    --exclude-dir=dist --exclude-dir=node_modules \
    --exclude-dir=base-dashboard \
    | grep -v "\.test\." | wc -l
  ```
  Expected: same count as Phase 1 (no `useDashboardData` calls removed — all are additive)
- [ ] Verify `useCategoryStatusForCategory` is the only new public import across migrated files:
  ```bash
  grep -rn "useCategoryStatusForCategory\|useBulkFetch\|bulkFetch" apps/ packages/ \
    --include="*.tsx" --include="*.ts" \
    --exclude-dir=dist --exclude-dir=node_modules \
    --exclude-dir=base-dashboard \
    | grep -v "\.test\."
  ```
- [ ] Verify CLAUDE.md invariants:
  - [ ] No raw `fetch()` introduced — all network calls go through `bulkFetch` (backed by `postCall`)
  - [ ] No `useNotifications()` or `alert()` introduced
  - [ ] No new `any` types in new files beyond documented dynamic-data shapes
  - [ ] All new functions ≤ 30 lines
  - [ ] `@moix197/server-helpers` not imported from any client component (grep check)
  - [ ] `SolidButton` used for any new buttons (N/A — this plan adds no new buttons)
- [ ] Verify Network-tab improvements are still present after full regression:
  - [ ] Layout pages show `bulkFetch` POST on first navigation
  - [ ] High-impact pages show single POST instead of N individual GETs
- [ ] Manual feature regression: navigate all dashboard pages; create/edit/delete items; switch
  tenants; verify widget loading/empty/error states; verify realtime updates still work
- [ ] Verify `useRelatedItemsData` error states surface in UI (intentionally trigger a fetch error
  for a related-items tab)

**Verification:**
- [ ] All tests pass in both `packages/base-dashboard` and `apps/base-app`
- [ ] `tsc --noEmit` has no new errors in any workspace
- [ ] Consumer count matches Phase 1 baseline (same `useDashboardData` count)
- [ ] No CLAUDE.md invariant violations
- [ ] Manual regression complete and clean
- [ ] Before/after Network-tab data from Phases 5 and 6 still holds

**Phase review:**
- [ ] Code-reviewer agent performs end-to-end review across all changed files
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All phase checkboxes above are ticked
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Phase marked complete

---

## Documentation

| Change | README to update |
|---|---|
| `useCategoryStatusForCategory` hook added | `packages/base-dashboard/README.md` — add to API / Available Hooks section |
| `useWidgetData` error branch wired | `packages/base-dashboard/README.md` — update `useWidgetData` description to note error phase |
| `useRelatedItemsData` error fields added | `packages/base-dashboard/README.md` — update return type table |
| `shouldSkipNestedLoading` extracted to `utils/relatedItems.ts` | `packages/base-dashboard/README.md` — add to utils section |
| Layout pre-warming | `apps/base-app` `README.md` — note that layouts pre-warm `userTenants` via `bulkFetch` |
| Page-level bulk adoption | `packages/base-dashboard/README.md` — add `bulkFetch` usage example in "Performance Patterns" section |

---

## Human Summary

The dashboard refactor (Phases 1–9) delivered two new context APIs without changing any existing
consumer. This plan migrates opt-in consumers onto those APIs in nine phases.

**Phase 0** creates the worktree. **Phase 1** re-runs the consumer audit to confirm the research
numbers are still accurate at execution time — no code changes.

**Phase 2** adds a consumer-friendly `useCategoryStatusForCategory("tasks", filters)` hook so
callers never have to think about cache key construction. The raw `getCategoryStatus(key)` on the
context value remains for internal use.

**Phase 3** wires `useWidgetData` to read from `getCategoryStatus` instead of inferring state
from data nullness. The externally-visible `WidgetState` return type is unchanged — the three
widget components need no modifications. The only behavior change is a bug fix: fetch errors now
return `{ status: "error" }` instead of keeping the widget in a permanent loading spinner.
Phase 3 is independent of Phase 2 — it uses `getCategoryStatus` directly from context, not the
new `useCategoryStatusForCategory` hook. A separate `useEffect` is used to detect the error
phase because `handleData` only fires on data changes and will not fire on fetch errors that
leave the cached value unchanged.

**Phase 4** fixes two unhandled promise rejections in `useRelatedItemsData` and de-duplicates
the `shouldSkipNestedLoading` helper that was independently reimplemented in two files. Error
information is surfaced as additive optional fields on the return type — the two existing call
sites are not broken.

**Phase 5** adds a one-time `bulkFetch` call to both shared layouts. Both layouts are already
`"use client"` components, so the `useEffect` is added directly with no prewarmer sub-component
needed. The layouts already fetch `userTenants` — moving that fetch earlier (into a bulk call at
the layout level) means child pages get warm-cache hits for free. The layouts themselves are
otherwise unchanged.

**Phase 6** adopts `bulkFetch` on the four pages with the most `useDashboardData` calls. The
existing calls remain untouched; the bulk fetch fires once on mount and pre-warms the cache so
those calls hit warm cache. Network-tab before/after numbers are recorded for each page.

**Phase 7** migrates the four shared-surface loading-signal consumers (two package components
and both dashboard layouts) to `useCategoryStatusForCategory`. These are grouped together
because a regression in any of them affects many pages. **Phase 8** migrates the remaining
four page-level sites (including the `[itemId]` redirect-guard fix). Each site gains an
explicit error branch; the silent forever-spinner on error becomes a visible error state.
Splitting the original single Phase 7 into 7 and 8 keeps each commit coherent — shared-surface
changes ship separately from page-level changes so a regression in one does not block the other.

**Phase 9** is the final verification: full test suite, type check, consumer-count audit, manual
regression, and invariant checks.

Total scope: 1 new file (`utils/relatedItems.ts`), modifications to 12–16 existing files
(includes both `RelatedItemWithList.tsx` files if the forms version also reimplements
`shouldSkipNestedLoading`), 0 files deleted, 0 new API routes, 0 schema changes.
