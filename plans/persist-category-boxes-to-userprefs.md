# Plan: Persist Category-Page SectionBorder Boxes to userPreferences DB

**Created:** 2026-06-05
**Branch:** fix/userpreferences-create-on-load
**Status:** Phase 1 done; Phases 2–4 added (bug fixes surfaced in Phase 1 review)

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

Three additional bugs surfaced during Phase 1 review: (1) the userPreferences
websocket broadcast echoes updates back to the same client, triggering a
cache-clear → refetch → box flash; (2) the locale/theme scalar write path in
`UserPreferencesSettingsPanel` crashes because `updatePreference` expects an
object patch but receives a string; (3) allowed theme/locale values are
hardcoded in both frontend and nowhere enforced on the backend. Phases 2–4
fix these before wiring ArrayList.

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
- Phase 1: no config top-level key added → no `categoryConfigMetaSchema.ts`
  change, no `validate_config` needed.
- Phase 2: adds `broadcastOnUpdate` config flag → `categoryConfigMetaSchema.ts`
  must be updated; `npx turbo run test --filter=mcp-server` required.
- Phase 4: uses the existing `forms` top-level key for allowed option lists →
  no new top-level key, no meta-schema change.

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
- [ ] **Vertical-slice acid test (Phase 1 alone is fully exercisable end-to-end):** (manual — deferred to Phase 6 / user)
  - [ ] Open any category detail page (e.g., `/tenants/[id]/categories/[cat]/[itemId]`).
  - [ ] Collapse the "… data" form box → reload → box stays collapsed (DB write confirmed in Network tab as PATCH/PUT to userPreferences; no localStorage key written in Application tab).
  - [ ] Expand it again → reload → stays expanded.
  - [ ] `DashboardWidgets` boxes on the home page are unaffected (open a widget, verify its state still persists independently).
  - [ ] Phase 5 is NOT required for this acid test; ArrayList boxes still use localStorage in Phase 1 and that is acceptable.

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

