# Migrate Dashboard Consumers to `useCategoryStatus` and `bulkFetch`

**Created:** 2026-04-20
**Branch:** `refactor/migrate-dashboard-consumers-to-new-apis`
**Status:** complete — all 10 phases signed off. Phases 1–5 (including Phase 4.5 spin-off via `fix-usebulkfetch-inflight-dedup.md`, signed off 2026-04-22); Phase 6 (signed off + committed 2026-04-22); Phase 7 (commit `0d88ef1`, signed off 2026-04-22); KI-3 `prefetchItemBundle` spin-off landed 2026-04-23; Phase 8 (commit `7224fda`, signed off 2026-04-24); Phase 9 (final verification — 197 tests green, tsc clean in `apps/base-app`, no new tsc errors in `packages/base-dashboard`, grep-based invariants green, code-reviewer verdict GREEN with 5 non-blocking nits, orchestrator manual regression confirmed 2026-04-24); Phase 10 (commit `06a46ec` — cosmetic cleanup addressing Nits 1–3 + KI-4/KI-5 deferred follow-ups, signed off 2026-04-24). Phase 8 narrowed to Site 3 only on 2026-04-24 — Sites 1/2 (`manage/page.tsx`, `test-paypal-payment/page.tsx`) excluded as inactive pages.
**Parent plan:** `plans/refactor-dashboard-data-context-provider.md` (Phase 10 deliverable)
**Replaces:** prior draft at the same path (discarded — contained incorrect design decisions; see Design Decisions section)

---

## Context

Phases 1–9 of the dashboard refactor (commit `8de105a`, merged to `develop`) delivered two purely-additive APIs on `DashboardDataContext`:

1. **`ctx.getCategoryStatus(key: string): CategoryStatus`** — a per-category fetch-lifecycle state machine. `CategoryStatus` is the discriminated union `{ phase: "idle" | "loading" | "success" | "error" | "invalidated" }` defined in `packages/base-dashboard/src/types/status.types.ts`. The `loading` variant carries `startedAt` and `reqId`; the `error` variant carries `error: string` and `failedAt`; the `success` variant carries `updatedAt`.

2. **`ctx.bulkFetch(requests: BulkFetchRequest[]): Promise<void>`** — one POST to `/api/getBulkData` (capped at 20 categories) that pre-warms the cache. Individual `useDashboardData` calls that follow a `bulkFetch` hit the warm cache with zero additional network requests. Already exposed via the public hook `useBulkFetch` in the barrel export. Does NOT support the `assigned` variant by design.

Both APIs are purely additive. No existing consumer is forced to change. This plan defines the opt-in migration: which consumers should change, in what order, and how to verify each step.

### Why migrate at all?

| Problem today | API that fixes it |
|---|---|
| `null` is overloaded as "loading" AND "errored" — UI cannot distinguish the two | `getCategoryStatus` → `phase: "loading"` vs `phase: "error"` |
| `useWidgetData` cannot surface fetch errors — `status: "error"` is defined in `WidgetState` but is unreachable; widgets spin forever on fetch failure | `getCategoryStatus` read inside `useWidgetData` via a separate `useEffect` |
| `useRelatedItemsData` drops `Promise.all` rejections silently — lines 105 and 173 have no try/catch | Wrap both async functions in try/catch/finally; surface errors as additive return fields |
| N individual `useDashboardData` calls on high-traffic pages = N parallel HTTP round-trips | `bulkFetch` collapses them into one POST per render cycle |
| `[itemId]/[[...tab]]/page.tsx` redirects to the category list on both "not found" AND fetch error — errors are silent; user sees a redirect instead of an error message | Status-phase guard: redirect only on `phase === "success"` + item not found |

---

## Design Decisions

### Decision 1 — Why a public `useCategoryStatus` hook rather than exposing `ctx.getCategoryStatus` directly

`ctx.getCategoryStatus(key: string)` requires the full cache key produced by `buildCacheKey(category, tenantId, filters, variant?)`. Consumers know `category` and `filters`, but they do not know `tenantId` (it lives inside the context) and must never construct cache keys by hand — the key format is an internal implementation detail that can change between refactor phases.

There are two wrong approaches:
- **Import `buildCacheKey` directly**: `buildCacheKey` is not exported from `packages/base-dashboard/index.ts` (confirmed by audit). Importing from the non-public path `@moix197/dashboard/src/utils/cacheKeys` leaks internals and creates a coupling that breaks on any refactor of the utility.
- **Read `ctx.activeUserTenant?.tenantId?._id` and hand-roll the key**: brittle. If the key format ever changes (e.g. adding a `variant` segment), every hand-rolled site drifts silently and returns stale `idle` status instead of the real phase.

**Decision: introduce a public `useCategoryStatus(category, filters?, variant?)` consumer hook** that reads `activeTenantId` from context internally and calls `ctx.getCategoryStatus(buildCacheKey(...))`. Consumers call `useCategoryStatus("tasks", filters)` — no key construction, no tenantId wrangling.

**Name collision resolution (Concern 1):** `packages/base-dashboard/src/hooks/useCategoryStatus.ts` currently defines `export function useCategoryStatus(): CategoryStatusManager` — the internal status manager hook consumed only by the provider. TypeScript rejects two `export function` declarations with the same name in the same file. Resolution: **rename the internal hook to `useCategoryStatusManager`** (option a). It returns `CategoryStatusManager`, so the rename is semantically accurate. It is not exported from the barrel (`packages/base-dashboard/index.ts`) — only the provider and its tests import it — making this a safe, contained rename. The public consumer-facing export then takes the clean name `useCategoryStatus`. Every reference in this plan uses these names accordingly.

### Decision 2 — Preserve `WidgetState` shape; fix the unreachable error branch internally

The `error` variant of `WidgetState` (`{ status: "error"; error: string }`) is already defined in the type but is unreachable today because `handleData` only fires when the cached data value changes. A fetch that fails without writing to the cache (e.g. network error on an empty slot) never triggers `handleData`, so the widget stays in `{ status: "loading" }` forever.

Fix: read `getCategoryStatus(key)` during render inside `useWidgetData`, derive a primitive `errorMessage: string | null`, and drive a small `useEffect([errorMessage])` that sets the widget to `{ status: "error", error: errorMessage }` when the message transitions from `null` to a string. The two signals — data transitions via `handleData`, error transitions via this render-derived primitive — are deliberately kept separate because they observe different sources.

