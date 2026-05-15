# Plan: Add `useUrlState` Hook and Migrate Dashboard URL State

**Created:** 2026-05-15
**Branch:** feature/dashboard-url-state-hook
**Status:** not started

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

- [ ] Confirm branch name (`feature/dashboard-url-state-hook`) and base ref (`develop`) with the user
- [ ] Run `git-wt create feature/dashboard-url-state-hook --from develop --local`
- [ ] Verify worktree is active and on the correct branch

**Tests:** No automated tests — justified because: Phase 0 is pure environment setup with no behavior.

**Verification:**

- [ ] `git branch --show-current` inside the worktree prints `feature/dashboard-url-state-hook`

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Phase marked complete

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
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — focus: hook API surface, debounce timer lifecycle, localStorage URL-empty gate semantics, `resetOnChange` correctness, Strict Mode idempotency test result
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated: `packages/base-dashboard/README.md` Hooks section lists `useUrlState`
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(dashboard): add useUrlState hook for declarative URL-as-source-of-truth state`
- [ ] Phase marked complete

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

- [ ] Read `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` end-to-end. Enumerate every URL-state read site (search for `filters`, `dateFilter`, `currentView`, `sortField`, `sortOrder`, `searchParams.get("_offset")`) and every URL-state write site (search for `router.replace`, `params.set`, `replaceIfChanged`). Build a worklist before editing. Note that `replaceIfChanged` is defined inline as a `useCallback` at lines 561–573 and called at multiple call sites.
- [ ] Read `packages/base-ui/src/components/filters/DataFilter.tsx` (287 lines) end-to-end to confirm the exact deletions: local `filters` `useState` at line 55, `searchTimeout` at line 57, `isClearingRef` at line 60, sync `useEffect` at lines 63–65, debounce `useEffect` at lines 69–89.
- [ ] Read `packages/base-ui/src/components/filters/PresetManager.tsx` (408 lines) to confirm whether it wires `DataFilter` callbacks directly or only through the page's `onLoadPreset`. Record findings before making any changes.
- [ ] Add the `useUrlState({...})` call near the top of `page.tsx`, after the auth/route guard block. Use the same localStorage keys derived at lines 141–145 (`filtersStorageKey`, `sortFieldStorageKey`, `sortOrderStorageKey`, `dateFilterStorageKey`, `viewStorageKey`) so existing localStorage data continues to work.
- [ ] Replace read sites with `url.X` references. Use `grep` in batches: filters, then sort/order, then dateFilter, then view, then `_offset`/`_limit`. Re-run after each batch to catch missed sites.
- [ ] Replace `<DataFilter>` prop wiring: pass `filters={url.filters}` and `onFilterChange={(name, value) => url.setFilter(name, value)}`. Keep `onClearFilters={() => url.clearFilters()}`.
- [ ] Replace `handleSortChange` consumer site: `onSortChange={(field, order) => url.applyBulk({ sort: field, order })}`.
- [ ] Replace `handleDateFilterChange` consumer site: `onDateFilterChange={(value) => url.set("dateFilter", value)}`.
- [ ] Replace `handleLoadPreset` body: `url.applyBulk({ filters: preset.filters || {}, sort: preset.sortField || "", order: preset.sortOrder || "asc" })`. Keep the `setLocalStorage(defaultPresetKey, preset._id)` line if `preset.isDefault`.
- [ ] Update the default-preset auto-load `useEffect` (today at lines 225–278): gate becomes "no managed param in URL" (use the `hasAnyManagedParam` bool exposed by the hook). The body becomes one `url.applyBulk` call. Verify with a manual scenario (listed in Verification below) that a deep link with `?_offset=10` does NOT trigger preset auto-load.
- [ ] Update the snap-back `useEffect`: gate stays `pageSize && displayData.length === 0 && url._offset > 0`; body becomes `url.set("_offset", previousOffset(url._offset, pageSize))`.
- [ ] Update Prev/Next button handlers: Next → `url.set("_offset", url._offset + pageSize)`; Prev → `url.set("_offset", previousOffset(url._offset, pageSize))`. `disabled={url._offset === 0}` logic on Prev is unchanged.
- [ ] In `DataFilter.tsx`: delete the four state/ref declarations and two `useEffect`s per the worklist above. Update the props interface. Update `handleFilterChange` to `(fieldName, value) => onFilterChange(fieldName, value)`. Update input rendering to read from the `filters` prop.
- [ ] Verify `PresetManager` integration: its `currentFilters` prop receives the page's `url.filters`. Confirm no adapter changes needed (or make them if the inspection found otherwise).
- [ ] Run `npx tsc --noEmit -p apps/base-app/tsconfig.json` — exit 0. Fix any consumer-side type drift from the prop signature change.
- [ ] Run `npx vitest run` from the worktree root for all packages — full monorepo suite green. The `useUrlState` tests added in Phase 1 must still pass, proving the hook contract is stable post-migration.
- [ ] Update `packages/base-ui/README.md` DataFilter section.
- [ ] Update `apps/base-app/README.md` Category page section.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/base-dashboard/src/__tests__/useUrlState.test.tsx` | Re-run full suite to confirm hook contract is stable after consumer migration (no regressions from Phase 1) |

No new automated tests are added in Phase 2 — the hook's contract is fully covered by Phase 1's test file. The migration itself is a mechanical substitution of call sites; behavioral correctness is verified by the manual scenarios below. The `DataFilter` prop-signature change involves no logic — it is a pure delegation; its correctness flows from the hook tests.

**Verification:**