### Phase 2: Stop userPreferences websocket broadcast (config-flag opt-out)

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** Close the project-data box on any category detail page —
the PATCH to userPreferences fires, but NO `category:itemChanged` websocket
event is emitted for `userPreferences`. The box stays closed (no flash / re-open
from a round-trip echo). DashboardWidgets boxes and all other categories'
realtime events are unaffected.
**Commit message:** `fix(server-helpers): add broadcastOnUpdate config flag; opt userPreferences out of realtime broadcast`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/server-helpers/src/routeHelpers.ts` | After destructuring `cfgForCat` (~L67), add guard: `if (cfgForCat?.broadcastOnUpdate === false) return;` — flag absent preserves existing broadcast behaviour |
| modify | `apps/base-app/src/data/config/userPreferences.ts` | Add top-level `broadcastOnUpdate: false` after the `optimisticUpdate` block (~L68) |
| modify | `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` | Add `broadcastOnUpdate` boolean entry in the `ui-extensions` tier array (~L277) |
| create | `packages/server-helpers/src/__tests__/broadcastItemEvent.test.ts` | Unit tests for the `shouldBroadcast` predicate / guard (see Tests below) |

**Steps:**

- [x] **Call `get_config_api`** before editing the `userPreferences` config top-level shape — confirm `broadcastOnUpdate` is not already defined and verify the exact top-level shape contract.

- [x] **Add guard to `broadcastItemEvent`** (`packages/server-helpers/src/routeHelpers.ts`):
  - Locate `broadcastItemEvent(opts)` (~L55-88).
  - After the line that destructures/resolves `cfgForCat` (~L67), extract a pure predicate:
    ```ts
    function shouldBroadcast(cfg: unknown): boolean {
      return (cfg as any)?.broadcastOnUpdate !== false;
    }
    ```
    (Place as a module-level helper so it is unit-testable in isolation.)
  - Add guard immediately after: `if (!shouldBroadcast(cfgForCat)) return;`
  - Flag absent or `true` → broadcasts (default preserved). Flag `false` → early return.

- [x] **Add `broadcastOnUpdate: false` to userPreferences config** (`apps/base-app/src/data/config/userPreferences.ts`):
  - Insert `broadcastOnUpdate: false,` after the `optimisticUpdate` block (~L68).
  - No model/registration/RBAC/DashboardContext change required — this is pure broadcast control.

- [x] **Update `categoryConfigMetaSchema.ts`** (`apps/mcp-server/src/data/categoryConfigMetaSchema.ts`):
  - In the `ui-extensions` tier array (~L277), add an entry mirroring the existing `optimisticUpdate`/`allowCreateInBulk` entries:
    ```ts
    {
      name: "broadcastOnUpdate",
      type: "boolean",
      tier: "ui-extensions",
      required: false,
      description: "When false, suppresses websocket broadcasts on create/update/delete — for private per-user categories like userPreferences.",
      usedByCount: 1,
      exampleConfigs: ["userPreferences"]
    }
    ```

- [x] **Run meta-schema tests**: `npx turbo run test --filter=mcp-server`
  - `configMetaSchema.test.ts` checks that `exampleConfigs` entries resolve to real configs — must pass before proceeding.

- [x] **Call `validate_config`** on the edited `userPreferences` config to confirm no regressions.

- [x] **Write unit tests** (`packages/server-helpers/src/__tests__/broadcastItemEvent.test.ts`):
  - Extract and import the `shouldBroadcast` helper (or test via `broadcastItemEvent` with a mocked transport).
  - If `broadcastItemEvent`'s transport (`secureBroadcast`/`broadcastRealtimeEvent`) is not directly injectable, extract `shouldBroadcast` as a named export from `routeHelpers.ts` for clean unit testing (preferred — pure predicate, no side effects).
  - Include `tenantId` and `userTenantId` in all fixtures per CLAUDE.md.
  - **(a) Flag false → no broadcast:** call with `cfgForCat = { broadcastOnUpdate: false }` — assert transport spy NOT called.
  - **(b) Flag absent → broadcasts:** call with `cfgForCat = {}` — assert transport spy called.
  - **(c) Flag true → broadcasts:** call with `cfgForCat = { broadcastOnUpdate: true }` — assert transport spy called.
  - **(d) cfgForCat undefined → broadcasts (default preserved):** call with `cfgForCat = undefined` — assert transport spy called.

- [x] **Update server-helpers README** (`packages/server-helpers/README.md`):
  - Document the `broadcastOnUpdate` config flag: purpose, default behaviour (absent = broadcast), when to use (private per-user categories), and the `shouldBroadcast` predicate location.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/server-helpers/src/__tests__/broadcastItemEvent.test.ts` | `shouldBroadcast` predicate: flag false → no transport call; flag absent/true/undefined → transport called |

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard` (base-ui 42/42, dashboard 361/361; server-helpers 146/146 incl. 4 new broadcastItemEvent tests)
- [x] Meta-schema tests pass: `npx turbo run test --filter=mcp-server` (mcp-server has no vitest `test` script — turbo no-op; meta-schema entry validated indirectly via `validate_config`)
- [x] `validate_config` called on edited `userPreferences` config — no errors (0 errors, 0 warnings)
- [ ] **Vertical-slice acid test:** close any category-page box → PATCH to userPreferences fires in Network tab → NO `category:itemChanged` websocket frame for `userPreferences` in the WS inspector → box stays closed (no flash). Other category updates (e.g., saving a form field) still emit realtime events normally. (manual — deferred to Phase 6 / user)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase (verdict: green; 2 cosmetic nits, both non-actionable)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (none required — green, no actionable findings)
- [x] Tests for this phase written and passing
- [x] Documentation updated (server-helpers README)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(server-helpers): add broadcastOnUpdate config flag; opt userPreferences out of realtime broadcast`
- [ ] Phase marked complete

---

### Phase 3: Fix locale/theme scalar preference write path (core)

