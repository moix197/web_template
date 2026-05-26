# Plan: Fix infinite re-render loop in config-driven optimistic updates

**Created:** 2026-05-26
**Branch:** feature/config-driven-optimistic-updates
**Status:** not started

## Context

The config-driven-optimistic-updates feature branch is fully implemented (Phases 1-5 done, all 1838 tests pass), but the app hits "Maximum update depth exceeded" on page load — an infinite re-render loop at ThemeToggle > TopBar > TenantLayout. The dashboard never finishes rendering.

A naive ref-stabilization attempt (wrapping `useOptimisticUpdate` callback deps in refs with empty dependency arrays) did NOT fix the loop, confirming the issue involves multiple interacting instabilities, not just one unstable callback.

Root cause analysis identified the following cascade:

1. `updateFrontData` calls `incrementCacheVersion()` on every cache write
2. `ctx.cacheVersion` is in `useDashboardData`'s effect deps (line 148) — every version bump re-fires ALL `useDashboardData` consumers globally
3. `useUserPreferences` consumes `useDashboardData("userPreferences", setData)` — its effect fires on every cacheVersion bump
4. `preferences` (line 58-59) creates a new `{ ...DEFAULT_PREFERENCES, ...data[0].preferences }` spread on every render — no memoization
5. `updatePreference` useCallback deps include both `preferences` (new identity every render) and `ctx` (full context object, changes on any context mutation)
6. `ThemeSyncer` calls `useUserPreferences()`, re-renders when context changes, and its effect may call `setThemeValue`, which updates ThemeProvider state, triggering a child re-render cascade
7. The cycle feeds back: re-renders produce new `preferences` objects, new `updatePreference` identities, and potentially new cache writes

## Risk: medium

The fix targets hook memoization and dependency stabilization — pure frontend React patterns. Risk is that an over-aggressive memoization could mask legitimate re-renders (stale closures). Mitigated by diagnostic phase confirming the exact cycle before applying fixes.

## Dependencies & Risks

- The render loop is a multi-point cascade — fixing only one instability may not break the cycle
- `cacheVersion` as a global invalidation trigger is by design; removing it would break filtered-cache consumers
- `preferences` memoization must use deep comparison or JSON serialization since it's derived from array state
- `ctx` in `updatePreference` deps is the full context value — extracting specific fields requires careful scoping to avoid stale closures
- ThemeSyncer's `setThemeValue` call during the initial render creates a cross-provider state update that may amplify the loop

## Phases

### Phase 0: Create worktree

**This phase is already done.** The worktree at `C:/proyectos/web_template--feature--config-driven-optimistic-updates` on branch `feature/config-driven-optimistic-updates` already exists. No action needed.

**Steps:**

- [x] Worktree already exists at `C:/proyectos/web_template--feature--config-driven-optimistic-updates`
- [x] Branch is `feature/config-driven-optimistic-updates`

---

### Phase 1: Diagnostic instrumentation

**Risk:** low
**Mode:** hil
**Type:** mixed
**Success criteria:** Console output in the browser clearly shows the exact sequence of re-renders and effect firings that form the infinite loop — which component/hook fires first, which dep changed, and what triggers the next iteration. The user can identify whether the cycle is `cacheVersion → useDashboardData effect → setData → re-render → new preferences → ...` or a different path.
**Commit message:** No commit — temporary diagnostic logs removed in Phase 3.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Add `useRef` to track prev deps of `ctxValue` useMemo; log which dep changed when memo recomputes |
| modify | `packages/base-dashboard/src/hooks/useOptimisticUpdate.ts` | Add `console.count` in `pessimisticFallback` and `optimisticUpdate` useCallback bodies to detect recreation |
| modify | `packages/base-dashboard/src/hooks/useDashboardData.ts` | Add logging at effect entry: log `category`, `cacheVersion`, whether `watchedCategoryData` changed identity |
| modify | `packages/base-dashboard/src/hooks/useUserPreferences.ts` | Add `useRef` to track prev `preferences` identity; log when it changes. Log when `updatePreference` is recreated |
| modify | `apps/base-app/src/components/ThemeSyncer.tsx` | Add `console.log` in effect body showing `isLoading`, `preferences.theme`, whether `setThemeValue` identity changed |

**Steps:**

