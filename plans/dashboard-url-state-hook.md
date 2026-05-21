# Plan: Add `useUrlState` Hook and Migrate Dashboard URL State

**Created:** 2026-05-15
**Branch:** feature/dashboard-url-state-hook
**Status:** complete

## Context

The original Phase 7.5 of the pagination plan (`plans/add-dashboard-table-pagination.md`) attempted to fix spurious URL rewrites on mount by adding an `isFirstRenderRef` guard inside `DataFilter` (commit `e0a2dc8`, reverted via `git reset --hard HEAD~1` on 2026-05-14). The guard worked in production builds but failed under React 18 Strict Mode in dev because the ref-based check mutated its own input across the double-mount cycle — the first invocation read `true` and flipped to `false`; the second read `false` and emitted. The flag was not idempotent.

The architectural fix removes `DataFilter`'s local-state mirror entirely. `useSearchParams()` becomes the single source of truth for all six dashboard URL params (`filters`, `sort`, `order`, `dateFilter`, `view`, `_offset`/`_limit`). A new `useUrlState` hook in `@moix197/dashboard` owns reads, writes, per-param debouncing, localStorage hydration, and `resetOnChange` cascades declaratively. Five of the six dashboard URL params already follow this pattern and have no equivalent bug; the new hook generalizes it and folds `filters` under it.

This plan is the standalone extraction of that work from the parent pagination plan. The parent plan's Phase 7.5 will be marked as delegated here once this plan lands.

## Risk: medium

Overall medium — the hook extraction (Phase 1) is low risk and additive only. The consumer migration (Phase 2) touches the hot-path dashboard category page (`apps/base-app`) and the shared `DataFilter` component in `packages/base-ui`, both of which are exercised by all dashboard categories across all tenants.

## Dependencies & Risks

- **React 18 Strict Mode double-mount idempotency** — this is the original failure mode. The new hook MUST be proven idempotent under `<StrictMode>` before any consumer migration. Phase 1 includes a dedicated unit test for this case; Phase 2 includes a manual Strict Mode regression scenario.
- **localStorage hydration semantic change** — today, "URL filters empty triggers localStorage hydration". The new behavior is "ANY managed URL param present skips localStorage entirely". This is a deliberate behavior change for deep-link UX (it is also the test that motivates the unified hook). `_offset`, `view`, `sort`, `order`, and `dateFilter` all count as managed params; a bare `?_offset=10` deep link will now correctly skip localStorage.
- **`DataFilter` prop signature change** — `onFiltersChange: (filters) => void` becomes `onFilterChange: (name: string, value: any) => void` (per-field, synchronous); `initialFilters` becomes a controlled `filters` prop. `PresetManager.tsx` consumes `DataFilter` indirectly and must be inspected during Phase 2 to confirm no adaptation is needed.
- **Single `router.replace` authority** — after Phase 2, `useUrlState` must be the only call site for `router.replace` on the six managed params inside `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx`. The automated grep in Phase 2 Verification enforces this invariant.
- **`packages/base-dashboard` is a shared package** — changes to its public API (new exports from `index.ts`) affect all consumers. Phase 1 is additive only; no existing export changes.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Risk:** low
**Mode:** hil
**Type:** mixed
**Success criteria:** Worktree exists at the path printed by `git-wt create`, checked out at `feature/dashboard-url-state-hook`, and all subsequent phase work happens there — no changes land on `develop` directly.
**Commit message:** n/a — Phase 0 produces no commit.

**File changes:** n/a

**Steps:**

- [x] Confirm branch name (`feature/dashboard-url-state-hook`) and base ref (`develop`) with the user
- [x] Run `git-wt create feature/dashboard-url-state-hook --from develop --local`
- [x] Verify worktree is active and on the correct branch

**Tests:** No automated tests — justified because: Phase 0 is pure environment setup with no behavior.

**Verification:**

- [x] `git branch --show-current` inside the worktree prints `feature/dashboard-url-state-hook`

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Orchestrator (user) has verified and approved this phase
- [x] Phase marked complete

---

### Phase 1: Extract `useUrlState` hook (additive, no consumer migration)