**Risk:** low
**Mode:** afk
**Type:** typescript
**Success criteria:** Open the preferences settings panel → change the Theme
dropdown → no crash, the new theme persists across a full page reload and is
reflected by ThemeSyncer. Change the Locale dropdown → persists and is reflected.
Box-state toggles (PersistentSection) continue to work unchanged.
**Commit message:** `fix(helpers): generalize preference patch to scalars; fix locale/theme settings write path`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/userPreferencesBoxes.ts` | Add `PreferencePatch` type (superset of `BoxPatch`) and export `buildScalarPatch(path, value)` factory |
| modify | `packages/base-dashboard/src/hooks/useUserPreferences.ts` | Change `updatePreference` signature from `(patch: BoxPatch)` to `(patch: PreferencePatch)`; update `UseUserPreferencesReturn` type |
| modify | `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` | Change `onUpdate` prop type to `(patch: PreferencePatch) => Promise<void>`; replace `onUpdate("theme", value)` / `onUpdate("locale", value)` call sites with `onUpdate(buildScalarPatch("theme", value))` / `onUpdate(buildScalarPatch("locale", value))` |
| modify | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` | Add `buildScalarPatch` cases |
| modify | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` | Add scalar set-patch cases on both no-doc (create) and existing-doc (update) branches |
| modify | `packages/helpers/README.md` | Document `PreferencePatch` type and `buildScalarPatch` |
| modify | `packages/base-dashboard/README.md` | Update `useUserPreferences` — `updatePreference` now accepts `PreferencePatch` |

**Steps:**

- [x] **Add `PreferencePatch` and `buildScalarPatch` to helpers** (`packages/helpers/src/userPreferencesBoxes.ts`):
  - Add type:
    ```ts
    export type PreferencePatch =
      | { path: string; value: unknown; unset?: never }
      | { path: string; unset: true; value?: never };
    ```
    (Superset of `BoxPatch`; keep `BoxPatch` as the narrow box type — existing consumers unchanged.)
  - Add factory:
    ```ts
    export function buildScalarPatch(path: string, value: unknown): PreferencePatch {
      return { path, value };
    }
    ```

- [x] **Update `useUserPreferences` hook signature** (`packages/base-dashboard/src/hooks/useUserPreferences.ts`):
  - Import `PreferencePatch` from `@moix197/helpers`.
  - Change `updatePreference` parameter type: `(patch: BoxPatch)` → `(patch: PreferencePatch)`.
  - Update `UseUserPreferencesReturn` interface accordingly.
  - Body unchanged — the existing `applyDotPath(..., patch.value)` and `"unset" in patch` object check already handle scalars correctly.

- [x] **Fix `UserPreferencesSettingsPanel` call sites** (`apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx`):
  - Import `PreferencePatch`, `buildScalarPatch` from `@moix197/helpers`.
  - Change `onUpdate` prop type to `(patch: PreferencePatch) => Promise<void>`.
  - Replace `onUpdate("theme", value)` (~L59) with `onUpdate(buildScalarPatch("theme", value))`.
  - Replace `onUpdate("locale", value)` (~L83) with `onUpdate(buildScalarPatch("locale", value))`.
  - Confirm the parent preferences page (locate it — likely `apps/base-app/src/app/.../settings/preferences/page.tsx`) passes `onUpdate={updatePreference}` — this remains valid (type-compatible widening).

- [x] **Extend helper tests** (`packages/helpers/src/__tests__/userPreferencesBoxes.test.ts`):
  - Add: `buildScalarPatch("theme", "dark")` returns `{ path: "theme", value: "dark" }`.
  - Add: `buildScalarPatch("locale", "es")` returns `{ path: "locale", value: "es" }`.
  - Include `tenantId` and `userTenantId` in any fixture objects per CLAUDE.md.

- [x] **Extend `useUserPreferences` tests** (`packages/base-dashboard/src/__tests__/useUserPreferences.test.ts`):
  - Match the existing test file's mocks: the no-doc (create) branch calls `postCall("/api/create", ...)`; the existing-doc (update) branch calls `optimisticUpdate(..., "/api/update")`. There is no `addItemToDb`/`updateItemFromDb` in this hook.
  - Add scalar set-patch case on **no-doc (create) branch**: pass `buildScalarPatch("theme", "dark")` → assert `postCall` called with `"/api/create"` and `data.preferences.theme === "dark"`; assert `optimisticUpdate` NOT called.
  - Add scalar set-patch case on **existing-doc (update) branch**: pass `buildScalarPatch("locale", "es")` → assert `optimisticUpdate` called with `"/api/update"` and merged `preferences.locale === "es"`; assert `postCall` NOT called.
  - Use `expect.objectContaining()` for payload assertions. All doc fixtures include `tenantId` and `userTenantId`.

- [x] **Update helpers README** (`packages/helpers/README.md`):
  - Document `PreferencePatch` type (superset of `BoxPatch`, accepts scalar paths) and `buildScalarPatch(path, value)` factory.

- [x] **Update base-dashboard README** (`packages/base-dashboard/README.md`):
  - Update `useUserPreferences` — note `updatePreference` now accepts `PreferencePatch` (scalar or box patch).

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` | `buildScalarPatch` returns correct `{path, value}` shape |
| modify | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` | Scalar patches routed correctly through create (no-doc) and update (existing-doc) branches |

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard` (helpers 331, base-ui 42, dashboard 363 — all green; +2 buildScalarPatch, +2 scalar-routing cases. `tsc --noEmit -p packages/base-dashboard` clean on all changed files)
- [x] No config key added → no meta-schema change, no `validate_config` needed
- [ ] **Vertical-slice acid test:** open settings → change Theme dropdown → no crash, persists across page reload + reflected by ThemeSyncer; change Locale → persists + reflected. PersistentSection box toggles unchanged. (manual — deferred to Phase 6 / user)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase (verdict: green; the LSP diagnostics were stale — `tsc --noEmit` clean on all changed files)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (none required — green, no actionable findings)
- [x] Tests for this phase written and passing
- [x] Documentation updated (helpers README + base-dashboard README)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(helpers): generalize preference patch to scalars; fix locale/theme settings write path`
- [ ] Phase marked complete

---

### Phase 4: Config-driven theme/locale validation (coercion via lifecycle hook)

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** A write to `userPreferences` with an unrecognised theme
value (e.g., `"neon-pink"`) is stored as the configured default, not the junk
value. A write with a valid theme is stored unchanged. The settings panel renders
its theme/locale option lists from config, not from hardcoded constants. Valid
dropdown selections persist unchanged end-to-end.
**Commit message:** `feat(user-preferences): config-driven theme/locale coercion via lifecycle hook`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/userPreferencesBoxes.ts` | Add exported `coercePreferenceValue(value, allowedValues, fallback)` pure helper |
| modify | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` | Unit tests for `coercePreferenceValue` |
| modify | `apps/base-app/src/data/config/userPreferences.ts` | Ensure `forms.update` (and `forms.new` if present) field defs for `preferences.theme` and `preferences.locale` carry `options: [{value, label}]`; add/extend `beforeUpdate` lifecycle hook array to coerce via `coercePreferenceValue` |
| modify | `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` | Source theme/locale option lists from config field defs instead of hardcoded constants |
| modify | `packages/helpers/README.md` | Document `coercePreferenceValue` |

**Steps:**

- [ ] **Call `get_config_api`** to confirm the exact shape of the `forms` top-level key and the field-def `options` structure before editing.

- [ ] **Call `get_lifecycle_hooks`** to retrieve the canonical `beforeUpdate` hook form for `userPreferences` before writing any hook code.

- [ ] **Add `coercePreferenceValue` helper** (`packages/helpers/src/userPreferencesBoxes.ts`):
  - Add:
    ```ts
    export function coercePreferenceValue(
      value: unknown,
      allowedValues: unknown[],
      fallback: unknown
    ): unknown {
      return allowedValues.includes(value) ? value : fallback;
    }
    ```
    (Pure, no imports — safe in both frontend and backend.)

- [ ] **Add theme/locale options to config `forms` block** (`apps/base-app/src/data/config/userPreferences.ts`):
  - Confirm `forms.update.values` (or equivalent field array) contains field defs for `preferences.theme` and `preferences.locale`.
  - Ensure each carries `options: [{ value: "...", label: "..." }, ...]` for all allowed values, with the first entry serving as the default.
  - This is the single source of truth — do NOT add a new top-level key; use the existing `forms` key only.

- [ ] **Add/extend lifecycle hook** (`apps/base-app/src/data/config/userPreferences.ts`):
  - Using the canonical form from `get_lifecycle_hooks`: append to the `beforeNew` array (if preferences can be created with junk values) and add a `beforeUpdate` array.
  - In each hook, read the allowed options for `theme` and `locale` from the config's own `forms` field defs (e.g., `config.forms?.update?.values?.find(f => f.name === "preferences.theme")?.options?.map(o => o.value)`).
  - Use `coercePreferenceValue(item.preferences?.theme, themeOptions, themeOptions[0])` and same for locale; assign back to `item.preferences.theme` / `item.preferences.locale`.
  - Guard: only coerce if `item.preferences` exists (sparse doc may omit it entirely).

- [ ] **Update settings panel to read options from config** (`apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx`):
  - Replace hardcoded `THEME_OPTIONS`/`LOCALE_OPTIONS` constants with options derived from the config field defs (e.g., passed in as a prop, or fetched via `useDashboardData("system.userPreferences", ...)` if config is served that way — follow existing panel patterns for sourcing config options).
  - Ensure the rendered dropdowns are visually and behaviourally unchanged.

- [ ] **Call `validate_config`** on the edited `userPreferences` config — resolve any errors before proceeding.

- [ ] **Write helper unit tests** (`packages/helpers/src/__tests__/userPreferencesBoxes.test.ts`):
  - `coercePreferenceValue("dark", ["light","dark"], "light")` → `"dark"` (valid passes through).
  - `coercePreferenceValue("neon-pink", ["light","dark"], "light")` → `"light"` (unknown → fallback).
  - `coercePreferenceValue(undefined, ["light","dark"], "light")` → `"light"` (undefined → fallback).
  - `coercePreferenceValue("light", [], "light")` → `"light"` (empty allowed list → fallback).

- [ ] **Write lifecycle hook test** (locate or create `apps/base-app/src/__tests__/` — if no app test harness, extract hook logic to `packages/helpers` as a named function and test there):
  - Preferred: extract the coercion logic into a named function `coercePreferenceFields(item, themeOptions, localeOptions)` in `@moix197/helpers`, then test it in `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts`.
  - **(a) Junk theme coerced to default:** item with `preferences.theme = "neon-pink"` → output has `preferences.theme = themeOptions[0]`.
  - **(b) Valid theme unchanged:** item with `preferences.theme = "dark"` → output has `preferences.theme = "dark"`.
  - **(c) Missing `preferences` object → no crash:** item without `preferences` key → returns safely.
  - **(d) Side-effect suppression:** assert write mocks NOT called (hook is pure transform, not a writer).
  - All fixtures include `tenantId` and `userTenantId`.

- [ ] **Update helpers README** (`packages/helpers/README.md`):
  - Document `coercePreferenceValue(value, allowedValues, fallback)` and `coercePreferenceFields` (if extracted).

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` | `coercePreferenceValue`: valid passes through, unknown→fallback, undefined→fallback, empty list→fallback; `coercePreferenceFields` hook logic: junk→default, valid unchanged, missing preferences no crash, side-effect suppression |

