# Plan: Persist Category-Page SectionBorder Boxes to userPreferences DB

**Created:** 2026-06-05
**Branch:** fix/userpreferences-create-on-load
**Status:** not started

## Context

Category pages have collapsible SectionBorder boxes (the "… data" form box in
GeneralTab and the outer/inner group boxes in ArrayList) that today fall back to
localStorage for persistence. The `userPreferences` config already supports
sparse box state (closed boxes stored as `{ path: "boxes.<id>", value: false }`;
absent = open), and `DashboardWidgets` already wires this up for widget boxes.
Category-page boxes have never been connected.

The problem: `SectionBorder` seeds `isExpanded` once on mount via
`useState(getInitialState)`. In controlled mode the preferences doc has not
loaded yet, so `getPersistedState` returns the default-open value — a box that
is CLOSED in the DB renders OPEN and never self-corrects.

This plan fixes the load-time re-sync bug inside `SectionBorder`, creates a
`PersistentSection` thin wrapper that calls `useUserPreferences` directly
(no new provider; the existing `useDashboardData` inflight-dedup layer means
one GET per tenant per session regardless of how many boxes are on the page),
and swaps the two affected call sites in `GeneralTab` and `ArrayList`.

## Risk: low

The fix is additive inside `SectionBorder` (early-return for uncontrolled paths,
value-keyed effect). `PersistentSection` is a new component; existing call sites
are untouched. The two converted call sites swap one component for another with
identical visible props. localStorage data is abandoned (controlled mode bypasses
it); orphaned keys are harmless.

## Dependencies & Risks

- `useUserPreferences` must be available in the worktree (confirmed — exists in
  `packages/base-dashboard/src/hooks/useUserPreferences.ts`).
- `getBoxState` / `buildBoxPatch` must be exported from `@moix197/helpers`
  (confirmed — exported from `packages/helpers/index.ts`).
- `SectionBorder` types (`SectionBorderProps`, `BadgeConfig`, `HeaderAction`)
  are exported from the source file but NOT re-exported from
  `packages/base-ui/index.ts` — Phase 1 fixes this.
- `PersistentSection` will be exported from `packages/base-dashboard/index.ts`
  — Phase 1 adds the export.
- `sectionId` values must be globally unique per user/tenant (flat map in DB).
  Composite keys (`${parentCategory}_${category}`, etc.) must not collide across
  different pages. Responsibility falls on call sites — documented in README.
- Terminal/completed GROUP boxes will now default OPEN (sparse model cannot
  encode "default-closed + user has not yet toggled"). The existing
  `defaultExpanded={!isTerminalStatus(group.groupKey)}` prop flows through to
  `SectionBorder` but is inert in controlled mode (only used by the uncontrolled
  localStorage fallback). Accepted trade-off.
- `RelatedItemList.tsx` SectionBorders are non-collapsible — out of scope.
- No migration needed; old localStorage keys are harmless orphans.
- No config top-level key added → no `categoryConfigMetaSchema.ts` change,
  no `validate_config` needed.

---

## Phases

### Phase 0: Confirm worktree

**This phase is always first. No exceptions.**

**Steps:**

- [x] Verify the worktree already exists at
      `C:\proyectos\web_template--fix--userpreferences-create-on-load` on branch
      `fix/userpreferences-create-on-load`. (The worktree was created before this
      plan was written — no `git-wt create` needed.)
- [x] Confirm the branch is clean and at the correct base commit. (clean, at `8cc50bb`)

---

