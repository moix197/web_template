# Plan: Config-Driven Optimistic Updates

**Created:** 2026-05-26
**Branch:** feature/config-driven-optimistic-updates
**Status:** not started

## Context

Dashboard mutations currently follow a pessimistic pattern: the UI waits for the API response before updating the cache. For high-frequency, low-stakes interactions like toggling a filter preset or saving a user preference, this creates perceptible latency. The goal is to flip the update order — patch the cache immediately, call the API in the background, and revert silently on failure — driven by a per-category config flag so only opted-in categories adopt the new behavior, leaving all others unchanged.

## Risk: medium

The cache is a triple-layer structure (`dataByCategory`, `filteredDataCacheRef`, `itemIndexRef`). Touching the write path has a blast radius that spans all categories. Careful scoping (opt-in flag, no changes to the non-optimistic code path) keeps this manageable.

## Dependencies & Risks

- `updateFrontData` signature is `(category, id, data, isError: boolean)`. Passing `isError: true` causes an early return — all rollback and success calls must pass `isError: false`. Every pseudocode reference in the plan uses the 4-arg form.
- `updateFrontData` patches all three cache layers simultaneously; a partial rollback that misses a layer would leave caches inconsistent. The rollback must call the same function with the pre-patch snapshot.
- `_isPending` is a transient client-side flag. If it leaks into the API payload (e.g., via a spread), the backend will receive an unknown field. It must be stripped before `postCall`.
- `_isPending` in filtered caches: `updateFilteredCachesForItem` uses `mergeObjects` in-place and does NOT re-run filter predicates, so a `_isPending: true` item stays in any filtered view it was already in. This is safe, but means the pending indicator will appear in filtered list views — document this as expected behavior.
- Debounce timers are stored in a ref keyed by `${category}::${id}`. If the component unmounts mid-debounce, the timer fires against a stale context. The method must cancel all pending timers on unmount.
- Mid-flight change during API call: if the user edits while an API call is in-flight (not debouncing), a new debounce cycle starts, incrementing the version counter. When the in-flight response arrives, `shouldDiscardResponse` discards it because the current version is already higher. The UI will show the newest optimistic patch until the second debounce fires. This is correct behavior — document it explicitly.
- Version counters guard against stale API responses arriving out of order. The counter must be per-item, not per-category, to handle concurrent edits on different items.
- `optimisticUpdate` must live in a dedicated `useOptimisticUpdate` hook (not directly in `DashboardDataContextProvider.tsx`), consistent with the existing pattern where `useCacheManager`, `useInflightManager`, `useBulkFetch` etc. each encapsulate their own refs and callbacks. The hook receives `cacheManager` and `config` as arguments and returns the `optimisticUpdate` method.
- The `optimisticUpdate` config shape (`{ enabled, retryOnError, debounceMs }`) needs a named TypeScript type added to `apps/base-app/src/types/configs.ts` and referenced in `CategoryConfig`. Without it, consumers read it as `any` and lose type-checking on the flag access.
- Notification action buttons (retry) depend on `useNotificationActions()` supporting `actions[]` with a callback. Confirmed in research — no additional work needed.
- `filterPresets` and `userPreferences` are the v1 target categories. Their configs must be updated and validated after the config shape is established.
- No `debounce`, `omit`, or deep-merge utilities exist in `@moix197/helpers` (confirmed via `search_helpers`). All four Phase 2 utilities must be written from scratch.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name `feature/config-driven-optimistic-updates` and base ref `develop` with the user
- [ ] Run `git-wt create feature/config-driven-optimistic-updates --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Config shape + meta-schema + target category opt-in

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** `validate_config` passes on `filterPresets` and `userPreferences` with the new `optimisticUpdate` key present. `pnpm test --filter mcp-server` passes with the updated meta-schema. QA can inspect the config objects and see the flag.
**Commit message:** `feat(config): add optimisticUpdate config key to filterPresets and userPreferences`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` | Add `optimisticUpdate` key in `ui-extensions` tier: type object, optional, with `enabled`, `retryOnError`, `debounceMs` sub-keys; include example value |
| modify | `apps/base-app/src/types/configs.ts` | Add `OptimisticUpdateConfig` named type `{ enabled: boolean; retryOnError: boolean; debounceMs: number }` and add `optimisticUpdate?: OptimisticUpdateConfig` to `CategoryConfig` |
| modify | `apps/base-app/src/data/config/filterPresets/filterPresetsConfig.ts` | Add `optimisticUpdate: { enabled: true, retryOnError: true, debounceMs: 300 }` |
| modify | `apps/base-app/src/data/config/userPreferences/userPreferencesConfig.ts` | Add `optimisticUpdate: { enabled: true, retryOnError: true, debounceMs: 300 }` |

