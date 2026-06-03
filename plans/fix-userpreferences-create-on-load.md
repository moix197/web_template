# Plan: Fix userPreferences POST /api/create on every dashboard load

**Created:** 2026-06-03
**Branch:** fix/userpreferences-create-on-load
**Status:** not started

## Context

On every `/dashboard/[tenantSlug]` load, `SectionBorder` triggers `onPersistState` via a `useEffect` that fires on mount. At mount time `useUserPreferences` has not yet resolved its data (`data === null`), so `hasDoc` is false and `updatePreference` takes the CREATE branch — POSTing to `/api/create`. The server-side `preventDuplicateCreate` guard correctly rejects the duplicate and returns a 500, which surfaces as an `unhandledRejection` in the browser. This causes dashboard load noise and pollutes error logs on every session start.

The fix is two-part: (A) move SectionBorder's controlled-mode persistence from the `useEffect` to the `handleOpenChange` event handler, and (B) guard `updatePreference` so it never calls the API while the data is still loading.

Note: A secondary "UserActivity metadata must be an object" 500 on the generic /create route is an independent activity-logging defect (meta field never set; validator rejects undefined). It is tracked separately and is NOT in scope here.

## Risk: medium

## Dependencies & Risks

- `applyDotPath` currently only sets values; adding deletion support is a net-new code path. Phase 1 includes a verification step that runs existing set-patch callers' test suite before adding the deletion branch, confirming no existing caller is broken by the new code path.
- `useDashboardData` does NOT expose an `isLoading` flag directly; `useUserPreferences` derives `isLoading` from `data === null`. This is already in place and can be relied upon — verified in Phase 3 Step 1.
- React StrictMode double-invoke: the fix must be StrictMode-safe. Tests must simulate the double-invoke pattern via `<React.StrictMode>` wrapper. The `hasMounted` ref is NOT relied upon for the controlled path; Phase 2 makes a concrete keep/remove decision for the uncontrolled path (see Phase 2 Steps).
- `updatePreference` currently accepts a plain patch object. Phase 3 extends its signature to accept the `BoxPatch` discriminated union; the step explicitly verifies all existing call sites in `DashboardWidgets.tsx` compile without a breaking interface change (the new union is a superset — old `{ path, value }` shape is the set-variant of `BoxPatch`).
- SectionBorder uncontrolled localStorage path must not regress — controlled mode changes are additive/subtractive within the controlled branch only.
- `preventDuplicateCreate` on the server is intentionally strict (unique index on userTenantId+tenantId). Do NOT weaken it; the client-side guard is the correct fix location.
- No config top-level key is added or removed by this plan — `categoryConfigMetaSchema.ts` does NOT need updating.

## Edge Cases

The following edge cases are explicitly handled in the phases below:

| Case | Handling |
|---|---|
| New user **opens** a box (no doc yet) | `updatePreference` returns at `if (isLoading) return;` on load; once resolved, opening = unset-patch; unset on absent key is a no-op (no create, no API call). Phase 3 has a dedicated test for this. |
| New user **closes** their first box (legitimate CREATE path) | `updatePreference` with `!isLoading && data.length === 0` → POST `/api/create` exactly once with the close-patch. Phase 3 test asserts doc created with `boxes: { <id>: false }` and no extra keys. |
| Concurrent toggles (two rapid clicks) | Both calls check `isLoading` (which is `false` once resolved) so both hit the update branch. The second call races but the server's update is idempotent — last-write-wins on the field. No duplicate create possible. Noted in Phase 3 as an accepted eventual-consistency edge case (not a data-correctness risk). |
| Toggle during the narrow `isLoading` window | `if (isLoading) return;` drops the call entirely — it is NOT queued. Phase 2 ensures SectionBorder never calls `onPersistState` on mount at all, so no toggle can arrive while loading unless the user physically clicks during the loading window; even then, the guard in `updatePreference` silently skips it (acceptable UX: the state is re-read from the server doc on next load). Phase 3 test: `updatePreference` with `data === null` → zero API calls. |
| `applyDotPath` deletion of a sibling key | Deletion traverses to the parent object and deletes only the leaf key; sibling keys on the same parent are untouched. Phase 1 test asserts sibling keys survive an unset-patch. |
| `applyDotPath` deletion collapses parent to undefined | Deletion removes only the leaf; if the parent object becomes empty (`{}`), it is left as an empty object — it is NOT pruned or set to `undefined`. Phase 1 test asserts empty parent remains `{}`. |
| Storing `true` accidentally | `buildBoxPatch(sectionId, true)` → `{ value: false }` (closed). `buildBoxPatch(sectionId, false)` → `{ unset: true }` (reopen). No code path produces `value: true`. Phase 1 test asserts both outputs. |

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name (`fix/userpreferences-create-on-load`) and base ref (`develop`) with the user
- [ ] Run `git-wt create fix/userpreferences-create-on-load --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Extend helpers — sparse patch primitives + unit tests

**Risk:** low
**Mode:** afk
**Type:** mixed
**Vertical-slice justification:** Phase 1 is a thin pure-helper foundation (no UI, no routes, no config). It is an allowed infrastructure exception: it introduces the `BoxPatch` type and `applyDotPath` deletion that Phases 2 and 3 both depend on, and it ships with its own complete unit tests. Without it neither Phase 2 nor Phase 3 has a testable artifact at the helper layer. This is the minimum pure-foundation exception.
**Success criteria:** A developer can call `buildBoxPatch(id, true)` to get a close-patch and `buildBoxPatch(id, false)` to get an unset-patch, and round-trip both through `applyDotPath` on a preferences object — the close-patch stores `false` at the key; the unset-patch removes the key; sibling keys survive; an empty parent stays `{}`; re-running on a nonexistent key is a no-op. All unit tests pass. No app or UI code is touched.
**Commit message:** `fix(helpers): extend buildBoxPatch for unset + applyDotPath deletion for sparse userPreferences boxes`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/userPreferencesBoxes.ts` | Extend `buildBoxPatch(sectionId, closed: boolean)` with a second param: `closed === true` → `{ path: "boxes.<sectionId>", value: false as const }`; `closed === false` → `{ path: "boxes.<sectionId>", unset: true as const }`. Add exported discriminated union `BoxPatch = { path: string; value: false } | { path: string; unset: true }`. Confirm `getBoxState` already returns `boxes[boxId] ?? true` — no change needed. |
| modify | `packages/helpers/src/index.ts` | Export `BoxPatch` type and updated `buildBoxPatch`. |
| modify | `packages/base-dashboard/src/hooks/useUserPreferences.ts` | Extend `applyDotPath` to support key deletion when the patch carries `unset: true` — traverse to the parent object and call `delete parent[leafKey]`. Only the leaf is removed; parent object and siblings are preserved. |
| create | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` | Unit tests (create if not already present, else extend). |
| create/extend | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` | `applyDotPath` deletion test cases (create file if not present, else extend). |

**Steps:**

- [ ] Run `npx turbo run test --filter=helpers && npx turbo run test --filter=base-dashboard` — baseline green before any changes; capture output so any pre-existing failures are noted
- [ ] Read `packages/helpers/src/userPreferencesBoxes.ts` in full; confirm `getBoxState` returns `boxes[boxId] ?? true` (sparse-safe, no changes needed)
- [ ] Read current `buildBoxPatch` signature — confirm it currently takes only `sectionId`; extend it with `closed: boolean` second param and return the correct discriminated variant
- [ ] Define and export the `BoxPatch` discriminated union type: `{ path: string; value: false } | { path: string; unset: true }`
- [ ] Implement `buildBoxPatch(sectionId, closed)`: `closed === true` → `{ path: "boxes.${sectionId}", value: false }`; `closed === false` → `{ path: "boxes.${sectionId}", unset: true }`
- [ ] Update `packages/helpers/src/index.ts` to export `BoxPatch` and updated `buildBoxPatch`
- [ ] Read `applyDotPath` in `packages/base-dashboard/src/hooks/useUserPreferences.ts`; confirm it currently only sets. Add a deletion branch: when the patch has `unset: true`, traverse to the parent object and `delete parent[leafKey]` — do not prune or nullify the parent object
- [ ] Write unit tests in `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts`:
  - `buildBoxPatch(id, true)` → `{ path: "boxes.main", value: false }` (no `true` stored)
  - `buildBoxPatch(id, false)` → `{ path: "boxes.main", unset: true }`
  - `getBoxState({ boxes: { main: false } }, "main")` → `false`
  - `getBoxState({ boxes: {} }, "main")` → `true` (absent = open)
  - `getBoxState({ boxes: { main: false } }, "other")` → `true` (sibling absent = open)