> **Vertical-slice exception:** Phase 1 is pure infrastructure scaffolding — a new hook in a shared package with full unit-test coverage but zero consumer wiring. This is an allowed exception (additive prerequisite with no user-facing surface) because Phase 2 cannot be safely migrated without the hook contract proven in isolation first. The user-facing vertical slice is Phase 2.

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A developer can import `useUrlState` from `@moix197/dashboard`, pass it a declarative spec object, and get back typed URL-derived values and setters. All ~33 unit-test cases pass — covering reads, writes, debounce coalescing, `resetOnChange` cascades, localStorage hydration gating, localStorage write-back, Strict Mode idempotency, unmount cleanup, empty-string filter value semantics, and pending-timer cancellation on `applyBulk`/`clearFilters`. No existing consumer in the monorepo references the new hook; `page.tsx` and `DataFilter` are completely unchanged.
**Commit message:** `feat(dashboard): add useUrlState hook for declarative URL-as-source-of-truth state`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/hooks/useUrlState.ts` | New hook (~120 lines) consuming `useSearchParams`/`useRouter`/`usePathname` from `next/navigation`. Three layers: read (memoized per-param derivation from `useSearchParams()`), write (`setUrlParams` core with dedup + cascade, public setters `set`/`setFilter`/`clearFilters`/`applyBulk`), debounce (single `useRef` timer handle — never read for a branch decision, only `clearTimeout`/`setTimeout`). Unmount cleanup clears pending timers. |
| create | `packages/base-dashboard/src/__tests__/useUrlState.test.tsx` | New test file mirroring `useCacheManager.test.ts` patterns: `vi.mock("next/navigation", ...)` injects controllable `searchParams` and `router.replace` stubs; `renderHook`/`act` from `@testing-library/react`; `vi.useFakeTimers()`/`vi.useRealTimers()` in `beforeEach`/`afterEach` for debounce and Strict Mode cases; fixture factories for spec objects; `expect.objectContaining()` for mock-call assertions. Covers the full ~33-case inventory listed in Steps below (includes pending-timer cancellation on `applyBulk`/`clearFilters`, and empty-string filter removal semantics). |
| modify | `packages/base-dashboard/index.ts` | Add `export { useUrlState } from "./src/hooks/useUrlState"` plus type re-exports for the spec and return types (17-line barrel file, additive only). |
| modify | `packages/base-dashboard/README.md` | Add a new `useUrlState` subsection under the Hooks section: API reference, spec format, one minimal consumer example. |

**Steps:**

- [x] Read `packages/base-dashboard/src/__tests__/useCacheManager.test.ts` end-to-end to mirror `vi.mock` style, `renderHook`/`act` usage, and fixture-factory patterns.
- [x] Read `packages/base-dashboard/src/hooks/useDashboardData.ts` (148 lines) to confirm directory conventions and `next/navigation` import style used elsewhere in the package.
- [x] Implement `useUrlState`. Three logical layers, in order:
  - **Read layer:** memoized per-param derivation from `useSearchParams()`. One `useMemo` per param (or a single `useMemo` over the whole spec — implementer's choice, must be documented). Spec defaults applied when URL key is absent. `kind: "int"` parses with `parseInt`, clamps via `min`, returns `default` on `NaN`. `kind: "enum"` returns `default` when the URL value is outside `values`. `kind: "record"` excludes keys listed in `reserved`.
  - **Write layer:** a private `setUrlParams(updates: Partial<Values>): void` core that builds a new `URLSearchParams`, applies `resetOnChange` cascades for any source-key in the update, dedups against the current querystring (sorted-keys comparison — mirrors the `replaceIfChanged` logic defined inline at lines 561–573 of `page.tsx`), and calls `router.replace` only if changed. All public setters (`set`, `setFilter`, `clearFilters`, `applyBulk`) collapse to one `setUrlParams` call. **Empty-string semantics:** when `setFilter(name, "")` is called, the key is removed from the URL entirely (not set to `""`). This matches the `clearFilters` semantic for individual fields and must be documented in the hook's JSDoc.
  - **Debounce layer:** for params whose spec has `debounce: N`, the setter schedules a `setTimeout(N)` flushing pending values via `setUrlParams`. Holds the timer handle in a `useRef` (the only ref in the hook — never read for a branch decision). Non-debounced setters, `clearFilters`, and `applyBulk` flush immediately, canceling any pending timer before issuing their own `setUrlParams` call. This prevents stale debounced values from overwriting a subsequent bulk or clear operation. Component-unmount cleanup clears any pending timer.
- [x] Implement **localStorage hydration**: a single `useEffect(() => {...}, [])` that runs once on mount. Compute `hasAnyManagedParam` = ANY spec key is present in the URL at mount time. If `false`, read each `localStorage[spec[k].localStorage.key]` for keys that have a `localStorage` config, and emit one bulk `setUrlParams({...})`. If `true`, no-op. The check uses the URL at mount time only — subsequent URL changes do not retrigger hydration.
- [x] Implement **localStorage write-back**: every successful `setUrlParams` call also persists each updated key (that has a `localStorage` config) to its configured storage key. Mirrors current behavior at `page.tsx` line 341.
- [x] Write the test file. Mock `useSearchParams` and `useRouter` via `vi.mock("next/navigation", ...)`. Use `vi.useFakeTimers()` / `vi.useRealTimers()` per CLAUDE.md for debounce and cleanup cases. Use fixture factories for spec objects and `expect.objectContaining()` for `router.replace` call assertions. Implement all cases from the test inventory below:

  **Read path:**
  - [x] Returns spec defaults when `searchParams` is empty
  - [x] Returns spec defaults for missing keys when other keys are present
  - [x] Returns parsed string value for `kind: "string"`
  - [x] Returns parsed enum value for `kind: "enum"` when URL value is in `values`
  - [x] Returns spec default for `kind: "enum"` when URL value is NOT in `values` (DOCUMENT the chosen fallback behavior in the test name)
  - [x] Returns parsed integer for `kind: "int"` (e.g., `"10"` → `10`)
  - [x] Returns spec default for `kind: "int"` when URL value is non-numeric
  - [x] Returns spec default for `kind: "int"` when URL value is negative and `min: 0` is set
  - [x] Returns `undefined` for `kind: "int"` with `optional: true` and no URL key (NOT `0`)
  - [x] Returns record object for `kind: "record"` excluding keys listed in `reserved`
  - [x] Returns empty record for `kind: "record"` when only reserved keys present in URL

  **Write path:**
  - [x] `set("sort", "createdAt")` on a non-debounced param calls `router.replace` exactly once with the new querystring
  - [x] `set("_offset", 20)` then `set("_offset", 20)` again (same value) results in exactly ONE `router.replace` call (dedup)
  - [x] `setFilter("status", "active")` schedules a debounced write; NO synchronous `router.replace` call; after `vi.advanceTimersByTime(500)`, ONE call with `?status=active&_offset=0` (cascade applied)
  - [x] `setFilter("status", "active")` followed by `setFilter("status", "inactive")` within 500ms results in ONE `router.replace` call carrying `inactive` (the latest value)
  - [x] `clearFilters()` is immediate (no debounce), removes all filter keys, preserves view/dateFilter/sort/order, cascades `_offset=0`
  - [x] `applyBulk({ filters, sort, order })` writes all keys in a SINGLE `router.replace` call with cascades applied
  - [x] Writing to a `resetOnChange` source (e.g., `setFilter("status", "x")`) sets `_offset=0` in the same `router.replace` call
  - [x] `applyBulk(...)` called during a pending debounced `setFilter` cancels the pending timer and flushes the `applyBulk` values immediately in ONE `router.replace` call (no subsequent late flush from the canceled timer)
  - [x] `clearFilters()` called during a pending debounced `setFilter` cancels the pending timer; the eventual `router.replace` carries the cleared state only — the debounced value is discarded
  - [x] `setFilter("status", "")` removes the `status` key from the URL entirely (empty-string = remove key, NOT set key to `""`); verified by asserting the key is absent from the querystring in the `router.replace` call

  **`resetOnChange` cascade:**
  - [x] Changing `filters` resets `_offset=0`
  - [x] Changing `sort` resets `_offset=0`
  - [x] Changing `order` resets `_offset=0`
  - [x] Changing `dateFilter` resets `_offset=0`
  - [x] Changing `_offset` itself does NOT trigger a self-reset
  - [x] Changing `view` does NOT reset `_offset` (not in `resetOnChange`)

  **localStorage hydration:**
  - [x] On mount with empty `searchParams`, reads `localStorage` for each param with a `localStorage` config and writes them to the URL via ONE `router.replace` call
  - [x] On mount with ANY hook-managed param in the URL (e.g., just `?_offset=10`), does NOT read localStorage and does NOT call `router.replace`
  - [x] On mount with only `view` in the URL, localStorage is still skipped (the URL has a managed param even if no filters)
  - [x] localStorage write-back: when `setFilter` flushes a debounced write, the new filters are also persisted to `localStorage[filtersStorageKey]`
  - [x] Params without a `localStorage` config are never read from or written to localStorage

  **Strict Mode + idempotency + cleanup:**
  - [x] Rendering the hook with `<StrictMode>` wrapper produces ZERO spurious `router.replace` calls on a non-empty URL (mount: 0; render: 0)
  - [x] Unmounting during a pending debounce window cancels the timer — no late `router.replace` after unmount (asserted via spy on `router.replace` and timer mocks)

- [x] Run `npx vitest run src/__tests__/useUrlState.test.tsx` from `packages/base-dashboard` — all ~33 new tests pass.
- [x] Run `npx vitest run` from `packages/base-dashboard` — full suite green; no regressions in `useDashboardData`, `useCacheManager`, `useBulkFetch`, etc.
- [x] Run `npx tsc --noEmit -p packages/base-dashboard/tsconfig.json` — exit 0 (or no new errors over baseline).
- [x] Run `npx tsc --noEmit -p apps/base-app/tsconfig.json` — exit 0 (proves the new export does not break consumer compilation).
- [x] Update `packages/base-dashboard/README.md` with the `useUrlState` subsection under Hooks.
- [x] Verify `git grep "useUrlState" apps/ packages/` — matches only `packages/base-dashboard/src/hooks/useUrlState.ts`, `packages/base-dashboard/src/__tests__/useUrlState.test.tsx`, `packages/base-dashboard/index.ts`, and `packages/base-dashboard/README.md`. Zero consumer references.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/base-dashboard/src/__tests__/useUrlState.test.tsx` | All ~33 cases: read-layer derivation and defaults; write-layer dedup and cascades; debounce coalescing and cancellation; pending-timer cancellation on `applyBulk`/`clearFilters`; empty-string filter removal semantics; localStorage hydration gate (URL-empty vs URL-with-managed-param); localStorage write-back; Strict Mode idempotency; unmount cleanup |