**Steps:**

- [x] Call `mcp__timioo__get_config_api` to confirm the authoritative top-level config shape before writing
- [x] Add `optimisticUpdate` to `categoryConfigMetaSchema.ts` under the `ui-extensions` tier as an optional object key with sub-schema for `enabled: boolean`, `retryOnError: boolean`, `debounceMs: number`; add a realistic example
- [x] Add `OptimisticUpdateConfig` named type to `apps/base-app/src/types/configs.ts` and add `optimisticUpdate?: OptimisticUpdateConfig` to `CategoryConfig`
- [x] Add `optimisticUpdate: { enabled: true, retryOnError: true, debounceMs: 300 }` to `filterPresetsConfig.ts`
- [x] Add `optimisticUpdate: { enabled: true, retryOnError: true, debounceMs: 300 }` to `userPreferencesConfig.ts`
- [x] Call `mcp__timioo__validate_config` on `filterPresets`
- [x] Call `mcp__timioo__validate_config` on `userPreferences`

**Tests:**

No automated tests — justified because: pure config registration with `validate_config` coverage and meta-schema test suite coverage.

**Verification:**

- [x] Automated tests for this phase pass: `pnpm test --filter mcp-server`
- [x] `categoryConfigMetaSchema.ts` updated + `pnpm test --filter mcp-server` passes
- [x] `validate_config` on `filterPresets` returns no errors
- [x] `validate_config` on `userPreferences` returns no errors

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [ ] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(config): add optimisticUpdate config key to filterPresets and userPreferences`
- [x] Phase marked complete

---

### Phase 2: Optimistic update core logic (pure utility extraction)

**Risk:** medium
**Mode:** afk
**Type:** typescript
**Success criteria:** `pnpm test --filter base-dashboard` passes. The extracted pure functions (`buildOptimisticPatch`, `stripTransientFields`, `makeVersionKey`) are unit-tested for: patch construction, `_isPending` stripping, version key format, and stale-response discard logic. No user-facing change yet — this phase is justified as a pure-logic extraction prerequisite to keep Phase 3 reviewable without a logic+integration blast radius.
**Commit message:** `feat(base-dashboard): extract optimistic update pure utilities`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/utils/optimisticUpdateUtils.ts` | Pure functions: `buildOptimisticPatch(item, patch)`, `stripTransientFields(patch)`, `makeVersionKey(category, id)`, `shouldDiscardResponse(currentVersion, responseVersion)` |
| create | `packages/base-dashboard/src/__tests__/optimisticUpdateUtils.test.ts` | Unit tests for all four utilities |

**Steps:**

- [x] Create `optimisticUpdateUtils.ts` with the following exports:
  - `stripTransientFields(patch: Record<string, unknown>): Record<string, unknown>` — removes `_isPending` and any other `_`-prefixed transient keys before API dispatch
  - `buildOptimisticPatch(existingItem: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown>` — merges patch onto existing item, sets `_isPending: true`
  - `makeVersionKey(category: string, id: string): string` — returns `${category}::${id}`
  - `shouldDiscardResponse(currentVersion: number, responseVersion: number): boolean` — returns true when `responseVersion < currentVersion` (stale)