Automated:
- [ ] `npx tsc --noEmit -p apps/base-app/tsconfig.json` — exit 0
- [ ] `npx tsc --noEmit -p packages/base-ui/tsconfig.json` — zero NEW errors over baseline at commit `38abaab` (any pre-existing baseline noise must be documented)
- [ ] `npx vitest run` from worktree root — full monorepo suite green
- [ ] `git grep -n "params.set(\"_offset\"" apps/` — matches only inside the snap-back `useEffect` and Prev/Next handlers (or zero matches if those use `url.set("_offset", ...)` directly — either is acceptable; the inline `params.set` + `router.replace` pair must be absent from filter/sort/dateFilter/clear handlers)
- [ ] `git grep -n "router.replace" apps/base-app/src/app/dashboard` — matches only inside `useUrlState`'s internal setter (if any), the snap-back `useEffect`, and Prev/Next handlers. No top-level callback handlers (`handleFiltersChange`, etc.) remain.
- [ ] `git grep -n "useState<Record<string, any>>" packages/base-ui/src/components/filters/DataFilter.tsx` — zero matches (local `filters` state is gone)
- [ ] `git grep -rn "<DataFilter" apps/ packages/` — if any call sites outside `page.tsx` and `PresetManager.tsx` are found, flag them as requiring prop-signature migration before the commit can land (the `onFiltersChange` / `initialFilters` props no longer exist after this phase)

Manual (dev server with Strict Mode active — these are the critical regression tests):
- [ ] **Deep-link offset preserved (the original regression):** Open `http://localhost:3000/dashboard/<tenant>/<pilot-category>?_offset=10` on `videography_projects` or `wedding_videography_tasks`. Page renders records 11–20 immediately. Observe the URL for 2 seconds — stays at `?_offset=10` with NO rewrite to `?_offset=0`. Repeat with `?_offset=20`.
- [ ] **Deep-link with filter + offset:** Open `?status=active&_offset=10` (or any filter the pilot category supports). Both query params remain in the URL after a 2-second observation buffer. Page renders the correct filtered offset page.
- [ ] **Bare URL hydrates from localStorage:** With localStorage previously populated, open bare `/dashboard/<tenant>/<pilot-category>` (no querystring). URL gets a single `router.replace` within ~1 frame setting filters/sort/dateFilter/view from localStorage. No subsequent rewrites.
- [ ] **Deep link skips localStorage entirely:** With localStorage populated and a `?_offset=10` deep link, the URL stays at `?_offset=10` only — no filter/sort params are added from localStorage.
- [ ] **Real filter change resets offset:** From `?_offset=10`, open the DataFilter panel and type in any text field. After ~500ms, URL becomes `?<field>=<typed-value>&_offset=0`.
- [ ] **Sort change resets offset:** From `?_offset=10`, click a column header. URL becomes `?_sort=<field>&_order=<dir>&_offset=0`.
- [ ] **DateFilter change resets offset:** From `?_offset=10`, click a date quick-toggle. URL becomes `?dateFilter=<value>&_offset=0`.
- [ ] **Clear filters works:** With active filters and `?_offset=10`, click Clear. URL drops all filter and `_offset` params (keeps view/dateFilter if set).
- [ ] **Prev/Next works:** From `?_offset=0`, click Next → `?_offset=10`. Click Prev → `?_offset=0` or `_offset` removed. Prev disabled at offset 0.
- [ ] **Non-pilot category unaffected:** Open a non-pilot category. No Prev/Next renders. No `_offset` appears. No spurious URL rewrites.
- [ ] **Default preset still applies for bare URL:** With a default preset saved for the pilot category in localStorage, open bare `/dashboard/<tenant>/<pilot-category>`. Preset filters/sort populate the URL on first load.
- [ ] **Default preset correctly skipped for deep link:** With the same preset saved, open `?_offset=10`. The preset is NOT applied; URL stays at `?_offset=10`.

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file (automated + manual)
- [ ] All manual scenarios verified in dev mode with Strict Mode active
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — focus: URL-as-source-of-truth invariant, list of deleted dead code, debounce now lives inside the hook, no Strict Mode caveat needed, default-preset gate semantics correct
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Documentation updated: `packages/base-ui/README.md` DataFilter section + `apps/base-app/README.md` Category page section
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `refactor(dashboard): migrate page.tsx + DataFilter to useUrlState; eliminate state-observation debounce`
- [ ] Phase marked complete

**Follow-up (post-review fix):** A code-review of commit `07667b4` identified a sidebar-href regression: `layout.tsx`'s `buildCategoryHref` function was still reading the old single-JSON sort key (`tenant_X_category_sorting_Y` storing `{field, order}`) instead of the two new split keys introduced by the Phase 2 migration (`sortField` + `sortOrder`). Rather than just renaming the key in layout.tsx — which would duplicate the spec→storage→URL logic already present in the hook's hydration — a follow-up commit extracted a pure `buildUrlParamsFromStorage(spec, getStorageValue)` helper to `packages/base-dashboard/src/hooks/buildUrlParamsFromStorage.ts`. Both `useUrlState`'s mount-time hydration and `layout.tsx`'s no-default-preset branch now consume this helper, establishing a single source of truth for the spec→localStorage→URL-param mapping. The redundant `setLocalStorage(dateFilterStorageKey, next)` write in `page.tsx`'s `handleDateFilterChange` was also dropped as part of this commit (SHA: `3b3a282`).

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

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `npx vitest run` from worktree root — full monorepo suite green
- [ ] No CLAUDE.md invariants violated
- [ ] Feature tested manually — golden path (deep-link offset preserved under Strict Mode) + edge cases (localStorage hydration, `resetOnChange` cascades, default-preset gating)
- [ ] Overall success criteria 1–6 above met
- [ ] All phase checkboxes above are ticked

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
