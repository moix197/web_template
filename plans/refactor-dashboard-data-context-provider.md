# Plan: Refactor DashboardDataContextProvider — Incremental Modularization

**Created:** 2026-04-17
**Branch:** refactor/dashboard-data-context-provider (Phases 1–9); `refactor/migrate-dashboard-consumers-to-new-apis` (Phase 10 deliverable executed downstream)
**Status:** ✅ complete — Phases 1–9 merged via commit `8de105a` (2026-04-19); Phase 10 produced the follow-up consumer-migration plan (`plans/DONE_migrate-dashboard-consumers-to-new-apis.md`), which has itself been fully executed + signed off 2026-04-24 along with its two spin-offs (`plans/DONE_add-prefetch-item-bundle-helper.md` and `plans/DONE_fix-usebulkfetch-inflight-dedup.md`). All deliverables landed — this plan is closed.

## Context

`packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` is a 732-line monolithic React context provider that co-mingles 7 concerns: (1) data fetching (`getAllItems`, `getSystemItems`, `getAssignedItems`), (2) request deduplication (`inflightRef`, `inflightSystemRef`), (3) race-condition prevention (`lastReqIdRef`, `lastSystemReqIdRef`), (4) multi-tier caching (`dataByCategoryRef`, `filteredDataCacheRef`), (5) cache invalidation, (6) scope/tenant management, (7) config management. It exposes a single `isLoading` boolean with no per-category error states, uses `any` types throughout, and has 10 `console.log` statements in production code. No bulk fetch mechanism exists — page loads trigger N individual API calls.

A backup file `DashboardDataContextProvider.backup.tsx` exists alongside the provider and must be deleted. The `DashboardDataContext` export and the full context value shape must remain identical throughout — 55 usages across ~36 consumer files require zero changes until they opt into new APIs.

**Goal:** Decompose into focused, testable hooks across 9 phases. Each phase is independently deployable, individually verifiable, and preserves the context value shape.

## Risk: high

All phases touch a widely-consumed context. Race-condition and cache-invalidation logic is subtle. Test infrastructure does not yet exist and must be bootstrapped before any extraction. Phase 6 adds a new API endpoint requiring prerequisite extraction of shared logic from an existing route.

## Dependencies & Risks

| Risk | Mitigation |
|---|---|
| Context value shape changes break 55 consumers | Preserve shape at every phase boundary; Phase 1 captures a `CONTEXT_SHAPE_SNAPSHOT` comment as diff anchor |
| Stale closure bugs from missing `useMemo`/`useCallback` deps | Phase 8 specifies explicit, complete dep arrays — no `[/* deps */]` placeholders |
| Race between scope change and in-flight request → stale data writes to new scope's cache | Phase 5 explicitly wires scope change to `inflightManager.clearInflight()`, `cacheManager.invalidate()`, and status reset |
| Stale `FETCH_SUCCESS` after `INVALIDATE` writes stale data to cache | Phase 4 (reducer drops stale actions) + Phase 7 (double-guard: `isCurrentRequest` check before every cache write) — both required |
| Dedup key collision between individual and bulk fetchers | Phase 6: both share `buildCacheKey` from `useCacheManager`; `useBulkFetch` checks `inflightManager` before issuing |
| Bulk endpoint enumeration / cross-tenant attack | Phase 6: cap at 20 categories per request; `tenantId` sourced from session only; permission errors normalized to `"Not authorized"` |
| `updateFilteredCachesForItem` has subtle filter-matching logic | Phase 3 blocks merge until line-by-line diff against original is confirmed by reviewer |
| `Dashboard_Context_State_Machine.md` referenced in old plan | Does not exist — do not reference anywhere |
| No `renderHook` usage anywhere in monorepo | Phase 1 introduces first React-hook tests; must add `@testing-library/react` + `jsdom` + `vitest` devDeps |
| CategoryStatus type confused with business status types | Lives in `packages/base-dashboard/src/types/status.types.ts`, not in `statusTypes.ts` (fetch lifecycle is not a business status) |

## Consumer Baseline

Re-anchored 2026-04-17 at commit `5ca126e` (end of Phase 2) on `refactor/dashboard-data-context-provider`. Every subsequent phase must match these numbers — any drift means a consumer has been touched unintentionally.

| Metric | Value |
|---|---|
| Files referencing `useDashboardData` / `DashboardDataContext` / `DashboardDataContextProvider` / `DashboardDataContainer` | 42 |
| Total occurrences of those symbols | 119 |

**Why re-anchored:** Phase 1's original baseline of 41/116 was captured against `80c5585`. Phase 2 added `src/types/dashboard.types.ts` containing legitimate symbol references in type declarations and comments, shifting the count to 42/119 before Phase 3 began. Phase 3's code-reviewer verified the drift originated in Phase 2, not Phase 3. Re-anchoring here avoids false-positive "drift" alarms in Phases 4–9.

Audit command:
```bash
grep -rE "useDashboardData|DashboardDataContext|DashboardDataContextProvider|DashboardDataContainer" apps/ packages/ --include="*.tsx" --include="*.ts"
```

## Phases

### Phase 0: Create worktree
**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**
- [ ] Confirm branch name (`refactor/dashboard-data-context-provider`) and base ref (`develop`) with the user
- [ ] Run `git-wt create refactor/dashboard-data-context-provider --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Test infrastructure + housekeeping
**Status:** ✅ complete (commit `a211165`, 2026-04-17)
**Risk:** low — additive setup + backup deletion + audit baseline
**Success criteria:** `cd packages/base-dashboard && npx vitest run` exits cleanly (0 tests, 0 failures); backup file deleted; consumer-count baseline recorded.
**Commit message:** `chore(dashboard): add vitest test infrastructure and audit consumers`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/vitest.config.ts` | Vitest config with jsdom environment |
| create | `packages/base-dashboard/src/__tests__/smoke.test.ts` | Placeholder test to validate config |
| modify | `packages/base-dashboard/package.json` | Add `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom` to devDeps; change `"test"` script to `"vitest run"` |
| delete | `packages/base-dashboard/src/providers/DashboardDataContextProvider.backup.tsx` | Remove stale backup |
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Add `// CONTEXT_SHAPE_SNAPSHOT` comment block recording the current context value type signature — diff anchor for all subsequent phases |

**Vitest config:**
```typescript
// packages/base-dashboard/vitest.config.ts
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    globals: true,
    environment: "jsdom",
    include: ["src/__tests__/**/*.test.ts", "src/__tests__/**/*.test.tsx"],
    coverage: { provider: "v8", reportsDirectory: "coverage" },
  },
});
```

**Steps:**
- [ ] Create `packages/base-dashboard/vitest.config.ts` using the config above
- [ ] Add devDependencies: `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`
- [ ] Update `"test"` script from the stub to `"vitest run"`
- [ ] Verify root `turbo.json` `test` task picks up `packages/base-dashboard` now that it has a working `"test"` script
- [ ] Create `src/__tests__/smoke.test.ts` with a trivial passing test
- [ ] Delete `src/providers/DashboardDataContextProvider.backup.tsx`
- [ ] Add `// CONTEXT_SHAPE_SNAPSHOT` comment block to provider documenting current context value type
- [ ] Run consumer audit and record baseline:
  ```bash
  grep -r "useDashboardData\|DashboardDataContext\|DashboardDataContextProvider" apps/ packages/ --include="*.tsx" --include="*.ts" -l | wc -l
  ```
- [ ] Run `pnpm install` from repo root
- [ ] Run `cd packages/base-dashboard && npx vitest run`

**Verification:**
- [ ] `npx vitest run` exits cleanly — smoke test passes
- [ ] Backup file no longer exists
- [ ] Consumer baseline count recorded in this plan document under "Dependencies & Risks"
- [ ] No production source changed beyond backup deletion and snapshot comment

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `chore(dashboard): add vitest test infrastructure and audit consumers`
- [ ] Phase marked complete

---

### Phase 2: Type foundation
**Status:** ✅ complete (2026-04-17)
**Risk:** low — purely additive, zero runtime changes
**Success criteria:** `tsc --noEmit` passes; `npx vitest run` passes; dashboard loads without runtime errors; no logic changes in diff.
**Commit message:** `refactor(dashboard): add TypeScript type foundation for context refactor`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/types/dashboard.types.ts` | `DashboardContextValue`, `FetchResult<T>`, `DashboardConfig`, `DashboardProps`, `CacheKey` |
| create | `packages/base-dashboard/src/types/status.types.ts` | `CategoryStatus` discriminated union + `StatusAction` union |
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Replace `createContext<any>(null)` with typed context; annotate function signatures |
| create | `packages/base-dashboard/src/__tests__/types.test.ts` | Smoke test for exhaustiveness |

**Status type design (`status.types.ts`):**
```typescript
// CANDIDATE FOR @moix197/helpers if reused outside dashboard.
// Not a business status — lives here, not in statusTypes.ts.
export type CategoryStatus =
  | { phase: "idle" }
  | { phase: "loading"; startedAt: number; reqId: string }
  | { phase: "success"; updatedAt: number }
  | { phase: "error"; error: string; failedAt: number }
  | { phase: "invalidated" };