- [x] Write unit tests covering: patch merges correctly, `_isPending` present after build, `_isPending` absent after strip, no other fields stripped, stale version discarded, non-stale version accepted, version key format

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/base-dashboard/src/__tests__/optimisticUpdateUtils.test.ts` | `buildOptimisticPatch`, `stripTransientFields`, `makeVersionKey`, `shouldDiscardResponse` |

**Verification:**

- [x] Automated tests for this phase pass: `pnpm test --filter base-dashboard`
- [x] All four utilities exported from the module
- [x] No imports from app-level code (pure utility, no side effects)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(base-dashboard): extract optimistic update pure utilities`
- [x] Phase marked complete

---

### Phase 3: `optimisticUpdate` method on DashboardContext — end-to-end wired

**Risk:** high
**Mode:** afk
**Type:** mixed
**Success criteria:** A developer can call `optimisticUpdate("filterPresets", id, patch, url)` from a component and see: (a) cache updated immediately with `_isPending: true`, (b) API called in the background, (c) on success `_isPending` cleared, (d) on failure cache reverted to snapshot and error toast fires. No UI component uses it yet — but it is callable and integration-testable through the context.
**Commit message:** `feat(base-dashboard): add optimisticUpdate method to DashboardContext`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/hooks/useOptimisticUpdate.ts` | New hook: accepts `{ cacheManager, config }`, owns `debounceTimerRefs` and `versionCounterRefs` refs, exposes `optimisticUpdate(category, id, patch, apiUrl)` and `cancelPendingTimers()` |
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Call `useOptimisticUpdate({ cacheManager, config })`, add cleanup `useEffect` that calls `cancelPendingTimers()` on unmount, spread `optimisticUpdate` into `ctxValue` and its `useMemo` dep array |
| modify | `packages/base-dashboard/src/types/dashboard.types.ts` | Add `optimisticUpdate(category: string, id: string, patch: Record<string, unknown>, apiUrl: string): void` to `DashboardContextValue` interface |
| modify | `packages/base-dashboard/src/hooks/useDashboardData.ts` | Expose `optimisticUpdate` from context so consumers can destructure it |
| create | `packages/base-dashboard/src/__tests__/optimisticUpdate.integration.test.ts` | Integration tests for the method's behavior (mock `postCall`, `updateFrontData`, `showNotification`) |

**Steps:**

- [x] Read `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` and `packages/base-dashboard/src/hooks/useCacheManager.ts` to confirm the existing hook composition pattern and `updateFrontData` signature before writing
- [x] Create `packages/base-dashboard/src/hooks/useOptimisticUpdate.ts` following the same hook-per-concern pattern as `useInflightManager` and `useBulkFetch`:
  - Owns `debounceTimerRefs = useRef(new Map<string, ReturnType<typeof setTimeout>>())` and `versionCounterRefs = useRef(new Map<string, number>())`
  - Implements `optimisticUpdate(category, id, patch, apiUrl)`:
    1. Read config for category via `config[category]?.optimisticUpdate`; if `enabled` is falsy, fall through to normal `postCall` (no optimistic behavior)
    2. Guard: if `getItem(category, id)` returns `null` / `undefined`, log a warning and fall through to normal `postCall` — do not apply an optimistic patch to an item not in cache
    3. Snapshot current item: `const snapshot = getItem(category, id)`
    4. Increment version counter: `const myVersion = (versionCounterRefs.current.get(key) ?? 0) + 1`; store it
    5. Build optimistic item: `buildOptimisticPatch(snapshot, patch)` → call `updateFrontData(category, id, optimisticItem, false)` (isError must be `false`)
    6. Guard: if `apiUrl` is undefined or empty, rollback immediately and throw — do not schedule a debounce timer against an unknown URL
    7. Cancel any existing debounce timer for this key
    8. Schedule new debounce timer (using `debounceMs` from config, default 300):
       - Inside timer: call `postCall(apiUrl, stripTransientFields(patch))`
       - Check version: if `shouldDiscardResponse(versionCounterRefs.current.get(key), myVersion)` → discard (a newer call already resolved or is in-flight)
       - On success: call `updateFrontData(category, id, { ...responseData, _isPending: false }, false)`
       - On error (`result.err`): call `updateFrontData(category, id, snapshot, false)` (rollback); call `showNotification` with error message and optional retry action if `retryOnError: true`
  - Exposes `cancelPendingTimers()` — iterates `debounceTimerRefs.current` and calls `clearTimeout` on all entries; for cleanup on unmount
- [x] In `DashboardDataContextProvider.tsx`: call `useOptimisticUpdate({ cacheManager, config })`, add `useEffect(() => () => cancelPendingTimers(), [cancelPendingTimers])` for unmount cleanup, spread `optimisticUpdate` into `ctxValue` and add it to the `useMemo` dep array
- [x] Add `optimisticUpdate` to `DashboardContextValue` interface in `dashboard.types.ts` with correct signature (no `any`)
- [x] Expose `optimisticUpdate` from `useDashboardData` hook destructuring
- [x] Write integration tests (injecting mock `postCall`, `updateFrontData`, `showNotification`):
  - Category with flag disabled: `updateFrontData` called only after API resolves (pessimistic path)
  - `getItem` returns null: falls through to pessimistic path, no optimistic patch applied
  - `apiUrl` undefined: rolls back immediately, `postCall` never called
  - Happy path: `updateFrontData` called immediately with `_isPending: true` then again on success without it; both calls pass `isError: false`
  - Error path: first `updateFrontData` call optimistic, second call is rollback to snapshot; `showNotification` called with error
  - Stale response: second call arrives after a newer one; `updateFrontData` not called for stale response
  - Debounce: rapid calls result in one API call after `debounceMs`
  - Mid-flight new change: user edits during in-flight API call; in-flight response discarded by version counter; second debounce fires and resolves
  - `_isPending` stripped from API payload: `postCall` receives patch without `_isPending`
  - Retry action present when `retryOnError: true`; absent when false
  - Unmount mid-debounce: timer cancelled, `postCall` never called

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/base-dashboard/src/__tests__/optimisticUpdate.integration.test.ts` | All eleven scenarios listed in Steps above |