- [ ] Write unit tests for `applyDotPath` deletion in `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts`:
  - Apply set-patch → key present with value `false`; sibling key untouched
  - Apply unset-patch → target key removed; sibling key on same parent untouched
  - Apply unset-patch on empty `boxes: {}` → parent stays `{}`, not `undefined`
  - Apply unset-patch for nonexistent key → no error, object unchanged
  - Round-trip: set-patch then unset-patch → key absent (open state restored)
- [ ] Verify existing set-callers are unaffected: re-run `npx turbo run test --filter=base-dashboard` — the set-patch tests added above must all pass, confirming the existing set behavior is unchanged
- [ ] Update `packages/helpers/README.md` `API / Available Methods & Components` section: document updated `buildBoxPatch(sectionId, closed)` signature and `BoxPatch` type
- [ ] Run `npx turbo run test --filter=helpers` and `npx turbo run test --filter=base-dashboard` — all pass

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create/extend | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` | `buildBoxPatch` close→set-false / reopen→unset; no `true` value ever stored; `getBoxState` absent=open, false=closed, sibling-absent=open |
| create/extend | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` | `applyDotPath` deletion: leaf removed; sibling survives; empty parent stays `{}`; nonexistent key no-op; round-trip lossless |

**Verification:**

- [ ] Automated tests pass: `npx turbo run test --filter=helpers && npx turbo run test --filter=base-dashboard`
- [ ] No config top-level key added/removed — `categoryConfigMetaSchema.ts` unchanged, no meta-schema test run needed
- [ ] `getBoxState` confirmed sparse-safe (absent = open, `false` = closed) via passing tests
- [ ] Existing set-callers unaffected: set-patch tests pass alongside new deletion tests

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (helpers README)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `fix(helpers): extend buildBoxPatch for unset + applyDotPath deletion for sparse userPreferences boxes`
- [ ] Phase marked complete

---