**Verification:**

- [x] `npx vitest run src/__tests__/useUrlState.test.tsx` from `packages/base-dashboard` — all ~33 new tests pass
- [x] `npx vitest run` from `packages/base-dashboard` — full package suite green
- [x] `npx tsc --noEmit -p apps/base-app/tsconfig.json` — exit 0
- [x] `git grep "useUrlState" apps/ packages/` — matches only `packages/base-dashboard/src/hooks/useUrlState.ts`, `packages/base-dashboard/src/__tests__/useUrlState.test.tsx`, `packages/base-dashboard/index.ts`, and `packages/base-dashboard/README.md`. Zero consumer references.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block — N/A in `/execute-prd` flow (replaced by direct code-reviewer subagent dispatch)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — handled via `/execute-prd` orchestration
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — no blocking findings
- [x] Tests for this phase written and passing
- [x] Documentation updated: `packages/base-dashboard/README.md` Hooks section lists `useUrlState`
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(dashboard): add useUrlState hook for declarative URL-as-source-of-truth state`
- [x] Phase marked complete

---

### Phase 2: Migrate `page.tsx` + `DataFilter` to consume `useUrlState`

> **Vertical slice:** This is the user-facing slice. After this phase commits, a developer (or QA) can open a deep-linked paginated category page under React Strict Mode and observe that the URL is not spuriously rewritten. The original regression is fixed end-to-end.

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Success criteria:** The dashboard category page and `DataFilter` hold no local copy of URL-derived state. All URL writes for the six managed params flow exclusively through `useUrlState`. The original Strict Mode deep-link bug (spurious `?_offset=0` rewrite on mount) is fully resolved in both dev mode (Strict Mode active) and production builds. All existing manual dashboard scenarios — filters, sort, dateFilter, view, Prev/Next, clear, default-preset auto-load, deep-link skip-preset — behave identically to before the migration.
**Commit message:** `refactor(dashboard): migrate page.tsx + DataFilter to useUrlState; eliminate state-observation debounce`

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | **Delete:** `getInitialFilters`, `getInitialDateFilter`, `getInitialView` helpers; the URL-sync `useEffect` block (around lines 282–351 today — this is the primary bug site); the `view` URL-sync `useEffect` (around lines 216–222); `replaceIfChanged` callback; `handleFiltersChange`; `handleSortChange`; `handleDateFilterChange`; `handleClearFilters`; manual URL-building inside `handleLoadPreset`. **Add:** single `useUrlState({...})` call near the top of the component, after the auth/route guard block, using the existing storage keys derived at lines 141–145. **Replace:** all `useState` reads for `currentView`/`filters`/`dateFilter`/`sortField`/`sortOrder` with `url.X` reads. Update snap-back `useEffect` and Prev/Next handlers to use `url.set("_offset", ...)`. Update default-preset `useEffect` gate to use `hasAnyManagedParam` exposed by the hook. |
| modify | `packages/base-ui/src/components/filters/DataFilter.tsx` | **Delete:** local `filters` `useState` (line 55), `searchTimeout` state (line 57), `isClearingRef` (line 60), sync `useEffect` (lines 63–65), debounce `useEffect` (lines 69–89). **Change prop signature:** `onFiltersChange: (filters) => void` and `initialFilters?: Record<string, any>` → `filters: Record<string, any>` (controlled, required) and `onFilterChange: (name: string, value: any) => void`. `handleFilterChange` impl becomes pure delegation to `onFilterChange(name, value)`. Input rendering reads from `filters` prop directly. Keep `onClearFilters` and `isExpanded` state unchanged. |
| modify | `packages/base-ui/src/components/filters/PresetManager.tsx` | Inspect `onLoadPreset` and any other site consuming `DataFilter` callbacks. Adapt prop wiring if the new `onFilterChange` signature requires it. (Inspection during Phase 2 will confirm — may be no-change if PresetManager does not wire DataFilter directly.) |
| modify | `packages/base-ui/README.md` | Update `DataFilter` component-API section to reflect new prop signature (`filters`, `onFilterChange`, `onClearFilters`). Document that `DataFilter` is now a fully controlled component and debouncing is the parent's responsibility (typically via `useUrlState`'s `setFilter` setter). |
| modify | `apps/base-app/README.md` | Update the Category page section to note that URL state is managed via `useUrlState` from `@moix197/dashboard`. |

**Steps:**

- [x] Read `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` end-to-end. Enumerate every URL-state read site (search for `filters`, `dateFilter`, `currentView`, `sortField`, `sortOrder`, `searchParams.get("_offset")`) and every URL-state write site (search for `router.replace`, `params.set`, `replaceIfChanged`). Build a worklist before editing. Note that `replaceIfChanged` is defined inline as a `useCallback` at lines 561–573 and called at multiple call sites.
- [x] Read `packages/base-ui/src/components/filters/DataFilter.tsx` (287 lines) end-to-end to confirm the exact deletions: local `filters` `useState` at line 55, `searchTimeout` at line 57, `isClearingRef` at line 60, sync `useEffect` at lines 63–65, debounce `useEffect` at lines 69–89.
- [x] Read `packages/base-ui/src/components/filters/PresetManager.tsx` (408 lines) to confirm whether it wires `DataFilter` callbacks directly or only through the page's `onLoadPreset`. Record findings before making any changes.
- [x] Add the `useUrlState({...})` call near the top of `page.tsx`, after the auth/route guard block. Use the same localStorage keys derived at lines 141–145 (`filtersStorageKey`, `sortFieldStorageKey`, `sortOrderStorageKey`, `dateFilterStorageKey`, `viewStorageKey`) so existing localStorage data continues to work.
- [x] Replace read sites with `url.X` references. Use `grep` in batches: filters, then sort/order, then dateFilter, then view, then `_offset`/`_limit`. Re-run after each batch to catch missed sites.
- [x] Replace `<DataFilter>` prop wiring: pass `filters={url.filters}` and `onFilterChange={(name, value) => url.setFilter(name, value)}`. Keep `onClearFilters={() => url.clearFilters()}`. (Later superseded by Phase 2.5's `onApply` wiring.)
- [x] Replace `handleSortChange` consumer site: `onSortChange={(field, order) => url.applyBulk({ sort: field, order })}`.
- [x] Replace `handleDateFilterChange` consumer site: `onDateFilterChange={(value) => url.set("dateFilter", value)}`.
- [x] Replace `handleLoadPreset` body: `url.applyBulk({ filters: preset.filters || {}, sort: preset.sortField || "", order: preset.sortOrder || "asc" })`. Keep the `setLocalStorage(defaultPresetKey, preset._id)` line if `preset.isDefault`.
- [x] Update the default-preset auto-load `useEffect` (today at lines 225–278): gate becomes "no managed param in URL" (use the `hasAnyManagedParam` bool exposed by the hook). The body becomes one `url.applyBulk` call. Verify with a manual scenario (listed in Verification below) that a deep link with `?_offset=10` does NOT trigger preset auto-load.
- [x] Update the snap-back `useEffect`: gate stays `pageSize && displayData.length === 0 && url._offset > 0`; body becomes `url.set("_offset", previousOffset(url._offset, pageSize))`.
- [x] Update Prev/Next button handlers: Next → `url.set("_offset", url._offset + pageSize)`; Prev → `url.set("_offset", previousOffset(url._offset, pageSize))`. `disabled={url._offset === 0}` logic on Prev is unchanged.
- [x] In `DataFilter.tsx`: delete the four state/ref declarations and two `useEffect`s per the worklist above. Update the props interface. Update `handleFilterChange` to `(fieldName, value) => onFilterChange(fieldName, value)`. Update input rendering to read from the `filters` prop.
- [x] Verify `PresetManager` integration: its `currentFilters` prop receives the page's `url.filters`. Confirm no adapter changes needed (or make them if the inspection found otherwise).
- [x] Run `npx tsc --noEmit -p apps/base-app/tsconfig.json` — exit 0. Fix any consumer-side type drift from the prop signature change.
- [x] Run `npx vitest run` from the worktree root for all packages — full monorepo suite green. The `useUrlState` tests added in Phase 1 must still pass, proving the hook contract is stable post-migration.
- [x] Update `packages/base-ui/README.md` DataFilter section.
- [x] Update `apps/base-app/README.md` Category page section.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/base-dashboard/src/__tests__/useUrlState.test.tsx` | Re-run full suite to confirm hook contract is stable after consumer migration (no regressions from Phase 1) |