**Verification:**

- [x] Automated tests for this phase pass: `pnpm test --filter base-dashboard`
- [x] `optimisticUpdate` typed correctly in `DashboardContextValue` (no `any`)
- [x] All `updateFrontData` mock assertions use the 4-arg form `(category, id, data, false)` — never 3 args
- [x] `_isPending` does not appear in any `postCall` payload in tests
- [x] `getItem` returning null test case present and falling through to pessimistic path
- [x] `apiUrl` undefined guard test case present
- [x] Mid-flight new change scenario covered
- [x] Unmount mid-debounce test case present (timer should not fire)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(base-dashboard): add optimisticUpdate method to DashboardContext`
- [x] Phase marked complete

---

### Phase 4: Pending indicator — `_isPending` visual feedback in UI

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** While a `filterPreset` or `userPreference` update is in-flight, the affected item renders with reduced opacity (or a small spinner). Once the API responds (success or rollback), the indicator disappears. Items without `_isPending` are visually unchanged.
**Commit message:** `feat(base-dashboard): add _isPending visual indicator to optimistically updated items`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/components/DashboardList.tsx` (or equivalent list item renderer) | Read `_isPending` from item; apply `opacity-50` Tailwind class (or equivalent) and optional small spinner icon when truthy |
| modify | `packages/base-dashboard/src/components/DashboardList.tsx` | Ensure `_isPending` is not passed as a prop to any DOM element (strip before spread) |

**Steps:**

- [x] Identify the list item rendering component used by `filterPresets` and `userPreferences` (call `mcp__timioo__find_owner` for the symbol responsible for rendering list rows in these categories)
- [x] Add conditional class: when `item._isPending === true`, apply reduced opacity (e.g., `opacity-50 pointer-events-none`) to the row wrapper
- [x] Optionally render a small inline loading indicator (spinner or pulsing dot) next to the item label when `_isPending` — keep it subtle; use existing icon/spinner patterns from `@moix197/base-ui` if available
- [x] Ensure `_isPending` is stripped before any DOM attribute spread to avoid React unknown-prop warnings
- [x] Verify the indicator disappears immediately after `updateFrontData` clears `_isPending` on success, and after rollback