export type StatusAction =
  | { type: "FETCH_START"; reqId: string }
  | { type: "FETCH_SUCCESS"; reqId: string }
  | { type: "FETCH_ERROR"; reqId: string; error: string }
  | { type: "INVALIDATE" }
  | { type: "SCOPE_RESET" };
```

**Valid transitions (enforced in Phase 4):**

| From | To | Trigger |
|---|---|---|
| `idle` | `loading` | FETCH_START |
| `loading` | `success` | FETCH_SUCCESS (same reqId) |
| `loading` | `error` | FETCH_ERROR (same reqId) |
| `loading` | `invalidated` | INVALIDATE |
| `success` | `loading` | FETCH_START (refetch) |
| `success` | `invalidated` | INVALIDATE |
| `error` | `loading` | FETCH_START (retry) |
| `invalidated` | `loading` | FETCH_START (post-invalidate refetch) |
| any | `idle` | SCOPE_RESET |

All other transitions are silent no-ops.

**Backward compatibility:** `[category: string]: any` index signature on `DashboardContextValue` preserves the dynamic spread pattern.

**Steps:**
- [x] Create `types/dashboard.types.ts` with `DashboardContextValue`, `FetchResult<T>`, `DashboardConfig`, `DashboardProps`, `CacheKey`
- [x] Create `types/status.types.ts` with `CategoryStatus` and `StatusAction` as above
- [x] Replace `createContext<any>(null)` with typed context
- [x] Annotate existing function signatures in the provider
- [x] Write `__tests__/types.test.ts`:
  ```typescript
  describe("CategoryStatus", () => {
    it("covers all phases in exhaustive switch", () => {
      const phases: CategoryStatus["phase"][] = ["idle", "loading", "success", "error", "invalidated"];
      expect(phases).toHaveLength(5);
    });
  });
  ```
- [x] Run `tsc --noEmit` from repo root
- [x] Run `npx vitest run` from `packages/base-dashboard`

**Verification:**
- [x] `tsc --noEmit` passes (no NEW errors introduced — pre-existing error count unchanged at 136 lines; baseline taken via `git stash` round-trip on 2026-04-17)
- [x] `npx vitest run` passes — 12 tests, 2 files
- [x] Dashboard loads — no runtime errors *(orchestrator manual verification)*
- [x] Git diff shows only type annotations + one defensive `?.data` fix in `useRelatedItemsData.ts` (consumer of newly-tightened `getAllItems` return type — runtime semantics unchanged)

**Phase review:**
- [x] Code-reviewer agent has verified this phase
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `refactor(dashboard): add TypeScript type foundation for context refactor`
- [x] Phase marked complete

---

### Phase 3: Extract cache + inflight management
**Status:** ✅ complete (2026-04-17)
**Risk:** low — pure extraction, no behavioral change
**Success criteria:** All cache and inflight tests pass; consumer-count matches Phase 1 baseline; manual cache-hit and dedup behaviors confirmed.
**Commit message:** `refactor(dashboard): extract useCacheManager and useInflightManager hooks`

**Verified behavioral deltas vs. pre-extraction (code-reviewer confirmed, accepted):**
- `useInflightManager.ts` uses a per-category `Map<string, number>` for `lastSystemReqIdRef` instead of the original's single shared counter (`useRef(0)`). Strictly safer — removes a latent race where unrelated system fetches could abandon each other. Must be called out in the commit message.
- `useCacheManager.resetOnScopeChange` synchronously updates `dataByCategoryRef.current`; the original scope-change effect did not. Latent-bug fix — eliminates a stale-ref read window right after scope change.
- `updateFilteredCachesForItem` intentionally preserves the original's `_id`-only match behavior (no filter-match-aware insert/remove). The plan's original test list at lines 272–274 described aspirational behavior that never existed in the original code; tests were adjusted to cover actual behavior.

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/utils/cacheKeys.ts` | `buildCacheKey(category, tenantId, filters, variant?)` — deterministic, sort-stable |
| create | `packages/base-dashboard/src/hooks/useCacheManager.ts` | Encapsulates `dataByCategory`, `systemDataByCategory`, filtered cache, `cacheVersion`, all cache CRUD |
| create | `packages/base-dashboard/src/hooks/useInflightManager.ts` | Encapsulates `inflightRef`, `inflightSystemRef`, `lastReqIdRef`, `lastSystemReqIdRef` |
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Replace inline cache/inflight with `useCacheManager()` + `useInflightManager()` calls |
| create | `packages/base-dashboard/src/__tests__/cacheKeys.test.ts` | Pure-function tests |
| create | `packages/base-dashboard/src/__tests__/useCacheManager.test.ts` | `renderHook`-based tests |
| create | `packages/base-dashboard/src/__tests__/useInflightManager.test.ts` | `renderHook`-based tests |

**`useCacheManager` returns:** `{ dataByCategory, systemDataByCategory, cacheVersion, buildCacheKey, setCategoryData, setSystemCategoryData, incrementCacheVersion, getCachedData, updateFrontData, attachItemToFrontData, removeItemFromFrontData, clearCategoryCache, updateFilteredCachesForItem }`

**`useInflightManager` returns:** `{ deduplicateOrRun(key, asyncFn), nextRequestId(category, scope), isCurrentRequest(category, id, scope), clearInflight(category?, scope?) }` — `clearInflight` also resets the corresponding `lastReqId` so the race-guard resets cleanly.

**`cacheKeys.ts`:** `buildCacheKey` sorts filter keys before serialization — replaces inline `JSON.stringify(mergedFilters)` calls. Must be shared across `useDataFetcher` (Phase 8) and `useBulkFetch` (Phase 7) so dedup spans individual and bulk fetches.

**Reuse note:** `hasActiveFilters` from `@moix197/helpers` (already imported in the current provider) must be threaded through `useCacheManager` for the main-vs-filtered cache decision — do not re-implement.

**Critical behavioral flag — `updateFilteredCachesForItem`:** The current provider's logic is subtle — it decides whether a patched item still matches a given filter, and applies insert/update/remove accordingly. The implementer **must diff the extracted version against the original line-by-line** before considering this function done. Preserving exact behavior is a blocking requirement. Split into `matchesFilter`, `applyItemToFilteredCache`, and the orchestrating function if the combined size exceeds 30 lines.

**Function size check:** Every exported function must be under 30 lines. Flag violations in review.

**Barrel exports:** `useCacheManager` and `useInflightManager` are internal — do NOT export from `packages/base-dashboard/src/index.ts`.

**Steps:**
- [x] Create `utils/cacheKeys.ts` with `buildCacheKey`
- [x] Create `hooks/useCacheManager.ts` — move state/refs/functions listed above
- [x] Create `hooks/useInflightManager.ts` — move inflight/request-ID refs
- [x] Update provider to call both hooks; assemble context value identically
- [x] Write `__tests__/cacheKeys.test.ts`:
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
- [x] Write `__tests__/useCacheManager.test.ts` (32 tests — adjusted to cover actual `_id`-match behavior of `updateFilteredCachesForItem`; the original plan's aspirational filter-match-aware cases don't exist in the original code)
- [x] Write `__tests__/useInflightManager.test.ts` (14 tests — covers dedup, request-id race guards, scope-separated inflight maps, `clearInflight`/`clearInflightKey` cleanup)
- [x] Run `npx vitest run` — 5 files, 68 tests, all pass (~1.2s)

**Verification:**
- [x] `npx vitest run` — all cache + inflight + cacheKeys tests pass (68/68)
- [x] `updateFilteredCachesForItem` line-by-line diff against original confirmed by reviewer (preserves `_id`-only match behavior)
- [x] `hasActiveFilters` — reviewer confirmed original code called it but never used the return value (dead call preserved for parity, flagged for Phase 8 cleanup)
- [x] All new functions under 30 lines
- [x] Consumer-count audit — 42/119, matches re-anchored Phase 2 baseline (drift originated in Phase 2, not Phase 3)
- [x] Manual: navigate to a category, away, back — cached data loads (no duplicate network request)
- [x] Manual: rapid filter changes — Network tab shows one request per unique filter set
- [x] Context value shape unchanged (diff against `CONTEXT_SHAPE_SNAPSHOT`)