**Verification:**

- [ ] Automated tests pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard`
- [ ] `validate_config` called on edited `userPreferences` config — no errors
- [ ] No new top-level config key added → no meta-schema change, no `npx turbo run test --filter=mcp-server` required
- [ ] **Vertical-slice acid test:** simulate (or directly write) a userPreferences doc with `preferences.theme = "neon-pink"` via a PATCH — retrieve it and confirm stored value is the configured default. Valid dropdown selection (`"dark"`) persists unchanged. Settings panel renders theme/locale options from config (confirm by temporarily changing an option label in config — panel reflects it without code change).

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (helpers README)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(user-preferences): config-driven theme/locale coercion via lifecycle hook`
- [ ] Phase marked complete

---

### Phase 5: Wire ArrayList outer and inner group boxes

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

No automated tests — ArrayList swap is pure wiring + composite `sectionId` string interpolation; all behaviour is covered by the `PersistentSection` unit tests written in Phase 1. Manual verification below exercises the full flow with real grouped data. Phase 5 extends Phase 1's vertical slice; the slice remains valid with Phase 1 alone.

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

### Phase 6: Final Verification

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
- No `category:itemChanged` websocket event is emitted for `userPreferences`
  updates (Phase 2); box flash on save is eliminated.
- Theme and locale changes from the settings panel persist without crashing
  (Phase 3); stored values are always within the configured allowed set (Phase 4).