### Phase 1: Re-sync fix + PersistentSection + wire GeneralTab data box

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** Collapse the "… data" box on any category detail page,
reload the page (or open the same page on a second browser/device) — the box
stays collapsed. No localStorage write occurs in controlled mode. Open it again
and reload — it stays open. DashboardWidgets boxes are unaffected.
**Commit message:** `fix(base-ui): re-sync SectionBorder on preferences load; add PersistentSection; wire GeneralTab data box`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/src/components/borders/SectionBorder.tsx` | Add load-time re-sync `useEffect` keyed on `persistedValue` (boolean); early-returns when `persistedValue === null` (uncontrolled path untouched) |
| modify | `packages/base-ui/index.ts` | Re-export `SectionBorderProps`, `BadgeConfig`, `HeaderAction` types |
| create | `packages/base-dashboard/src/components/PersistentSection.tsx` | Thin wrapper: calls `useUserPreferences()`, builds `getPersistedState`/`onPersistState` callbacks, renders `<SectionBorder persistState sectionId getPersistedState onPersistState ...rest>` |
| modify | `packages/base-dashboard/index.ts` | Export `PersistentSection` and `PersistentSectionProps` |
| modify | `packages/base-dashboard/src/components/tabs/GeneralTab.tsx` | Replace the `<SectionBorder ... pageKey={...}>` at ~L78 (the `formValues?.length>0 && !hideForm` collapsible box) with `<PersistentSection sectionId={`${parentCategory}_${category}`} ...>` |
| create | `packages/base-ui/src/__tests__/SectionBorder.resync.test.tsx` | Re-sync unit tests (see Tests below) |
| create | `packages/base-dashboard/src/__tests__/PersistentSection.test.tsx` | PersistentSection unit tests (see Tests below) |
| modify | `packages/base-ui/README.md` | Document SectionBorder controlled-mode re-sync behaviour |
| modify | `packages/base-dashboard/README.md` | Document PersistentSection (purpose, globally-unique sectionId, no-provider rationale, sparse/default-open behaviour) |

**Steps:**

- [x] **SectionBorder re-sync fix** (`packages/base-ui/src/components/borders/SectionBorder.tsx`):
  - Derive persisted boolean during render (after the `isControlledPersistence`
    declaration):
    ```ts
    const persistedValue = isControlledPersistence
      ? getPersistedState!(sectionId!)
      : null;
    ```
  - Add a `useEffect` AFTER the existing `useState(getInitialState)` line:
    ```ts
    useEffect(() => {
      if (persistedValue === null) return;
      setIsExpanded(persistedValue);
    }, [persistedValue]);
    ```
  - **Why value-keyed (not callback-keyed):** When the user toggles the box,
    `onPersistState` fires and `preferences` in the store updates — but it
    updates to the NEW value, so `getPersistedState(sectionId)` now returns the
    same boolean that `isExpanded` was just set to. The effect dependency
    (`persistedValue`) is unchanged, so the effect does NOT re-run and does NOT
    clobber the user's click. Contrast with a callback-keyed dependency: a new
    render (e.g., from the `useDashboardData` update) would produce a new
    function reference and retrigger the effect even though the value is the same,
    silently overwriting the toggle result.
  - **Why it correctly re-syncs after async doc resolves:** On first mount the
    preferences doc has not loaded; `getBoxState` returns the default `true`
    (open), which matches `useState(getInitialState)` — no effect run. Once the
    fetch completes, `preferences` updates and `getPersistedState(sectionId)`
    may now return `false` (box was closed). `persistedValue` transitions
    `true → false`, the effect fires once, and `setIsExpanded(false)` corrects
    the rendered state. Subsequent renders with the same `false` value do not
    retrigger the effect.
  - **StrictMode:** React double-invokes the effect in development (mount →
    cleanup → remount). Both invocations pass the same `persistedValue`, so
    `setIsExpanded` is called with the same argument twice — idempotent and safe.
  - **Uncontrolled usages:** `persistedValue === null` → early-return on every
    render; the localStorage path is entirely unaffected. Any `SectionBorder`
    without `persistState`/`getPersistedState`/`onPersistState` props behaves
    identically to today.

- [x] **base-ui barrel type exports** (`packages/base-ui/index.ts`):
  - Add: `export type { SectionBorderProps, BadgeConfig, HeaderAction } from "./src/components/borders/SectionBorder";`

- [x] **Create PersistentSection** (`packages/base-dashboard/src/components/PersistentSection.tsx`):
  - Import `useUserPreferences` from the local hooks path.
  - Import `SectionBorder`, `SectionBorderProps` from `@moix197/base-ui`.
  - Import `getBoxState`, `buildBoxPatch` from `@moix197/helpers`.
  - Define `PersistentSectionProps` as `Omit<SectionBorderProps, 'getPersistedState' | 'onPersistState' | 'persistState'> & { sectionId: string }` (sectionId required).
  - Component body:
    - Call `const { preferences, updatePreference, isLoading } = useUserPreferences();`
    - Build `getPersistedState = (id: string) => getBoxState(preferences, id)`.
    - Build `onPersistState = (id: string, isOpen: boolean) => { if (isLoading) return; updatePreference(buildBoxPatch(id, !isOpen)); }`.
    - Render `<SectionBorder persistState sectionId={sectionId} getPersistedState={getPersistedState} onPersistState={onPersistState} {...rest} />`.

- [x] **base-dashboard barrel export** (`packages/base-dashboard/index.ts`):
  - Add: `export { PersistentSection } from "./src/components/PersistentSection";`
  - Add: `export type { PersistentSectionProps } from "./src/components/PersistentSection";`

- [x] **Wire GeneralTab data box** (`packages/base-dashboard/src/components/tabs/GeneralTab.tsx`):
  - Import `PersistentSection` from `@moix197/dashboard` (or relative path within the package).
  - Replace the `<SectionBorder>` at ~L78 (the `formValues?.length > 0 && !hideForm` collapsible box):
    - Remove `pageKey` prop.
    - Change element to `<PersistentSection`.
    - Add `sectionId={`${parentCategory}_${category}`}`.
    - Keep all other props (`className`, `collapsible`, `title`) unchanged.
  - Leave the three non-collapsible `<SectionBorder>` usages in this file untouched.

- [x] **Write SectionBorder re-sync tests** (`packages/base-ui/src/__tests__/SectionBorder.resync.test.tsx`):
  - **(a) Re-sync flips box to persisted-closed after mount:** render in controlled
    mode with `getPersistedState` initially returning `true` (doc not yet loaded),
    then rerender with `getPersistedState` returning `false` (doc loaded, box was
    closed). Assert the rendered expand control reflects `false` (closed). Confirms
    the re-sync effect fires on value transition.
  - **(b) Re-sync does NOT clobber a user toggle:** render in controlled mode;
    user triggers toggle (simulating `onPersistState` updating preferences so
    `getPersistedState` now returns `true`); rerender with `getPersistedState`
    returning the same `true` that was just set. Assert `setIsExpanded` is NOT
    called a second time (value unchanged → effect skips). Confirms no in-flight-
    toggle clobber.
  - **(c) Uncontrolled path unchanged:** render without `persistState` prop;
    assert localStorage-based expansion behaves as before and the re-sync effect
    never fires (no controlled callbacks provided).
  - **(d) StrictMode double-invoke:** wrap render in `<StrictMode>`; assert final
    expand state equals `persistedValue` and no duplicate side-effects from the
    double-invoke.

- [x] **Write PersistentSection tests** (`packages/base-dashboard/src/__tests__/PersistentSection.test.tsx`):
  - Mock `@moix197/base-ui` SectionBorder to capture props. Include `tenantId`
    and `userTenantId` in the mock `useUserPreferences` return value (CLAUDE.md
    DI-mock requirement).
  - Mock `@moix197/helpers` `getBoxState` / `buildBoxPatch`.
  - Mock `useUserPreferences` (same pattern as existing `useUserPreferences.test.ts`).
  - **(d) PersistentSection renders SectionBorder with correct wired props:**
    assert `persistState=true`, correct `sectionId`, and that `getPersistedState`
    and `onPersistState` are functions (not undefined).
  - **(d) Toggle calls updatePreference with buildBoxPatch output, not on mount:**
    invoke the captured `onPersistState(id, false)` callback explicitly (not from
    a mount side-effect). Assert `updatePreference` called once with
    `buildBoxPatch(id, true)`. Assert `updatePreference` was NOT called before the
    explicit invocation (no mount side-effect).
  - **(d) isLoading guard:** set `useUserPreferences` to return `isLoading=true`;
    invoke `onPersistState`; assert `updatePreference` NOT called.
  - **(d) StrictMode 0/1:** wrap in `<StrictMode>`; assert `updatePreference`
    called 0 times on mount, exactly 1 time after one explicit `onPersistState`
    call — confirming StrictMode double-invoke does not produce phantom writes.

- [x] **Update base-ui README** (`packages/base-ui/README.md`):
  - Add section: "SectionBorder — controlled-mode load-time re-sync". Explain:
    preferences may not be loaded at mount time; `SectionBorder` corrects `isExpanded` once `getPersistedState`'s return value transitions; the effect never fires when the value is unchanged (no in-flight-toggle clobbering); uncontrolled (localStorage) path is unaffected.

- [x] **Update base-dashboard README** (`packages/base-dashboard/README.md`):
  - Add section: "`PersistentSection`". Cover: purpose (DB-backed collapsible section, avoids localStorage); required globally-unique `sectionId` (flat DB map per user+tenant — collisions cause boxes to share state); no-provider rationale (useDashboardData inflight-dedup means one GET per tenant regardless of box count); sparse/default-open behaviour (only closed boxes stored; absent key = open); accepted trade-off on terminal-status group boxes defaulting open.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/base-ui/src/__tests__/SectionBorder.resync.test.tsx` | Re-sync on preferences load; no clobber of in-flight toggle; StrictMode; uncontrolled path unchanged |