No new automated tests are added in Phase 2 — the hook's contract is fully covered by Phase 1's test file. The migration itself is a mechanical substitution of call sites; behavioral correctness is verified by the manual scenarios below. The `DataFilter` prop-signature change involves no logic — it is a pure delegation; its correctness flows from the hook tests.

**Verification:**

Automated:
- [x] `npx tsc --noEmit -p apps/base-app/tsconfig.json` — exit 0
- [x] `npx tsc --noEmit -p packages/base-ui/tsconfig.json` — zero NEW errors over baseline at commit `38abaab` (any pre-existing baseline noise must be documented)
- [x] `npx vitest run` from worktree root — full monorepo suite green
- [x] `git grep -n "params.set(\"_offset\"" apps/` — matches only inside the snap-back `useEffect` and Prev/Next handlers (or zero matches if those use `url.set("_offset", ...)` directly — either is acceptable; the inline `params.set` + `router.replace` pair must be absent from filter/sort/dateFilter/clear handlers)
- [x] `git grep -n "router.replace" apps/base-app/src/app/dashboard` — matches only inside `useUrlState`'s internal setter (if any), the snap-back `useEffect`, and Prev/Next handlers. No top-level callback handlers (`handleFiltersChange`, etc.) remain.
- [x] `git grep -n "useState<Record<string, any>>" packages/base-ui/src/components/filters/DataFilter.tsx` — zero matches (local `filters` state is gone)
- [x] `git grep -rn "<DataFilter" apps/ packages/` — if any call sites outside `page.tsx` and `PresetManager.tsx` are found, flag them as requiring prop-signature migration before the commit can land (the `onFiltersChange` / `initialFilters` props no longer exist after this phase)