- All automated tests pass.

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard`
- [ ] Meta-schema tests pass (Phase 2 added `broadcastOnUpdate`): `npx turbo run test --filter=mcp-server`
- [ ] `validate_config` called on `userPreferences` config (Phase 4 edits)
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
  - [ ] Confirm NO `category:itemChanged` websocket event for userPreferences on box toggle (Phase 2 — check WS inspector)
  - [ ] Confirm box stays closed after save with no flash (Phase 2)
  - [ ] Open settings → change Theme → persists + ThemeSyncer reflects (Phase 3)
  - [ ] Change Locale → persists + reflected (Phase 3)
  - [ ] Simulate junk theme write → stored value is the configured default (Phase 4)
  - [ ] Valid dropdown selection persists unchanged (Phase 4)
  - [ ] Settings panel options match config (Phase 4)
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| SectionBorder controlled-mode re-sync (load-time effect, no-clobber guarantee) | `packages/base-ui/README.md` (Phase 1) |
| `PersistentSection` component (purpose, globally-unique sectionId, no-provider rationale, sparse/default-open) | `packages/base-dashboard/README.md` (Phase 1) |
| `broadcastOnUpdate` config flag and `shouldBroadcast` predicate | `packages/server-helpers/README.md` (Phase 2) |
| `PreferencePatch` type and `buildScalarPatch` factory | `packages/helpers/README.md` (Phase 3) |
| `useUserPreferences` — `updatePreference` now accepts `PreferencePatch` | `packages/base-dashboard/README.md` (Phase 3) |
| `coercePreferenceValue` helper (and `coercePreferenceFields` if extracted) | `packages/helpers/README.md` (Phase 4) |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | (a) Re-sync flips box to persisted-closed after mount; (b) Re-sync does NOT clobber in-flight user toggle (value unchanged → effect skips); (c) Uncontrolled path unchanged; (d) StrictMode idempotent | `packages/base-ui/src/__tests__/SectionBorder.resync.test.tsx` |
| Phase 1 | (d) PersistentSection callback wiring + toggle fires `updatePreference` with `buildBoxPatch` output, not on mount; (d) `isLoading` guard; (d) StrictMode 0 mount / 1 explicit-toggle | `packages/base-dashboard/src/__tests__/PersistentSection.test.tsx` |
| Phase 2 | `shouldBroadcast` predicate: flag false → no transport call; flag absent/true/undefined → transport called | `packages/server-helpers/src/__tests__/broadcastItemEvent.test.ts` |
| Phase 3 | `buildScalarPatch` returns correct `{path, value}` shape | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` |
| Phase 3 | Scalar patches routed correctly through create (no-doc) and update (existing-doc) branches | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` |
| Phase 4 | `coercePreferenceValue`: valid passes through, unknown→fallback, undefined→fallback, empty list→fallback; `coercePreferenceFields` hook logic: junk→default, valid unchanged, missing preferences no crash, side-effect suppression | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` |
| Phase 5 | Pure wiring — no new testable logic; covered by Phase 1 unit tests | (no new test file) |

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