### Phase 2: SectionBorder — event-driven controlled persist + StrictMode tests

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Success criteria:** Toggling a controlled SectionBorder calls `onPersistState` exactly once on the user interaction (`handleOpenChange`). On mount — including under a simulated React StrictMode double-effect — `onPersistState` is never called. The uncontrolled localStorage path is unchanged and its tests still pass.
**Commit message:** `fix(base-ui): move SectionBorder controlled persist to handleOpenChange; remove effect-driven write for controlled mode`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/src/components/borders/SectionBorder.tsx` | In the controlled branch: remove the `onPersistState` call from the `useEffect`; add `onPersistState(sectionId, open)` call inside `handleOpenChange` immediately after `setIsExpanded(open)`. `hasMounted` ref: if the uncontrolled localStorage effect still uses it to suppress the initial write, keep it and leave the uncontrolled branch unchanged; if the uncontrolled path also writes on every toggle (not just mount), remove `hasMounted` entirely — this is determined in the first read step and the decision is recorded in the step below. SectionBorder remains a pure callback component: no business logic, no redirects, no DOM manipulation beyond the toggle itself. |
| create/extend | `packages/base-ui/src/__tests__/SectionBorder.test.tsx` | Add controlled-mode persist tests. |

**Steps:**

- [ ] Read `SectionBorder.tsx` fully; map the controlled vs uncontrolled branches, `hasMounted` ref usage, the effect body, and `handleOpenChange`
- [ ] Record decision on `hasMounted`: if the uncontrolled path uses `hasMounted` to skip the effect on initial mount (preventing a write when the component first renders with a default-open state), keep it for the uncontrolled path unchanged. If `hasMounted` is ONLY used to guard the controlled `onPersistState` call in the effect, remove it entirely since the controlled call is moving to `handleOpenChange`. Write the decision as a comment in the plan before proceeding.
- [ ] Confirm the controlled gate: `persistState === true && sectionId && getPersistedState && onPersistState`; uncontrolled fallback uses `getLocalStorage`/`setLocalStorage` (from `@moix197/helpers`) directly in the effect — not raw `localStorage`
- [ ] In the effect: remove `onPersistState` call from the controlled branch. The uncontrolled branch (localStorage write) is untouched
- [ ] In `handleOpenChange`: after `setIsExpanded(open)`, add: `if (sectionId && onPersistState && persistState) { onPersistState(sectionId, open); }`
- [ ] Confirm SectionBorder has no business logic after the change: it calls `onPersistState(sectionId, open)` — the callback decides what to do with that information. No direct hook calls, no service imports, no redirects.
- [ ] Write / extend `packages/base-ui/src/__tests__/SectionBorder.test.tsx`:
  - Controlled: `onPersistState` NOT called on mount
  - Controlled: `onPersistState` NOT called when callback identity changes (re-render with new ref)
  - Controlled: `onPersistState` called exactly once when user triggers toggle (simulate click)
  - Controlled + StrictMode: wrap in `<React.StrictMode>` — `onPersistState` called 0 times on mount; exactly 1 time on toggle
  - Uncontrolled: localStorage write still fires on toggle (spy on `setLocalStorage` from `@moix197/helpers`); `onPersistState` not called (never passed)
- [ ] Update `packages/base-ui/README.md` `API / Available Methods & Components` section: document that `onPersistState` fires on user interaction (not on mount); note the controlled vs uncontrolled modes
- [ ] Run `npx turbo run test --filter=base-ui` — all pass

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create/extend | `packages/base-ui/src/__tests__/SectionBorder.test.tsx` | Controlled persist fires only on toggle (not mount, not callback-identity change, not StrictMode double-effect); uncontrolled localStorage path unchanged; `onPersistState` is never called with business logic — only `(sectionId, open)` args |

**Verification:**

- [ ] Automated tests pass: `npx turbo run test --filter=base-ui`
- [ ] No config top-level key added/removed — meta-schema unchanged
- [ ] Uncontrolled localStorage path regression-free (confirmed by uncontrolled test case passing)
- [ ] `hasMounted` decision recorded in Steps above and dead code (if any) removed

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (base-ui README)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `fix(base-ui): move SectionBorder controlled persist to handleOpenChange; remove effect-driven write for controlled mode`
- [ ] Phase marked complete

---

### Phase 3: useUserPreferences sparse + skip-while-loading + DashboardWidgets wiring

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Success criteria:** Refreshing the dashboard produces zero POST /api/create requests. Closing a box calls `updatePreference` → PATCH/update with `{ path: "boxes.<id>", value: false }`. Re-opening a box calls `updatePreference` → unsets that key (sparse, key absent). New user opening a box (no doc): no API call (open = absent = no-op). New user closing their first box: exactly one POST /api/create with `boxes: { <id>: false }` and no extra keys. A toggle during the loading window is silently dropped (not queued). Cross-device: a second browser reflects the same states from the server doc.
**Commit message:** `fix(base-dashboard): skip updatePreference while loading; sparse close/reopen wiring in DashboardWidgets`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useUserPreferences.ts` | In `updatePreference`: add `if (isLoading) return;` as the first statement. Refactor create branch to `if (!isLoading && data.length === 0)` and update branch to `else` (or `if (!isLoading && data.length > 0)`). Extend the function signature to accept `BoxPatch` (discriminated union from Phase 1) in addition to the existing plain patch — the set-variant `{ path, value }` is backward compatible; the unset-variant `{ path, unset: true }` routes to `applyDotPath` deletion before writing back. Confirm all existing `DashboardWidgets.tsx` call sites compile without changes to their argument shape. |
| modify | `packages/base-dashboard/src/components/DashboardWidgets.tsx` | Update the `onPersistState` handler: call `buildBoxPatch(sectionId, !isOpen)` to produce the correct `BoxPatch`; pass it directly to `updatePreference`. Import `buildBoxPatch` and `BoxPatch` from `@moix197/helpers`. No business logic added to `DashboardWidgets` — it remains a thin wiring layer. |
| create/extend | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` | Add / extend test cases covering guards and sparse behavior. |

**Steps:**

- [ ] Read `packages/base-dashboard/src/hooks/useUserPreferences.ts` in full; confirm `isLoading = data === null` and `hasDoc = !isLoading && data.length > 0` are present; note current `updatePreference` signature
- [ ] Add `if (isLoading) return;` as the first statement in `updatePreference` — toggle during loading window is silently dropped
- [ ] Refactor create branch condition to `if (!isLoading && data.length === 0)` and update branch to `else` (or `if (!isLoading && data.length > 0)`) for clarity
- [ ] Extend `updatePreference` signature to `(patch: BoxPatch)` — the existing `{ path, value }` callers already conform to the set-variant; verify this by checking TypeScript compiles without error at `DashboardWidgets.tsx` call sites
- [ ] Add unset routing in `updatePreference`: when `patch.unset === true`, call `applyDotPath` with deletion on the current preferences object before writing back; when `patch.value !== undefined`, use the existing set path
- [ ] Read `packages/base-dashboard/src/components/DashboardWidgets.tsx`; understand the current `onPersistState` → `buildBoxPatch` → `updatePreference` chain
- [ ] Update `DashboardWidgets.tsx`: change `buildBoxPatch` call to `buildBoxPatch(sectionId, !isOpen)`; pass resulting `BoxPatch` to `updatePreference`; no other logic changes
- [ ] Write / extend `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts`:
  - `updatePreference` with `isLoading = true` (`data === null`) → zero API calls, returns immediately
  - New user **opens** a box (`data = []`, unset-patch) → unset on absent key is a no-op → zero API calls (no create for an open); fixture includes `tenantId` + `userTenantId`
  - New user **closes** first box (`data = []`, close-patch `{ value: false }`) → exactly one POST `/api/create`; created doc has `boxes: { <id>: false }` and no extra keys; fixture includes `tenantId` + `userTenantId`
  - Existing doc: close-patch → PATCH `/api/update`, not create; fixture includes `tenantId` + `userTenantId`
  - Existing doc: unset-patch → PATCH `/api/update`; resulting `boxes` object has the key removed; sibling keys untouched
  - Idempotency: two sequential close-patches when doc exists → exactly two PATCH calls (both updates), zero POST create calls
  - All fixtures include `tenantId` and `userTenantId` per CLAUDE.md
- [ ] Update `packages/base-dashboard/README.md` `API / Available Methods & Components`: document `updatePreference` skip-while-loading behavior, `BoxPatch` type, and sparse storage contract (closed = `false`, open = key absent, open with no doc = no-op)
- [ ] Run `npx turbo run test --filter=base-dashboard` — all pass

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create/extend | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` | Skip-while-loading (zero calls); new user open = no-op (zero calls); new user first-close = one POST create; existing-doc close = PATCH; existing-doc reopen = PATCH with key removed; idempotency; tenantId+userTenantId in all fixtures |