- [ ] Add a `usePrevDepsLogger` helper (inline, not exported) to `DashboardDataContextProvider.tsx` that logs which `ctxValue` useMemo dep changed by comparing current vs previous refs
- [ ] In `useDashboardData.ts`, add `console.count(\`useDashboardData::\${category}::effect\`)` at the top of the effect, and log the values of `cacheVersion` and whether `watchedCategoryData` identity changed
- [ ] In `useOptimisticUpdate.ts`, add `console.count("optimisticUpdate::recreated")` inside each useCallback to detect identity churn (log fires on first call after recreation)
- [ ] In `useUserPreferences.ts`, add a `useRef` tracking previous `preferences` reference; log when identity changes with `console.count("preferences::identity-change")`
- [ ] In `useUserPreferences.ts`, add `console.count("updatePreference::recreated")` inside the `updatePreference` callback
- [ ] In `ThemeSyncer.tsx`, log effect invocation with current values of `isLoading`, `preferences.theme`, and whether `setThemeValue` reference changed
- [ ] User runs the app in the browser and captures the console output during the render loop
- [ ] Analyze the log sequence to confirm the exact cycle path

**Tests:**

No automated tests — justified because: this phase adds temporary diagnostic `console.log`/`console.count` statements that will be removed in Phase 3. No behavior changes.

**Verification:**

- [ ] App compiles and loads (the render loop error is expected — but diagnostic logs must appear before the crash)
- [ ] Console output shows a clear repeating pattern identifying the cascade sequence
- [ ] User reports findings to confirm or adjust the hypothesized cascade path

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing (see Tests subsection above) — or no-tests justification accepted
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: N/A — temporary diagnostics
- [ ] Phase marked complete

---

### Phase 2: Fix the identified instabilities