| create | `packages/base-dashboard/src/__tests__/PersistentSection.test.tsx` | Callback wiring; toggle fires `updatePreference`; no mount side effects; `isLoading` guard; StrictMode |

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard` (base-ui 42, base-dashboard incl. PersistentSection 7 — all green)
- [x] No config top-level key added → no `categoryConfigMetaSchema.ts` change needed
- [ ] **Vertical-slice acid test (Phase 1 alone is fully exercisable end-to-end):** (manual — deferred to Phase 3 / user)
  - [ ] Open any category detail page (e.g., `/tenants/[id]/categories/[cat]/[itemId]`).
  - [ ] Collapse the "… data" form box → reload → box stays collapsed (DB write confirmed in Network tab as PATCH/PUT to userPreferences; no localStorage key written in Application tab).
  - [ ] Expand it again → reload → stays expanded.
  - [ ] `DashboardWidgets` boxes on the home page are unaffected (open a widget, verify its state still persists independently).
  - [ ] Phase 2 is NOT required for this acid test; ArrayList boxes still use localStorage in Phase 1 and that is acceptable.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (base-ui README + base-dashboard README)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(base-ui): re-sync SectionBorder on preferences load; add PersistentSection; wire GeneralTab data box`
- [ ] Phase marked complete

---