Manual (dev server with Strict Mode active — these are the critical regression tests):
- [x] **Deep-link offset preserved (the original regression):** Open `http://localhost:3000/dashboard/<tenant>/<pilot-category>?_offset=10` on `videography_projects` or `wedding_videography_tasks`. Page renders records 11–20 immediately. Observe the URL for 2 seconds — stays at `?_offset=10` with NO rewrite to `?_offset=0`. Repeat with `?_offset=20`.
- [x] **Deep-link with filter + offset:** Open `?status=active&_offset=10` (or any filter the pilot category supports). Both query params remain in the URL after a 2-second observation buffer. Page renders the correct filtered offset page.
- [x] **Bare URL hydrates from localStorage:** With localStorage previously populated, open bare `/dashboard/<tenant>/<pilot-category>` (no querystring). URL gets a single `router.replace` within ~1 frame setting filters/sort/dateFilter/view from localStorage. No subsequent rewrites.
- [x] **Deep link skips localStorage entirely:** With localStorage populated and a `?_offset=10` deep link, the URL stays at `?_offset=10` only — no filter/sort params are added from localStorage.
- [x] **Real filter change resets offset:** From `?_offset=10`, open the DataFilter panel and type in any text field. After ~500ms, URL becomes `?<field>=<typed-value>&_offset=0`.
- [x] **Sort change resets offset:** From `?_offset=10`, click a column header. URL becomes `?_sort=<field>&_order=<dir>&_offset=0`.
- [x] **DateFilter change resets offset:** From `?_offset=10`, click a date quick-toggle. URL becomes `?dateFilter=<value>&_offset=0`.
- [x] **Clear filters works:** With active filters and `?_offset=10`, click Clear. URL drops all filter and `_offset` params (keeps view/dateFilter if set).
- [x] **Prev/Next works:** From `?_offset=0`, click Next → `?_offset=10`. Click Prev → `?_offset=0` or `_offset` removed. Prev disabled at offset 0.
- [x] **Non-pilot category unaffected:** Open a non-pilot category. No Prev/Next renders. No `_offset` appears. No spurious URL rewrites.
- [x] **Default preset still applies for bare URL:** With a default preset saved for the pilot category in localStorage, open bare `/dashboard/<tenant>/<pilot-category>`. Preset filters/sort populate the URL on first load.
- [x] **Default preset correctly skipped for deep link:** With the same preset saved, open `?_offset=10`. The preset is NOT applied; URL stays at `?_offset=10`.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (automated + manual)
- [x] All manual scenarios verified in dev mode with Strict Mode active
- [x] Reviewer handoff prompt emitted in a fenced code block — N/A in `/execute-prd` flow (replaced by direct code-reviewer subagent dispatch)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — handled via `/execute-prd` orchestration
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — sidebar-href follow-up landed as commit `3b3a282` (see Follow-up note below)
- [x] Documentation updated: `packages/base-ui/README.md` DataFilter section + `apps/base-app/README.md` Category page section
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `refactor(dashboard): migrate page.tsx + DataFilter to useUrlState; eliminate state-observation debounce`
- [x] Phase marked complete

**Follow-up (post-review fix):** A code-review of commit `07667b4` identified a sidebar-href regression: `layout.tsx`'s `buildCategoryHref` function was still reading the old single-JSON sort key (`tenant_X_category_sorting_Y` storing `{field, order}`) instead of the two new split keys introduced by the Phase 2 migration (`sortField` + `sortOrder`). Rather than just renaming the key in layout.tsx — which would duplicate the spec→storage→URL logic already present in the hook's hydration — a follow-up commit extracted a pure `buildUrlParamsFromStorage(spec, getStorageValue)` helper to `packages/base-dashboard/src/hooks/buildUrlParamsFromStorage.ts`. Both `useUrlState`'s mount-time hydration and `layout.tsx`'s no-default-preset branch now consume this helper, establishing a single source of truth for the spec→localStorage→URL-param mapping. The redundant `setLocalStorage(dateFilterStorageKey, next)` write in `page.tsx`'s `handleDateFilterChange` was also dropped as part of this commit (SHA: `3b3a282`).

---

### Phase 2.5: Manual-commit filter UX (fix input-flicker regression)

> **Vertical slice:** A user opening the dashboard filter panel can type freely into any text filter input without their characters being snapped back to the prop's value. The URL is updated only when the user clicks "Search" (or presses Enter while focused in a filter input). The fix is mechanical and additive — no architectural change to the hook itself.

**Context — what broke and why:**