**Verification:**

- [ ] Automated tests pass: `npx turbo run test --filter=base-dashboard`
- [ ] TypeScript compiles: existing `DashboardWidgets.tsx` call sites accept the new `BoxPatch` signature without any argument changes
- [ ] No config top-level key added/removed — meta-schema unchanged
- [ ] `validate_config` not required (no config file touched)
- [ ] `preventDuplicateCreate` server guard is unchanged — confirmed by code review

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (base-dashboard README)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `fix(base-dashboard): skip updatePreference while loading; sparse close/reopen wiring in DashboardWidgets`
- [ ] Phase marked complete

---

### Phase 4: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- Dashboard loads without any POST `/api/create` requests in the Network tab
- No 500 "A preferences document already exists" errors in server logs on page load
- Closing a SectionBorder box: one PATCH `/api/update` request; document `boxes.<id>` = `false`
- Re-opening a SectionBorder box: one PATCH `/api/update` request; `boxes.<id>` key absent in document
- Second browser session reflects the same box states (cross-device sync via server doc)
- New user opening a box: zero API calls (no doc created for an open action)
- New user closing their first box: one POST `/api/create` with `boxes: { <id>: false }` only, followed by PATCH on subsequent closes
- Toggle during loading window: silently dropped (confirmed by observing zero API calls when toggling before the loading spinner disappears)
- All test suites pass: `npx turbo run test --filter=helpers && npx turbo run test --filter=base-ui && npx turbo run test --filter=base-dashboard`
- No CLAUDE.md invariants violated; `preventDuplicateCreate` on the server is unchanged; SectionBorder remains callback-only

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] Run all tests: `npx turbo run test --filter=helpers && npx turbo run test --filter=base-ui && npx turbo run test --filter=base-dashboard`
- [ ] MCP `validate_config` called on `userPreferences` config to confirm no unintended schema drift (informational; no changes expected)
- [ ] Confirmed no config top-level key added or removed; `categoryConfigMetaSchema.ts` is unchanged
- [ ] No CLAUDE.md invariants violated (SectionBorder generic/callback-only, no raw fetch, useDashboardData used, getLocalStorage/setLocalStorage used in uncontrolled path, no weakening of preventDuplicateCreate)
- [ ] Manual golden path: open dashboard → Network tab → confirm zero POST /api/create; close a box → one PATCH; reopen → one PATCH; verify sparse doc in DB (only `false` values, no `true`); open in second browser → same state
- [ ] Manual new-user edge case: new user tenant with no userPreferences doc → open a box → zero API calls → close first box → one POST create → inspect DB doc for `boxes: { <id>: false }` and no extra keys
- [ ] Manual loading-window edge case: throttle network to Slow 3G; click a box toggle immediately on load before data resolves → confirm zero API calls during the loading window; confirm one PATCH after data resolves on the NEXT toggle
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| Updated `buildBoxPatch(sectionId, closed)` signature and `BoxPatch` type | `packages/helpers/README.md` — API / Available Methods & Components |
| SectionBorder controlled-mode persist contract (fires on toggle, not mount) | `packages/base-ui/README.md` — API / Available Methods & Components |
| `updatePreference` skip-while-loading + sparse storage contract + `BoxPatch` signature | `packages/base-dashboard/README.md` — API / Available Methods & Components |