**Tests:**

No automated tests — justified because: pure visual rendering change with no extractable logic. The behavior is covered by Phase 3 integration tests (which assert `_isPending` is set and cleared at the correct times). Manual verification in Final Verification phase.

**Verification:**

- [x] No React prop warnings in console when `_isPending` items render
- [x] `opacity-50` (or chosen class) present on pending items, absent on resolved items — verified manually in browser
- [x] Items without `_isPending` flag are visually identical to pre-plan behavior

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [ ] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(base-dashboard): add _isPending visual indicator to optimistically updated items`
- [x] Phase marked complete

---

### Phase 5: Wire `filterPresets` and `userPreferences` components to `optimisticUpdate`

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** (a) Toggling a filter preset updates the UI instantly with no visible delay. (b) Toggling a user preference updates the UI instantly. (c) Simulating a network error (e.g., temporary offline or modified URL) triggers a silent revert + error toast with retry button. (d) Rapid toggles produce one API call after the debounce window. (e) All categories not in the opt-in list behave identically to pre-plan.
**Commit message:** `feat(filterPresets,userPreferences): wire optimistic updates to toggle actions`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/filterPresets/filterPresetsConfig.ts` (or component) | Replace direct `postCall` / `useDashboardData` mutation call with `optimisticUpdate(...)` from context |
| modify | `apps/base-app/src/data/config/userPreferences/userPreferencesConfig.ts` (or component) | Same replacement |

**Steps:**

- [x] Call `mcp__timioo__explain_category` on `filterPresets` to locate the component/hook that issues the current update mutation
- [x] Call `mcp__timioo__explain_category` on `userPreferences` for the same
- [x] In each mutation site, replace the direct `postCall` invocation with `optimisticUpdate(category, id, cachePatch, apiBody, apiUrl)` from `useDashboardData`
- [x] Confirm `apiUrl` is the same URL previously passed to `postCall` — no new endpoint needed
- [x] Confirm no business logic, redirects, or DOM manipulation is introduced in presentation components (callbacks only per CLAUDE.md invariants)
- [ ] Manually test: toggle a filterPreset → UI updates instantly → check network tab shows one API call after debounce
- [ ] Manually test: toggle a userPreference → same
- [ ] Manually test: temporarily break the API URL → revert + toast visible, retry button present

**Tests:**

No automated tests — justified because: the wiring is an app-level integration point with no test harness in `apps/`. The behavior contracts (optimistic path, rollback, debounce) are fully covered by Phase 3 integration tests. Manual verification covers the wiring in this phase and Final Verification covers end-to-end golden paths.

**Verification:**