### Phase 2: Wire ArrayList outer and inner group boxes

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** Collapse an ArrayList section-title box or a group box on
any category list page; reload — box stays collapsed (DB, cross-device). Group
boxes default open (terminal-status auto-collapse no longer applies; accepted
trade-off). Collapsing one group box does not affect other groups (composite keys
are unique per group).
**Commit message:** `fix(base-dashboard): persist ArrayList outer and group SectionBorders to userPreferences`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/components/lists/ArrayList.tsx` | Replace outer `<SectionBorder>` (~L350) and inner group `<SectionBorder>` (~L364) with `<PersistentSection>` using composite sectionId strings; remove `pageKey` props |

**Steps:**

- [ ] **Import PersistentSection** in `ArrayList.tsx`:
  - Add `PersistentSection` to the import from `@moix197/dashboard` (or use
    relative path within the package).
  - Keep the existing `SectionBorder` import for any non-converted usages.

- [ ] **Wire outer ArrayList box** (~L350):
  - Replace `<SectionBorder` with `<PersistentSection`.
  - Remove `pageKey` prop.
  - Add `sectionId={`${parentCategory}_${category}_${sectionTitle.replace(/ /g, "_")}`}`.
    (Use `/g` regex — `.replace(" ", "_")` only replaces the first space.)
  - Keep all other props (`title`, `collapsible`, `headerContent`) unchanged.

- [ ] **Wire inner group box** (~L364):
  - Replace `<SectionBorder` with `<PersistentSection`.
  - Remove `pageKey` prop.
  - Remove `sectionId={group.groupKey}` (replaced by composite).
  - Add `sectionId={`${parentCategory}_${category}_${sectionTitle.replace(/ /g, "_")}_${group.groupKey}`}`.
  - Keep `defaultExpanded={!isTerminalStatus(group.groupKey)}` (passes through to
    SectionBorder; inert in controlled mode but harmless and documents intent).
  - Keep `badge`, `className`, and all other props unchanged.

**Tests:**

No new automated tests — ArrayList swap is pure wiring + composite `sectionId` string interpolation; all behaviour is covered by the `PersistentSection` unit tests written in Phase 1. Manual verification below exercises the full flow with real grouped data. Phase 2 extends Phase 1's vertical slice; the slice remains valid with Phase 1 alone.

**Verification:**

- [ ] Automated tests still pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard`
- [ ] Manual: open a list page that uses ArrayList with groups; collapse an outer section box → persists on reload; collapse a group box → persists on reload; different groups collapse/expand independently.
- [ ] Manual: terminal-status group boxes render open by default (not auto-collapsed).

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing (justified: no new testable logic; covered by Phase 1 unit tests)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `fix(base-dashboard): persist ArrayList outer and group SectionBorders to userPreferences`
- [ ] Phase marked complete