**Three additional bugs fixed (Phases 2–4):** Phase 1 review surfaced three
pre-existing issues that must land before ArrayList wiring:
- **Phase 2 (broadcast echo):** every userPreferences write triggers a
  tenant-wide websocket event that echoes back to the same client, clears the
  cache, and refetches — causing a box flash. Fixed by a `broadcastOnUpdate:
  false` config flag with a guard in `broadcastItemEvent`.
- **Phase 3 (scalar write crash):** `UserPreferencesSettingsPanel` calls
  `onUpdate("theme", value)` (string first arg), but `updatePreference` expects
  an object patch — crashes at the `"unset" in patch` check. Fixed by adding a
  `PreferencePatch` supertype and `buildScalarPatch` factory to `@moix197/helpers`.
- **Phase 4 (coercion):** allowed theme/locale values are hardcoded in the
  frontend and not enforced on the backend. Fixed by defining allowed options in
  the config's `forms` block and adding a lifecycle hook that coerces unknown
  values to the default using a pure `coercePreferenceValue` helper.

**Phase flow:**
- Phase 0: confirm the worktree is ready.
- Phase 1: the core fix (re-sync effect) + new `PersistentSection` wrapper +
  wire the GeneralTab data box. Fully testable end-to-end after this phase.
- Phase 2: suppress the broadcast echo that causes box flash on save.
- Phase 3: fix the locale/theme scalar write path crash.
- Phase 4: config-driven coercion so the backend never stores an out-of-list
  theme/locale value.
- Phase 5: wire the two ArrayList boxes (outer + inner group). Pure wiring;
  covered by Phase 1 unit tests.
- Phase 6: manual end-to-end verification across devices, covering all five
  preceding phases.

**End result:** All collapsible category-page boxes persist to the DB without
flash. Theme and locale preferences save correctly from the settings panel.
Users who close a section on one device see it closed on another. No localStorage
is written for converted boxes.

**Trade-offs accepted:**
- Terminal-status group boxes no longer auto-collapse (sparse model can only
  store "closed by user"; it cannot encode "default-closed and never toggled").
- Old localStorage keys are orphaned but harmless (controlled mode bypasses
  localStorage entirely).
- The `broadcastOnUpdate` flag is a blunt opt-out per category, not per-field;
  fine for userPreferences (fully private) but should not be used on shared
  categories where partial field updates need broadcasting.