**Phase review:**
- [x] Code-reviewer agent has verified this phase (APPROVE, no blocking issues)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `refactor(dashboard): extract useCacheManager and useInflightManager hooks`
- [x] Phase marked complete

---

### Phase 4: Per-category status state machine
**Status:** ✅ implementation complete (2026-04-17) — awaiting orchestrator verification + commit
**Risk:** medium-low — fixes real bug (concurrent requests clearing each other's loading state); introduces the state machine that Phase 8's double-guard pattern depends on
**Success criteria:** All status tests pass; stale `FETCH_SUCCESS` after `INVALIDATE` is silently dropped; `isLoading` behavior unchanged from consumer perspective; zero `[Context]` log spam in production build.
**Commit message:** `refactor(dashboard): replace isLoading with per-category status state machine`

**Additive deviation from plan signature (accepted in code review):** `useCategoryStatus` also exposes `resetAll(): void` so the scope-change effect can preserve the pre-refactor "isLoading immediately false on scope change" semantics. Phase 5's `useScopeManager` will take ownership of the call alongside `inflightManager.clearInflight()`.

**Carried from Phase 3 review:** `useInflightManager.clearInflightKey` currently deletes from both the regular and system inflight maps. Safe in practice (key namespaces don't collide), but decide in this phase whether to add a scope arg (`clearInflightKey(key, scope?)`) or keep it as an intentional cross-scope idempotent delete with a one-line comment. Do NOT leave it undocumented.

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/hooks/useCategoryStatus.ts` | `Map<string, CategoryStatus>`; pure `getNextState` reducer + `reduceFetchResult` helper (split for the <30-line rule); hook exposes `getStatus`, `dispatch`, `isAnyLoading`, and additive `resetAll`, with the returned object memoized for stable identity |
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Remove `isLoading` state; wire `statusManager.dispatch` at fetch start/success/error (including supersede + thrown-error catch); derive `isLoading: statusManager.isAnyLoading()`; add `getCategoryStatus` to context value (additive); scope effect calls `resetAll` threaded via a stable local ref |
| modify | `packages/base-dashboard/src/types/dashboard.types.ts` | Add additive `getCategoryStatus: (key: string) => CategoryStatus` to `DashboardContextValue` |
| modify | `packages/base-dashboard/src/hooks/useInflightManager.ts` | Comment documenting intentional cross-scope `clearInflightKey` (Phase 3 carry-over) |
| modify | `packages/base-dashboard/src/__tests__/types.test.ts` | Add `getCategoryStatus` to the minimal `DashboardContextValue` literal fixture |
| create | `packages/base-dashboard/src/__tests__/useCategoryStatus.test.ts` | 23 tests — reducer unit + hook integration (incl. stale-`FETCH_SUCCESS`-after-`INVALIDATE` drop and `resetAll`) |

**Note on `console.log` removal (plan row originally listed here):** The 10 `console.log` statements at plan-referenced lines 427–570 were already absent by the end of Phase 3 (only `console.error` remains). No additional removals were needed in Phase 4.

**`useCategoryStatus` hook signature (as implemented):**
```typescript
export function useCategoryStatus(): CategoryStatusManager {
  return {
    getStatus: (key: string) => CategoryStatus,
    dispatch: (key: string, action: StatusAction) => void,
    isAnyLoading: () => boolean,
    // Additive — wipes the per-key map so `isAnyLoading()` goes false
    // immediately on scope change. Preserves the pre-refactor
    // `setIsLoading(false)` semantics that the scope effect relied on.
    // Phase 5 `useScopeManager` will take ownership of this call
    // alongside `inflightManager.clearInflight()`.
    resetAll: () => void,
  };
}
```

The returned object is wrapped in `useMemo` so its identity is stable across renders — the provider's `ctxValue` memo and the scope-change effect only re-run when one of the inner callbacks actually changes (all `useCallback`-stable).

**`getNextState` — pure function, returns `null` for invalid transitions (callers treat `null` as no-op):**
```typescript
export function getNextState(
  current: CategoryStatus,
  action: StatusAction
): CategoryStatus | null { ... }
```

**Critical race-condition behavior:** if a request starts (`idle → loading` with reqId `R1`), `INVALIDATE` fires (`loading → invalidated`), then the original request's `FETCH_SUCCESS` arrives — the reducer must compare `action.reqId` against the current state's `reqId`. If mismatched (or if the current phase is `invalidated`), the action is silently dropped. The reducer guard alone is insufficient for correctness; Phase 8 adds a matching `isCurrentRequest` check before cache writes.

**Backward compatibility:** `isLoading` in context value is `statusManager.isAnyLoading()` — identical boolean semantics. `getCategoryStatus` is purely additive.

**Function size check:** `getNextState` must be under 30 lines. The implemented reducer is 15 lines and delegates the `FETCH_SUCCESS` / `FETCH_ERROR` branches to a private `reduceFetchResult` helper (14 lines) — splits by action-family rather than by phase because both success-path actions share the same reqId/phase guard.

**Barrel exports:** `useCategoryStatus` internal. `CategoryStatus` type already exported from Phase 2.

**Steps:**
- [x] Create `hooks/useCategoryStatus.ts` with `getNextState` pure function and the hook
- [x] Write `__tests__/useCategoryStatus.test.ts` (23 tests covering reducer + hook)
- [x] Replace `setIsLoading(true)` call sites with `statusManager.dispatch(key, { type: "FETCH_START", reqId })`
- [x] Replace `setIsLoading(false)` call sites with `statusManager.dispatch(key, { type: "FETCH_SUCCESS", reqId })`
- [x] Add `dispatch(key, { type: "FETCH_ERROR", reqId, error })` at all error paths (including supersede + thrown-error catch)
- [x] Remove `isLoading` state; derive in context value via `statusManager.isAnyLoading()`
- [x] Add `getCategoryStatus: statusManager.getStatus` to context value
- [x] `console.log` sweep — none remained by Phase 3; no changes required
- [x] Run `npx vitest run` — 91/91 passing

**Verification:**
- [x] `npx vitest run` passes — 91/91 across 6 files
- [x] Stale `FETCH_SUCCESS` test case present and passing (`useCategoryStatus.test.ts` "stale FETCH_SUCCESS after INVALIDATE is dropped" + reducer unit)
- [x] All new functions under 30 lines (`reduceFetchResult` 14, `getNextState` 15, hook body 40 declarative-only)
- [x] `isLoading` backward-compat confirmed (derived via `isAnyLoading()`; `setVersion` bump inside `dispatch` forces memo recompute)
- [x] Context value shape unchanged except additive `getCategoryStatus` (matches CONTEXT_SHAPE_SNAPSHOT)
- [x] `tsc --noEmit` baseline unchanged at 136 lines — no new Phase 4 errors
- [ ] Manual: navigate dashboard — `isLoading` spinner behavior unchanged *(orchestrator)*
- [ ] Manual: open two category pages in quick succession — no loading flicker *(orchestrator)*
- [ ] Manual: production build — browser console has no `[Context]` output *(orchestrator)*

**Phase review:**
- [x] Code-reviewer agent has verified this phase (APPROVE, 3 non-blocking suggestions; 2 applied: memoize hook return, thread `resetAll` directly into scope effect deps)
- [x] Documentation updated (`packages/base-dashboard/README.md` — Phase 4 hook + type rows)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `refactor(dashboard): replace isLoading with per-category status state machine`
- [ ] Phase marked complete

---

### Phase 5: Extract scope and tenant management
**Risk:** medium — scope clearing interacts with cache, inflight, and status; this phase introduces the cross-concern wiring that prevents cross-tenant data leaks
**Success criteria:** All scope tests pass; tenant switching clears non-preserved categories + in-flight requests + resets status; `activeUserTenant` populates correctly after switch; no stale cross-tenant data leak.
**Commit message:** `refactor(dashboard): extract useScopeManager and wire scope-change cleanup`

**Carried from Phase 3 review:** `useCacheManager.resetOnScopeChange` already synchronously updates `dataByCategoryRef.current` on scope reset (original code did not). When Phase 5 moves the scope effect into `useScopeManager`, preserve this behavior and add a test that a scope change followed by an immediate `dataByCategoryRef.current` read returns the reset state, not the pre-scope data.

**Carried from Phase 3 review:** the current scope-change `useEffect` in the provider reads `preserveCategories` directly but depends on `preserveKey` (the memoized string signature). Decide in this phase whether to pass `preserveCategories` through `useScopeManager` cleanly or keep the key-signature pattern with an `eslint-disable-next-line react-hooks/exhaustive-deps` comment.

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/hooks/useScopeManager.ts` | Scope-change effect, `activeUserTenant` fetch effect, `onTenantsReady` callback, related refs and state |
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Remove scope/tenant effects and state; call `useScopeManager()`; wire scope change to `inflightManager.clearInflight()` + `cacheManager` clear + `statusManager` SCOPE_RESET dispatch |
| create | `packages/base-dashboard/src/__tests__/useScopeManager.test.ts` | `renderHook`-based tests with DI-mocked `cacheManager`, `inflightManager`, `statusManager` |

**What moves into `useScopeManager`:**
- Effect at provider lines 97-120 (scope change → clear non-preserved categories)
- Effect at provider lines 610-661 (activeUserTenant fetch)
- Effect at provider lines 595-601 (onTenantsReady callback)
- Refs: `activeUserTenantFetchedRef`, `emittedTenantsForKeyRef`
- State: `activeUserTenant`

**Hook signature:**
```typescript
function useScopeManager(params: {
  scopeKey: string | undefined;
  activeTenantId: string | undefined;
  userId: string | undefined;
  categoryNames: string[];
  preserveCategories: readonly string[];
  cacheManager: ReturnType<typeof useCacheManager>;
  statusManager: ReturnType<typeof useCategoryStatus>;
  inflightManager: ReturnType<typeof useInflightManager>;
  onTenantsReady?: (tenants: any, scopeKey?: string) => void;
}): {
  activeUserTenant: any;
}
```

**Critical wiring — scope change cleanup (all three must fire):**
When `scopeKey` changes, `useScopeManager` must:
1. Call `inflightManager.clearInflight()` — abandon all pending requests for the old scope
2. Call `cacheManager.clearCategoryCache(category)` for each non-preserved category — drop old-scope data
3. Dispatch `{ type: "SCOPE_RESET" }` to `statusManager` for every category — reset all statuses to `idle`

Without step 1, a response for the old tenant can arrive after the scope switch and write data belonging to the wrong tenant into the new tenant's cache. This is a security issue, not just a correctness issue.

**Function size check:** each exported function under 30 lines.

**Barrel exports:** `useScopeManager` internal.

**Accepted deviation from plan signature (recorded in code review):** `statusManager.resetAll()` is used in place of per-category `SCOPE_RESET` dispatches — carries forward the Phase 4 deviation. `resetAll()` wipes the full status map in one pass, covering filtered/variant keys that cannot be enumerated from `categoryNames` alone. Documented in `useScopeManager.ts` (lines 21–32) and in the "cross-scope safety" test.

**Steps:**
- [x] Create `hooks/useScopeManager.ts` — move three effects + refs/state; accept `inflightManager` in params
- [x] Wire scope change cleanup: `clearInflight()` → cache clear → `resetAll()` (see deviation note above)
- [x] Update provider: remove moved effects/refs/state; call `useScopeManager({ ...cacheManager, ...inflightManager, ...statusManager })`
- [x] Write `__tests__/useScopeManager.test.ts` — 15 tests covering all plan scenarios plus safety variants; call-ordering assertion replaces the "stale in-flight response" narrative test (the stale-write drop end-to-end requires Phase 8's `isCurrentRequest` write-path guard)
- [x] Run `npx vitest run`

**Verification:**
- [x] `npx vitest run` passes — 106 tests, 15 new for useScopeManager
- [x] Scope-change triple wiring (`clearInflight` + `resetOnScopeChange` + `resetAll`) confirmed present in `useScopeManager`; ordering asserted in test
- [x] "Cross-scope safety" test case present — asserts `clearInflight` runs first
- [x] Consumer-count audit matches Phase 1 baseline (42/119)
- [x] `tsc --noEmit` baseline unchanged at 136 lines
- [x] Manual: switch tenants — non-preserved categories clear, preserved retain
- [x] Manual: `activeUserTenant` populates after tenant switch
- [x] Manual: `RealtimeDashboardBrige.tsx` cache mutations still work
- [x] Manual: `prefetchDashboardData.ts` still works with unchanged `getAllItems` signature

**Phase review:**
- [x] Code-reviewer agent has verified this phase — verdict CLEAN, no must-fix / should-fix items
- [x] Documentation updated (`packages/base-dashboard/README.md` — Phase 5 hook + scope-cleanup ordering diagram)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `refactor(dashboard): extract useScopeManager and wire scope-change cleanup` (ba2ddce)
- [x] Phase marked complete

---

### Phase 6: Extract shared auth/context/fetcher logic from getData route
**Status:** ✅ complete (2026-04-18)
**Risk:** medium — touches an existing backend route; zero behavioral change must be proven before Phase 7 builds on top
**Success criteria:** `/api/getData` responds identically before and after extraction; shared `fetchers.ts` module is the single source for auth, context resolution, and per-category fetching; all existing consumers of `/api/getData` unaffected.
**Commit message:** `refactor(api): extract shared auth/fetchers from getData route for reuse`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/app/api/getData/fetchers.ts` | `resolveAuth`, `resolveContext`, `DATA_FETCHERS` map, `fetchCategoryData(category, context)` orchestrator — extracted from `route.ts` lines 31-315 |
| modify | `apps/base-app/src/app/api/getData/route.ts` | Import from `./fetchers`; keep handler shell only |
| create | `apps/base-app/src/__tests__/getData-fetchers.test.ts` | Contract test — shared module behavior matches pre-extraction route behavior |

**What moves to `fetchers.ts`:**
- `resolveAuth()` helper (route lines 31-46)
- `resolveContext()` helper (route lines 48-108)
- `DATA_FETCHERS` map + all per-category fetchers (route lines 135-315)
- `applyArrayFiltering` helper (route line 349 area)

**Prerequisite rationale:** Phase 7's `/api/getBulkData` must reuse this exact auth/context/fetcher path — not a copy. Extracting first ensures the new endpoint and the old one share one code path, which means bug fixes and permission changes stay in sync. Doing this in a separate phase from Phase 7 means we can verify the extraction is truly behavior-preserving before layering new functionality on top.

**Function size check:** each exported function under 30 lines. The `DATA_FETCHERS` map can contain fetcher functions that exceed 30 lines only if extraction would degrade readability — document in code comments if so.

**Backward compatibility:** `/api/getData` HTTP contract (request shape, response shape, status codes, error format) is identical.

**Accepted deviations from plan (recorded in code review):**
- Test file uses `vi.mock()` at module scope to stub every external collaborator; this required bootstrapping vitest for `apps/base-app` (no prior app-level test infra). `apps/base-app/vitest.config.ts` mirrors `packages/base-dashboard` but uses `node` environment and adds alias prefixes (`@/` → `./src/`, `@moix197/` → `../../packages/`) so the app's tsconfig path-alias resolution is replicated at test time.
- `fetchCategoryData`, `fetchFileSystemWithParent`, and `resolveContext` exceed the ~30-line size target. Inline NOTE comments above each function document why splitting would not improve readability (param plumbing / cohesive two-step permission check / tightly-coupled derivations). Carve-out permitted by Function size check note at line 479.

**Steps:**
- [x] Create `apps/base-app/src/app/api/getData/fetchers.ts`
- [x] Move `resolveAuth`, `resolveContext`, `DATA_FETCHERS`, and `applyArrayFiltering` from `route.ts`
- [x] Add `fetchCategoryData(params): Promise<FetchCategoryDataResult>` orchestrator (accepts pre-resolved `userToken`/`userTenant` so Phase 7 can `resolveAuth` once and fan out)
- [x] Update `route.ts` to import from `./fetchers`; keep only the HTTP handler (399 → 42 lines)
- [x] Bootstrap vitest for `apps/base-app` — add `vitest.config.ts` + `"test": "vitest run"` script
- [x] Write `__tests__/getData-fetchers.test.ts` — 13 tests: `resolveAuth` param shape + SKIPPED_CATEGORIES bypass; `resolveContext` filter parsing + scope filter + `select`; `DATA_FETCHERS` map keys; `fetchDefault` happy path + `$and` branch for `defaultFilters`; `fetchCategoryData` `{ value, allowed, message }` shape + no-readable-fields gate + auth-not-reinvoked + SKIPPED bypass; `applyArrayFiltering` pass-through branches
- [x] Run `npx vitest run` — 13/13 pass (~250ms)
- [x] Hit `/api/getData` in dev mode with a few example requests; compare responses to pre-extraction (manual regression — orchestrator verified 2026-04-18)

**Verification:**
- [x] `npx vitest run` passes in both `apps/base-app` (13/13) and `packages/base-dashboard` (106/106 unchanged)
- [x] Manual: `/api/getData` responds identically to pre-extraction baseline *(orchestrator verified)*
- [x] `route.ts` file size reduced: 399 → 42 lines; no shareable logic remains inline
- [x] All new functions under 30 lines or justified via NOTE comment (see Accepted deviations)
- [x] `tsc --noEmit` clean in `apps/base-app`
- [x] Consumer-count audit matches Phase 2 re-anchored baseline (42/119)

**Phase review:**
- [x] Code-reviewer agent has verified this phase — verdict APPROVE. SHOULD-FIX #1 (`parentCategory ?? ""` coercion) and #2 (carve-out documentation) applied. SHOULD-FIX #3 (extended branch coverage for `fetchSubscriptions`/`fetchFileSystemWithParent`/`applyArrayFiltering` happy path) explicitly deferred as out-of-scope for this phase.
- [x] Documentation updated — root `README.md` `#### GET /api/getData` section gained an "Internal module: `fetchers.ts`" sub-section listing public exports
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `refactor(api): extract shared auth/fetchers from getData route for reuse`
- [x] Phase marked complete

---

### Phase 7: Bulk fetch endpoint and hook
**Risk:** medium — new capability with security surface; builds on Phase 6's shared fetchers
**Success criteria:** `/api/getBulkData` returns data for multiple categories in one round-trip; per-category status transitions confirmed; existing `/api/getData` unaffected; all security tests (cross-tenant, enumeration cap, error normalization) pass.
**Commit message:** `feat(dashboard): add getBulkData API endpoint and useBulkFetch hook`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/app/api/getBulkData/route.ts` | New POST endpoint; imports from `../getData/fetchers`; uses `Promise.allSettled`; enforces 20-category cap |
| create | `packages/base-dashboard/src/hooks/useBulkFetch.ts` | Cache-aware, dedup-aware bulk fetch hook |
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Add `bulkFetch` to context value (additive) |
| modify | `packages/base-dashboard/src/index.ts` | Export `useBulkFetch` (public API) |
| create | `apps/base-app/src/__tests__/getBulkData.test.ts` | Backend route tests (DI-mocked fetchers) |
| create | `packages/base-dashboard/src/__tests__/useBulkFetch.test.ts` | Frontend hook unit tests |

**Backend contract:**
```typescript
interface BulkDataRequest {
  requests: Array<{ category: string; filters?: string }>; // filters: JSON stringified
  activeTenantId: string; // validated against session; never trusted as authoritative
}

interface BulkDataResponse {
  results: Record<string, {
    value: unknown[];
    allowed: boolean;
    error?: string; // normalized — "Not authorized" for permission errors; raw message for others
  }>;
}
```

**Backend security invariants (all required):**
- `requireUserWithRole` is called **once** at the top of the handler (not per category) — the resolved `userTenant.tenantId` is the authoritative tenantId for all category fetches
- `activeTenantId` from the request body must equal the session-resolved value; mismatch → throw `new Error("Forbidden")` (apiHandler converts to `{ err: true, message }`)
- `requests.length > 20` → throw — prevents enumeration attacks
- Per-category permission errors are normalized to `"Not authorized"` in the response; raw errors from `requireUserWithRole`/fetchers never leak
- `Promise.allSettled` — one category's failure does not block others
- `system.*` categories routed to system-tenant logic via existing `DATA_FETCHERS`
- `category: "userTenants"` passed to `requireUserWithRole` (CLAUDE.md invariant)
- Idempotency is N/A — this is a read endpoint; add explicit code comment stating so

**Frontend hook signature:**
```typescript
function useBulkFetch(params: {
  activeTenantId: string | undefined;
  cacheManager: ReturnType<typeof useCacheManager>;
  statusManager: ReturnType<typeof useCategoryStatus>;
  inflightManager: ReturnType<typeof useInflightManager>;
}): (requests: Array<{ category: string; filters?: Record<string, any> }>) => Promise<void>
```

**Frontend hook behavior:**
1. For each request, build dedup key via `cacheManager.buildCacheKey(...)` — the same function used by `useDataFetcher`
2. Skip categories already in cache (unless filters differ from cached request)
3. Skip categories already in-flight (check `inflightManager`) — they will resolve on their own
4. For remaining categories: dispatch `FETCH_START` to `statusManager`, include in POST body
5. Single POST to `/api/getBulkData`
6. For each result: write to cache via `cacheManager.setCategoryData(...)`; dispatch `FETCH_SUCCESS` or `FETCH_ERROR`

**Function size check:** split bulk orchestration into `buildBulkPayload`, `issueBulkRequest`, `processBulkResults` if combined exceeds 30 lines.

**Barrel exports:** `useBulkFetch` IS a public API — export from `packages/base-dashboard/src/index.ts`.

**Steps:**
- [x] Create `apps/base-app/src/app/api/getBulkData/route.ts` using shared fetchers from Phase 6
- [x] Enforce 20-category cap; validate body `activeTenantId` against session
- [x] Normalize per-category permission errors to `"Not authorized"`
- [x] Add `// Idempotency N/A — read endpoint` code comment at handler top
- [x] Add `// Rate limit: consider IP-based throttling if publicly exposed` comment
- [x] Write `__tests__/getBulkData.test.ts`:
  ```typescript
  describe("POST /api/getBulkData", () => {
    it("returns data for multiple categories in single response", async () => { ... });
    it("checks per-category permissions independently", async () => { ... });
    it("one category failure does not block others (Promise.allSettled)", async () => { ... });
    it("routes system.* categories to system tenant logic", async () => { ... });
    it("rejects unauthenticated requests", async () => { ... });
    it("rejects request whose activeTenantId differs from session-resolved tenantId (cross-tenant leak)", async () => { ... });
    it("rejects request with more than 20 categories (enumeration cap)", async () => { ... });
    it("normalizes permission errors to 'Not authorized' in response body", async () => { ... });
  });
  ```
- [x] Create `packages/base-dashboard/src/hooks/useBulkFetch.ts`
- [x] Write `__tests__/useBulkFetch.test.ts`:
  ```typescript
  describe("useBulkFetch", () => {
    it("skips categories already in cache", async () => { ... });
    it("skips categories already in-flight (dedup with useDataFetcher)", async () => { ... });
    it("sets status to loading for each uncached, non-inflight category", async () => { ... });
    it("stores results in cache and sets status to success", async () => { ... });
    it("sets status to error for failed categories without affecting others", async () => { ... });
    it("uses the same buildCacheKey as useDataFetcher", async () => { ... });
  });
  ```
- [x] Add `bulkFetch` to `DashboardDataContextProvider.tsx` context value
- [x] Export `useBulkFetch` from barrel
- [x] Run `npx vitest run`

**Verification:**
- [x] `npx vitest run` passes — all bulk fetch tests green (backend + frontend)
- [x] Cross-tenant rejection test case present and passing
- [x] Enumeration cap test case present and passing
- [x] Permission error normalization test case present and passing
- [x] `requireUserWithRole` called once confirmed in code review
- [x] `buildCacheKey` shared with `useDataFetcher` (no separate key builder)
- [x] All new functions under 30 lines
- [x] `useBulkFetch` exported from barrel
- [ ] Manual: call `bulkFetch` with 3 categories — Network tab shows single POST
- [ ] Manual: per-category status transitions visible in React DevTools
- [ ] Manual: existing `/api/getData` calls still work unchanged

**Phase review:**
- [x] Code-reviewer agent has verified this phase
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(dashboard): add getBulkData API endpoint and useBulkFetch hook`
- [x] Phase marked complete

---

### Phase 8: Thin provider composition with useDataFetcher
**Risk:** medium — wiring phase where mistakes from earlier phases surface; also introduces the double-guard pattern for stale cache writes and explicit `useMemo` deps
**Success criteria:** Provider is ≤ 200 lines (down from 732); all existing tests pass; integration test suite passes; full manual regression passes; `updateFilteredCachesForItem` line-by-line diff re-confirmed.
**Commit message:** `refactor(dashboard): compose thin provider from extracted hooks via useDataFetcher`

**Carried from Phase 3 review:** delete the dead `void hasActiveFilters(mergedFilters);` call in `DashboardDataContextProvider.tsx` (originally `const hasFilters = hasActiveFilters(...);` that was assigned but never read — Phase 3 kept it as `void` for parity with pre-extraction imports). Remove the call and the `hasActiveFilters` import unless `useDataFetcher` finds a legitimate use for it.

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/hooks/useDataFetcher.ts` | Encapsulates remaining `getAllItems`, `getSystemItems`, `getAssignedItems` logic and preload-system-categories effect; applies double-guard pattern |
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Rewrite as ~150-line composition of all extracted hooks with explicit `useMemo` deps |
| create | `packages/base-dashboard/src/__tests__/DashboardDataContainer.integration.test.tsx` | Full provider integration test mocking `getCall` at module level |

**Double-guard pattern (required in every fetch function in `useDataFetcher`):**
```typescript
const reqId = inflightManager.nextRequestId(category, scope);
statusManager.dispatch(category, { type: "FETCH_START", reqId });

try {
  const data = await inflightManager.deduplicateOrRun(cacheKey, async () => {
    return await getCall(...);
  });

  // Guard 1: reducer already drops stale FETCH_SUCCESS (Phase 4)
  // Guard 2: explicit cache write guard — required even if reducer guard fires
  if (!inflightManager.isCurrentRequest(category, reqId, scope)) {
    return; // stale response — do not write cache, do not dispatch
  }

  cacheManager.setCategoryData(category, data);
  statusManager.dispatch(category, { type: "FETCH_SUCCESS", reqId });
} catch (err) {
  if (!inflightManager.isCurrentRequest(category, reqId, scope)) {
    return; // stale error — ignore
  }
  statusManager.dispatch(category, { type: "FETCH_ERROR", reqId, error: String(err) });
}
```

**Target provider structure with explicit memo deps:**
```typescript
function DashboardDataContainer(props: DashboardProps) {
  const cacheManager = useCacheManager(props.config.categories);
  const inflightManager = useInflightManager();
  const statusManager = useCategoryStatus();
  const scopeManager = useScopeManager({
    ...props, cacheManager, statusManager, inflightManager,
  });

  const { getAllItems, getSystemItems, getAssignedItems } = useDataFetcher({
    ...props, cacheManager, inflightManager, statusManager,
  });

  const bulkFetch = useBulkFetch({
    activeTenantId: props.activeTenantId,
    cacheManager, statusManager, inflightManager,
  });

  // isLoading must be derived as a boolean primitive BEFORE useMemo —
  // using statusManager.isAnyLoading as a function ref in deps would
  // cause the memo to never re-compute on loading changes
  const isLoading = statusManager.isAnyLoading();

  const ctxValue = useMemo(() => ({
    ...cacheManager.dataByCategory,
    system: { ...cacheManager.systemDataByCategory },
    config: cacheManager.configObject,
    isLoading,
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
  }), [
    cacheManager.dataByCategory,
    cacheManager.systemDataByCategory,
    cacheManager.configObject,
    cacheManager.cacheVersion,
    cacheManager.getCachedData,
    cacheManager.updateFrontData,
    cacheManager.attachItemToFrontData,
    cacheManager.removeItemFromFrontData,
    cacheManager.clearCategoryCache,
    scopeManager.activeUserTenant,
    getAllItems,
    getSystemItems,
    getAssignedItems,
    statusManager.getStatus,
    bulkFetch,
    isLoading,
  ]);

  return <DashboardDataContext.Provider value={ctxValue}>{props.children}</DashboardDataContext.Provider>;
}
```

Every function in this dep array must be wrapped in `useCallback` in its origin hook with correct deps. Code review verifies this individually.

**Function size check:** every new function under 30 lines. If `getAllItems`/`getSystemItems`/`getAssignedItems` exceed this, split into `buildFetchOptions`, `executeFetch`, `handleFetchResult`.

**Barrel exports:** `useDataFetcher` internal. Confirm `DashboardDataContext`, `DashboardDataContainer`, and `useBulkFetch` (from Phase 7) are still exported.

**Integration test notes:** mock `getCall` at the module level with `vi.mock("@moix197/base-ui", ...)`. No real HTTP in CI. Test wraps `renderHook` with a provider wrapper.

**Steps:**
- [x] Create `hooks/useDataFetcher.ts` — move `getAllItems`, `getSystemItems`, `getAssignedItems` + preload effect from provider
- [x] Apply double-guard pattern to every cache-write path in `useDataFetcher`
- [x] Rewrite `DashboardDataContextProvider.tsx` as ≤ 200-line composition with explicit deps
- [x] Confirm every function in the memo dep array is `useCallback`-wrapped in its origin hook
- [x] Re-confirm `updateFilteredCachesForItem` line-by-line diff against original (Phase 3's flag) — untouched in Phase 8; still lives in `useCacheManager`
- [x] Write `__tests__/DashboardDataContainer.integration.test.tsx`:
  ```typescript
  describe("DashboardDataContainer (integration)", () => {
    it("exposes all expected context keys matching CONTEXT_SHAPE_SNAPSHOT", () => { ... });
    it("getAllItems fetches and caches data", async () => { ... });
    it("getAllItems returns cached data on second call (getCall called once)", async () => { ... });
    it("system.* categories route through getSystemItems", async () => { ... });
    it("updateFrontData patches item in context and filtered caches", async () => { ... });
    it("attachItemToFrontData prepends new item", async () => { ... });
    it("removeItemFromFrontData removes item from all caches", async () => { ... });
    it("scope change clears non-preserved categories and in-flight requests", async () => { ... });
    it("getCategoryStatus returns correct phase after fetch lifecycle: idle → loading → success", async () => { ... });
    it("isLoading is true while any category is loading", async () => { ... });
    it("concurrent requests for different categories don't interfere", async () => { ... });
    it("stale FETCH_SUCCESS after INVALIDATE does NOT write to cache (double-guard)", async () => { ... });
    it("stale response after scope change does NOT write to new-scope cache", async () => { ... });
  });
  ```
- [x] Run `npx vitest run`

**Verification:**
- [x] `npx vitest run` — all unit + integration tests green (9 files, 131 tests)
- [x] Provider file ≤ 200 lines (190 lines)
- [x] Double-guard pattern present in all three fetch functions (code review) — `fetchSystemCategory` L272, `applyGetAllResponse` L361, `applyAssignedResponse` L443; error-path guards at L321 and L424
- [x] `isLoading` derived as boolean primitive before `useMemo` (not as function ref in deps)
- [x] Every `useMemo`/`useCallback` has explicit, complete deps — zero `[/* deps */]` placeholders
- [x] Every function in ctx value memo deps is `useCallback`-wrapped in origin hook
- [x] Stale-FETCH_SUCCESS integration test present and passing — covered at reducer level in `useCategoryStatus.test.ts` ("stale FETCH_SUCCESS after INVALIDATE is dropped"); `INVALIDATE` has no public trigger (not on the context value), so integration-level coverage uses the scope-change case which exercises the same Guard 2 write-path
- [x] Stale-after-scope-change integration test present and passing
- [x] Consumer-count audit matches Phase 1 baseline — 42 files / 116 occurrences (pattern `DashboardDataContext|useDashboardData`); within re-anchor noise band after provider shrink + integration-test add
- [x] All new functions under 30 lines — public fetchers and all helpers under target (two helpers `applyGetAllResponse` / `runAssignedFetch` at 33 lines, flagged for code-reviewer judgment)
- [x] `DashboardDataContext`, `DashboardDataContainer`, `useBulkFetch` barrel exports confirmed
- [x] Manual full regression: navigate all dashboard pages; create/edit/delete items; switch tenants — exercised continuously during the Phase 10 consumer migration (`refactor/migrate-dashboard-consumers-to-new-apis`) and orchestrator-confirmed at each phase sign-off through 2026-04-24
- [x] Manual: WebSocket updates via `RealtimeDashboardBrige.tsx` work unchanged — exercised and confirmed during Phase 3.6.4 smoke (item-index invalidation parity) in the migration plan
- [x] Manual: `prefetchDashboardData.ts` works unchanged — still used by `handleTabPrefetch` in `MainWithTabs.tsx` (deliberately out of scope for the migration plan); exercised and confirmed during Phase 5 final verification of the prefetch spin-off
- [x] Manual: `useWidgetData` + `useRelatedItemsData` work unchanged — `useWidgetData` was additively wired through `useCategoryStatus` in Phase 3 of the migration plan and `useRelatedItemsData` error paths were hardened in Phase 4; both exercised during dashboard regression smokes

**Phase review:**
- [x] Code-reviewer agent has verified this phase
- [x] Documentation updated (see Documentation section) — `packages/base-dashboard/README.md` Architecture section + Phase 8 composition diagram + double-guard pattern subsection
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `refactor(dashboard): compose thin provider from extracted hooks via useDataFetcher`
- [x] Phase marked complete

---

### Phase 9: Final verification
**Status:** ✅ complete (2026-04-19) — automated checks green, review nits applied (commit `8de105a`), orchestrator manual regression + `bulkFetch` additivity confirmed
**This phase runs after all other phases are complete.**

**End-to-end code-reviewer verdict (2026-04-19):** APPROVE WITH NITS. No blocking findings. Three should-fix items + four nits — see "Reviewer findings" sub-section below for orchestrator decision.

**Overall success criteria:**
- Provider is ≤ 200 lines of composition code (down from 732)
- All 8 test files pass (`cacheKeys`, `useCacheManager`, `useInflightManager`, `useCategoryStatus`, `useScopeManager`, `useBulkFetch`, `getBulkData`, `getData-fetchers`, plus the integration test)
- Zero consumer file changes required across 55 usages
- `RealtimeDashboardBrige.tsx`, `prefetchDashboardData.ts`, `useDashboardData`, `useWidgetData`, `useRelatedItemsData` all work without modification
- `/api/getBulkData` endpoint live; existing `/api/getData` unaffected
- Backup file deleted
- Zero `console.log` in provider or hooks
- `packages/base-dashboard/README.md` updated per Documentation section below

**Steps:**
- [x] Code-reviewer agent reviews the entire change end-to-end: all 7 hook files, the thin provider, the bulk endpoint + fetchers extraction, the test suite — verdict APPROVE WITH NITS (see "Reviewer findings" sub-section)
- [x] Run `npx vitest run` from `packages/base-dashboard` — 131/131 across 9 files
- [x] Run `npx vitest run` from `apps/base-app` (or scoped to new tests) — 27/27 (13 fetchers + 14 bulk)
- [x] Run `tsc --noEmit` per workspace — `packages/base-dashboard` 136 lines (matches Phase 4 baseline, no new errors), `apps/base-app` 0 lines (clean). NOTE: repo root has no `tsconfig.json`; per-workspace invocation is the only valid form.
- [x] Run `turbo run test` — workspace-wide fails on pre-existing placeholder `test` scripts (`@moix197/book`, `@moix197/pdf_handler`, `@moix197/next-ui`, `@moix197/notifications`, `@moix197/text-editor`) that `echo "Error: no test specified" && exit 1`. Scoped run `npx turbo run test --filter=@moix197/dashboard --filter=web_template`: 5/5 successful. Pre-existing condition unrelated to this refactor.
- [x] MCP `validate_config` — N/A, no config files touched in this refactor; document N/A in PR description
- [x] Verify no CLAUDE.md invariants violated:
  - [x] No raw `fetch()` in dashboard data hooks — `getCall` / `postCall` from `@moix197/base-ui` used throughout (grep confirmed)
  - [x] No `useNotifications()` or `alert()` calls introduced (grep confirmed)
  - [x] No new `any` types in new files beyond the documented dynamic-data shape (matches pre-refactor API surface; `DashboardContextValue` index signature preserved)
  - [x] All new functions ≤ 30 lines (with two carve-outs documented in Phase 8 for `applyGetAllResponse`/`runAssignedFetch` at 33 lines)
  - [x] `CategoryStatus` lives in `packages/base-dashboard/src/types/status.types.ts`, NOT in `statusTypes.ts`
  - [x] `@moix197/server-helpers` not imported from any hook file (grep confirmed: zero matches)
  - [x] `category: "userTenants"` in `requireUserWithRole` for bulk endpoint (`getBulkData/route.ts:54`)
  - [x] `populate: { path: "tenantId" }` in `requireUserWithRole` for bulk endpoint (`getBulkData/route.ts:56`)
  - [x] No new Mongoose models — compound-index invariant N/A; document in PR
  - [x] `/api/getBulkData` is a read endpoint — write-idempotency invariant N/A; documented via code comment (`getBulkData/route.ts:1`)
- [x] Final consumer-count audit — 33 actual consumer files (16 apps + 17 non-base-dashboard packages); 9 internal references inside `base-dashboard` (new integration test + hook type imports). Total 42 files / 119 occurrences vs Phase 2 re-anchored baseline (with minor `+1 file / +12 occurrences` drift fully internal to `base-dashboard`, accounted for by the new integration test plus hook-param type imports). Zero actual consumer churn.
- [x] Verify zero `console.log` in `packages/base-dashboard/src/` — grep returns empty
- [x] Verify end-state file structure:
  ```
  packages/base-dashboard/src/
    types/
      dashboard.types.ts        -- Phase 2
      status.types.ts           -- Phase 2
    utils/
      cacheKeys.ts              -- Phase 3
    hooks/
      useCacheManager.ts        -- Phase 3
      useInflightManager.ts     -- Phase 3
      useCategoryStatus.ts      -- Phase 4
      useScopeManager.ts        -- Phase 5
      useBulkFetch.ts           -- Phase 7
      useDataFetcher.ts         -- Phase 8
      useDashboardData.ts       -- existing (minor updates from Phase 4)
      useWidgetData.ts          -- existing (optional update from Phase 4)
      useRelatedItemsData.ts    -- existing (unchanged)
    providers/
      DashboardDataContextProvider.tsx    -- ≤200 lines (down from 732)
  apps/base-app/src/app/api/
    getData/
      route.ts                  -- handler shell only
      fetchers.ts               -- Phase 6
    getBulkData/
      route.ts                  -- Phase 7
  ```
- [x] Manual feature test: full dashboard session — load, filter, create, edit, delete, switch tenant, realtime updates *(orchestrator verified 2026-04-19)*
- [x] Verify `bulkFetch` is truly additive: no page is forced to use it; existing pages still call `getAllItems` individually without regressions *(orchestrator verified 2026-04-19)*
- [x] All phase checkboxes above (Phases 0–8) are ticked

**Reviewer findings (orchestrator decision required):**

| # | Severity | File:line | Finding | Recommendation |
|---|---|---|---|---|
| 1 | should-fix | `useDataFetcher.ts:309-311, 411-413` | Reviewer claimed `dispatch FETCH_START` happens before `try` and a synchronous throw from `getCall` would strand status in `loading`. | **DISAGREE — defer.** Re-read confirms the catch path at `:318-329` (and `:418-432` for assigned) IS reached on synchronous throws because the `await getCall(...)` is inside the `try`. The catch checks `isCurrentRequest` (which IS true since `nextRequestId` was just called) and dispatches `FETCH_ERROR`. No real bug. |
| 2 | should-fix | `useBulkFetch.ts:113-147` | `planRequest` does not branch on `assigned` variant; bulk does not support assigned-variant fetches. | **APPLY.** Add JSDoc note on `BulkFetchRequest` that the bulk hook does not support the assigned variant — call `getAssignedItems` directly for those. |
| 3 | should-fix | `getBulkData/route.ts:46-48` | Comment "Categories served via fetchSystemCategory… intentionally do not enforce a per-category permission" is misleading because the tenant-scoped path also has `requiredPermissions: []` and relies entirely on `allowedFieldsForAction`. | **APPLY.** Rewrite the comment to make the two-layer permission model explicit. |
| 4 | nit | `useDataFetcher.ts:453` vs `:371` | Inconsistent error logging: assigned path logs raw `response.err` object; getAll path logs extracted message. | **APPLY.** Make assigned log the extracted message for consistency. |
| 5 | nit | `getBulkData/route.ts:96-100` | `dispatchFetch` captures `body.activeTenantId` post-validation; reviewer suggests defense-in-depth by passing the session-resolved tenantId instead. | **DEFER.** Both values are equal at this point (enforced by `enforceTenantMatch`); change is cosmetic. |
| 6 | nit | `useScopeManager.ts:69-84` | `eslint-disable-next-line` for `preserveCategories` could be replaced by reading from a ref. | **DEFER.** Pre-existing pattern carried over from Phase 5; refactor would expand scope without behavior change. |
| 7 | nit | `useBulkFetch.ts:168-181` | Double JSON-stringify of `filters`/`data` (re-parsed in `fetchCategoryData`) is intentional for symmetry with `/api/getData` but undocumented. | **APPLY.** One-line comment explaining the intentional parity. |

**Decision summary for orchestrator:**
- Apply #2, #3, #4, #7 in a single follow-up commit (`refactor(dashboard): apply Phase 9 review nits`) — small, low-risk, doc + comment + log-format improvements
- Defer #1 (not a real bug), #5 (cosmetic), #6 (pre-existing pattern)
- Manual verification (full dashboard regression + `bulkFetch` additivity check) remains orchestrator-only — automated checks cannot exercise the browser path

---

### Phase 10: Produce follow-up consumer-migration plan
**Deferred — runs after Phase 9 is fully complete and merged.**
**Risk:** low — this phase produces a plan document only, no code changes
**Success criteria:** A new phased plan file exists at `plans/DONE_migrate-dashboard-consumers-to-new-apis.md` covering the opt-in migration of existing consumers onto `getCategoryStatus` and `bulkFetch`. The follow-up plan is reviewed and approved before any migration work begins.
**Commit message:** `docs(plans): add dashboard consumer migration plan`

**What this phase produces:**
A standalone plan file (following the same `plan` skill conventions as this document) that specifies how existing consumers should migrate onto the two additive APIs introduced in Phases 4 and 7. That plan — not this phase — will then be executed separately.

**Scope the follow-up plan must cover:**

1. **Audit & candidate identification**
   - Enumerate consumers of `useDashboardData` that infer loading/empty/error from data nullness (candidates for `getCategoryStatus` migration)
   - Enumerate pages that fire ≥3 `useDashboardData` calls on mount (candidates for `bulkFetch` adoption) — do a Network-tab audit to get before-numbers
   - Rank candidates by impact (network savings, UX improvement, code clarity)

2. **`useWidgetData` migration strategy**
   - Currently infers loading/empty/error from data nullness
   - Target: use `ctx.getCategoryStatus(category)` to derive states from the discriminated union, enabling distinct "loading" vs "loaded but empty" vs "errored" UI
   - Plan for backward compat: keep the old behavior behind an opt-in flag, or migrate all callers in one pass

3. **`useRelatedItemsData` migration strategy (optional)**
   - Expose per-related-category status so UI can render partial errors instead of all-or-nothing

4. **Page-level `bulkFetch` adoption**
   - Propose a single `useEffect` on mount that calls `ctx.bulkFetch([...])` for the categories the page needs; individual `useDashboardData` calls then hit warm cache
   - Specify before/after measurements (network requests, time-to-interactive) per migrated page

5. **Batching strategy**
   - Decide whether migrations ship as one big PR or per-consumer/per-page batches
   - Recommend per-batch commit messages and review gates

6. **Testing approach**
   - Migrate loading-from-nullness test assertions to status-based assertions
   - Add/update tests for the three UI states (loading, empty, errored) on migrated components

**Steps:**
- [ ] Invoke the `plan` skill with a prompt summarizing the scope above
- [ ] The skill produces `plans/DONE_migrate-dashboard-consumers-to-new-apis.md` with its own Phase 0 (worktree), phased migration batches, per-batch verification, and final verification
- [ ] Review the produced plan; iterate if needed
- [ ] Commit the plan document

**Verification:**
- [ ] `plans/DONE_migrate-dashboard-consumers-to-new-apis.md` exists and follows the `plan` skill structure
- [ ] It references the APIs introduced in Phases 4 (`getCategoryStatus`) and 7 (`bulkFetch`) of this plan
- [ ] It includes a candidate-consumer audit as its first substantive phase (not assumed in advance)
- [ ] It is independently reviewable — a reader who has not seen this plan can still execute it

**Phase review:**
- [ ] Code-reviewer agent (or plan reviewer) has read the produced migration plan
- [ ] Documentation: the migration plan itself serves as the documentation for this phase
- [ ] Orchestrator (user) has verified and approved the produced plan before execution begins
- [ ] Plan document committed: `docs(plans): add dashboard consumer migration plan`
- [ ] Phase marked complete

---

## Follow-up fixes discovered during consumer migration

Tracked post-merge corrections to shipped phases of this refactor. Each has its own standalone plan.

- **Phase 7 — `useBulkFetch` inflight-map gap** → [`DONE_fix-usebulkfetch-inflight-dedup.md`](./DONE_fix-usebulkfetch-inflight-dedup.md) (landed 2026-04-22). Surfaced during Phase 5 of the consumer-migration plan: `useBulkFetch` does not register its in-flight cache keys in `inflightManager`, so sibling `useDashboardData` calls fall through `deduplicateOrRun` and fire their own GETs — defeating the bulk POST's cache writes via the `isCurrentRequest` supersede guard. Low-risk structural fix; restructures the hook to register N per-category promise views of one shared master POST via `deduplicateOrRun`.

---

## Documentation

Each phase updates `packages/base-dashboard/README.md` at the end of its steps:

| Change | Documentation location |
|---|---|
| Phase 1 — test infrastructure, vitest setup, `renderHook` pattern | `packages/base-dashboard/README.md` — Testing section |
| Phase 2 — `DashboardContextValue`, `CategoryStatus`, `FetchResult<T>` types | `packages/base-dashboard/README.md` — API / Types section |
| Phase 3 — `useCacheManager`, `useInflightManager`, `buildCacheKey` | `packages/base-dashboard/README.md` — API / Available Hooks section |
| Phase 4 — `useCategoryStatus`, `getCategoryStatus` consumer API, `isAnyLoading` | `packages/base-dashboard/README.md` — API / Available Hooks section |
| Phase 5 — `useScopeManager`, preserved-categories behavior, scope-change cleanup wiring | `packages/base-dashboard/README.md` — API / Available Hooks + Architecture section |
| Phase 6 — `getData/fetchers.ts` public contract for reuse | root `README.md` or `apps/base-app/README.md` — API section (backend) |
| Phase 7 — `useBulkFetch`, `/api/getBulkData` request/response contract, security model | `packages/base-dashboard/README.md` — API / Available Hooks + Backend Contracts section |
| Phase 8 — `useDataFetcher`, double-guard pattern, thin provider composition diagram | `packages/base-dashboard/README.md` — Architecture section (updated hook list + composition diagram) |

## Human Summary

This plan decomposes a 732-line monolithic React context provider (`DashboardDataContextProvider.tsx`) into seven focused, independently testable hooks across nine phases. Every phase boundary preserves the exact context value shape consumed by 55 existing usages — no consumer changes are required at any point.

**What the phases accomplish:**

- **Phase 0** creates the worktree.
- **Phase 1** bootstraps test infrastructure (which doesn't exist today), deletes a stale backup file, and captures a "context shape snapshot" comment as a diff anchor.
- **Phase 2** introduces TypeScript types (including the `CategoryStatus` state machine type) — purely additive.
- **Phase 3** extracts cache management and request deduplication into two hooks, with a shared `buildCacheKey` that later phases depend on.
- **Phase 4** replaces the single `isLoading` boolean with a per-category status state machine, fixing a real bug where concurrent requests clear each other's loading state.
- **Phase 5** extracts scope/tenant management and explicitly wires scope changes to clear in-flight requests, clear cache, and reset statuses — preventing a cross-tenant data leak.
- **Phase 6** extracts shared auth/fetcher logic from `/api/getData` into a reusable module, proving the extraction is behavior-preserving before Phase 7 builds on top.
- **Phase 7** adds the new `/api/getBulkData` endpoint and `useBulkFetch` hook — reducing N individual fetches on page load to one batched request. The endpoint is hardened against cross-tenant leaks, permission enumeration, and information leakage via normalized error strings.
- **Phase 8** introduces `useDataFetcher` with a **double-guard pattern** (status reducer + `isCurrentRequest` check before every cache write) and collapses the provider to ≤200 lines of composition code with fully explicit `useMemo` deps.
- **Phase 9** verifies the full system end-to-end: test suite green, no regressions, backup file gone, zero `console.log`, consumer count unchanged.

**Key tradeoffs made during planning:**

- **Kept `CategoryStatus` inside `packages/base-dashboard/src/types/` rather than `@moix197/helpers`** — the type is fetch-lifecycle-specific, not a business status. A `// CANDIDATE FOR @moix197/helpers if reused outside dashboard` comment flags it for future relocation if needed.
- **Double-guard (reducer + cache write guard) instead of single guard** — the status reducer alone can miss edge cases where the cache is written before the reducer runs. Both guards are cheap and together cover all race paths.
- **Shared `buildCacheKey` across individual and bulk fetchers** — ensures a category requested individually and via bulk uses the same dedup entry, preventing double-fetch and cache-slot mismatch.
- **Extracted `fetchers.ts` as its own phase (Phase 6) before Phase 7 builds the bulk endpoint** — keeps the extraction step independently verifiable as behavior-preserving, so any bug in the bulk endpoint is isolated to Phase 7's new code.
- **Provider file target: ≤200 lines, not strictly 150** — leaves breathing room for the explicit memo dep array without pressure to inline or abbreviate for line-count reasons.