Documentation is added as a step within each relevant phase.

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `buildBoxPatch` close→false / reopen→unset; no `true` stored; `getBoxState` sparse reads | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` |
| Phase 1 | `applyDotPath` deletion: leaf removed; sibling survives; empty parent stays `{}`; nonexistent key no-op; round-trip lossless | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` |
| Phase 2 | SectionBorder controlled persist fires only on toggle; StrictMode double-effect safety; uncontrolled localStorage regression; callback-only contract | `packages/base-ui/src/__tests__/SectionBorder.test.tsx` |
| Phase 3 | Skip-while-loading; new-user-open = no-op; new-user-first-close = one POST create; existing-doc close = PATCH; existing-doc reopen = PATCH with key removed; idempotency; tenantId+userTenantId in all fixtures | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` |

---

## Human Summary

**What and why:** On every dashboard load, SectionBorder was persisting box state via a `useEffect` that fired during mount — before `useUserPreferences` had loaded the user's doc. Since `hasDoc` was false at that moment, the hook always hit the CREATE path, which the server rejected with a 500 duplicate-create error. This caused noisy errors on every session.

**How the phases connect:**
- Phase 1 lays a thin pure-helper foundation in `@moix197/helpers`: a sparse-capable `buildBoxPatch` expressing both "store closed" and "remove this key" (reopen), plus `applyDotPath` deletion. No UI touched; fully unit-tested. Justified as an allowed infrastructure exception because both Phase 2 and Phase 3 depend on it and it has zero user-facing surface on its own.
- Phase 2 fixes the trigger point: SectionBorder now calls `onPersistState` only when the user actually clicks (event-driven), never on mount or effect-cycle. StrictMode-safe by design. Uncontrolled localStorage path untouched. `hasMounted` decision made concretely in Phase 2 Steps.
- Phase 3 wires Phase 1 + Phase 2 together: `useUserPreferences` skips all API calls while loading and drops loading-window toggles (not queued); `DashboardWidgets` passes the correct sparse patch (close → set false, reopen → unset key). New-user-opens-a-box is an explicit no-op. The `updatePreference` signature extension is backward-compatible so existing call sites compile unchanged.
- Phase 4 is manual end-to-end sign-off: no spurious POSTs on load, correct persistence on interaction, new-user edge cases verified, cross-device sync verified.

**End result:** Dashboard loads quietly. Box close/open persists server-side with a minimal sparse doc (only deviations from the default-open state stored — no `true` values ever written). A new user's first close is the only legitimate CREATE; every subsequent change is an UPDATE; opening a box with no doc is a no-op. The server-side duplicate guard remains intact and unweakened.

**Trade-offs:** Keeping persistence server-side (not localStorage) is a hard requirement for cross-device sync. The sparse storage model (store only closed boxes) keeps the doc minimal and makes the default-open state implicit, avoiding the need to migrate existing documents. Concurrent rapid toggles are an accepted eventual-consistency edge case — last write wins at the field level, which is correct behavior for a UI preference.