**Risk:** medium
**Mode:** afk
**Type:** mixed
**Success criteria:** App loads without "Maximum update depth exceeded" error. Dashboard renders fully. ThemeSyncer syncs the theme on load without looping. All 319 base-dashboard tests pass. `useUserPreferences` returns stable `preferences`/`updatePreference` identities across re-renders when underlying data has not changed.
**Commit message:** `fix(base-dashboard): stabilize render cycle for optimistic updates`

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useUserPreferences.ts` | (1) Memoize `preferences` with `useMemo` keyed on `data` reference and a JSON hash of `data[0].preferences`. (2) Replace `ctx` in `updatePreference` deps with specific stable refs: use `useRef` for `ctx.activeTenantId` and `ctx.clearCategoryCache`, updated in a layout effect. (3) Store `preferences` in a ref for the callback to read, removing it from deps. |
| modify | `packages/base-dashboard/src/hooks/useDashboardData.ts` | Evaluate whether `ctx.cacheVersion` in the effect deps is the actual trigger. If Phase 1 confirms it drives the loop, narrow its scope: only watch `cacheVersion` for categories that use filtered caches (where `hasFilters || hasSorting` is true), not for the fast-path unfiltered reads that already watch `watchedCategoryData`. |
| modify | `packages/base-dashboard/src/hooks/useOptimisticUpdate.ts` | Move all params (`getItem`, `updateFrontData`, `config`, `showNotification`) into refs so that `pessimisticFallback` and `optimisticUpdate` have stable `useCallback` identities (empty or minimal deps). The ref values are updated on each render via a sync assignment (not an effect). |
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | If `optimisticUpdate` is now stable (from ref-based deps), verify it no longer causes `ctxValue` useMemo to recompute. No structural changes expected — the fix propagates from the hook. |

**Steps:**

- [ ] **Stabilize `useOptimisticUpdate`**: Move `getItem`, `updateFrontData`, `config`, and `showNotification` into refs (assigned synchronously at render time, not in `useEffect`). Change `pessimisticFallback` deps to `[]` (reads from refs). Change `optimisticUpdate` deps to `[]` (reads from refs and `pessimisticFallback` which is now stable). This gives both callbacks a stable identity across the lifetime of the provider.
- [ ] **Memoize `preferences` in `useUserPreferences`**: Replace the inline spread (line 58-59) with a `useMemo` that depends on `data`. Use a ref to track the previous `data[0].preferences` JSON string; only produce a new merged object when it actually differs. This prevents `preferences` identity churn when the underlying data is referentially different but structurally identical (e.g., after a cache re-read).
- [ ] **Stabilize `updatePreference` deps in `useUserPreferences`**: (a) Replace `ctx` with `useRef`s for the two values actually used: `ctx.activeTenantId` and `ctx.clearCategoryCache` — update the refs in a `useEffect` or sync assignment. (b) Replace `preferences` dep with a ref (the memoized value is read via ref inside the callback). (c) The final deps should be `[hasDoc, docId, optimisticUpdate]` — all either primitives or now-stable references.
- [ ] **Narrow `cacheVersion` scope in `useDashboardData`** (conditional on Phase 1 findings): If `cacheVersion` is confirmed as a loop driver for unfiltered categories, gate it: only include `cacheVersion` in the deps when `hasFilters || hasSorting` is true. For unfiltered reads, `watchedCategoryData` (which tracks `ctx[category]`) already provides the correct reactivity. Use a conditional ref pattern: `const cacheVersionForFiltered = (hasFilters || hasSorting) ? ctx.cacheVersion : cacheVersionRef.current;` where `cacheVersionRef` is a ref that never triggers re-renders.
- [ ] Run `npm test --filter base-dashboard` to verify all 319 tests pass
- [ ] Build the base-dashboard package: `npm run build --filter base-dashboard`

**Tests:**

No automated tests — justified because: this phase fixes hook memoization and dependency arrays — the behavioral contract is unchanged. The existing 319 base-dashboard tests validate that the optimistic update, cache management, and dashboard data flows work correctly. The fix is verified by the app loading without the render loop (manual verification in Phase 3) and all existing tests continuing to pass.

**Verification:**

- [ ] `npm test --filter base-dashboard` — all 319 tests pass
- [ ] `npm run build --filter base-dashboard` — builds without errors
- [ ] No TypeScript errors in modified files

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing (see Tests subsection above) — or no-tests justification accepted
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `fix(base-dashboard): stabilize render cycle for optimistic updates`
- [ ] Phase marked complete

---

### Phase 3: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- Dashboard loads without "Maximum update depth exceeded" or any console errors
- Theme syncs correctly from user preferences on page load (ThemeSyncer works)
- Filter preset editing works (optimistic updates apply immediately, API call fires after debounce)
- User preference toggle works (theme toggle, box visibility toggles)
- No render loop under any navigation path (switch tenants, navigate between pages, return to dashboard)
- All tests pass across the full monorepo

**Steps:**

- [ ] Remove all diagnostic `console.log`/`console.count` statements added in Phase 1 from: `DashboardDataContextProvider.tsx`, `useOptimisticUpdate.ts`, `useDashboardData.ts`, `useUserPreferences.ts`, `ThemeSyncer.tsx`
- [ ] Run `npm test --filter base-dashboard` — all tests pass
- [ ] Run full test suite: `npm test` — all 1838 tests pass
- [ ] `validate_config` on `filterPresets` and `userPreferences`
- [ ] Manual browser testing:
  - [ ] Dashboard loads without errors
  - [ ] Theme toggle works (light/dark/system)
  - [ ] Filter preset save applies optimistically (UI updates before API response)
  - [ ] User preference toggles work (stats panel visibility, etc.)
  - [ ] Navigate between pages — no render loops
  - [ ] Switch tenants — no render loops
  - [ ] Return to dashboard from a detail page — no render loops
- [ ] Commit cleanup: `chore(base-dashboard): remove diagnostic logging`
- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass
- [ ] MCP `validate_config` called on any touched configs
- [ ] MCP meta-schema reflects any new/removed config top-level keys (check `categoryConfigMetaSchema.ts`)
- [ ] No CLAUDE.md invariants violated
- [ ] Feature tested manually (golden path + edge cases)
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

## Documentation

| Change | Documentation location |
|---|---|
| Ref-based stabilization pattern in `useOptimisticUpdate` | `packages/base-dashboard/README.md` — add note in hooks section about ref-stabilization for context-injected callbacks |
| `cacheVersion` scoping change in `useDashboardData` (if applied) | `packages/base-dashboard/README.md` — document that `cacheVersion` only triggers filtered-cache consumers |

Documentation is added as a step within each relevant phase, not as a separate phase.

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | No testable logic — temporary diagnostic logs | N/A |
| Phase 2 | No new testable logic — memoization/deps fixes validated by existing 319 base-dashboard tests | Existing: `packages/base-dashboard/src/__tests__/*.test.ts` |
| Phase 3 | No new testable logic — cleanup + manual verification | N/A |

## Human Summary

**What and why:** The config-driven-optimistic-updates feature is fully built and all tests pass, but the app crashes on page load with an infinite re-render loop ("Maximum update depth exceeded"). The root cause is a cascade of unstable React identities: `cacheVersion` bumps trigger global effect re-fires, `useUserPreferences` creates new `preferences` objects on every render, `updatePreference`'s deps include the entire context object, and `useOptimisticUpdate`'s callbacks depend on functions that change identity on cache mutations. These instabilities feed back into each other, creating a loop.

**How the phases connect:**
- Phase 1 adds temporary console logging to confirm the exact re-render cascade path — the user runs the app and reports which logs fire in sequence.
- Phase 2 applies targeted fixes: ref-stabilize `useOptimisticUpdate` callbacks, memoize `preferences`, extract specific deps from `ctx`, and optionally narrow `cacheVersion` scope — all based on Phase 1 findings.
- Phase 3 removes diagnostic logs, runs full test suite, validates configs, and manually tests the dashboard end-to-end.

**End result:** The dashboard loads cleanly, optimistic updates work as designed, theme syncing works, and no render loops occur under any navigation path.

**Trade-offs:** Using refs to stabilize callback identities means the callbacks read the latest values via `.current` instead of closures — this is a standard React pattern but requires care to avoid stale reads in async code. The approach was chosen over restructuring the context because it's minimal and preserves the existing architecture.