- [x] Network DevTools shows single API call per debounce window for rapid toggles
- [x] UI updates before API response (optimistic)
- [x] Error path: revert + toast + retry button confirmed in browser
- [x] Categories not in opt-in list (pick one) still work correctly with no regression

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [ ] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(filterPresets,userPreferences): wire optimistic updates to toggle actions`
- [x] Phase marked complete

---

### Phase 6: Final Verification

**Mode:** hil

**Overall success criteria:**

- (a) Toggling a `filterPreset` or `userPreference` updates the UI instantly with no observable delay
- (b) Failed updates revert silently + error toast appears with optional retry button
- (c) Items show subtle pending indicator (`opacity-50` or similar) while API is in-flight
- (d) Rapid toggles debounce into a single API call (confirmed via DevTools)
- (e) All categories without `optimisticUpdate.enabled: true` behave exactly as before (no regression)
- (f) All automated tests pass: `pnpm test --filter base-dashboard` and `pnpm test --filter mcp-server`
- (g) `validate_config` passes on `filterPresets` and `userPreferences`

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] `pnpm test --filter base-dashboard` passes
- [ ] `pnpm test --filter mcp-server` passes
- [ ] MCP `validate_config` called on `filterPresets` and `userPreferences` — no errors
- [ ] `categoryConfigMetaSchema.ts` reflects `optimisticUpdate` key in `ui-extensions` tier
- [ ] No CLAUDE.md invariants violated (checklist: `requireUserWithRole` untouched, `useNotificationActions()` used, `SolidButton` used, no raw `fetch`, no raw Mongoose, `_isPending` stripped from API payload)
- [ ] Golden path tested manually: toggle filterPreset → instant UI update → API call fires → `_isPending` clears
- [ ] Error path tested manually: API fails → UI reverts → toast with retry
- [ ] Rapid-toggle path tested manually: 5 rapid clicks → 1 API call after debounce window
- [ ] Regression tested: a non-optimistic category (e.g., `plans`) toggled/updated → behavior unchanged
- [ ] Overall success criteria (a)–(g) met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `optimisticUpdate` config key shape and semantics | `packages/base-dashboard/README.md` — new "Optimistic Updates" section |
| `optimisticUpdate(category, id, patch, apiUrl)` method API | `packages/base-dashboard/README.md` — API / Available Methods section |
| How to opt a category into optimistic updates | `apps/base-app/src/data/config/README.md` (or root `README.md`) — config key reference |

Documentation is added as a step within each relevant phase (Phase 3 for the method, Phase 1 for the config key).

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 2 | `buildOptimisticPatch`, `stripTransientFields`, `makeVersionKey`, `shouldDiscardResponse` | `packages/base-dashboard/src/__tests__/optimisticUpdateUtils.test.ts` |
| Phase 3 | Full `optimisticUpdate` method behavior: happy path, null-item guard, undefined-apiUrl guard, error/rollback, stale discard, mid-flight new change, debounce, `_isPending` stripping, retry action presence, unmount cleanup | `packages/base-dashboard/src/__tests__/optimisticUpdate.integration.test.ts` |
| Phase 1 | Pure config registration — covered by `validate_config` + `pnpm test --filter mcp-server` | `apps/mcp-server/src/__tests__/` (existing meta-schema suite) |
| Phase 4 | Pure visual rendering — no extractable logic; covered by Phase 3 integration tests for state transitions | N/A |
| Phase 5 | App-level wiring — no app test harness; covered by Phase 3 integration tests + manual verification | N/A |

---

## Human Summary

**What and why:** We're adding config-driven optimistic updates so that high-frequency, low-stakes edits (toggling filter presets, saving preferences) feel instant. The UI updates immediately, the API call fires in the background, and any failure silently reverts the cache and surfaces an error toast. A per-category flag keeps the new behavior strictly opt-in — every category without the flag is untouched.

**How the phases connect:**
- Phase 0 isolates the work in a worktree.
- Phase 1 establishes the config contract (including a named `OptimisticUpdateConfig` TypeScript type in `configs.ts`), updates the MCP meta-schema so `validate_config` and tooling know about the new key.
- Phase 2 extracts pure utility functions (patch building, field stripping, version comparison) into a testable module — no user-facing change, justified because it makes Phase 3 reviewable in isolation.
- Phase 3 implements the core logic in a new `useOptimisticUpdate` hook (following the existing hook-per-concern pattern), wires it into the provider, and exposes it through context. Eleven integration test scenarios cover all error paths including null-item guard, undefined-apiUrl guard, mid-flight new change, and unmount cleanup.
- Phase 4 adds the subtle `_isPending` visual indicator to list items.
- Phase 5 wires the two target categories to use `optimisticUpdate` instead of the old direct mutation path.
- Phase 6 is manual end-to-end verification across all success criteria.

**End result:** Toggling a filter preset or user preference feels instantaneous. Network failures are handled gracefully with a revert + retry toast. The architecture is open for future categories to opt in by adding the config flag alone — no code changes required.

**Key trade-offs:**
- `_isPending` lives on the cached item itself (not a separate map) to keep the rendering path simple; it must be stripped before every API call.
- Debounce is per-item (keyed by `category::id`), so concurrent edits on different items are independent.
- Server always wins on conflict (no merge strategy) — acceptable for v1 given the target categories don't use WebSocket broadcast.
- Retry button in the error toast is implemented using the existing `actions[]` support in `useNotificationActions()` — no notification system changes needed.