---

### Phase 3: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- All category-page collapsible boxes (GeneralTab data box, ArrayList section
  boxes, ArrayList group boxes) persist state to `userPreferences` in the DB.
- Reloading or opening the same page on a second device shows the same
  collapsed/expanded state.
- No localStorage writes occur for converted boxes.
- `DashboardWidgets` boxes are unaffected.
- Non-collapsible SectionBorders throughout the codebase are unaffected.
- `isLoading` guard prevents phantom writes before the preferences doc is
  fetched; the re-sync effect corrects any load-time default-open flicker.
- All automated tests pass.

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard`
- [ ] MCP `validate_config` not required (no config top-level key added)
- [ ] No CLAUDE.md invariants violated (callbacks-only on generic UI; no raw fetch; SolidButton used; DI-mock tests with tenantId+userTenantId fixtures; READMEs updated)
- [ ] Feature tested manually — golden path:
  - [ ] Collapse GeneralTab data box → reload → stays collapsed
  - [ ] Expand it again → reload → stays expanded
  - [ ] Collapse ArrayList outer section box → reload → stays collapsed
  - [ ] Collapse a group box → reload → stays collapsed; other groups unaffected
  - [ ] Verify cross-device (second browser): preferences synced
  - [ ] Confirm no `section_*` localStorage key written for converted boxes
  - [ ] Confirm DashboardWidgets boxes unaffected
  - [ ] Confirm non-collapsible SectionBorders throughout unaffected
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| SectionBorder controlled-mode re-sync (load-time effect, no-clobber guarantee) | `packages/base-ui/README.md` (Phase 1) |
| `PersistentSection` component (purpose, globally-unique sectionId, no-provider rationale, sparse/default-open) | `packages/base-dashboard/README.md` (Phase 1) |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | (a) Re-sync flips box to persisted-closed after mount; (b) Re-sync does NOT clobber in-flight user toggle (value unchanged → effect skips); (c) Uncontrolled path unchanged; (d) StrictMode idempotent | `packages/base-ui/src/__tests__/SectionBorder.resync.test.tsx` |
| Phase 1 | (d) PersistentSection callback wiring + toggle fires `updatePreference` with `buildBoxPatch` output, not on mount; (d) `isLoading` guard; (d) StrictMode 0 mount / 1 explicit-toggle | `packages/base-dashboard/src/__tests__/PersistentSection.test.tsx` |
| Phase 2 | Pure wiring — no new testable logic; covered by Phase 1 unit tests | (no new test file) |

---

## Human Summary

**What and why:** Category-page collapsible boxes (the "data" form box on item
detail pages, and the section/group boxes on list pages) today use localStorage
for collapse state. The `userPreferences` system already does this correctly for
widget boxes. This plan connects the two, giving users persistent, cross-device
collapse state for category-page boxes — no new server calls, no new provider.

**The load-time bug:** Because `SectionBorder` seeds its state once on mount and
the preferences doc hasn't loaded yet, a closed box incorrectly renders open.
The fix adds a small `useEffect` that re-syncs `isExpanded` whenever the boolean
value returned by `getPersistedState` transitions. The effect is keyed on the
value, not the callback identity, so it never fires during an in-flight user
toggle.

**Phase flow:**
- Phase 0: confirm the worktree is ready.
- Phase 1: the core fix (re-sync effect) + new `PersistentSection` wrapper +
  wire the GeneralTab data box. Fully testable end-to-end after this phase.
- Phase 2: wire the two ArrayList boxes (outer + inner group). Pure wiring;
  covered by Phase 1 unit tests.
- Phase 3: manual end-to-end verification across devices.

**End result:** All collapsible category-page boxes persist to the DB. Users who
close a section on one device see it closed on another. No localStorage is
written for converted boxes.

**Trade-offs accepted:**
- Terminal-status group boxes no longer auto-collapse (sparse model can only
  store "closed by user"; it cannot encode "default-closed and never toggled").
- Old localStorage keys are orphaned but harmless (controlled mode bypasses
  localStorage entirely).