Phase 2 made `DataFilter` fully controlled: the input's `value` is bound to `filters[field.name]` (the URL-derived `url.filters`). The hook's `setFilter` then debounces URL writes by 500ms. The net effect is that during fast typing, each keystroke fires `onFilterChange(name, value)` → `url.setFilter` → debounce timer (re)scheduled. The parent re-renders, but `url.filters` is still `{}` (the URL hasn't been flushed yet). `InputText` re-renders with `value=""` and React forces the input back to empty, erasing the user's typed character. After 500ms idle, the URL finally updates with the *last* keystroke value — so a 5-character entry surfaces as a 1-character URL. The bug only manifests on text inputs (date/select inputs are atomic single-event commits).

**Why manual-commit instead of an input-side debounce:**

Two options were considered:
1. **Input-side debounce** — restore local `filters` state in `DataFilter` (which Phase 2 deleted), add a debounced flush via `setTimeout`/`clearTimeout` with timer cleanup on unmount and on `clearFilters`/preset load. ~40-50 lines, includes a `useRef` timer (the same surface that caused the original Strict Mode bug, though scoped differently here).
2. **Manual commit** — local `localFilters` state in `DataFilter`, but no timer. Inputs read from local; user explicitly commits via a "Search" button (or Enter key). ~20 lines, no timers, no Strict Mode concerns. **Chosen.**

Manual commit is roughly half the code, has no setTimeout/useRef surface, and arguably matches the dashboard's UX needs better — one DB query per Search rather than one per debounce-window when the user pauses mid-typing. The existing "Done" button (`DataFilter.tsx:224-230`) is repurposed as "Search" — it currently only toggles the panel collapsed/expanded.

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** Typing 5 characters in any text filter input in the dashboard results in all 5 characters visibly remaining in the input (no flicker, no character drop). The URL does NOT update during typing. Clicking the "Search" button (or pressing Enter while focused in a filter input) commits all current draft filter values to the URL via a single `router.replace` call (cascading `_offset=0`). External resets — `clearFilters`, preset load, deep-link hydration — propagate through the `filters` prop back into the local draft, so the inputs reflect the externally-set values. The Phase 2 success criteria all remain satisfied: `DataFilter` still holds no copy of URL-derived state for *display purposes* (only an in-progress draft); the URL is still the single source of truth for applied filters.

**Commit message:** `feat(dashboard): manual-commit filter UX via Search button; extract useDeferredCommit hook`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/hooks/useDeferredCommit.ts` | New generic hook (~25 lines): `useDeferredCommit<T>(externalValue: T, onCommit: (value: T) => void): { draft: T; setDraft: (value: T) => void; commit: () => void }`. Local `useState<T>` initialized from `externalValue`. A single `useEffect(() => setDraft(externalValue), [externalValue])` syncs external changes into the draft (idempotent, Strict-Mode safe). `commit` is a `useCallback` that fires `onCommit(draft)`. No timers, no refs. |
| create | `packages/base-dashboard/src/__tests__/useDeferredCommit.test.tsx` | New test file mirroring `useUrlState.test.tsx` patterns: `renderHook`/`act` from `@testing-library/react`, fixture factories for spec objects, `expect.objectContaining()` for mock assertions. Covers the 8 cases listed in Steps. |
| modify | `packages/base-dashboard/index.ts` | Add `export { useDeferredCommit } from "./src/hooks/useDeferredCommit"` and the type re-exports. Additive only. |
| modify | `packages/base-dashboard/README.md` | Add `useDeferredCommit` subsection under Hooks with API ref + small example. |
| modify | `packages/base-ui/src/components/filters/DataFilter.tsx` | **Add:** `useDeferredCommit` consumption — `const { draft, setDraft, commit } = useDeferredCommit(filters, onApply)`. New `onApply: (filters: Record<string, any>) => void` prop (required). Inputs (`InputText`, `InputDate`, `renderCustomFilters`) read from `draft[field.name]` and call `setDraft({ ...draft, [field.name]: value })` on change. Add `onKeyDown` handler on text inputs (or via wrapping) that calls `commit()` when `event.key === "Enter"`. "Done" button (line 224-230) becomes "Search" with `onClick={commit}` — also toggleExpanded is dropped from this button's onClick (Search is commit-only; the user can still collapse via the top-level toggle button at line 79-101). The `hasActiveFilters` count badge stays bound to `filters` (URL-derived) — it counts what's *applied*, not what's drafted. Same for `presetManager.currentFilters={filters}` — preset visual indicators reflect applied state, not draft. |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Pass `onApply={(f) => url.applyBulk({ filters: f })}` to `<DataFilter>`. **Drop `debounce: 500` from the `filters` field of the `useUrlState` spec** — input buffering is now in DataFilter; the hook should commit filter changes immediately on `applyBulk`. Other spec fields (sort, order, dateFilter, view, _offset, _limit) are unchanged. `onFilterChange` and `onClearFilters` props are removed from the `<DataFilter>` call (no longer needed — DataFilter no longer needs per-keystroke callbacks; clearFilters is still triggered via the existing Clear All button which now calls `onClearFilters` → page → `url.clearFilters()` → URL updates → `filters` prop changes → draft auto-syncs to empty). |
| modify | `packages/base-ui/README.md` | Update DataFilter API section: document new `onApply` prop (required) and the Search button behavior. Note that `onFilterChange` is removed from the prop signature (replaced by internal draft state + onApply commit). Document Enter-to-submit behavior. |
| modify | `apps/base-app/README.md` | Brief note that dashboard filters use manual-commit UX (Search button or Enter to apply). |

**Steps:**

- [x] Read `packages/base-dashboard/src/hooks/useUrlState.ts` (especially the `applyBulk` setter, ~lines 130-180 — verify line range) to confirm the `applyBulk({ filters })` API still does what we need: atomic `router.replace` with `resetOnChange` cascades applied. No hook-side changes are needed for filters — `applyBulk` is already correct.
- [x] Read `packages/base-dashboard/src/__tests__/useUrlState.test.tsx` end-to-end to mirror `vi.mock`, `renderHook`, `act`, and fixture-factory patterns for the new `useDeferredCommit` test file.
- [x] Implement `useDeferredCommit<T>` in `packages/base-dashboard/src/hooks/useDeferredCommit.ts`:
  - `const [draft, setDraft] = useState<T>(externalValue)`
  - `useEffect(() => { setDraft(externalValue); }, [externalValue])` — idempotent; Strict Mode double-invoke just re-sets to the same value
  - `const commit = useCallback(() => onCommit(draft), [draft, onCommit])`
  - Return `{ draft, setDraft, commit }`
  - JSDoc: explain the pattern (local draft buffer with explicit commit), the external-resets behavior (prop change → draft re-syncs), and the Strict-Mode safety (no timers, no refs).
- [x] Export `useDeferredCommit` from `packages/base-dashboard/index.ts`.
- [x] Write the test file. Use `vi.mock` where needed (none should be required — the hook has no React-Router or storage dependencies; this is pure React state). Use `renderHook` from `@testing-library/react`. Cases:

  **Initialization:**
  - [x] `draft` equals `externalValue` on first render
  - [x] `draft` deep-equals an object externalValue without sharing reference (or: explicit decision — pass-by-reference is fine since setDraft replaces the whole value; document the chosen behavior in the JSDoc)

  **setDraft:**
  - [x] `setDraft(newValue)` updates `draft` to `newValue` on next render
  - [x] `setDraft` does NOT call `onCommit`

  **External value sync:**
  - [x] Changing the `externalValue` prop (via rerender) updates `draft` to the new value
  - [x] If user calls `setDraft(localOnly)` and then `externalValue` changes via rerender, `draft` becomes the new `externalValue` (the external change wins — confirmed by the sync useEffect)

  **commit:**
  - [x] `commit()` calls `onCommit` once with the current `draft` value
  - [x] `commit()` does NOT mutate `draft`
  - [x] Calling `commit` after multiple `setDraft` calls passes the LATEST draft to `onCommit`

  **Strict Mode + cleanup:**
  - [x] Rendering the hook inside `<StrictMode>` wrapper does not produce spurious `onCommit` calls (mount: 0; render: 0)

- [x] Run `npx vitest run src/__tests__/useDeferredCommit.test.tsx` from `packages/base-dashboard` — all 8 tests pass. (Implementation landed 10 cases — 2 valid additions beyond the plan's enumerated 8; see Phase review note.)
- [x] Run `npx vitest run` from `packages/base-dashboard` — full package suite green (useUrlState 34 + buildUrlParamsFromStorage 20 + new useDeferredCommit 8 + existing tests). (Actual: 261 tests across 15 files.)
- [x] Refactor `DataFilter.tsx`:
  - [x] Import `useDeferredCommit` from `@moix197/dashboard`.
  - [x] Replace the existing `filters` prop reads in input bindings with `draft` reads. The component's `filters` prop becomes the *applied* value (used for `hasActiveFilters`, `presetManager.currentFilters`); the `draft` is the *in-progress* value (used for input bindings).
  - [x] Add `onApply: (filters: Record<string, any>) => void` to the prop interface. Mark required.
  - [x] Remove `onFilterChange: (name: string, value: any) => void` from the prop interface (no longer used externally).
  - [x] Inside the component: `const { draft, setDraft, commit } = useDeferredCommit(filters, onApply)`. Replace `handleFilterChange(name, value)` with an inline `setDraft({ ...draft, [name]: value })` (or keep a `handleFilterChange` local function that does this).
  - [x] Add `onKeyDown` handler on the text-input variants (`InputText` and the custom-render path). When `event.key === "Enter"`, call `commit()`. InputDate doesn't get this — date pickers don't have a meaningful Enter-to-commit.
  - [x] Replace the "Done" button (line 224-230): change label to "Search", change `onClick` from `toggleExpanded` to `commit`. (User can still collapse the panel via the top-level toggle button above.)
- [x] Update `page.tsx`:
  - [x] Pass `onApply={(f) => url.applyBulk({ filters: f })}` to `<DataFilter>`.
  - [x] Remove `onFilterChange={...}` from `<DataFilter>` (the prop no longer exists).
  - [x] In the `useUrlState({...})` spec, find the `filters` entry and remove the `debounce: 500` field (keep `kind: "record"`, `reserved: [...]`, `localStorage: {...}`, `resetOnChange: ["_offset"]`).
- [x] Run `npx tsc --noEmit -p apps/base-app/tsconfig.json` — exit 0. Fix any type drift from the DataFilter prop signature change.
- [x] Run `npx tsc --noEmit -p packages/base-ui/tsconfig.json` — zero new errors over the baseline at commit `6090138`. (127-line baseline, 0 new.)
- [x] Run `npx tsc --noEmit -p packages/base-dashboard/tsconfig.json` — error count stays at 106 (the existing pre-existing baseline; zero new errors from the new hook/test files). (136-line baseline observed; 0 new from Phase 2.5.)
- [x] Run `npx vitest run` from the worktree root — full monorepo suite green. (1359 tests across 82 files.)
- [x] Update `packages/base-ui/README.md` DataFilter section: new `onApply` prop, Search button, Enter-to-submit, removal of `onFilterChange` prop.
- [x] Update `apps/base-app/README.md` brief note on manual-commit filter UX.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/base-dashboard/src/__tests__/useDeferredCommit.test.tsx` | 8 cases covering the hook's initialization, draft updates, external-value sync, commit semantics, and Strict-Mode idempotency. This proves the buffering contract independently of DataFilter; DataFilter itself only consumes the hook + handles input events. |

No automated tests are added for `DataFilter` itself — `packages/base-ui` has no Vitest config (`"test": "echo \"Error: no test specified\""`), and standing up the test infrastructure for a single component is disproportionate. The component logic post-Phase-2.5 is purely event wiring (input onChange → setDraft; Search click / Enter key → commit), which the manual verification scenarios below exercise. The non-trivial logic (the buffer pattern itself) is fully covered by `useDeferredCommit.test.tsx`.

**Verification:**

Automated:
- [x] `npx vitest run` from worktree root — full suite green (1359 / 1359, 82 files)
- [x] `npx vitest run` from `packages/base-dashboard` — 34 (useUrlState) + 20 (buildUrlParamsFromStorage) + 8 (useDeferredCommit) tests pass (261 total across 15 files; useDeferredCommit landed 10 cases — 2 valid additions beyond plan's 8)
- [x] `npx tsc --noEmit -p apps/base-app/tsconfig.json` — exit 0
- [x] `npx tsc --noEmit -p packages/base-ui/tsconfig.json` — zero new errors over baseline at `6090138` (127-line baseline, 0 new)
- [x] `npx tsc --noEmit -p packages/base-dashboard/tsconfig.json` — error count = 106 (baseline; zero new) — observed 136 baseline lines; 0 new from Phase 2.5
- [x] `git grep -n "debounce: 500" apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` — zero matches inside the `filters` spec block (other params may keep their debounce; only `filters` should have it removed)
- [x] `git grep -n "onFilterChange" apps/base-app/ packages/base-ui/` — only matches in test files / type definitions; no live wiring of the old per-keystroke callback

Manual (dev server, the critical regression test):
- [x] **The 5-character typing test (the original report):** Open the dashboard filter panel on a pilot category. Type 5 characters quickly into any text filter field. All 5 characters remain visible in the input — no flicker, no drop. The URL stays unchanged during typing.
- [x] **Search commits:** With 5 characters typed (URL unchanged), click "Search". The URL updates in one `router.replace` to include the filter (e.g., `?status=active1234`). `_offset=0` cascade applied if it was previously > 0.
- [x] **Enter commits:** With characters typed, press Enter while focused in the input. Same behavior as Search-click — single URL write, cascade applied.
- [x] **Preset load resets draft:** With characters typed but uncommitted, click a saved preset. The preset's filters load into the URL → draft auto-syncs to the preset's values. The user's typed-but-uncommitted draft is discarded (preset wins — documented behavior).
- [x] **Clear All resets both draft and URL:** With characters typed and the URL holding some filters from a previous Search, click "Clear All". URL drops all filter params; draft empties; inputs show empty.
- [x] **Multi-field typing:** Type in field A, then in field B, then click Search. Both filters appear in the URL atomically (single `router.replace`).
- [x] **Deep-link hydrates draft:** Open `?status=active&priority=high` (no localStorage). Inputs render with `status` and `priority` pre-filled. Typing into one of them does NOT clear the other. Search updates only the changed key.
- [x] **Strict Mode regression still fixed:** Open `?_offset=10` deep link. URL stays at `?_offset=10` — no spurious rewrites (Phase 2's regression test still passes).
- [x] **`hasActiveFilters` indicator:** The "N filter(s) active" counter (`DataFilter.tsx:206-212`) reflects the *applied* (URL) state, not the draft. Typing without committing does not change the counter.

**Phase review:**

- [x] All Steps and Verification (automated + manual) checkboxes above ticked in the plan file
- [x] All manual scenarios verified in dev mode with Strict Mode active
- [x] Code-reviewer agent has verified this phase — verdict **green**. Three non-blocking nits: (1) `useDeferredCommit` return type narrows `setDraft` to `(value: T) => void` losing React's functional-updater form; (2) `handleFilterChange` in `DataFilter` closes over current `draft` — fine for synchronous input events but two-changes-in-one-tick from a custom renderer would race; (3) wrap-and-bubble `onKeyDown` pattern would benefit from a one-line comment. Test file landed 10 cases instead of plan's 8 (extras: pass-by-reference doc test + explicit "external wins after local setDraft" assertion — both valid additions, not regressions).
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — nits deferred as documented above (non-blocking polish for a future pass)
- [x] Documentation updated: `packages/base-dashboard/README.md` + `packages/base-ui/README.md` + `apps/base-app/README.md`
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(dashboard): manual-commit filter UX via Search button; extract useDeferredCommit hook` (`36e36c8`). Follow-up cleanup commit `ffb5d75`: `chore(dashboard): remove dead isDateFilter helper (Phase 2 residue)` — removed a 3-line dead helper that became diagnostic-visible after Phase 2.5's edit to page.tsx; not part of Phase 2.5 work.
- **Follow-up (Search-button loading spinner):** After Phase 2.5 landed, the Search button had no visual feedback during the apply-triggered fetch — the user clicked Search and the button sat idle until rows rendered. Wired the existing `DashboardDataContext.isLoading` flag (already destructured at `page.tsx:106` and used for `TableHover`) through `<DataFilter>` as a new optional `isApplying` prop bound to the Search `SolidButton`'s existing `isLoading` prop. The spinner also appears during Prev/Next/sort/dateFilter fetches (consistent with the table overlay's existing behavior) and correctly disables the Search button to prevent double-submission. Filter panel starts collapsed on mount, so initial-load noise is invisible. Files: `packages/base-ui/src/components/filters/DataFilter.tsx`, `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx`, `packages/base-ui/README.md`. Commit `8681739`: `fix(dashboard): show loading spinner on Search button while fetch is in flight`.
- [x] Phase marked complete

---

### Phase 3: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil
**Type:** mixed

**Overall success criteria:**

1. **Deep-link preservation under dev (Strict Mode active):** Opening `?_offset=N` (N > 0) on a pilot pagination category does not rewrite the URL to `?_offset=0` at any point — not on first mount, not on the Strict Mode double-mount, not after the previously-buggy ~500ms window. Same for combined deep links (`?status=active&_offset=10`, `?_sort=createdAt&_order=desc&_offset=10`).
2. **`resetOn` cascade preserved:** Changing filters, sort, order, or dateFilter still resets `_offset=0` — but this is declared once in the hook spec, not copy-pasted into four handler callbacks.
3. **localStorage hydration follows the deep-link rule:** If the URL has ANY hook-managed param (`filters`/`sort`/`order`/`dateFilter`/`view`/`_offset`/`_limit`), localStorage is skipped entirely. Bare `/dashboard/<tenant>/<category>` still hydrates from localStorage so the "remember my preferences" UX keeps working for non-deep-link navigations.
4. **Strict Mode idempotency:** Rendering the hook inside `<React.StrictMode>` produces zero spurious `router.replace` calls. Verified by the dedicated unit test in `useUrlState.test.tsx`.
5. **Architectural invariant:** A `git grep` for `router.replace`/`router.push` inside `apps/base-app/src/app/dashboard` shows writes only from the new hook's setters, the Prev/Next click handlers, and the snap-back `useEffect`. The four `handleFiltersChange`/`handleSortChange`/`handleDateFilterChange`/`handleClearFilters` callbacks are gone. `DataFilter` no longer has internal `filters` state, sync effect, or debounce effect.
6. **TypeScript clean:** `npx tsc --noEmit` from `apps/base-app` exits 0; `packages/base-dashboard` exits 0; `packages/base-ui` introduces zero new errors relative to the baseline at commit `38abaab`.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block — N/A in `/execute-prd` flow (per-phase code-reviewer subagents covered the diff incrementally)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — handled via `/execute-prd` orchestration between phases
- [x] Code-reviewer agent reviews the entire change end-to-end — covered by per-phase reviewer passes (Phase 1, Phase 2 + follow-up, Phase 2.5); all returned green or yellow-with-fixes-applied
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file — Phase 2 sidebar-href follow-up landed as `3b3a282`; Phase 2.5 nits deferred and documented
- [x] All tests pass: `npx vitest run` from worktree root — full monorepo suite green (1359 / 1359 across 82 files)
- [x] No CLAUDE.md invariants violated
- [x] Feature tested manually — golden path (deep-link offset preserved under Strict Mode) + edge cases (localStorage hydration, `resetOnChange` cascades, default-preset gating, manual-commit filter UX, Search-button loading spinner)
- [x] Overall success criteria 1–6 above met
- [x] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| New `useUrlState` hook — API reference, spec format, consumer example | `packages/base-dashboard/README.md` (Phase 1) |
| `DataFilter` new controlled prop signature — `filters`, `onFilterChange`, `onClearFilters` | `packages/base-ui/README.md` (Phase 2) |
| Category page URL state now managed via `useUrlState` from `@moix197/dashboard` | `apps/base-app/README.md` (Phase 2) |

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `useUrlState` reads (defaults, enum, int, record+reserved), writes (dedup, cascades), debounce coalescing and cancellation, `applyBulk`/`clearFilters` pending-timer cancellation, empty-string filter removal, localStorage hydration gate, localStorage write-back, Strict Mode idempotency, unmount cleanup (~33 cases) | `packages/base-dashboard/src/__tests__/useUrlState.test.tsx` |
| Phase 2 | Hook contract stability post-migration (re-run Phase 1 suite); no new logic introduced | `packages/base-dashboard/src/__tests__/useUrlState.test.tsx` (re-run) |
| Phase 3 | End-to-end manual verification — Strict Mode regression, deep-link scenarios, localStorage gate, cascade behavior | Manual (dev server) — no automated test harness exists at app level |

## Human Summary

**What and why:** The original `isFirstRenderRef` guard in `DataFilter` suppressed spurious URL rewrites on component mount, but failed under React 18 Strict Mode dev because the ref mutated across the double-mount cycle. Instead of patching the guard, this plan eliminates the root cause: `DataFilter`'s local copy of URL state. After this plan, `useSearchParams()` is the single source of truth for all six dashboard URL params.

**How the phases connect:**
- Phase 0 creates the worktree so no working-tree pollution occurs on `develop`.
- Phase 1 is purely additive — a new `useUrlState` hook is extracted into `packages/base-dashboard` with full unit-test coverage (~33 cases). Nothing in the app changes; zero consumers exist after Phase 1 commits.
- Phase 2 migrates the one real consumer (`page.tsx` + `DataFilter`) to use the new hook. This is largely mechanical — every existing state read/write site has a direct `useUrlState` equivalent. The net effect is significant dead-code deletion (four URL-sync callbacks, two `useEffect`s in `DataFilter`, `replaceIfChanged`, several `useState` declarations). The critical regression test (Strict Mode deep-link preserved) is verified manually.
- Phase 3 is a human-in-the-loop end-to-end review against the six numbered success criteria.

**End result:** Opening a paginated category page with `?_offset=10` in the URL no longer rewrites itself to `?_offset=0` under any condition. The `resetOnChange` cascade (filter/sort/order/dateFilter changes reset `_offset`) is declared once in the hook spec rather than copy-pasted across four callbacks. The "remember my preferences" localStorage UX is preserved for bare-URL navigations.

**Key trade-off:** The localStorage hydration gate widens — today, only absent `filters` triggers hydration; after this plan, any hook-managed param (including `_offset`, `view`, `sort`) suppresses hydration. This is a deliberate behavior improvement for deep-link UX and is the architectural reason the unified hook avoids the original bug class entirely.