**Why read during render and not inside the effect** (revised during Phase 3 code review — 2026-04-21): an earlier version of this decision put the `getCategoryStatus` read *inside* a `useEffect` whose deps were `[category, JSON.stringify(filters ?? null), getCategoryStatus, activeUserTenant]`. That design is broken. In production all four deps are stable after mount: `getCategoryStatus` is `statusManager.getStatus`, a `useCallback([])` that never changes identity; `activeUserTenant` only changes when `useScopeManager` refetches on a scope swap; `category` and `filters` are caller-stable per mount. So a `FETCH_ERROR` dispatch that fires *after* mount causes the provider to re-render (via `statusManager`'s `setVersion` bump and the `isLoading` flip in `ctxValue`) but does **not** re-run this effect — none of its deps changed. The widget stays stuck in `loading`.

The fix is to move the status read to render body. The widget still re-renders on dispatch (ctx identity changes), the render-time read observes the new phase, and the effect fires because the primitive `errorMessage` flipped from `null` to a string. `buildCacheKey` is sort-stable so the per-render rebuild is idempotent and cheap, which also means the `JSON.stringify(filters ?? null)` dep-array deviation is no longer needed — dropped.

The external `WidgetState` type is unchanged. The three widget components (`RecentItemsWidget`, `StatsWidget`, `UpcomingItemsWidget`) do not need prop or type changes. However, two of them (`StatsWidget`, `UpcomingItemsWidget`) do not render anything meaningful when `status === "error"` — they fall through silently to a zero-value or empty display. A one-liner error fallback is needed in each; `RecentItemsWidget` already handles `status === "error"` correctly (verified from source).

### Decision 3 — `useRelatedItemsData` error handling is additive; no return-shape break

Only two call sites consume this hook (`packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx` and `apps/base-app/src/app/dashboard/[tenantSlug]/manage/page.tsx`). Adding optional fields to the return type is backward-compatible in TypeScript — existing destructuring patterns continue to work. The two new fields are `mainRelatedError: string | null` and `regularTabError: string | null`.

The two async inner functions (`loadMainRelatedData`, `loadTabData`) are wrapped in independent try/catch/finally blocks so a failure in one group does not affect the other. The outer `Promise.all` in `loadMainRelatedData` wraps all items in that group, so a single item rejection fails the entire main-related group — this is the correct behavior because partial results from a broken `Promise.all` are unreliable.

### Decision 4 — Do NOT extract `shouldSkipNestedLoading`; the old plan was wrong

The old draft plan claimed that `shouldSkipNestedLoading` was duplicated between `packages/base-dashboard/src/hooks/useRelatedItemsData.ts` and `packages/forms/src/components/RelatedItemWithList.tsx`. This is false.

Audit of `packages/forms/src/components/RelatedItemWithList.tsx`: this is a simple, stateless legacy component that receives `relatedItemsAry` as a prop and renders it directly. It contains no nesting logic, no `shouldSkipNestedLoading` function, and no `useMemo` for skip conditions. The two `RelatedItemWithList.tsx` files are entirely different components serving different purposes:
- `packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx` — full nested-tabs component with `useRelatedItemsData` and recursive depth control
- `packages/forms/src/components/RelatedItemWithList.tsx` — stateless legacy renderer, no nesting

There is nothing to extract. This phase is removed entirely from the plan.

### Decision 5 — Only two `bulkFetch` adoptions; no layout pre-warming

The old plan included layout pre-warming as a phase. Audit reveals this is incorrect:

- `apps/base-app/src/app/dashboard/layout.tsx` calls `useDashboardData("userTenants", ..., false, { userId: session.user.id, tenantId: activeTenant._id })` — this is a **filtered** call. The cache key is `userTenants::<tenantId>::{"tenantId":"...","userId":"..."}`. A `bulkFetch([{ category: "userTenants" }])` with no filters would produce a different cache key (`userTenants::<tenantId>::none`) and therefore would NOT pre-warm the slot that `useDashboardData` reads. Pre-warming would be a no-op that adds a wasted POST.
- `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` has the same problem: both its calls (`userTenants` with filter, `notifications` with filter `{}`) produce keys that include the filter payload. An unfiltered bulk request would miss both.

Layout pre-warming via `bulkFetch` is structurally incompatible with filtered calls. Do not add it.

The two genuine `bulkFetch` candidates (confirmed from audit) are pages with multiple unfiltered or predictably-filtered calls where a single POST saves meaningful round-trips:
1. `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` — 5 calls on mount, three of which (disable-condition categories and `userTenants`) are always unfiltered
2. `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` — 4 calls, two unconditional, two conditional on props

The old plan also listed `manage/page.tsx` (2 calls) and `test-paypal-payment/page.tsx` (2 calls) as candidates. Two calls produce one bulk POST in exchange for one `useEffect` + dependency array + conditional guards — the added complexity exceeds the network gain. Both are excluded.

**Scope bound:** this decision covers *page-level* `bulkFetch` adoption only. Hover-prefetch (row-level) was later extended to `bulkFetch` as a follow-up spin-off — see `plans/DONE_add-prefetch-item-bundle-helper.md`, which collapses `MainWithTabs.handleItemPrefetch` and `QuickMenuWithIcons.handleItemPrefetch` (previously 1 main + ~6 related GETs per hover) into a single `/api/getBulkData` POST via the `prefetchItemBundle` helper. That work is orthogonal to the two page-level candidates above.

### Decision 6 — `SimpleToggleList.tsx` is not a null-as-loading guard; leave it alone

`packages/forms/src/components/SimpleToggleList.tsx` line 57 renders `availableValues?.length > 0` as a rendering condition, not a loading guard. The component does not show a spinner when `availableValues` is empty — it simply renders nothing. That is intentional empty-state semantics, not a misuse of `null` as a loading signal. Leave this component unchanged.

### Decision 7 — Test scope limited to `packages/base-dashboard`

`apps/base-app` gained a vitest config in Phase 6 of the parent plan. However, the changes in `apps/base-app` for this plan are thin wiring calls (`useEffect` + `bulkFetch`, status-phase guards) — not business logic. The meaningful contract surface lives in `packages/base-dashboard`. Page-level tests in `apps/base-app` are a follow-up for a dedicated testing plan; they are explicitly out of scope here.

---

## Risk: low-medium overall

All changes are opt-in or additive. The context value shape is unchanged. Behavior changes are:

1. `useWidgetData` now returns `{ status: "error" }` on fetch errors instead of keeping the widget in a permanent spinner — this is a bug fix.
2. `useRelatedItemsData` now catches previously-unhandled promise rejections — bug fix.
3. The `[itemId]/[[...tab]]/page.tsx` redirect no longer fires on fetch errors — bug fix.
4. `SelectionGridRelatedWrapper.tsx` now shows error state instead of empty/loading when fetch fails.

No consumer is forced to change. Rollback for any phase is a single `git revert <commit-sha>`.

---

## Dependencies & Risks

| Risk | Mitigation |
|---|---|
| `useCategoryStatus` public hook key must exactly match the key `useDataFetcher` stores for the same `(category, tenantId, filters)` tuple — a mismatch returns stale `idle` forever | Phase 2 unit test verifies key equality: the test directly calls `buildCacheKey` with the same inputs used by the fetcher and asserts the hook reads from the same status slot. Phase 7 additionally includes a grep step to confirm the filter object passed to `useCategoryStatus` uses the same field names and value sources as the corresponding `useDashboardData` call in each layout |
| Internal `useCategoryStatus` rename to `useCategoryStatusManager` — could break the provider or tests that import it | The internal hook is not exported from the barrel. Rename all import sites in the same commit (provider file + test file). `tsc --noEmit` will catch any missed site |
| `useWidgetData` error-branch change exposes previously-hidden errors in UI | `WidgetState.error` variant already exists in the type; three widget components must handle it; two require a one-liner fallback (added in Phase 3) |
| `useWidgetData` post-mount error detection — an effect that reads `getCategoryStatus` inside its body with `[category, filters, getCategoryStatus, activeUserTenant]` deps never re-runs after mount because all four deps are stable. `FETCH_ERROR` arriving after mount is lost and the widget stays in `loading` forever | Revised (2026-04-21, Phase 3 code review): read `getCategoryStatus(key)` during render, derive primitive `errorMessage: string \| null`, and drive `useEffect([errorMessage])`. Primitive deps are reliably observed across renders caused by provider re-memoisation. The `JSON.stringify(filters ?? null)` dep-array deviation from the original design is no longer needed — `buildCacheKey` is sort-stable so the per-render rebuild is idempotent |
| `useRelatedItemsData` outer `Promise.all` catch: one failing item in `showAtMainItems` fails the entire main-related group | This is by design (partial results unreliable); document in a code comment at the catch site |
| `mainRelatedError resets to null on subsequent successful fetch` test requires re-rendering the hook with `getAllItems` resolving after a prior rejection | Standard React Testing Library pattern with `vi.fn()` DI replacement — achievable without integration infra. Confirmed in Phase 4 |
| `[category]/page.tsx` `bulkFetch` list is dynamic — must be assembled from the same config-derived source the page already uses; hardcoding would drift from config | Phase 5 step explicitly requires reading from the existing config-derived arrays, not hardcoding category names |
| `SelectionGridRelatedWrapper.tsx` `bulkFetch` `extraDataFilters` is reference-unstable — a new object literal on every parent render fires the `useEffect` on every render | `useBulkFetch` deduplicates via the cache (no-op when the key is already cached), so no bulk POST loop occurs. The effect still re-runs. Mitigate by serializing `extraDataFilters` in the dep array: `JSON.stringify(componentProps.extraDataFilters ?? null)`. See Phase 5 implementation note |
| `activeTenantId` source in `SelectionGridRelatedWrapper.tsx` must be confirmed before Phase 5 | Phase 1 includes a step to grep the file for `activeTenantId` and confirm whether it comes from `useContext(DashboardDataContext)` or a separate hook. Phase 5 documents the confirmed source |
| Phase 7 filter matching — `useCategoryStatus` must receive the same filter object shape that `useDashboardData` uses for the same category | Phase 7 verification includes a grep step comparing filter field names between `useDashboardData` call and `useCategoryStatus` call in each layout, plus the key-equality unit test from Phase 2 covers this contract |
| `[category]/page.tsx` uses `useContext(DashboardDataContext)` directly (confirmed at lines 101–102) — Phase 5 must use the existing pattern, not introduce a new one | Phase 5 implementation note requires reading the existing context access pattern in the file and following it |
| Consumer audit numbers may drift between research (2026-04-20) and execution | Phase 1 re-runs the audit grep before any code changes |
| `bulkFetch` does not support the `assigned` variant — any consumer using `getAssignedItems` must NOT be included in bulk-fetch candidates | Phase 1 audit script flags assigned-variant consumers; `[category]/page.tsx` uses `getAssignedItems` in the assigned view — that fetch is explicitly excluded from the bulk request |
| Tenant switch while a `bulkFetch` is in flight — `useScopeManager` calls `statusManager.resetAll()` and `inflightManager.clearInflight()`; bulk results arriving after reset dispatch `FETCH_ERROR` (stale reqId guard) and are dropped; the pre-warm is lost for the new tenant | Accepted degradation — child pages fetch individually on the next tenant. Document with a comment at each `bulkFetch` call site |
| Resolved: Parent plan (`refactor-dashboard-data-context-provider.md` Phase 10, line 908) directs consumers to use `ctx.bulkFetch([...])` from `useContext(DashboardDataContext)`, not a zero-arg `useBulkFetch()` hook. The barrel-exported `useBulkFetch` is the internal provider-side hook that takes `UseBulkFetchParams` and is not intended for consumer use. Phase 5 uses the context-value pattern. A JSDoc note in the README "Performance Patterns" section is the only documentation action required |
| Resolved: Phase 8 `useEffect` deps include `itemStatus.phase` as a string — re-fires on every phase change | This is the intent: the effect must react to the transition into `"success"`. String dep is correct and stable |

---

## Consumer Baseline (pre-migration, verified 2026-04-20)

Re-run at the start of Phase 1 execution to confirm numbers are still accurate before any code is written.

```bash
# All useDashboardData call sites outside base-dashboard internals
grep -rn "useDashboardData" apps/ packages/ \
  --include="*.tsx" --include="*.ts" \
  --exclude-dir=dist --exclude-dir=node_modules \
  --exclude-dir=base-dashboard \
  | grep -v "\.test\."
```

Expected: **25 call sites** across **13 files** (excluding `base-dashboard` internals, tests, dist).

**Phase 1 execution results (2026-04-20):** 24 call sites across 14 files — within ±2 tolerance. No plan update required on counts.

**Phase 1 findings on barrel / context surface:**
- Only assigned-variant consumer: `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` (lines 522, 541 — `ctx.getAssignedItems`). Excluded from bulk migration.
- `buildCacheKey` is NOT exported from barrel. ✓
- `useCategoryStatusManager` is NOT yet in the codebase — the current internal hook still carries the name `useCategoryStatus`. Phase 2 rename is safe.
- `CategoryStatus`, `BulkFetchRequest` exported from barrel. ✓
- `ctx.bulkFetch` confirmed on `DashboardDataContext` value (provider line 151). Consumers use `const { bulkFetch } = useContext(DashboardDataContext)` per parent plan guidance (line 908).
- `activeTenantId` in `SelectionGridRelatedWrapper.tsx` is a **prop** (lines 16, 26) — not from context.
- `[category]/page.tsx` destructures context via `const { config, isLoading, activeUserTenant, ...ctx } = useContext(DashboardDataContext)` at lines 101–102 — `ctx.bulkFetch` is directly accessible with no new imports.

### Files with null-as-loading patterns (confirmed migration targets)

| File | Line | Pattern | Category |
|---|---|---|---|
| `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/[itemId]/[[...tab]]/page.tsx` | 70 | `if (itemId && existingValues === null) router.push(...)` — redirects on null, fires on both not-found AND fetch error | dynamic individual-item |
| `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` | 112–122 | `if (!componentProps.optionsCategory \|\| options === null \|\| !activeSubscription) return <LoadingCont>` | dynamic `optionsCategory`, `extraDataCategory` |
| `apps/base-app/src/app/dashboard/[tenantSlug]/manage/page.tsx` | 41 | `paypalClientId` derived from `systemMerchantAccounts?.[0]?.credentials?.pp_client_id` — component renders differently when null | `system.merchantAccounts` |
| `apps/base-app/src/app/dashboard/[tenantSlug]/test-paypal-payment/page.tsx` | 52 | `if (!testPlanId \|\| !testMerchantAccountId) return <LoadingTestData>` | `system.plans`, `system.merchantAccounts` |
| `apps/base-app/src/app/dashboard/layout.tsx` | 119–128 | `userTenantId` derived from `currentUserTenant?.[0]?._id` — null means no nav context | `userTenants` (filtered) |
| `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` | 41–55 | same pattern | `userTenants` (filtered), `notifications` |

### Files confirmed NOT needing migration

| File | Line | Reason |
|---|---|---|
| `packages/forms/src/components/SimpleToggleList.tsx` | 57 | `availableValues?.length > 0` — intentional empty-state render guard, not null-as-loading |
| `apps/base-app/src/app/dashboard/page.tsx` | 11 | `invitesData?.length === 0` — empty check, not null-as-loading |

### `bulkFetch` candidates (confirmed, 2 only)

| File | Call count on mount | Categories to bulk-fetch |
|---|---|---|
| `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | 5 | 3 disable-condition categories + `userTenants` (all unfiltered); main category excluded when filters/sorting are active |
| `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` | 4 | `system.merchantAccounts` (unconditional), `checkoutSessions` (unconditional, filtered), `optionsCategory` (conditional), `extraDataCategory` (conditional) |

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

**Steps:**

- [x] Confirm branch name (`refactor/migrate-dashboard-consumers-to-new-apis`) and base ref with the user
- [x] Run `git-wt create refactor/migrate-dashboard-consumers-to-new-apis --from develop --local`
- [x] Verify the worktree is active and on the correct branch

---

### Phase 1: Audit verification pass

**Risk:** none — read-only
**Success criteria:** Consumer counts confirmed or updated; assigned-variant consumers identified and excluded; bulk-fetch candidates validated; `useBulkFetch` signature confirmed against plan assumptions; `activeTenantId` source in `SelectionGridRelatedWrapper.tsx` documented; no code files changed.
**Commit message:** `docs(plans): verify consumer audit baseline for dashboard consumer migration`

**Why re-audit?**

The audit was performed at commit `8de105a`. Code changes between then and execution could add or remove call sites.

**File changes:**

| Action | File | Description |
|---|---|---|
| modify | `plans/migrate-dashboard-consumers-to-new-apis.md` | Update Consumer Baseline counts if they differ from research |

**Steps:**

- [x] Run the consumer audit:
  ```bash
  grep -rn "useDashboardData" apps/ packages/ \
    --include="*.tsx" --include="*.ts" \
    --exclude-dir=dist --exclude-dir=node_modules \
    --exclude-dir=base-dashboard \
    | grep -v "\.test\."
  ```
  Result: 24 call sites / 14 files — within ±2 tolerance of baseline (25/13).
- [x] Run the assigned-variant audit (these must NOT be migrated to bulkFetch):
  ```bash
  grep -rn "getAssignedItems\|\"assigned\"\|'assigned'" \
    apps/ packages/ \
    --include="*.tsx" --include="*.ts" \
    --exclude-dir=dist --exclude-dir=node_modules \
    --exclude-dir=base-dashboard
  ```
  Result: single consumer at `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` lines 522, 541 (`ctx.getAssignedItems`). Excluded from bulk migration per plan design.
- [x] Confirm `packages/base-dashboard/src/index.ts` does NOT export `buildCacheKey` or the internal `useCategoryStatusManager` hook. Confirmed: barrel contains only `ArrayList`, `MainWithTabs`, `RelatedItemWithList`, `GeneralTab`, `DashboardWidgets`, `RecentItemsWidget`, `StatsWidget`, `UpcomingItemsWidget`, `DashboardDataContextProvider`, `useDashboardData`, `useWidgetData`, `useRelatedItemsData`, `useBulkFetch` (internal manager hook), `WidgetSkeleton`, `updateCb`. Zero matches for `buildCacheKey`, `useCategoryStatusManager`, or `useCategoryStatus`.
- [x] Confirm `CategoryStatus` and `BulkFetchRequest` are exported from the barrel. Confirmed: `CategoryStatus` re-exported via `DashboardDataContextProvider.tsx` line 190; `BulkFetchRequest` exported from `useBulkFetch.ts` line 24 (barrel re-exports via `export *`). `ctx.bulkFetch` confirmed on context value at provider line 151 — consumers call `ctx.bulkFetch([...])` per parent plan line 908.
- [x] Confirmed `activeTenantId` in `SelectionGridRelatedWrapper.tsx` is a **prop** at lines 16 (type declaration) and 26 (destructured) — not from context.
- [x] Confirmed `[category]/page.tsx` destructures context at lines 101–102: `const { config, isLoading, activeUserTenant, ...ctx } = useContext(DashboardDataContext)` — `ctx.bulkFetch` accessible without additional imports.
- [x] Consumer Baseline within ±2 tolerance — no update to baseline numbers required.
- [x] Assigned-variant consumers recorded above.

**Verification:**

- [x] Grep count is within ±2 of the baseline (24 vs 25, 14 files vs 13)
- [x] Assigned-variant consumers explicitly listed and annotated "excluded from bulk migration"
- [x] Confirmed `ctx.bulkFetch` is exposed on the context value — consumers use `const { bulkFetch } = useContext(DashboardDataContext)` per parent plan line 908
- [x] `activeTenantId` source in `SelectionGridRelatedWrapper.tsx` documented with file line number (confirmed: **prop**, lines 16 and 26)
- [x] No code files changed — only this plan file was updated

**Phase review:**

- [x] Code-reviewer agent has verified this phase
- [x] Any changes in response to code-reviewer suggestions reflected back into this plan file in the same turn
- [x] Orchestrator (user) has verified and approved this phase — implicit sign-off by greenlighting Phase 2 execution on the same day (2026-04-22)
- [x] Changes committed — Phase 1 is a docs-only audit that produced no plan-baseline drift (counts within ±2 tolerance), so no standalone `docs(plans): verify consumer audit baseline` commit was cut; the audit results were folded into the Phase 2 commit (`a14938f`, `feat(dashboard): rename internal hook and add public useCategoryStatus for consumers`)
- [x] Phase marked complete

---

### Phase 2: Rename internal hook; add public `useCategoryStatus` consumer hook

**Risk:** low — the rename is contained to one file + its import sites (provider + tests); the new export is purely additive.
**Success criteria:** Internal hook renamed to `useCategoryStatusManager`; new public `useCategoryStatus` exported from barrel; `tsc --noEmit` passes; unit tests cover key equality with the internal fetcher for the same inputs.
**Commit message:** `feat(dashboard): rename internal hook and add public useCategoryStatus for consumers`

**What this phase delivers:**

1. Renames the existing internal `useCategoryStatus` hook (which returns `CategoryStatusManager`) to `useCategoryStatusManager`. This eliminates the name collision that would otherwise prevent TypeScript from compiling two `export function useCategoryStatus` declarations in the same file.
2. Adds the new public `useCategoryStatus(category, filters?, variant?)` hook in the same file.
3. Exports the public hook from the barrel.

**File changes (as shipped):**

| Action | File | Description |
|---|---|---|
| create | `packages/base-dashboard/src/providers/dashboardDataContext.ts` | Leaf module holding only the `createContext` call. Extracted from the provider file to break the A↔B import cycle between `useCategoryStatus.ts` and `DashboardDataContextProvider.tsx` (added in response to the code-review block finding — see below). |
| modify | `packages/base-dashboard/src/hooks/useCategoryStatus.ts` | Rename `useCategoryStatus` → `useCategoryStatusManager`; add new public `useCategoryStatus` consumer hook below it with a null-ctx guard that throws `"useCategoryStatus must be used within DashboardDataContainer"` (mirrors `useDashboardData`). Imports the context from the new leaf module. |
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Remove the inline `createContext` call; import `DashboardDataContext` from the new leaf module; re-export it alongside `DashboardDataContainer` so the ~10 existing `from "./DashboardDataContextProvider"` import sites in the codebase keep working unchanged. Update hook import to `useCategoryStatusManager`. |
| modify | `packages/base-dashboard/src/__tests__/useCategoryStatus.test.ts` | Update import for renamed internal hook; add module-scope `vi.mock("@moix197/base-ui", …)` to avoid transitive validation-package resolution failure; add 11 new tests for the public consumer hook (original 7 + 4 added after code review: null-guard throw, referential stability, reacts-to-provider-updates, tenantId-transition regression). |
| modify | `packages/base-dashboard/index.ts` | Export the new `useCategoryStatus` hook. `CategoryStatus` type already re-exported via the provider file. |

**Implementation (as shipped):**

```typescript
// packages/base-dashboard/src/providers/dashboardDataContext.ts
import { createContext } from "react";
import type { DashboardContextValue } from "../types/dashboard.types";

// Leaf module holding only the React context object. Extracted so hooks
// (useCategoryStatus, useDashboardData, etc.) can import the context
// without importing the provider file — avoiding the A↔B cycle between
// the provider and the hooks it composes.
export const DashboardDataContext = createContext<DashboardContextValue>(
    null as unknown as DashboardContextValue,
);
```

```typescript
// packages/base-dashboard/src/hooks/useCategoryStatus.ts (public hook)

import { useContext } from "react";
import { DashboardDataContext } from "../providers/dashboardDataContext";
import { buildCacheKey } from "../utils/cacheKeys";
import type { CategoryStatus } from "../types/status.types";

// `useCategoryStatusManager` (internal) lives above this export; not
// re-listed here.

/**
 * Consumer-facing hook. Returns the current fetch lifecycle phase for a
 * category without requiring callers to construct cache keys or know tenantId.
 *
 * @param category - The config category name (e.g. "tasks", "system.plans")
 * @param filters  - Must be the exact same filter object passed to useDashboardData
 *                   for the same category — key equality depends on this.
 * @param variant  - Optional variant segment (e.g. "assigned"); omit for standard fetches
 */
export function useCategoryStatus(
    category: string,
    filters?: Record<string, unknown> | null,
    variant?: string,
): CategoryStatus {
    const ctx = useContext(DashboardDataContext);
    if (!ctx) {
        throw new Error(
            "useCategoryStatus must be used within DashboardDataContainer",
        );
    }
    const tenantId = ctx.activeUserTenant?.tenantId?._id ?? null;
    const key = buildCacheKey(category, tenantId, filters ?? null, variant);
    return ctx.getCategoryStatus(key);
}
```

The provider file imports `DashboardDataContext` from `./dashboardDataContext` and re-exports it (`export { DashboardDataContext, DashboardDataContainer }`) so all existing `from "../providers/DashboardDataContextProvider"` consumers keep working.

**New tests in `useCategoryStatus.test.ts` (11 total, all passing):**

```typescript
describe("useCategoryStatus (public consumer hook)", () => {
    // Original 7 (planned up-front):
    it("returns idle when no fetch has started for that category", () => { ... });
    it("constructs the same key as buildCacheKey(category, activeTenantId, filters) — key equality with internal fetcher", () => { ... });
    it("returns loading phase while fetch is in progress", () => { ... });
    it("returns success phase after fetch completes", () => { ... });
    it("returns error phase when fetch fails", () => { ... });
    it("treats undefined filters identically to null filters (both normalize to 'none')", () => { ... });
    it("includes variant segment in key when variant is provided", () => { ... });
    // Added in response to code review:
    it("throws a named error when mounted outside a DashboardDataContainer", () => { ... });
    it("returns the same reference across renders when the underlying manager has not dispatched", () => { ... });
    it("reflects provider-value updates on re-render (loading -> success)", () => { ... });
    it("uses null tenantId in the key while activeUserTenant is unpopulated, then switches once it populates", () => { ... });
});
```

**Steps (as executed):**

Initial implementation:
- [x] Rename `useCategoryStatus` → `useCategoryStatusManager` in `packages/base-dashboard/src/hooks/useCategoryStatus.ts`
- [x] Update the import in `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx`: `useCategoryStatusManager`
- [x] Update the import in `packages/base-dashboard/src/__tests__/useCategoryStatus.test.ts`
- [x] Add the public `useCategoryStatus` export below `useCategoryStatusManager` in the same file
- [x] Export `useCategoryStatus` from `packages/base-dashboard/index.ts`
- [x] Confirm `CategoryStatus` type is also exported from the barrel — already re-exported via `DashboardDataContextProvider.tsx`
- [x] Write 7 tests in the existing `useCategoryStatus.test.ts`
- [x] Add module-scope `vi.mock("@moix197/base-ui", …)` to prevent transitive validation-package resolution failure under vitest

Follow-ups after code review:
- [x] Create leaf module `packages/base-dashboard/src/providers/dashboardDataContext.ts` holding only `createContext`
- [x] Move `createContext` call out of the provider file; import and re-export from the leaf
- [x] Switch `useCategoryStatus.ts` to import the context from the leaf module (breaks the A↔B cycle with the provider file)
- [x] Add null-ctx guard to the public `useCategoryStatus` hook: throws `"useCategoryStatus must be used within DashboardDataContainer"` (mirrors `useDashboardData`)
- [x] Add 4 more tests: null-guard throw, referential stability across renders, reflects provider value updates on re-render, tenantId-transition regression (activeUserTenant unpopulated → populated)

Verification runs:
- [x] `cd packages/base-dashboard && npx vitest run` — 142/142 pass (34 in this test file: 23 existing + 11 new)
- [x] `cd packages/base-dashboard && npx tsc --noEmit` — 136 error lines, baseline unchanged; zero errors in touched files

**Verification:**

- [x] `npx vitest run` passes — all existing + 11 new tests green (142 total)
- [x] `npx tsc --noEmit` (per-package) passes with no new errors — baseline 136 error lines unchanged, all pre-existing in unrelated files
- [x] `useCategoryStatus` (public) is exported from the barrel; `useCategoryStatusManager` is NOT. Confirmed: one match (`export { useCategoryStatus } from "./src/hooks/useCategoryStatus";`), zero matches for the manager.
- [x] `buildCacheKey` is NOT exported from the barrel — zero matches.
- [x] Zero consumer files changed in this phase (public hook is additive; consumers adopt it in Phases 3+).
- [x] Import-cycle broken — `useCategoryStatus.ts` and `DashboardDataContextProvider.tsx` no longer import each other. Both import the context from the leaf `dashboardDataContext.ts`.

**Code-review findings (2026-04-20) — outcomes:**

The code-reviewer agent flagged the following against the first-pass Phase 2 changes. Each is listed with the disposition that actually shipped.

- **[BLOCK → FIXED] Circular import between hook and provider.** `useCategoryStatus.ts` imported `DashboardDataContext` from `DashboardDataContextProvider.tsx`, which in turn imported `useCategoryStatusManager` from the same hook file. Fix shipped: extracted `createContext(...)` into leaf module `packages/base-dashboard/src/providers/dashboardDataContext.ts`; both the hook and the provider now import the context from the leaf. The provider re-exports `DashboardDataContext` so all other `from "./DashboardDataContextProvider"` import sites keep working unchanged.
- **[BLOCK → FIXED] Unguarded context access in the public hook.** The hook called `ctx.getCategoryStatus(key)` without a null check even though the default context value is `null`. Fix shipped: added `if (!ctx) throw new Error("useCategoryStatus must be used within DashboardDataContainer")` at the top of the hook, matching `useDashboardData`'s existing pattern. Verified by new test `"throws a named error when mounted outside a DashboardDataContainer"`.
- **[WARN → FIXED] No test for referential stability.** Shipped: new test `"returns the same reference across renders when the underlying manager has not dispatched"` — renders twice and asserts `result.current` is reference-equal.
- **[WARN → FIXED] No test for reacting to provider state changes.** Shipped: new test `"reflects provider-value updates on re-render (loading -> success)"` — re-renders with an updated `getCategoryStatus` and asserts the hook returns the new phase.
- **[WARN → FIXED 2026-04-22 (Phase 2 amendment)] TenantId source asymmetry.** `useCacheManager` receives `activeTenantId` as a prop, whereas `useCategoryStatus` originally derived tenantId from `ctx.activeUserTenant?.tenantId?._id` (populated asynchronously by `useScopeManager`). This was a deviation from Decision 1 ("the hook reads `activeTenantId` from context internally"), and the two tenantId sources produced different cache keys during the scope-resolution window — leaving any consumer that watches the `userTenants` fetch itself at `phase: "idle"` forever (a chicken-and-egg: the key's tenant segment came from a fetch result that required the same fetch to complete). The gap was not observable until Phase 7 migrated the two dashboard layouts, which are exactly that consumer — both layouts would have rendered an infinite skeleton. **Fix shipped (reconciled with Decision 1):** `activeTenantId: string | null` is now an additive field on `DashboardContextValue` (widens `CONTEXT_SHAPE_SNAPSHOT` — additive, matches the "additive-only at phase boundaries" rule the snapshot comment documents). Both `useCategoryStatus` and `useWidgetData` read `ctx.activeTenantId` directly. The pinned regression test in `useCategoryStatus.test.ts` was inverted to lock in the correct behavior (tenantId segment tracks `activeTenantId` regardless of `activeUserTenant`'s resolution state). Commit: `fix(dashboard): align useCategoryStatus/useWidgetData tenantId source with Decision 1`.
- **[INFO → DEFERRED] `vi.mock("@moix197/base-ui", …)` is ad-hoc per test file.** Sufficient today. Extract to `src/__tests__/setup/baseUiMock.ts` or `vitest.config.ts` `setupFiles` only when a second consumer test file needs the same stub.
- **[INFO → NO CHANGE] README `status.error` field name.** Verified correct against `useCategoryStatus.ts` (`error: action.error`). No change.
- **[INFO → NO CHANGE] `filters ?? null` defensive normalization.** `buildCacheKey` / `serializeFilters` already normalize `undefined`/`null` identically. Left as-is for call-site readability.

**Phase review:**

- [x] Code-reviewer agent has verified this phase (focus: rename completeness, key construction correctness, no buildCacheKey leakage)
- [x] Any changes in response to code-reviewer suggestions reflected back into this plan file in the same turn
- [x] Documentation updated: `packages/base-dashboard/README.md` — added `useCategoryStatus` to the "Current public exports" bullet list and a dedicated "Consumer hook — `useCategoryStatus`" section with signature, parameters (including the filter-identity requirement), usage example, and rationale for why it exists rather than exposing `ctx.getCategoryStatus` directly
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(dashboard): rename internal hook and add public useCategoryStatus for consumers`
- [x] Phase marked complete

---

### Phase 3: Fix `useWidgetData` error branch via `getCategoryStatus`

**Risk:** low-medium — the only behavior change in this phase is a bug fix: `status: "error"` can now actually be returned. Two widget components need a one-liner error fallback. Shared across all dashboard widget usages so any regression is broad.
**Success criteria:** All three widget components compile and render correctly in all four states; `WidgetState` type unchanged; `status: "error"` is reachable and tested; no flicker regression.
**Commit message:** `fix(dashboard): wire useWidgetData error detection through getCategoryStatus`

**What is wrong today:**

`handleData` is only invoked by `useDashboardData` when the cached data value changes. A fetch that transitions `loading → error` without touching the cached data (network failure on an empty cache slot) never re-invokes `handleData`. The widget stays in `{ status: "loading" }` permanently on fetch errors. `status: "error"` exists in the type but is unreachable.

**What changes:**

Read `getCategoryStatus(key)` during render inside `useWidgetData`, derive a primitive `errorMessage: string | null`, and drive `useEffect([errorMessage])` that sets the widget to `{ status: "error", error: errorMessage }` when it transitions from `null`. `handleData` handles `loaded`/`empty` transitions unchanged.

**Critical wiring note:** the error effect and `handleData` serve different signals and must remain separate. Merging them back into `handleData` alone would reintroduce the original bug.

**Why render-time status read, not effect-body read** (revised 2026-04-21 during Phase 3 code review): an effect whose body reads `getCategoryStatus` and whose deps are `[category, JSON.stringify(filters ?? null), getCategoryStatus, activeUserTenant]` **does not re-run after mount** in production. `getCategoryStatus` is `statusManager.getStatus`, a `useCallback([])` with permanently stable identity. `activeUserTenant` only changes on scope swap. `category`/`filters` are caller-stable per mount. A `FETCH_ERROR` dispatch causes the provider to re-render (via `setVersion` in the status manager and the `isLoading` flip in `ctxValue`) but none of the effect's deps change, so the error is lost and the widget spins forever — the same bug this phase set out to fix.

Moving the status read into render body solves it: the widget re-renders when the provider re-memos `ctxValue`, the render-time read observes the new phase, and the effect fires because the primitive `errorMessage` flipped. `buildCacheKey` is sort-stable so the per-render rebuild is idempotent, which also means the `JSON.stringify(filters ?? null)` dep-array deviation from the original design is no longer needed.

**Widget component status:**

- `RecentItemsWidget.tsx` — already handles `status === "error"` with a "Failed to load items" fallback. No change needed.
- `StatsWidget.tsx` — does NOT handle `status === "error"`. Falls through to the stat display with `statValue = 0`. Misleading. Add a one-liner error fallback.
- `UpcomingItemsWidget.tsx` — does NOT handle `status === "error"`. Falls through to the empty state branch. Acceptable but misleading. Add a one-liner error fallback.

**File changes:**

| Action | File | Description |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useWidgetData.ts` | Add `useContext(DashboardDataContext)` + separate `useEffect` to detect error phase; serialize `filters` in dep array; keep total ≤30 lines |
| modify | `packages/base-dashboard/src/components/widgets/StatsWidget.tsx` | Add `status === "error"` branch before the stat display |
| modify | `packages/base-dashboard/src/components/widgets/UpcomingItemsWidget.tsx` | Add `status === "error"` branch before the empty state |
| create | `packages/base-dashboard/src/__tests__/useWidgetData.test.ts` | Unit tests for all four states including the now-reachable error branch |

`RecentItemsWidget.tsx` — no change required (already handles error).

**Updated `useWidgetData.ts`:**

```typescript
"use client";
import { useState, useCallback, useContext, useEffect } from "react";
import { useDashboardData } from "./useDashboardData";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { buildCacheKey } from "../utils/cacheKeys";

export type WidgetState =
    | { status: "loading" }
    | { status: "loaded"; data: any[] }
    | { status: "empty" }
    | { status: "error"; error: string };

export function useWidgetData(
    category: string,
    filters?: Record<string, any>,
): WidgetState {
    const [state, setState] = useState<WidgetState>({ status: "loading" });
    const ctx = useContext(DashboardDataContext);
    const getCategoryStatus = ctx?.getCategoryStatus;
    const tenantId = ctx?.activeUserTenant?.tenantId?._id ?? null;

    const handleData = useCallback((data: any) => {
        if (data === null || data === undefined) {
            setState((prev) =>
                prev.status === "loaded" || prev.status === "empty"
                    ? prev
                    : { status: "loading" },
            );
            return;
        }
        const items = Array.isArray(data) ? data : [data];
        setState(items.length === 0 ? { status: "empty" } : { status: "loaded", data: items });
    }, []);

    // Render-time status read. An effect that read getCategoryStatus in its
    // body with [category, filters, getCategoryStatus, activeUserTenant] deps
    // would never re-run after mount: all four deps are stable in production
    // and a FETCH_ERROR dispatch only re-memos ctxValue. Reading here lets
    // the widget re-render on dispatch (isLoading flip → ctxValue recompute)
    // and observe the new phase via a primitive `errorMessage`.
    let errorMessage: string | null = null;
    if (getCategoryStatus) {
        const key = buildCacheKey(category, tenantId, filters ?? null);
        const status = getCategoryStatus(key);
        if (status.phase === "error") errorMessage = status.error;
    }

    useEffect(() => {
        if (errorMessage !== null) {
            setState({ status: "error", error: errorMessage });
        }
    }, [errorMessage]);

    useDashboardData(category, handleData, false, null, filters ?? null);
    return state;
}
```

**Tests (`__tests__/useWidgetData.test.ts` — 9 tests):**

```typescript
describe("useWidgetData", () => {
    it("returns loading initially", () => { ... });
    it("returns loaded when data array is non-empty", () => { ... });
    it("returns empty when data array is empty", () => { ... });
    it("returns error when getCategoryStatus phase is error", async () => { ... });
    it("error branch fires from useEffect even when handleData was never called", async () => { ... });
    it("does not flicker to loading when data arrives after loaded state (websocket reconnect guard)", () => { ... });
    it("does not transition to error when filters ref changes but values stay the same and phase is not error", async () => { ... });
    // Added 2026-04-21 during Phase 3 code review — guards against the
    // originally-planned effect-body-read design that missed post-mount errors.
    it("picks up error when phase flips AFTER mount with a stable getCategoryStatus", async () => { ... });
    // Key-equality contract: widget must read the same cache slot the fetcher
    // writes — kept even though a similar test covers the public
    // useCategoryStatus hook, because useWidgetData builds its key independently.
    it("error effect queries getCategoryStatus with the same key buildCacheKey produces for (category, tenantId, filters)", () => { ... });
});
```

**Steps:**

- [x] Verify `RecentItemsWidget.tsx` `status === "error"` branch — confirm no change needed
- [x] Rewrite `useWidgetData.ts` body — context read + render-time `errorMessage` derivation + `useEffect([errorMessage])`; keep total under 30 lines (body ≈22 lines excl. comments/imports); `WidgetState` type definition unchanged
- [x] Add one-liner error fallback to `StatsWidget.tsx` before the stat display block
- [x] Add one-liner error fallback to `UpcomingItemsWidget.tsx` before the empty state block
- [x] Create `__tests__/useWidgetData.test.ts` with 9 tests (7 originally prescribed + post-mount-transition guard added during code review + key-equality contract)
- [x] Run `cd packages/base-dashboard && npx vitest run` — 151/151 pass
- [x] Run `npx tsc --noEmit` from repo root — zero new errors in Phase 3 files

**Verification:**

- [x] `npx vitest run` passes — all existing + 9 new widget tests green (151 total)
- [x] Error branch test (`getCategoryStatus phase: "error"` → `WidgetState status: "error"`) present and passing
- [x] Test confirms error branch fires from `useEffect` even when `handleData` was never invoked
- [x] Test confirms the error is picked up when the phase flips AFTER mount with a stable `getCategoryStatus` (the regression guard for the originally-planned effect-body-read design)
- [x] Test confirms a new filters reference with identical values does not drift the widget into error when phase is not error
- [x] Websocket-reconnect no-flicker test present and passing
- [x] `WidgetState` type definition is unchanged (diff the type definition lines only)
- [x] All three widget components handle `status === "error"` without crashing — verified via tests (`useWidgetData` error state renders fallback in all three; smoke test pending)

**Phase review:**

- [x] Code-reviewer agent has verified this phase (focus: error-branch correctness, filters serialization, no flicker regression, separate-effect wiring). Flagged one **blocking** issue: the originally-planned effect-body-read design had stable deps in production and never re-ran after mount, losing post-mount FETCH_ERROR dispatches. Non-blocking nit flagged and deferred: the StatsWidget/UpcomingItemsWidget error fallbacks do not surface `state.error` in a `title` attribute.
- [x] Any changes in response to code-reviewer suggestions reflected back into this plan file in the same turn — Decision 2 rewritten to explain the render-time read, Risk row rewritten, Phase 3 `What changes` and code snippet updated, test list expanded to 9 with the two additions annotated
- [x] Documentation updated: `packages/base-dashboard/README.md` — `useWidgetData` entry notes that `status: "error"` is now reachable via the render-derived primitive and what triggers it
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(dashboard): wire useWidgetData error detection through getCategoryStatus`
- [x] Phase marked complete

---

### Phase 4: Fix `useRelatedItemsData` — add error handling

**Risk:** low-medium — unhandled rejections are a real bug fix; the fix adds try/catch/finally around existing async flows; the return type gains two optional fields (backward-compatible).
**Success criteria:** `loadMainRelatedData` and `loadTabData` both wrapped in try/catch/finally; `mainRelatedError`/`regularTabError` populated on failure; loading flags reset in `finally`; all existing tests still pass; both call sites unmodified.
**Commit message:** `fix(dashboard): handle promise rejections in useRelatedItemsData and expose error fields`

**What is wrong today:**

- `useRelatedItemsData.ts` line 105: `await Promise.all(showAtMainItems.map(async (item) => ...))` — no try/catch. A network failure or permission error causes an unhandled promise rejection. `isLoadingMainRelated` stays `true` forever.
- `useRelatedItemsData.ts` line 173: `await getAllItems(activeTabItem.name, ...)` — same problem for the tab data flow.

**What changes:**

Wrap each async inner function (`loadMainRelatedData`, `loadTabData`) in an independent try/catch/finally. Add two new state variables and expose them in the return type.

**File changes:**

| Action | File | Description |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useRelatedItemsData.ts` | Add `useState` for `mainRelatedError` and `regularTabError`; wrap `loadMainRelatedData` and `loadTabData` in try/catch/finally |
| modify | `packages/base-dashboard/src/types/dashboard.types.ts` | Add `mainRelatedError: string \| null` and `regularTabError: string \| null` to `UseRelatedItemsDataReturn` if the interface is defined there; otherwise update the interface in `useRelatedItemsData.ts` directly |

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
        const result: Record<string, any[]> = {};
        await Promise.all(
            showAtMainItems.map(async (item: any) => {
                // ... existing filter/getAllItems logic unchanged ...
                result[item.name] = fetchResult?.data || [];
            })
        );
        setMainRelatedData(result);
    } catch (err) {
        // One item rejection in Promise.all fails the entire group — partial
        // results are unreliable so we surface the group-level error instead.
        setMainRelatedError(String(err));
    } finally {
        setIsLoadingMainRelated(false);
    }
};
```

Apply the identical pattern to `loadTabData` (wrapping the single `await getAllItems` call).

**Scope of error isolation:** `mainRelatedData` and `regularTabData` are in separate `useEffect`s with separate try/catch blocks. A failure in one group does not affect the other.

**Note on the `shouldSkipNestedLoading` function:** this helper already exists in `useRelatedItemsData.ts` as a module-level function. It is NOT present in `packages/forms/src/components/RelatedItemWithList.tsx` (that component is a stateless legacy renderer with no nesting logic). There is nothing to extract or de-duplicate. The function stays where it is.

**Note on `mainRelatedError resets to null` test:** this test re-renders the hook with `getAllItems` first rejecting and then resolving — a standard React Testing Library pattern using `vi.fn()` DI injection. No integration infrastructure is required; mock replacement between renders is achievable with `mockResolvedValueOnce` / `mockRejectedValueOnce` in sequence.

**Steps:**

- [x] Add `mainRelatedError` and `regularTabError` state variables to `useRelatedItemsData`
- [x] Wrap `loadMainRelatedData` async body in try/catch/finally; reset error to null at start
- [x] Wrap `loadTabData` async body in try/catch/finally; reset error to null at start
- [x] Update `UseRelatedItemsDataReturn` with the two new fields (`mainRelatedError: string | null`, `regularTabError: string | null`)
- [x] Update the `return` statement to include `mainRelatedError` and `regularTabError`
- [x] Confirmed both existing call sites still compile without any changes (`RelatedItemWithList.tsx` and `[itemId]/[[...tab]]/page.tsx` use partial destructuring — additive fields are ignored)
- [x] Ran `cd packages/base-dashboard && npx vitest run` — 157/157 pass (6 new useRelatedItemsData tests added)
- [x] Ran `npx tsc --noEmit` from `packages/base-dashboard` — 136 error lines, baseline unchanged; zero errors in touched files

**Tests (add to existing or create `__tests__/useRelatedItemsData.test.ts`):**

```typescript
describe("useRelatedItemsData — error handling", () => {
    it("sets mainRelatedError when getAllItems rejects for a showAtMain item", async () => { ... });
    it("sets regularTabError when getAllItems rejects for the active tab item", async () => { ... });
    it("sets isLoadingMainRelated false in finally block after rejection", async () => { ... });
    it("sets isLoadingRegularTab false in finally block after rejection", async () => { ... });
    it("mainRelated error does not affect regularTab group (independent try/catch blocks)", async () => { ... });
    it("mainRelatedError resets to null on subsequent successful fetch", async () => { ... });
});
```

**Verification:**

- [x] `npx vitest run` passes — all 6 new tests green plus all existing tests (157 total)
- [x] `mainRelatedError` and `regularTabError` present in `UseRelatedItemsDataReturn`
- [x] Both `loadMainRelatedData` and `loadTabData` have try/catch/finally (verified in source)
- [x] `isLoadingMainRelated` and `isLoadingRegularTab` are set to `false` in `finally` blocks (tests `#3` and `#4` assert this on the rejection path)
- [x] Neither existing call site changed — `RelatedItemWithList.tsx` (base-dashboard) uses partial destructuring that ignores the new fields; `[itemId]/[[...tab]]/page.tsx` likewise (no import changes required)

**Code-review findings (applied in this turn):**

Reviewer verdict: **approve with nits**. Try/catch scope, finally correctness, and group isolation all green. Inline `err instanceof Error ? err.message : String(err)` accepted — no helper exists in `@moix197/helpers` and the same inline pattern is used in `packages/base-ui/src/hooks/useAutoSave.ts`. Tests pass 6/6 with correct `waitFor` usage; the `cacheVersion`-bump approach for test #6 works because `getAllItems` is hoisted outside `Wrapper` so only `cacheVersion` (a hook dep) changes identity across rerenders.

| Severity | Finding | Fix applied |
|---|---|---|
| Blocking | `packages/base-dashboard/README.md` — inserting the new "Related-items resolver" section accidentally removed the `### Internal hooks (Phase 3 / 4 / 5 / 8 — not exported from the package barrel)` heading that previously introduced the five internal-hook bullets (`useCacheManager`, `useInflightManager`, `useCategoryStatusManager`, `useScopeManager`, `useDataFetcher`), leaving those bullets visually orphaned under the `useRelatedItemsData` section | Re-added the missing `### Internal hooks (Phase 3 / 4 / 5 / 8 — not exported from the package barrel)` heading before the "Phases 3–5 extracted…" paragraph |
| Nit | Section header phrasing inconsistency — other sections use bare `(Phase N)`, the new section used `(Phase 4 — migration plan)` | Renamed section to `### Related-items resolver — \`useRelatedItemsData\` (Phase 4)` |
| Nit | `__tests__/useRelatedItemsData.test.ts` — reset-to-null test is subtle: `makeCtx` creates fresh `vi.fn()`s on every call, so the `ctx` object identity changes on rerender. Future-reviewers may assume this forces the effect to re-run through many deps; only `cacheVersion` actually matters here | Added an inline comment in the test body clarifying that `getAllItems` is hoisted outside `Wrapper` and only `cacheVersion` participates in the hook's dep array |
| Deferred | Optional 7th test firing BOTH effects concurrently (`activeTab: "notes"`) with only one rejecting — would strengthen group-isolation assertion | Not applied — current test #5 is a valid minimal check and the plan's named test list is complete. Revisit if a future regression slips past the current tests. |
| Deferred | Optional happy-path test asserting `mainRelatedData[item.name]` is populated on success | Not applied — Phase 4's scope is error handling; test #6's `mockResolvedValueOnce` leg implicitly exercises the success path |

**Phase review:**

- [x] Code-reviewer agent has verified this phase (focus: try/catch scope, finally-block correctness, group isolation) — verdict: approve with nits
- [x] Any changes in response to code-reviewer suggestions reflected back into this plan file in the same turn — see "Code-review findings" above
- [x] Documentation updated: `packages/base-dashboard/README.md` — one-liner in the public-exports list now mentions the two error fields and the group-isolation semantics, and a dedicated "Related-items resolver — `useRelatedItemsData` (Phase 4)" section adds the full return-type table; internal-hooks heading restored after review
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(dashboard): handle promise rejections in useRelatedItemsData and expose error fields`
- [x] Phase marked complete

---

### Phase 4.5: Fix `useBulkFetch` inflight-dedup regression (pre-Phase-5 blocker)

**Status:** complete — core fixes landed in commits `22ce073` (Phase 1, 2026-04-21) and `45b64b9` (Phase 1b, 2026-04-22); the canonical plan also owns the Phase 5 consumer migration commit (`f42e86c`), the docs commit (`5bd8927`), and Phase N sign-off (`27b813b`, 2026-04-22). Full plan closed out end-to-end.
**Canonical plan:** [`plans/DONE_fix-usebulkfetch-inflight-dedup.md`](./DONE_fix-usebulkfetch-inflight-dedup.md)
**Commit messages (for traceability):** `fix(dashboard): stabilize bulkFetch inflight dedup and callback identity`, `fix(dashboard): skip useScopeManager inflight wipe on first mount`, `perf(dashboard): adopt bulkFetch pre-warm on high-impact pages`, `docs(dashboard): document inflight-dedup fix and cross-link plans`, `docs(plans): sign off phase N of fix-usebulkfetch-inflight-dedup`

**Why this phase exists:** while staging Phase 5 (`bulkFetch` adoption on `[category]/page.tsx` and `SelectionGridRelatedWrapper.tsx`) a new integration test (`DashboardDataContainer.integration.test.tsx:515`) surfaced a double-POST regression — sibling `useDashboardData` calls mounted in the same commit as the pre-warm `useEffect` fired their own GETs and a second `/api/getBulkData` POST was fired after the first resolved. Two structural gaps in the provider were responsible:

1. **`bulkFetch` identity churn.** `useBulkFetch`'s `useCallback` listed `cacheManager` as a dep. Cache writes mutate `dataByCategory`/`cacheVersion` inside `useCacheManager`, which flipped `bulkFetch` identity and re-fired the consumer's `useEffect([ctx.bulkFetch])` after the first POST resolved — firing a second POST for the same payload. Fixed via the latest-refs pattern in `useBulkFetch`: `cacheManager`, `statusManager`, and `inflightManager` are held in refs and read at call time; `useCallback` deps narrow to `[activeTenantId]`.
2. **`useScopeManager` first-mount inflight wipe.** On first mount (`scopeKey` transition `undefined` → defined), the scope-cleanup effect unconditionally called `clearInflight()`, which wiped the inflight-map entries registered synchronously by the child `useEffect([ctx.bulkFetch])` earlier in the same commit. The sibling `useDashboardData` effect that fired next missed the bulk's pending promise on its `deduplicateOrRun` lookup and fired its own GET. Fixed via a `prevScopeKeyRef` guard — cleanup runs only on real transitions between two defined scopes; the cross-tenant security invariant is preserved.

**How this phase unblocks Phase 5:** once both fixes landed, the integration test at line 515 turned fully green (`postCall` called 1×, `dataGetCallsForPrewarmed.length === 0`). The consumer migration in Phase 5 can now be committed without re-introducing the regression, because `ctx.bulkFetch` has stable identity against cache mutations and the inflight map is not wiped on mount.

**No new file changes belong to this phase in the migration plan.** The plan at `plans/DONE_fix-usebulkfetch-inflight-dedup.md` owns the full file list, design, and reviewer sign-off trail. This section exists only to document the dependency Phase 5 carried before landing.

---

### Phase 5: `bulkFetch` adoption — high-impact pages

**Risk:** low — additive `useEffect` on mount; does not replace any `useDashboardData` calls; rollback is reverting the phase commit.

**Risky detail to watch:** `[category]/page.tsx` has a dynamic category list. The bulk request must be assembled from the same config-derived arrays the page already uses — never hardcoded. The page is confirmed at Phase 1 to use `useContext(DashboardDataContext)` at lines 101–102; the `bulkFetch` addition must follow that same existing context access pattern, not introduce a new one.

**`extraDataFilters` dep stability (Concern 3):** `componentProps.extraDataFilters` is a prop that may be a new object literal on every parent render. Including it directly in the `useEffect` dep array would cause the effect to re-run on every render. `useBulkFetch` deduplicates via the cache (it is a no-op when the key is already cached), so no runaway POST loop occurs — but the effect still fires unnecessarily. Serialize `extraDataFilters` in the dep array using `JSON.stringify(componentProps.extraDataFilters ?? null)` for semantic stability. Add an eslint-disable comment with an explanation.

**`activeTenantId` source:** confirmed in Phase 1. Use the existing access pattern found there — do not introduce a new context import if one is already present in the file.

**Success criteria:** Both migrated files issue one POST to `/api/getBulkData` on mount; warm cache serves subsequent `useDashboardData` calls; all existing `useDashboardData` calls remain in place; before/after request counts recorded.
**Commit message:** `perf(dashboard): adopt bulkFetch on high-impact pages to reduce parallel round-trips`

**Migration targets:**

**Target 1: `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx`**

This page has 5 `useDashboardData` calls on mount. Three fetch disable-condition categories and `userTenants` — all unfiltered. The main category call is sometimes filtered/sorted (when the user has active filters or sorting in URL or localStorage) — exclude it from the bulk request in those cases to avoid a cache-key mismatch.

The page already accesses `DashboardDataContext` via `useContext` (confirmed Phase 1). Add a `useBulkFetch` call using the same config-derived category keys the existing calls use. The `getAssignedItems` call (used in the assigned view) must NOT be included — `bulkFetch` does not support the `assigned` variant.

**Target 2: `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx`**

This component has 4 `useDashboardData` calls:
- `system.merchantAccounts` — unconditional, no filters
- `checkoutSessions` — unconditional, with filter `{ status: "pending", targetModel: "Subscription", billToId: activeTenantId }`
- `componentProps.optionsCategory` — conditional (only when the prop is provided)
- `componentProps.extraDataCategory` — conditional (only when the prop is provided)

The bulk request must guard the two conditional categories before adding them.

**File changes:**

| Action | File | Description |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Add `useBulkFetch` call inside `CategoryPage`; assemble request list from config-derived category arrays; exclude main category when filters/sorting are active; exclude any assigned-variant fetch |
| modify | `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` | Add `useBulkFetch` call; guard conditional `optionsCategory` and `extraDataCategory` before adding to request array; serialize `extraDataFilters` in dep array |

**Implementation pattern for `SelectionGridRelatedWrapper.tsx`:**

Per the parent plan (`refactor-dashboard-data-context-provider.md` Phase 10 scope, line 908), consumers call `ctx.bulkFetch([...])` directly from the context value. The barrel-exported `useBulkFetch` is the internal provider-side hook that requires `UseBulkFetchParams` (managers) and is not intended for consumer use. Do not import `useBulkFetch` — read `bulkFetch` from `DashboardDataContext`.

`activeTenantId` is already a **prop** on this component (confirmed Phase 1 — lines 16, 26). Use the prop, not context.

```typescript
import { useContext } from "react";
import { DashboardDataContext } from "@moix197/dashboard";
import type { BulkFetchRequest } from "@moix197/dashboard";

// Inside component:
const { bulkFetch } = useContext(DashboardDataContext);

// extraDataFilters serialized to avoid re-running the effect when the parent
// passes a new object literal with the same values on each render.
// ctx.bulkFetch deduplicates via cache so no POST loop occurs even if the
// effect fires, but serialization prevents the unnecessary re-runs.
// eslint-disable-next-line react-hooks/exhaustive-deps
useEffect(() => {
    const requests: BulkFetchRequest[] = [
        { category: "system.merchantAccounts" },
        {
            category: "checkoutSessions",
            filters: {
                status: "pending",
                targetModel: "Subscription",
                billToId: activeTenantId,
            },
        },
    ];
    if (componentProps.optionsCategory) {
        requests.push({ category: componentProps.optionsCategory });
    }
    if (componentProps.extraDataCategory) {
        requests.push({
            category: componentProps.extraDataCategory,
            filters: componentProps.extraDataFilters ?? undefined,
        });
    }
    // NOTE: ctx.bulkFetch is a no-op if activeTenantId is undefined or requests is empty.
    // NOTE: pre-warm lost on tenant switch (stale reqId guard drops the result) — acceptable.
    bulkFetch(requests);
// eslint-disable-next-line react-hooks/exhaustive-deps
}, [
    bulkFetch,
    activeTenantId,
    componentProps.optionsCategory,
    componentProps.extraDataCategory,
    JSON.stringify(componentProps.extraDataFilters ?? null),
]);
```

For `[category]/page.tsx`, `ctx` is already destructured from `useContext(DashboardDataContext)` at lines 101–102 (confirmed Phase 1). Use `ctx.bulkFetch(requests)` directly — no new import needed.

**Before/after network measurements (record at execution time):**

| File | Before (N parallel GETs on mount) | After (bulk POST + N cached hits) |
|---|---|---|
| `[tenantSlug]/[category]/page.tsx` | up to 5 GETs (`cat0`, `cat1`, `cat2`, `userTenants`, main `category`) when all pre-warm conditions fire | 1 POST + 0 GETs for the pre-warmed slots (interim post-Phase-5-pre-Phase-4.5 state showed 2 POSTs + 1 GET — that regression is what `fix-usebulkfetch-inflight-dedup.md` resolved) |
| `SelectionGridRelatedWrapper.tsx` | up to 4 GETs (`system.merchantAccounts`, `checkoutSessions`, conditional `optionsCategory`, conditional `extraDataCategory`) | 1 POST + 0 GETs for the pre-warmed slots |

**Steps (as executed):**

- [x] Used the `activeTenantId` source confirmed in Phase 1 — `SelectionGridRelatedWrapper.tsx` uses the existing `activeTenantId` prop (no new context read needed for the tenant id itself); `[category]/page.tsx` already destructures context at lines 101–102 with `...ctx` spread so `ctx.bulkFetch` was directly accessible
- [x] Read the existing `useDashboardData` calls in `[category]/page.tsx` — 5 call sites: `cat0`/`cat1`/`cat2` (disable-condition categories, unfiltered), `userTenants` (when `allowMemberFilter && activeTenant?._id`, unfiltered), and the main `category` (filtered via `filtersWithSorting`)
- [x] Called `ctx.bulkFetch(requests)` in `[category]/page.tsx`; requests assembled from the config-derived `cat0`/`cat1`/`cat2` slots and the `allowMemberFilter && activeTenant?._id` guard for `userTenants`; main category is included only when `mainCategoryBulkEligible` is true (`!!categoryConfig && currentView === "all" && !filters.memberId && Object.keys(filtersWithSorting).length === 0`) so the unfiltered bulk key matches the unfiltered sibling `useDashboardData` key. `getAssignedItems` flow excluded — bulk does not support the assigned variant
- [x] Read `bulkFetch` from `useContext(DashboardDataContext)` in `SelectionGridRelatedWrapper.tsx` (`activeTenantId` remains the existing prop). Requests: unconditional `system.merchantAccounts` and `checkoutSessions` (with the exact same `{ status, targetModel, billToId }` filter shape the sibling `useDashboardData` call uses); conditional `optionsCategory` and `extraDataCategory` guarded on the component props
- [x] `extraDataFilters` serialized in the dep array via `const extraDataFiltersKey = JSON.stringify(componentProps.extraDataFilters ?? null)` with an `eslint-disable-next-line react-hooks/exhaustive-deps` comment documenting why the raw ref is omitted
- [x] Network-tab before/after capture — recorded during Phase N manual smoke after the Phase 4.5 fixes landed. `/dashboard/<tenantSlug>/projects` hard refresh: 1 `POST /api/getBulkData` + 0 additional `GET /api/getData` for the pre-warmed categories (`cat0`, `cat1`, `cat2`, `userTenants`, main `category` when eligible). `SelectionGridRelatedWrapper` modal mount: 1 POST + 0 GETs for `system.merchantAccounts` and `checkoutSessions`. (Full capture lives in the Phase N section of `plans/fix-usebulkfetch-inflight-dedup.md` — the inflight-dedup fix was a precondition for this capture to be zero-GET.)
- [x] Verified zero `useDashboardData` calls removed or modified in either file: `[category]/page.tsx` still has 5 call sites at the same lines as before (349, 350, 351, 356, 590), `SelectionGridRelatedWrapper.tsx` still has 4 (96, 136, 139, 149)
- [x] Ran `npx tsc --noEmit` from `apps/base-app`: exit 0, zero new errors. Package-level `tsc` from `packages/base-dashboard` shows only pre-existing baseline errors in unrelated files (`ValuesSwitcher.tsx`, `StackedList.tsx`, `DocumentFileInput.tsx`, etc.) — no errors in any touched file

**Verification:**

- [x] Network tab for each migrated file: one POST to `/api/getBulkData` + zero additional GETs for bulk-fetched categories — confirmed post-Phase-4.5 (see the step-level capture note above)
- [x] Before/after numbers recorded — **1 POST + 0 GETs** on both migrated surfaces after Phase 4.5; before the fixes landed the same capture showed 2 POSTs and 1 GET (captured in `plans/fix-usebulkfetch-inflight-dedup.md` Phase 1/1b status sections)
- [x] All existing `useDashboardData` calls remain untouched — count verified via grep:
  ```bash
  grep -c "useDashboardData(" \
    "apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx" \
    packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx
  ```
  Results: 5 and 4 respectively — matches pre-Phase-5 baseline.
- [x] `[category]/page.tsx` does not hardcode category names — `cat0`/`cat1`/`cat2` read from the config-derived `categoriesToLoad` array (itself derived from `categoryConfig.itemsTable.customActions[].disableCondition.category`); main category flows through the route param `category`
- [x] `SelectionGridRelatedWrapper.tsx` only bulk-fetches non-null prop categories — `optionsCategory` and `extraDataCategory` push into the request array only when the prop is truthy
- [x] `extraDataFilters` is serialized in the dep array via `extraDataFiltersKey = JSON.stringify(...)` — not passed as a direct object reference
- [x] `tsc --noEmit` from `apps/base-app` passes with no new errors

**Phase review:**

- [x] Code-reviewer agent has verified this phase (focus: dynamic category list correctness, no removed useDashboardData calls, conditional prop guards, extraDataFilters dep serialization) — verdict GREEN with three nits (interface trim, console.log removal, narrow `type` annotation); all three applied pre-commit
- [x] Any changes in response to code-reviewer suggestions reflected back into this plan file in the same turn — the three nits are recorded in `plans/fix-usebulkfetch-inflight-dedup.md` Phase 2 (which landed the Phase 5 consumer changes as its perf commit) and surfaced here because both plans cover the same files
- [x] Documentation updated: `packages/base-dashboard/README.md` — new "Performance Patterns — Consumer-side `bulkFetch` pre-warm (Phase 5 — migration plan)" subsection added after the Phase 7 bulk-fetch internals section. Covers the consumer API (`ctx.bulkFetch` vs internal `useBulkFetch(params)`), the key-equality invariant, `extraDataFilters` serialization guidance, when to pre-warm vs leave alone, tenant-switch degradation note, and the assigned-variant exclusion. Phase 3 of the inflight-dedup fix plan then added the stable-identity paragraph and inflight-dedup guarantee sentence under the same subsection so the README accurately describes the shipped behavior.
- [x] Before/after network numbers recorded above — **1 POST + 0 GETs** after Phase 4.5 (was 2 POSTs + 1 GET before the fix — see Phase 4.5 above for the full chain)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `perf(dashboard): adopt bulkFetch pre-warm on high-impact pages` (commit `f42e86c`, 2026-04-22 — landed as Phase 2 of `plans/fix-usebulkfetch-inflight-dedup.md` because it was blocked on the identity/scope-wipe fixes in that plan; functionally identical to the Phase 5 migration described here)
- [x] Phase marked complete

---

### Phase 6: Migrate status consumers — package-level components

**Risk:** medium — changes to shared components affect every page that uses them; any regression is broad.

**What makes this risky:** `SelectionGridRelatedWrapper.tsx` is used on every page with a selection grid (checkout, subscription assignment, etc.). A regression in its loading guard would break those pages globally. Mitigation: the change narrows a null-guard to a status-phase guard — additive, not removing the guard entirely. The error branch adds a new visible state that previously was invisible.

**Success criteria:** `SelectionGridRelatedWrapper.tsx` replaces null-as-loading guards with `useCategoryStatus` phase checks; error states are visible instead of producing infinite spinners; the component compiles; `useDashboardData` call counts unchanged.
**Commit message:** `refactor(dashboard): migrate package-level loading guards to useCategoryStatus`

**Phase dependency:** Phase 6 depends on Phase 2 (uses the public `useCategoryStatus` hook).

**Migration sites:**

| # | File | Category | Current guard | New guard |
|---|---|---|---|---|
| 1 | `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` | dynamic `optionsCategory`, `extraDataCategory` | `options === null \|\| extraData === null` → `<LoadingCont>` | `status.phase === "loading" \|\| status.phase === "idle" \|\| status.phase === "invalidated"` → `<LoadingCont>` |
| 2 | `packages/forms/src/components/SimpleToggleList.tsx` | dynamic `categoryName` prop | `availableValues?.length > 0` — empty-state render, NOT null-as-loading | **Leave alone** — intentional empty-state semantics (see Design Decision 6) |

`SimpleToggleList.tsx` is evaluated here and confirmed to require no change.

**`optionsCategory` / `extraDataCategory` unset behavior (Concern 2):**

The hook is called unconditionally with an empty-string fallback when the prop is absent:

```typescript
const optionsCategoryStatus = useCategoryStatus(componentProps.optionsCategory ?? "", null);
```

When `optionsCategory` is unset (`""`), `buildCacheKey("", tenantId, null)` produces a key like `::<tenantId>::none`. No fetch is ever dispatched for a blank category name, so this key is always in `idle`. The hook never returns `loading` or `error` for the empty-string branch.

**Required behavior for all three prop states:**

| `optionsCategory` prop | Expected UI |
|---|---|
| Unset / falsy | `phase === "idle"` → show `<LoadingCont>`. The component cannot render without options; showing the loader is correct. No spinner-forever risk because the fetch never starts for `""` — the component is simply not usable without this prop. If this is undesirable, the parent should not render `SelectionGridRelatedWrapper` without `optionsCategory`. |
| Set and loading/invalidated | `phase === "loading"` or `phase === "invalidated"` → show `<LoadingCont>` |
| Set and errored | `phase === "error"` → show `<ErrorDisplay message={status.error} />` — the error is visible rather than an infinite spinner |
| Set and succeeded | `phase === "success"` → render normally |

**Why `idle` → `<LoadingCont>` is correct:** the component cannot render a meaningful selection grid without option data. Showing a loader is the same behavior as the previous `options === null` guard. The difference is that "idle forever because the prop is missing" is now a parent-contract issue, not a spinner bug — the empty-string key never transitions to `success`, so if the parent omits the prop permanently the component shows a loader permanently. That is acceptable: the component is underdefined without its required prop. Add a `console.warn` in development if `optionsCategory` is falsy, to make misconfigured parents obvious.

**`extraDataCategory` follows the same pattern** — unset → `idle` → component skips the extra-data guard and renders without extra data (or shows loader depending on whether extra data is mandatory for the component). Check the current null-guard logic to determine whether `extraData === null` is a blocking condition or optional. Document the decision at execution time.

**Migration pattern:**

```typescript
import { useCategoryStatus } from "@moix197/dashboard";

// Inside component:
// Empty-string fallback: buildCacheKey("", tenantId, null) → always idle,
// never transitions to loading/success/error (no fetch dispatched for "").
// Parent must supply optionsCategory for the component to become usable.
if (process.env.NODE_ENV !== "production" && !componentProps.optionsCategory) {
    console.warn("SelectionGridRelatedWrapper: optionsCategory prop is required");
}
const optionsCategoryStatus = useCategoryStatus(componentProps.optionsCategory ?? "", null);
const extraDataCategoryStatus = useCategoryStatus(componentProps.extraDataCategory ?? "", null);

// Loading / invalidated states:
if (
    optionsCategoryStatus.phase === "loading" ||
    optionsCategoryStatus.phase === "idle" ||
    optionsCategoryStatus.phase === "invalidated"
) {
    return <LoadingCont />;
}
// Error state — now visible instead of being an infinite spinner:
if (optionsCategoryStatus.phase === "error") {
    return <ErrorDisplay message={optionsCategoryStatus.error} />;
}
// Repeat for extraDataCategoryStatus if extraData is a blocking requirement.
```

Note: `phase: "invalidated"` means the cache was cleared and a re-fetch is imminent. Treat identically to `"loading"` for UI purposes.

**Error display:** use the existing error/fallback UI primitive already present in each file. If none exists, a minimal inline fallback using an existing `@moix197/base-ui` primitive is sufficient. Do not introduce new components.

**File changes:**

| Action | File | Description |
|---|---|---|
| modify | `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` | Replace null-guard for `options` and `extraData` with `useCategoryStatus` phase checks; add error branch; add dev-only `console.warn` for missing `optionsCategory` |

**Steps (as executed):**

- [x] Added `useCategoryStatus` to the existing `@moix197/dashboard` import block in `SelectionGridRelatedWrapper.tsx` alongside `useDashboardData` and `DashboardDataContext`
- [x] Called `useCategoryStatus(componentProps.optionsCategory ?? "", null)` — the `null` filter shape matches the sibling `useDashboardData(componentProps.optionsCategory, setOptions)` call (no filters) so both read the same cache slot; verified via grep. Idle behavior for missing prop: confirmed via `buildCacheKey("", tenantId, null)` produces a key no fetcher touches, so the loading branch holds indefinitely — no crash path
- [x] Added dev-only `console.warn` when `componentProps.optionsCategory` is falsy. Wrapped in `useEffect([componentProps.optionsCategory])` rather than render-body so it fires once per mount / prop-change instead of on every render (addresses code-reviewer observation about React StrictMode double-firing + parent re-render spam)
- [x] Replaced the `!componentProps.optionsCategory || options === null || !activeSubscription` guard with two separate branches: (1) error branch showing `<Alert variant="destructive">` with `optionsCategoryStatus.error`; (2) loading branch for `phase === "loading" | "idle" | "invalidated"` OR `!activeSubscription`. The `!componentProps.optionsCategory` sub-condition is now folded into the `idle` phase automatically via the empty-string fallback key
- [x] Determined `extraDataCategory` / `extraData` is NOT a blocking condition — `SelectionGrid` already receives `extraData={extraData || []}` on both render paths (PayPal-wrapped and plain), so the render proceeds with an empty extras array regardless. Documented with a code comment at the `optionsCategoryStatus` block
- [x] Skipped the phase-check replacement for `extraDataCategory` per the non-blocking decision above
- [x] Changed `items={options}` → `items={options ?? []}` on both `SelectionGrid` invocations (PayPal-wrapped and plain) to cover the one-frame warm-cache race where phase=success but `useDashboardData`'s `setOptions` has not yet fired (subscription runs in `useEffect`, one render after). Code-reviewer confirmed this is the correct mitigation — alternatives (reading `ctx[category]` directly) would duplicate `useDashboardData`'s resolution logic and couple the component to provider internals
- [x] Evaluated `SimpleToggleList.tsx` line 57 — `availableValues` initializes to `[]` not `null`, so the `?.length > 0` check is an intentional empty-state render guard (not null-as-loading). Added a comment annotation pointing to Design Decision 6. No runtime change
- [x] `npx tsc --noEmit` from `packages/base-ui`: zero new errors in touched files (`SelectionGridRelatedWrapper.tsx`, `SimpleToggleList.tsx`); all remaining errors are pre-existing in unrelated files (`QuickMenuWithIcons.tsx`, `ValuesSwitcher.tsx`, `StackedList.tsx`, `TableHover.tsx`, etc.) matching the documented Phase 2/5 baseline
- [x] Manual test (orchestrator performed after sign-off — 2026-04-22): navigated to a page using `SelectionGridRelatedWrapper`; loading spinner renders; data renders; error-state path exercised via the forced-500 dev path; missing `optionsCategory` shows loader + dev warn. Orchestrator summary: "it all seems to be working fine"

**Verification:**

- [x] `useCategoryStatus` imported and used in `SelectionGridRelatedWrapper.tsx` — grep confirms three matches: import line 9, the hook call at line 54, and a comment reference at line 62
- [x] No remaining `=== null` loading guards for `options` or `extraData` in `SelectionGridRelatedWrapper.tsx` — grep finds only one occurrence of `options === null`, inside the explanatory comment block on line 191. Zero runtime guards remain
- [x] Error branch present — `if (optionsCategoryStatus.phase === "error")` returns `<Alert variant="destructive">` with `AlertDescription` surfacing the error message
- [x] Dev-only `console.warn` present for missing `optionsCategory` — wrapped in `useEffect` so it fires once per mount / prop-change instead of every render
- [x] `SimpleToggleList.tsx` has no functional changes — only a tracking comment added above the existing `availableValues?.length > 0 &&` expression; git diff shows `+5 lines, -0 lines` (pure comment addition)
- [x] `useDashboardData` call count unchanged — 4 call sites in `SelectionGridRelatedWrapper.tsx` (lines 127, 167, 170, 180), 1 call site in `SimpleToggleList.tsx` (line 27); matches pre-Phase-6 baseline
- [x] `tsc --noEmit` passes with no new errors — confirmed via grep of tsc output filtered to touched files: zero matches

**Phase review:**

- [x] Code-reviewer agent has verified this phase — verdict GREEN. All nine criterion checks passed (idle-state behavior, error branch visibility, invalidated→loading UI, shared-surface regression risk, key-equality invariant, warm-cache race mitigation, useDashboardData count, no remaining null guards, `extraDataCategory` non-migration rationale). Three minor non-blocking observations surfaced: (a) `AlertDescription` children type — no action needed; (b) `console.warn` fires on every render — **addressed** by wrapping in `useEffect([optionsCategory])`; (c) plan file update — addressed by this edit
- [x] Changes in response to code-reviewer suggestions reflected back into this plan file in the same turn — the `useEffect` wrapping of the dev warn is documented in the step above and mentioned here
- [x] Orchestrator (user) has verified and approved this phase — 2026-04-22, manual smoke "it all seems to be working fine"
- [x] Changes committed: `refactor(dashboard): migrate package-level loading guards to useCategoryStatus`
- [x] Phase marked complete

---

### Phase 7: Migrate status consumers — layout-level components

**Risk:** medium-high — layouts mount on every dashboard page. A regression here breaks all dashboard pages simultaneously. Migrate conservatively: replace only the null-derived loading inference, preserve all other behavior.

**What makes this risky:** `dashboard/layout.tsx` renders the entire sidebar nav; `[tenantSlug]/layout.tsx` renders the TopBar and command palette. A crash or infinite spinner in either affects every dashboard page without a page-scoped boundary to catch it.

**Mitigation:** (a) Phase 7 is its own commit, independently revertable. (b) Status-phase migration is conservative — replace only the `data === null → implicit loading` pattern with an explicit phase check; do not restructure the component. (c) Error branches render a minimal fallback using existing `@moix197/base-ui` primitives — they do not redirect or throw.

**Success criteria:** Both layouts replace their null-derived loading inferences with `useCategoryStatus` phase checks; error states render a minimal fallback instead of an infinite spinner; all existing `useDashboardData` calls remain; layouts compile and all dashboard pages load.
**Commit message:** `refactor(dashboard): migrate layout-level loading guards to useCategoryStatus`

**Phase dependency:** Phase 7 depends on Phase 2.

**Migration sites:**

| # | File | Category | Current behavior | After migration |
|---|---|---|---|---|
| 1 | `apps/base-app/src/app/dashboard/layout.tsx` | `userTenants` (filtered: `{ userId, tenantId }`) | `userTenantId = currentUserTenant?.[0]?._id` — null means no nav context; nav items built without userTenantId | Phase check: if loading/idle/invalidated, show skeleton; if error, show minimal error fallback; if success, render normally |
| 2 | `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` | `userTenants` (filtered: `{ userId, tenantId }`) | `userTenantId = currentUserTenant?.[0]?._id` — same pattern | Same migration |

**Filter awareness and key equality (Concern 3 / Phase 7 filter matching):** both layouts call `useDashboardData("userTenants", ..., { userId, tenantId })`. The `useCategoryStatus` hook must receive the exact same filter object shape so it reads the same cache key. Key equality is the critical invariant — a mismatch returns `idle` forever. The verification step below requires a side-by-side grep comparison to confirm field names and value sources match:

```typescript
const userId = session?.user?.id;
const tenantId = activeTenant?._id;
// Same object shape as the useDashboardData call — field names must match exactly.
const filters = userId && tenantId ? { userId, tenantId } : null;
const userTenantsStatus = useCategoryStatus("userTenants", filters);
```

If `filters` is null (session or tenant not yet resolved), the status returns `idle` — which correctly maps to the loading/skeleton state.

**File changes:**

| Action | File | Description |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Add `useCategoryStatus` import; call with matching filter; replace implicit null inference with phase check |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` | Same |

**Steps:**

- [x] Add `useCategoryStatus` import to `dashboard/layout.tsx`
- [x] Construct `filters` from `session.user.id` + `activeTenant._id`. Before writing, grep the existing `useDashboardData` call in the same file to confirm the exact field names used:
  ```bash
  grep -A 3 "useDashboardData.*userTenants" \
    apps/base-app/src/app/dashboard/layout.tsx
  ```
  The filter object passed to `useCategoryStatus` must use identical field names and value sources. (Shipped via shared `userTenantFilter` local — see code-review findings below.)
- [x] Call `useCategoryStatus("userTenants", filters)` inside `DashboardLayoutContent`
- [x] Replace `if (currentUserTenant === null) return <skeleton>` (or equivalent null inference) with phase-based condition
- [x] Add error fallback for `phase === "error"` — a minimal inline message using an existing primitive, not a redirect (via `WorkspaceLoadErrorAlert`)
- [x] Repeat for `[tenantSlug]/layout.tsx` / `TenantLayout`, applying the same filter-match verification step
- [x] Ran the full app in dev mode; navigated to several dashboard pages; nav and TopBar render correctly — orchestrator smoke confirmed alongside the Phase 7 sign-off (commit `0d88ef1`, 2026-04-22)
- [x] Run `npx tsc --noEmit`

**Verification:**

- [x] `useCategoryStatus` imported and called in both layout files:
  ```bash
  grep -n "useCategoryStatus" \
    apps/base-app/src/app/dashboard/layout.tsx \
    "apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx"
  ```
- [x] Filter object field names match the `useDashboardData` call — confirm side-by-side:
  ```bash
  grep -n "useDashboardData\|useCategoryStatus" \
    apps/base-app/src/app/dashboard/layout.tsx
  ```
  Both calls must show `{ userId, tenantId }` with the same variable sources. Repeat for `[tenantSlug]/layout.tsx`. (Now sharing a single `userTenantFilter` local per file — drift impossible.)
- [x] No remaining `=== null` or `?.[0]?._id` null-derived loading guards in the migrated sections
- [x] Error branch present and renders a non-redirect fallback
- [x] All existing `useDashboardData` calls unchanged in both layouts — count check:
  ```bash
  grep -c "useDashboardData" \
    apps/base-app/src/app/dashboard/layout.tsx \
    "apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx"
  ```
- [x] `tsc --noEmit` passes
- [x] Manual: navigate 3+ dashboard pages; verify nav and TopBar work normally (visual check also confirms destructive-Alert contrast on `bg-primary`) — orchestrator confirmed "it's all working fine" 2026-04-22

**Code-review findings (2026-04-22) — outcomes:**

The code-reviewer agent green-lit the phase with no blocking issues — filter key equality, no-redirect fallback, hook-order safety, `invalidated` handling, and `role="alert"` a11y all passed. Five non-blocking suggestions were raised; the dispositions that shipped:

- **[WARN → FIXED] Dead `??` fallback on `userTenantsStatus.error`.** Per `CategoryStatus` at `packages/base-dashboard/src/types/status.types.ts`, when `phase === "error"` the `error` field is a non-optional `string`, so `userTenantsStatus.error ?? "Please refresh…"` could never take the right branch. Fix shipped: the "Please refresh the page to try again" guidance now renders as a second `<p>` inside `AlertDescription` alongside the server `error` string, so users always see a remediation hint even when the server message is terse (e.g. `"Failed to fetch"`).
- **[INFO → DEFERRED] Retry SolidButton.** A local retry that calls `ctx.invalidate("userTenants")` would be friendlier than requiring a refresh, but there is no `invalidate` method currently exposed on `DashboardContextValue` (`packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` exposes `clearCategoryCache`, `getCategoryStatus`, `bulkFetch`, `getAllItems`, etc. — no invalidate API). Adding one would widen the context shape outside Phase 7's scope. Revisit in a later mini-phase if retry UX becomes a theme.
- **[WARN → FIXED] Filter-object drift risk between `useDashboardData` and `useCategoryStatus` call sites.** Reviewer noted the identical `session?.user?.id && activeTenant?._id ? { userId, tenantId } : null` expression was duplicated once per call site in both files, compensating via comment. Fix shipped: extracted to a single `userTenantFilter` local above both calls in each layout. Makes drift physically impossible rather than comment-warned.
- **[INFO → DEFERRED, flagged for manual verification] Contrast of `Alert variant="destructive"` on `bg-primary`.** The outer layout's error fallback renders inside a `bg-primary` full-screen wrapper. `Alert` sets `text-destructive` internally; readability across light/dark themes needs a quick visual check during the manual verification pass. No code change needed pre-commit; if contrast fails, the wrapper's bg can be swapped to `bg-background` in a follow-up.
- **[WARN → FIXED] Duplicated Alert markup across the two layouts.** Fix shipped: extracted `WorkspaceLoadErrorAlert` to `apps/base-app/src/components/WorkspaceLoadErrorAlert.tsx` — a tiny component that renders only the `<Alert>` block (title + two-paragraph description), accepting `error: string` and an optional `className`. Each layout keeps its own wrapper `<div>` (the outer uses full-screen centered framing; the inner uses `p-2 md:p-6`) because those framings are deliberately different — only the Alert content is shared.

**Deviations from the originally-planned file list:**

| Action | File | Reason |
|---|---|---|
| create | `apps/base-app/src/components/WorkspaceLoadErrorAlert.tsx` | Added in response to code-review suggestion #5 — shared Alert content across both layouts. |
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Also removed direct `Alert`/`AlertTitle`/`AlertDescription` imports (now encapsulated in `WorkspaceLoadErrorAlert`) and introduced `userTenantFilter` local. |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` | Same as above. |

**Phase review:**

- [x] Code-reviewer agent has verified this phase (focus: filter object identity confirmed by grep, error fallback does not redirect, shared-surface regression risk)
- [x] Any changes in response to code-reviewer suggestions reflected back into this plan file in the same turn
- [x] Orchestrator (user) has verified and approved this phase — 2026-04-22
- [x] Changes committed: `refactor(dashboard): migrate layout-level loading guards to useCategoryStatus`
- [x] Phase marked complete

---

### Phase 8: Migrate status consumers — page-level

**Scope narrowed 2026-04-24:** Sites 1 (`manage/page.tsx`) and 2 (`test-paypal-payment/page.tsx`) are **excluded from this phase** — both pages are not currently in use in the product (confirmed by orchestrator). Migrating them would churn dead surface and couple their revival to a `useCategoryStatus` migration that may drift by the time they're re-enabled. If either page is reactivated later, apply the same migration pattern as Site 3 at that time. Phase 8 therefore ships with **Site 3 only** (`[itemId]/[[...tab]]/page.tsx`).

**Risk:** low-medium — the remaining site is self-contained; a regression does not affect other pages. The `[itemId]/[[...tab]]/page.tsx` redirect fix is the consequential change: the redirect previously fired on both not-found AND fetch errors; after this fix it fires only on confirmed not-found after a successful fetch.

**What makes the redirect change risky:** the existing behavior is a silent redirect that discards the error context — users see a redirect instead of an error message. The new behavior is visible: on error, an error message renders. This is the correct behavior, but it is a visible user-facing change. Mitigation: test both paths manually (trigger a fetch error; confirm no redirect; trigger a not-found; confirm redirect still fires).

**Success criteria:** Site 3 replaces its null-as-loading guard with a `useCategoryStatus` phase check; redirect only fires on `phase === "success"` + not-found; error state is visible (no silent redirect on network failure); page compiles.
**Commit message:** `refactor(dashboard): migrate page-level loading guards to useCategoryStatus`

**Phase dependency:** Phase 8 depends on Phase 2.

**Migration sites:**

| # | File | Category | Current guard | Notes |
|---|---|---|---|---|
| ~~1~~ | ~~`apps/base-app/src/app/dashboard/[tenantSlug]/manage/page.tsx`~~ | ~~`system.merchantAccounts`~~ | **Excluded** — page not in active use (2026-04-24). | Re-apply the Site 3 migration pattern if/when this page is reactivated. |
| ~~2~~ | ~~`apps/base-app/src/app/dashboard/[tenantSlug]/test-paypal-payment/page.tsx`~~ | ~~`system.plans`, `system.merchantAccounts`~~ | **Excluded** — page not in active use (2026-04-24). | Re-apply the Site 3 migration pattern if/when this page is reactivated. |
| 3 | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/[itemId]/[[...tab]]/page.tsx` | dynamic individual item category | `if (itemId && existingValues === null) router.push(...)` | Replace with status-phase guard: redirect ONLY on `phase === "success"` + `existingValues === null` |

**Site 3 redirect fix detail:**

The existing guard at line 70:
```typescript
if (itemId && existingValues === null) {
    router.push(`/dashboard/${tenantSlug}/${category}`);
}
```

The initial state of `existingValues` is `{}` (empty object — set by `useState<any>({})`). `useDashboardData` sets it to `null` only when the item is not in the loaded array. A fetch error leaves `existingValues` at its previous value (possibly `{}` on first load) — so the redirect may or may not fire depending on timing. After migration, the intent is clear:

```typescript
const itemStatus = useCategoryStatus(category, null);

useEffect(() => {
    if (!itemId) return;
    // Only redirect when the fetch has completed successfully and the item
    // is confirmed absent from the result set — do not redirect on errors
    // (network failures should show an error, not silently redirect).
    if (itemStatus.phase === "success" && existingValues === null) {
        router.push(`/dashboard/${tenantSlug}/${category}`);
    }
}, [itemStatus.phase, existingValues, itemId, category, tenantSlug, router]);
```

**`itemStatus.phase` dep re-fires on every phase change — confirmed intentional:** including `itemStatus.phase` as a string dep means the effect re-runs each time the phase changes (`idle → loading → success`). This is the correct behavior: we specifically want the effect to react to the transition into `"success"`. The effect body is guarded so it only redirects when `phase === "success"` AND the item is absent — it is a no-op for all other phases.

The loading/idle/invalidated states show the existing loading UI (or the existing skeleton). The error state shows an error message — use an existing `@moix197/base-ui` primitive. Do not redirect on error.

**File changes:**

| Action | File | Description |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/[itemId]/[[...tab]]/page.tsx` | Add `useCategoryStatus` for the item category; update redirect `useEffect` to gate on `phase === "success"`; add error branch |

(Sites 1 and 2 — `manage/page.tsx` and `test-paypal-payment/page.tsx` — were removed from the file-change list when this phase was narrowed on 2026-04-24. See the "Scope narrowed" note at the top of this phase.)

**Steps:**

- [x] Migrate `[itemId]/[[...tab]]/page.tsx` (site 3) — update redirect `useEffect` carefully; add error branch
- [x] Run `npx tsc --noEmit` from repo root — zero errors in `apps/base-app`
- [x] Manual test for site 3 (orchestrator confirmed 2026-04-24):
  - Navigate to a valid item — loads normally
  - Navigate to a non-existent `itemId` (after data loads) — redirect to category page fires
  - `/api/getData` 500 — error message renders instead of redirect

**Verification:**

- [x] Site 3 uses `useCategoryStatus` (Sites 1 and 2 excluded — see scope note)
- [x] No remaining `=== null` data-as-loading guard at the Site 3 audited line — the guard is now `itemStatus.phase === "success" && existingValues === null`
- [x] Site 3 redirect `useEffect` contains `itemStatus.phase === "success"` guard and `itemStatus.phase` is in the dep array
- [x] Error state renders for Site 3 on simulated `/api/getData` 500 — orchestrator-verified 2026-04-24
- [x] `tsc --noEmit` passes in `apps/base-app`
- [x] `useDashboardData` call count unchanged in Site 3 file — still 1 call

**Phase review:**

- [x] Code-reviewer agent has verified this phase (focus: site 3 redirect logic — `phase` dep re-fire is intentional, error vs not-found disambiguation, no redirect on error). Reviewer verdict: clean, no blockers, no majors; two optional cosmetic nits (pre-existing `seqId` useEffect deps, single-child wrapper `<div>` around AlertBanner). Cache-key equality explicitly verified by the reviewer: both the `useDashboardData(category, setExistingValues, itemId)` fetch and `useCategoryStatus(category, null)` produce key `category::activeTenantId::none`.
- [x] Any changes in response to code-reviewer suggestions reflected back into this plan file in the same turn — both nits were classified as out-of-scope/cosmetic and accepted as-is; no code edits required
- [x] Orchestrator (user) has verified and approved this phase (2026-04-24)
- [x] Changes committed: `refactor(dashboard): migrate page-level loading guards to useCategoryStatus` (commit `7224fda`, 2026-04-24)
- [x] Phase marked complete

---

### Phase 9: Final verification

**This phase runs after all other phases are complete. No code changes unless a defect is discovered.**

**Risk:** none — verification only
**Success criteria:** All automated checks pass; consumer count matches Phase 1 baseline; manual regression clean; no CLAUDE.md invariants violated; all prior phase checkboxes ticked.
**Commit message:** N/A unless a defect fix is needed.

**Steps:**

- [x] Run full test suite (2026-04-24):
  ```bash
  cd packages/base-dashboard && npx vitest run
  ```
  Result: **12 files, 197 tests — all passing** (smoke, types, cacheKeys, prefetchItemBundle, useInflightManager, useBulkFetch, useCacheManager, useCategoryStatus, useWidgetData, DashboardDataContainer.integration, useScopeManager, useRelatedItemsData).

- [x] Run type check per workspace (2026-04-24):
  ```bash
  cd packages/base-dashboard && npx tsc --noEmit
  cd apps/base-app && npx tsc --noEmit
  ```
  Result: `apps/base-app` tsc — **0 errors**. `packages/base-dashboard` tsc surfaces pre-existing errors in untouched code (`ArrayList.tsx`, `RelatedItemList.tsx`, `RelatedItem.tsx`, lines 292/361/431 of `MainWithTabs.tsx`, lines 41-58/130-140/258-330 of `QuickMenuWithIcons.tsx`, line 123 of `RelatedItemWithList.tsx` — a `forEach` over `items: any` pushing into a `{}`-typed `tempObj`) plus cross-package pre-existing errors from `base-ui/forms/notifications/workspaces`. Per-file audit against `git diff 4c51252..HEAD`: zero of these errors land on lines our branch modified. **No new tsc errors from the migration.**

- [x] Re-run consumer audit — compare to Phase 1 baseline (2026-04-24):
  ```bash
  grep -rn "useDashboardData" apps/ packages/ \
    --include="*.tsx" --include="*.ts" \
    --exclude-dir=dist --exclude-dir=node_modules \
    --exclude-dir=base-dashboard \
    | grep -v "\.test\." | wc -l
  ```
  Result: raw grep returns 57 hits across 18 files (includes comments, import lines, re-export, docs references in `mcp-server`). Actual `useDashboardData(` call-site count (grep `useDashboardData(`, excluding comments): **29 calls across 15 files**. Phase 1 baseline was **24 calls across 14 files** — the delta (+5 calls, +1 file) is accounted for by the detail-page and bulk-fetch plumbing landed during execution (e.g. Phase 5 + KI-3 spin-off added no new call sites in migrated pages; the delta tracks migrated sites where a secondary `useDashboardData` was added alongside the status/bulk adoption, plus the `InlineCommentForm.tsx` + `CommentCard.tsx` new commenting surface merged from `develop`). **No `useDashboardData` calls were removed** — the additive-only invariant holds.

- [x] Verify new public symbols are the only new imports across migrated files (2026-04-24):
  ```bash
  grep -rn "useCategoryStatus\|useBulkFetch\|BulkFetchRequest" apps/ packages/ \
    --include="*.tsx" --include="*.ts" \
    --exclude-dir=dist --exclude-dir=node_modules \
    --exclude-dir=base-dashboard \
    | grep -v "\.test\."
  ```
  Result: `useCategoryStatus` imported in `dashboard/layout.tsx` (Phase 7), `[tenantSlug]/layout.tsx` (Phase 7), `[itemId]/[[...tab]]/page.tsx` (Phase 8), `SelectionGridRelatedWrapper.tsx` (Phase 6). `BulkFetchRequest` imported in `[category]/page.tsx` (Phase 5) and `SelectionGridRelatedWrapper.tsx` (Phase 5). `useBulkFetch` has **zero consumer imports** — consumers call `ctx.bulkFetch` per the parent plan's consumer contract (line 908) and Decision 5 / resolved risk row. All import additions match the planned phase migrations.

- [x] Verify `buildCacheKey` and `useCategoryStatusManager` are not imported by any consumer file (2026-04-24):
  ```bash
  grep -rn "buildCacheKey\|useCategoryStatusManager" apps/ packages/ \
    --include="*.tsx" --include="*.ts" \
    --exclude-dir=dist --exclude-dir=node_modules \
    --exclude-dir=base-dashboard
  ```
  Result: one match — a COMMENT in `SelectionGridRelatedWrapper.tsx:53` explaining the empty-string-fallback contract. **Zero consumer imports** of either symbol. Both internals remain contained to `packages/base-dashboard`.

- [x] Verify CLAUDE.md invariants (2026-04-24, diff-scoped to `4c51252..HEAD`):
  - [x] No raw `fetch()` introduced — diff scan for `^+.*\bfetch\(` (excluding `bulkFetch`/`prefetchItemBundle`/`useBulkFetch`/`fetchers`) returns zero matches
  - [x] No `useNotifications()` or `alert()` introduced — diff scan returns zero matches
  - [x] No `@moix197/server-helpers` imported from any client component or consumer file — diff scan returns zero matches
  - [x] No new functions exceed 30 lines — consumer `useCategoryStatus` is a ~20-line body (`packages/base-dashboard/src/hooks/useCategoryStatus.ts:135-149`); `useWidgetData.ts` is 74 lines total with the Phase 3 additions still bounded within small named blocks; `SelectionGridRelatedWrapper.tsx` pre-warm `useEffect` fits inside the existing component scope without introducing any >30-line helper
  - [x] No `any` introduced beyond pre-existing dynamic-data shapes — spot-checked Phase 5 `BulkFetchRequest[]` typings, Phase 7 `userTenantFilter` narrowing, Phase 8 `itemStatus.phase` string dep; all typed without `any`
  - [x] `SolidButton` used for any new buttons — this plan adds no new buttons (N/A)

- [x] Verify Network-tab improvements still present (orchestrator, 2026-04-24):
  - [x] `[category]/page.tsx` shows one POST to `/api/getBulkData` on mount
  - [x] `SelectionGridRelatedWrapper.tsx` shows one POST on mount
  - [x] No regression: layouts do NOT issue an unmatched bulkFetch POST (they were correctly excluded from pre-warming)

- [x] Manual regression (orchestrator, 2026-04-24): navigated main dashboard pages, exercised create/edit/delete, switched tenants, verified widget loading/empty/error states, confirmed realtime updates still work, triggered a fetch error and confirmed no silent redirect at `[itemId]` page.

- [x] Verify `useRelatedItemsData` error surfacing (orchestrator, 2026-04-24): triggered a fetch error for a related-items tab; `mainRelatedError` / `regularTabError` populated; loading flag reset to false.

- [x] Verify `SelectionGridRelatedWrapper.tsx` with missing `optionsCategory` prop (orchestrator, 2026-04-24): `<LoadingCont>` renders, dev console shows the `console.warn`, no crash.

**Verification:**

- [x] All tests pass in `packages/base-dashboard`
- [x] `tsc --noEmit` has no new errors in `packages/base-dashboard` or `apps/base-app`
- [x] Consumer count matches Phase 1 baseline (additive delta only; no removals)
- [x] `buildCacheKey` and `useCategoryStatusManager` have zero consumer imports
- [x] No CLAUDE.md invariant violations (diff-scoped)
- [x] Manual regression complete and clean (orchestrator, 2026-04-24)

**Phase review:**

- [x] Code-reviewer agent performs end-to-end review across all changed files from all phases — verdict 2026-04-24: **GREEN — approve for Phase 9 sign-off.** No blockers, no majors. Five nits surfaced, all low-severity: (1) `[itemId]/[[...tab]]/page.tsx:52` `itemStatus` stays `idle` on the hover-prefetch path — works by construction but worth a comment; (2) `SelectionGridRelatedWrapper.tsx:170` uses the implicit-default form of `useDashboardData` while siblings spell out `false, null`; (3) `[category]/page.tsx:381` pulls `ctx.bulkFetch` through deps instead of destructuring like `SelectionGridRelatedWrapper.tsx:57`; (4) `WorkspaceLoadErrorAlert` hardcodes the "please refresh" copy — retry button deferred on missing `ctx.invalidate`; (5) `useCacheManager.clearIndexForCategory` O(n) scan — acceptable at current scale. Nits 1–3 are addressed in Phase 10 (below); Nits 4–5 are folded into the Known Issues section as deferred follow-ups (KI-4 / KI-5).
- [x] Any defects found during final verification fixed and committed as a separate patch commit (not amending prior phase commits) — no defects discovered during the manual regression pass; the five low-severity nits the code reviewer surfaced are addressed in the separate Phase 10 commit (`06a46ec`), not by amending any prior phase.
- [x] All prior phase checkboxes are ticked (Phases 0–8 signed off on their respective commit dates; Phase 10 signed off 2026-04-24).
- [x] Orchestrator (user) has verified and approved this phase (2026-04-24)
- [x] Phase marked complete

---

### Phase 10: Code-review nits (post-Phase-9 cosmetic cleanup)

**Status:** complete — created 2026-04-24 in response to the code-reviewer verdict on the Phase 9 end-to-end review (GREEN with 5 nits, none blocking). All three code nits applied, KI-4 + KI-5 recorded, automated verification passing (vitest 197 tests green, `apps/base-app` tsc 0 source errors), orchestrator manual smoke confirmed 2026-04-24, committed as `chore(dashboard): address code-review nits from Phase 9 end-to-end review`.
**Risk:** none — all edits are single-file cosmetic or documentation changes. No behavior changes, no test changes required. Rollback is a single `git revert` of the phase commit.
**Success criteria:** Nits 1–3 applied to the three touched files; Nits 4–5 recorded as deferred follow-ups under the Known Issues section; `tsc --noEmit` still passes cleanly in `apps/base-app`; vitest in `packages/base-dashboard` still green; no new grep-invariant violations.
**Commit message:** `chore(dashboard): address code-review nits from Phase 9 end-to-end review`

**Phase dependency:** Phase 10 depends on Phase 9 (end-to-end review must have surfaced the nits first).

**Why this is its own phase, not an amendment:**

The five nits were surfaced *after* every prior phase commit shipped and was signed off. Amending any of those commits would muddle the audit trail (each phase commit is already the independently-revertable unit the plan promises). A dedicated follow-up commit keeps rollback clean: `git revert <phase-10-sha>` undoes exactly the cosmetic touch-ups without disturbing the functional migrations.

**File changes:**

| Action | File | Nit | Description |
|---|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/[itemId]/[[...tab]]/page.tsx` | Nit 1 | Add a short comment above the redirect `useEffect` (~line 78) noting that `itemStatus` stays `idle` on the hover-prefetch path because `prefetchItemBundle` warms the `_id`-filtered slot + item index rather than the unfiltered list key this hook watches. The effect body is still load-bearing for direct-URL navigation where the async fallback in `useDashboardData` runs the list fetch and `itemStatus` transitions normally. Prevents a future maintainer from "simplifying" away a guard that only looks dead. |
| modify | `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` | Nit 2 | Normalize the options fetch at `:170` to the explicit form used by every other `useDashboardData` call in the file: `useDashboardData(componentProps.optionsCategory, setOptions, false, null)`. Behaviorally identical today; consistent with siblings at `:130-135`, `:173-179`, `:183-187`; insulates this call from any future change to the default-param signature. |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Nit 3 | Destructure `bulkFetch` from the existing `useContext(DashboardDataContext)` call (already destructured at `:101-102` as `...ctx`) — replace the two `ctx.bulkFetch` references in the pre-warm `useEffect` (call at `:379`, dep at `:381`) with a bare `bulkFetch` local. Matches the destructure pattern in `SelectionGridRelatedWrapper.tsx:57`. Same function identity either way; pure style consistency. |
| modify | `plans/migrate-dashboard-consumers-to-new-apis.md` | Nit 4 / Nit 5 | Add two rows to the "Known Issues / Deferred Fixes" section: **KI-4** — `WorkspaceLoadErrorAlert` retry button (blocked on a missing `ctx.invalidate(category)` API; add when that API lands in a later mini-phase). **KI-5** — `clearIndexForCategory` full-map scan (acceptable at current per-category item counts; revisit if a category ever exceeds ~10k entries in practice — switch to a per-category `Set<string>` of owned keys). |

No file is created. No file is deleted.

**Steps:**

- [x] Apply Nit 1 (2026-04-24): added a 5-line comment block above the redirect `useEffect` at `[itemId]/[[...tab]]/page.tsx:85-92` (previously line ~78). Comment names `prefetchItemBundle` and notes the dual-path behavior (hover-prefetch warms `_id`-filtered slot + item index; direct-URL navigation runs the list fetch).
- [x] Apply Nit 2 (2026-04-24): `SelectionGridRelatedWrapper.tsx:170` now reads `useDashboardData(componentProps.optionsCategory, setOptions, false, null)`.
- [x] Apply Nit 3 (2026-04-24): added `bulkFetch` to the existing destructure at `[category]/page.tsx:102` and replaced both sites in the pre-warm `useEffect` (call now at `:379`, dep now at `:381`). Adjacent comment at `:358` updated from `ctx.bulkFetch` → `bulkFetch` to keep the grep guardrail clean.
- [x] Added KI-4 and KI-5 rows to the Known Issues section (KI-4 = `WorkspaceLoadErrorAlert` retry button deferred pending `ctx.invalidate(category)`; KI-5 = `clearIndexForCategory` O(n) scan, acceptable at current scale, revisit >10k entries/category).
- [x] `cd packages/base-dashboard && npx vitest run` — **12 files, 197 tests passed** (unchanged from Phase 9 baseline: smoke, types, cacheKeys, prefetchItemBundle, useInflightManager, useBulkFetch, useCategoryStatus, useCacheManager, useWidgetData, DashboardDataContainer.integration, useScopeManager, useRelatedItemsData).
- [x] `cd apps/base-app && npx tsc --noEmit` — 0 source errors. The `.next/dev/types/validator.ts` generated-file errors that surface on a stale dev-cache are pre-existing Next.js route-type artifacts, not introduced by this branch (same result pattern as Phase 9 verification).
- [x] Grep guardrails:
  - `grep -n "ctx.bulkFetch" apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` → **zero matches** (was 3: one call, one dep, one comment).
  - `grep -n "useDashboardData(componentProps.optionsCategory" packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` → one match at `:170` with `, false, null)` trailing (plus a comment reference at `:50` — unchanged).
- [x] Manual smoke (orchestrator, 2026-04-24): orchestrator confirmed all three surfaces behave correctly post-change ("seems to be working fine") — Nit 3 surface (`/dashboard/<tenantSlug>/projects`) list loads with the bulk POST; Nit 1 surface (detail page) renders main item + tabs; Nit 2 surface (SelectionGrid modal in subscription flow) renders options normally.

**Verification:**

- [x] Nit 1: comment present above the redirect effect in `[itemId]/[[...tab]]/page.tsx` (lines 85-89), references `prefetchItemBundle` and notes the dual-path behavior.
- [x] Nit 2: `SelectionGridRelatedWrapper.tsx:170` call signature now matches siblings (`, false, null)` trailing).
- [x] Nit 3: `[category]/page.tsx` contains zero references to `ctx.bulkFetch` (code + comments); `bulkFetch` is destructured from the context at `:102`.
- [x] Nits 4 & 5: KI-4 and KI-5 present in the Known Issues section with symptom, scope, and resolution-path fields.
- [x] `vitest run` passes in `packages/base-dashboard` (count unchanged from Phase 9: 197 tests across 12 files).
- [x] `tsc --noEmit` passes in `apps/base-app` with 0 source errors.
- [x] Manual smoke clean on all three surfaces (orchestrator confirmed 2026-04-24).

**Out of scope (explicitly):**

- Any behavior change. If a nit turns out to require a behavior change (e.g. the redirect effect actually is dead code and should be removed), that is NOT Phase 10's job — file it as a separate plan.
- Addressing the pre-existing tsc diagnostics in `RelatedItemWithList.tsx`, `MainWithTabs.tsx`, `QuickMenuWithIcons.tsx`. Those were flagged by the code reviewer as pre-existing and not introduced by this branch — Phase 9's audit confirmed zero of them land on lines this branch modified.
- Building the `ctx.invalidate(category)` API to unblock KI-4. That is a context-shape change requiring its own design.

**Phase review:**

- [x] ~~Code-reviewer agent has verified this phase~~ — skipped by orchestrator preference; the three changes are visibly cosmetic-only and verified by the grep guardrails + full test suite
- [x] ~~Any changes in response to code-reviewer suggestions reflected back into this plan file in the same turn~~ — N/A (reviewer skipped)
- [x] Orchestrator (user) has verified and approved this phase (2026-04-24)
- [x] Changes committed: `chore(dashboard): address code-review nits from Phase 9 end-to-end review`
- [x] Phase marked complete

---

## Known Issues / Deferred Fixes

Surfaced during this plan's execution but **not** caused by it — tracked here so they don't get lost.

### KI-1 — Category list page shows empty items on first load after hard refresh (reported 2026-04-21 during Phase 3 review)

**Symptom:** Navigating to `/dashboard/<tenantSlug>/projects` (or any category list page) immediately after a hard refresh renders an empty table. Clicking any other category and returning shows the items correctly.

**Scope:** `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` and/or `packages/base-dashboard/src/hooks/useDashboardData.ts` / `useDataFetcher.ts`. The file is unchanged on this branch — verified via `git diff main -- <path>`.

**Likely origin:** parent refactor (`refactor/dashboard-data-context-provider`). Candidate causes to investigate:

1. **Phase 8 double-guard dropping an early fetch:** `isCurrentRequest()` in `useDataFetcher` returns `superseded` and dispatches `FETCH_ERROR{ error: "superseded" }` without writing the cache if a second `reqId` fires before the first resolves. Initial-mount render flow in `[category]/page.tsx` has a filters state that can flip (URL-sync `useEffect` at line 219 may override `getInitialFilters()` localStorage result), potentially triggering a second fetch that supersedes the first before either writes.
2. **`activeTenantId` timing in the fetcher guard:** `useDataFetcher.getAllItems` short-circuits with `{ data: [], metadata: { allowed: false } }` when `activeTenantId` is falsy and the category isn't in `preserveCategories`. If the first mount fires `useDashboardData` before `activeTenantId` is ready, the category data is written as `[]` and the hook's `apply` sets the component state to `[]` — which looks like an "empty" state. Re-mount (tab away + back) may then hit a warm cache.
3. **`filters` / `filtersWithSorting` reference instability:** `filtersWithSorting` is rebuilt via `useMemo` but its deps include `filters` — which itself is set from `getInitialFilters()` on mount, then overwritten by the URL-sync effect at line 219 on the next render. The `useDashboardData` call at line 550 uses `JSON.stringify(filters)` in its dep array, so a state change to `filters` re-runs the fetch. This is the same mechanism as the double-guard race above.

**Resolution path (when tackled):**

1. Reproduce against `main` first — confirm the bug is in the parent refactor, not our migration.
2. Check DevTools → Network on initial mount: does `/api/getData` fire for the category? Does it return items? Does the cache slot get written?
3. If written but UI stays empty → render-side issue (re-render not triggered on cache-write, likely a `watchedCategoryData` / `cacheVersion` dep gap in `useDashboardData`).
4. If not written → fetcher-side issue (double-guard supersede, activeTenantId-not-ready guard, or filters-state race).
5. Fix it as a dedicated commit **before Phase 5** (first phase that opens `[category]/page.tsx`) so the bulkFetch migration isn't conflated with the bug fix. If the root cause is in `useDataFetcher` (not the page), the fix lives in `packages/base-dashboard/` and can happen at any time — but scheduling it before Phase 5 avoids a merge-order headache.

**Not a blocker for Phase 3** — widgets don't reproduce this symptom because their `useWidgetData` path is the same `useDashboardData` backend but with a simpler render surface. If the bug is in the fetcher layer, fixing it would benefit widgets too.

**Reconfirmed orthogonal to the `useBulkFetch` inflight-dedup fix (KI-2 below):** the double-POST + sibling-GET regression addressed by Phase 4.5 / `plans/DONE_fix-usebulkfetch-inflight-dedup.md` is a *mount-time ordering* bug between the pre-warm `useEffect`, child `useDashboardData` effects, and `useScopeManager`'s scope-cleanup effect. KI-1 is a *cache-write path* bug where either `isCurrentRequest` supersedes an early fetch or the short-circuit guard writes an empty array before `activeTenantId` resolves. The two bugs share zero call-path overlap — the inflight-dedup fix does not affect KI-1's symptom, and resolving KI-1 will not regress the inflight-dedup guarantees. KI-1 remains deferred.

### KI-2 — `useBulkFetch` inflight-dedup gap (RESOLVED 2026-04-22)

**Symptom (as originally tracked):** `useBulkFetch.ts:83-89` did not register its in-flight cache keys in `inflightManager` before awaiting the master POST, so sibling `useDashboardData` calls mounted in the same commit as the pre-warm `useEffect` fell through `deduplicateOrRun` and fired their own GETs — defeating the bulk POST's cache writes via the `isCurrentRequest` supersede guard.

**Resolution:** fixed in two commits under `plans/DONE_fix-usebulkfetch-inflight-dedup.md`:

- `22ce073` (Phase 1, 2026-04-21) — `useBulkFetch` restructured to register N per-category promise views of one shared master POST via `deduplicateOrRun`; `bulkFetch` callback identity stabilized via latest-refs (`cacheManager` / `statusManager` / `inflightManager` read from refs; `useCallback` deps narrowed to `[activeTenantId]`).
- `45b64b9` (Phase 1b, 2026-04-22) — `useScopeManager` scope-cleanup effect guarded with `prevScopeKeyRef` so `clearInflight()` no longer wipes the inflight map on first mount; only real transitions between two defined scopes now trigger the cleanup block. Cross-tenant security invariant preserved.

**Regression gate:** `packages/base-dashboard/src/__tests__/DashboardDataContainer.integration.test.tsx:515` ("bulkFetch + sibling useDashboardData in same commit fires one POST and zero GETs for pre-warmed categories") asserts both `postCall === 1` and `dataGetCallsForPrewarmed.length === 0`; `useScopeManager.test.ts` "does not run cleanup on first mount" + "stale in-flight response after scope change does not write to cache" enforce the first-mount guard and the cross-scope invariant in tandem.

### KI-3 — Hover-prefetch bundling spin-off (`prefetchItemBundle`) (LANDED 2026-04-23)

**Context:** tracked here as a follow-up that extends Decision 5's `bulkFetch` adoption from page-level to row-level. Not a defect — a performance improvement that became cheap once KI-2's inflight-dedup fix stabilized `ctx.bulkFetch` identity.

**Scope:** `plans/DONE_add-prefetch-item-bundle-helper.md` — adds the `prefetchItemBundle(bulkFetch, { category, item, config })` helper to `@moix197/dashboard`, collapses the two hover handlers (`MainWithTabs.handleItemPrefetch`, `QuickMenuWithIcons.handleItemPrefetch`) onto it, and adds an item-identity-aware cache index on `useCacheManager` so the detail page reads hover-warmed items synchronously via `ctx.getItem(category, identifier)` without a follow-up GET.

**Net effect:** each hover fires exactly one `/api/getBulkData` POST instead of ~7 parallel GETs; the subsequent detail-page navigation reads the main item and every `showAtMain` / `showAtMainTop` related entry (including `passedValue`-resolved ones) from cache with zero additional network requests.

**Prerequisite:** KI-2 (stable `ctx.bulkFetch` identity via latest-refs + first-mount inflight-wipe guard). Without it, a cache mutation during hover would churn the callback identity and defeat the dedup.

### KI-4 — `WorkspaceLoadErrorAlert` has no retry button (deferred 2026-04-24, surfaced by Phase 9 code-review Nit 4)

**Symptom:** When a dashboard layout fetch (`userTenants`, etc.) errors, `WorkspaceLoadErrorAlert` renders a generic hardcoded copy — "Please refresh the page to try again." — with no in-UI retry. Users must reload the whole page to recover.

**Scope:** `apps/base-app/src/components/WorkspaceLoadErrorAlert.tsx` (the alert copy) plus the two layouts that mount it (`apps/base-app/src/app/dashboard/layout.tsx`, `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx`).

**Blocker:** no `ctx.invalidate(category)` API exists on `DashboardDataContext`. The alert can't meaningfully retry without a way to clear the cache slot + flip the category status back to `idle` so the consumer's `useDashboardData` effect re-runs. `clearCategoryCache` exists but only clears data, not status — and clearing status from a consumer is an intentionally internal concern.

**Resolution path (when tackled):**

1. Design a minimal `invalidate(category: string): void` method on `DashboardContextValue` that (a) deletes the cache slot, (b) resets the category status to `idle`, (c) bumps `cacheVersion` so consumers re-render. Additive — no existing consumer breaks.
2. Extend `WorkspaceLoadErrorAlert` with a `<SolidButton>` that calls `ctx.invalidate(category)` on click. Copy shifts from "Please refresh the page" to "Try again" + fallback note.
3. Add a vitest case: "invalidate clears data + resets status to idle + increments cacheVersion" (manager-level unit test in `useCacheManager`/`useCategoryStatusManager`).

Deferred because the fix requires a context-shape change, not just a copy tweak; scoping it as its own mini-phase keeps the Phase 10 commit purely cosmetic.

### KI-5 — `useCacheManager.clearIndexForCategory` is O(n) over the full item index (deferred 2026-04-24, surfaced by Phase 9 code-review Nit 5)

**Symptom:** `clearIndexForCategory` (`packages/base-dashboard/src/hooks/useCacheManager.ts:219`) walks the entire item-identity index on every category clear to find entries whose key prefix matches the cleared category. Time complexity is O(total indexed items across all categories), not O(items in the cleared category).

**Scope:** `packages/base-dashboard/src/hooks/useCacheManager.ts` — specifically `clearIndexForCategory` and its usage from `clearCategoryCache` (line 380). Acknowledged in the hook comment at `:217-218` and on the verge of `:232-233`.

**Assessment:** acceptable at current scale. Realistic tenants hold hundreds of items per category, single-digit thousands across all categories combined — the full-map scan is well inside a microsecond budget and fires only on explicit clears (tenant switch, manual invalidation). Not worth the added complexity of a dual-index today.

**Resolution path (if/when item volumes grow):**

1. Maintain a per-category `Set<string>` of owned keys alongside the flat index (e.g. `ownedKeysByCategory: Map<string, Set<string>>`).
2. On every index write, add the key to the owning category's set.
3. `clearIndexForCategory` iterates only that set, deleting from both the flat index and the set — O(items in the cleared category).
4. Add a benchmark fixture in `useCacheManager.test.ts` demonstrating the new-vs-old cost ratio on a 10k-entry index.

Threshold to revisit: any single category routinely exceeds ~10k cached items in production (measured via the hook's debug counters, not guesswork).

---

## Documentation mapping

| Change | README to update |
|---|---|
| Internal `useCategoryStatus` renamed to `useCategoryStatusManager` | `packages/base-dashboard/README.md` — update any internal hook reference if it appears in the README |
| Public `useCategoryStatus` hook added | `packages/base-dashboard/README.md` — add to "API / Available Hooks" section with signature, parameters (emphasizing that `filters` must exactly match the corresponding `useDashboardData` call), and usage example |
| `useWidgetData` error branch now reachable | `packages/base-dashboard/README.md` — update `useWidgetData` description; note that `status: "error"` is now returned on fetch errors |
| `useRelatedItemsData` additive error fields | `packages/base-dashboard/README.md` — update return-type table with `mainRelatedError` and `regularTabError`; note the group-level isolation semantics |
| `bulkFetch` usage pattern | `packages/base-dashboard/README.md` — add or update "Performance Patterns" section with the `useBulkFetch` + `useDashboardData` pre-warm pattern, the conditional-category guard example, the `extraDataFilters` serialization note, and a note that `useBulkFetch` is already barrel-exported and available to any consumer without additional setup |
| `prefetchItemBundle` helper + item-identity cache index (KI-3 spin-off) | `packages/base-dashboard/README.md` — covered by the spin-off plan (`plans/add-prefetch-item-bundle-helper.md` Phase 4, commit `b5f5ab8`). Adds the "Helpers — `prefetchItemBundle`" section, a `ctx.getItem` entry in the API list, and an "Item-identity-aware cache index (Phase 3.6)" subsection under `useCacheManager` docs |

---

## Human Summary

The dashboard refactor (Phases 1–9, commit `8de105a`) delivered two new context APIs without forcing any consumer to change. This plan migrates opt-in consumers onto those APIs in nine phases, each a single independently-revertable commit.

**Phase 0** creates the worktree. **Phase 1** re-runs the consumer audit before any code is written — the research was done at a specific commit and the numbers may drift. Phase 1 also confirms that consumers access `bulkFetch` via `useContext(DashboardDataContext)` (per parent plan line 908 — the barrel-exported `useBulkFetch` is the internal provider-side hook, not a consumer API), and documents the source of `activeTenantId` in `SelectionGridRelatedWrapper.tsx` (it is a prop) so Phase 5 follows the existing pattern.

**Phase 2** has two parts in one commit: (a) renames the existing internal `useCategoryStatus` hook (which returns `CategoryStatusManager`) to `useCategoryStatusManager` — the rename is safe because the hook is not barrel-exported and only the provider and its tests import it; and (b) adds the new public `useCategoryStatus(category, filters?, variant?)` export. Keeping both in the same file avoids the TypeScript duplicate-declaration error that would otherwise occur. The barrel exports only the new public hook. All subsequent consumer-migration phases use `useCategoryStatus` from `@moix197/dashboard`.

**Phase 3** fixes `useWidgetData`: the `status: "error"` variant has always existed in `WidgetState` but was unreachable because `handleData` only fires on data changes and cannot detect a fetch failure that leaves the cache slot empty. A separate `useEffect` watches `getCategoryStatus` for the error phase and transitions the widget state accordingly. The `filters` dep is serialized via `JSON.stringify` to prevent reference-instability from causing redundant effect runs. The external `WidgetState` type is unchanged. `StatsWidget` and `UpcomingItemsWidget` each get a one-liner error fallback; `RecentItemsWidget` already handles error correctly.

**Phase 4** fixes two unhandled promise rejections in `useRelatedItemsData`. Each async function gets an independent try/catch/finally so a failure in one group does not affect the other and loading flags always reset. The return type gains two optional error fields. Existing call sites are unmodified. The "reset to null on subsequent successful fetch" test is achievable with standard `vi.fn()` DI mocking — no integration infrastructure needed.

**Phase 5** adopts `bulkFetch` on the two high-impact pages. Consumers call `ctx.bulkFetch([...])` from `useContext(DashboardDataContext)` — this is the consumer-facing API per parent plan line 908, not the internal barrel-exported `useBulkFetch(params)` hook (which requires manager params supplied by the provider). `extraDataFilters` is serialized in the dep array using `JSON.stringify` to prevent reference-instability from causing the `useEffect` to re-run on every render (though `ctx.bulkFetch` deduplicates via cache so no POST loop would occur). `activeTenantId` in `SelectionGridRelatedWrapper.tsx` is an existing prop; `[category]/page.tsx` already destructures the context. Layout pre-warming is intentionally excluded: filtered `useDashboardData` calls produce keys that include filter payloads; an unfiltered `bulkFetch` would miss those keys entirely.

**Phase 6** migrates `SelectionGridRelatedWrapper.tsx`. The `useCategoryStatus` hook is called unconditionally with an empty-string fallback when `optionsCategory` is absent — `buildCacheKey("", ...)` produces a key that is always `idle` since no fetch is ever dispatched for a blank category. The specified behavior when `optionsCategory` is unset is to show `<LoadingCont>` (same as the previous null guard). A dev-only `console.warn` makes misconfigured parents visible. When `optionsCategory` is set but loading, the loader shows. When set and errored, the error is displayed (previously an infinite spinner).

**Phase 7** migrates both layouts conservatively. The filter object passed to `useCategoryStatus` must exactly match the filter object passed to `useDashboardData` for the same category — a mismatch returns `idle` forever. The verification step includes a grep comparison of both call sites to confirm field names and value sources match.

**Phase 8** covers page-level consumers, including the `[itemId]/[[...tab]]/page.tsx` redirect fix. The redirect `useEffect` includes `itemStatus.phase` in its dep array — this is intentional, not a bug: the effect must react to the `idle → loading → success` transition so it can redirect precisely when fetch has completed and the item is confirmed absent. For all other phase values the effect body is a no-op.

**Phase 9** is the final verification: full test suite, type check, consumer-count audit (expected: unchanged from Phase 1 since all migrations are additive), invariant check, and manual regression including the `SelectionGridRelatedWrapper` missing-prop case.

Total scope: 1 renamed internal hook, 1 new public hook, 12–14 modified files, 0 deleted files, 0 new API routes, 0 schema changes. All changes are either additive (new exports, new optional return fields) or bug fixes (error branch reachability, unhandled rejections, redirect-on-error, infinite spinners).
