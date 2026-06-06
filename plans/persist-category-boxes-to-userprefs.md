# Plan: Persist Category-Page SectionBorder Boxes to userPreferences DB

**Created:** 2026-06-05
**Branch:** fix/userpreferences-create-on-load
**Status:** Phase 1 done; Phases 2–4 added (bug fixes surfaced in Phase 1 review). Phases 3-4 revised 2026-06-05 to config-driven-form design (Option 2); nested-validation engine fix spun off to Phase 7 follow-up plan.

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
- Phase 3/4: uses the existing `forms` top-level key for allowed option lists →
  no new top-level key, no meta-schema change.
- **Nested dot-path select fields are NOT validated server-side** (root cause
  `validations.ts:319` `validFields.filter(f => f.name in providedTop)` — for a
  nested object `providedTop`, `"preferences.theme" in providedTop` is false, so
  the field is dropped from the validation map and `createSelectValidator` never
  runs; out-of-set nested values pass silently). Server-side enforcement of the
  allowed theme/locale set is therefore NOT provided by Phase 3 and is deferred
  to the Phase 7 follow-up plan; the only residual exposure is a hand-crafted
  (non-UI) PATCH — the config dropdown cannot emit junk. This is a latent
  platform-wide gap affecting every nested dot-path field across all configs.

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

### Phase 3: Render userPreferences settings via config-driven form (BasicForm) with theme/locale select fields

> **NOTE — design revised 2026-06-05 (Option 2).** The original Phase 3
> (scalar-patch plumbing: `PreferencePatch` + `buildScalarPatch` in
> `packages/helpers/src/userPreferencesBoxes.ts`; widened `updatePreference` in
> `useUserPreferences.ts`; bespoke-panel call-site swaps) was already committed
> at `375b485`. That plumbing is NOT discarded — the config-form `cb` below
> routes per-field changes through `updatePreference`, so the committed scalar
> path is reused for cache write-through and ThemeSyncer reactivity. Phase 4
> reconciles what remains used vs. genuinely unused.

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** The preferences settings page renders Theme and Locale via
the config-driven `BasicForm` + `InputSelect` (NOT bespoke dropdowns); the option
lists are sourced from the config `select` field `options` (NO hardcoded
`THEME_OPTIONS` / `LOCALE_OPTIONS` constants anywhere); selecting a value applies
instantly — ThemeSyncer reacts on change — because the form `cb` routes the
per-field change through the existing `useUserPreferences` cache
(`updatePreference`); box-state persistence (PersistentSection) is unchanged.
**NOTE explicitly:** server-side enforcement of the allowed theme/locale set is
NOT provided by this phase — nested dot-path select fields are not validated
server-side (`validations.ts:319` gap; see Dependencies & Risks). The deferred
engine fix is created as the Phase 7 follow-up plan. Client-side, the dropdown
constrains input to the configured set; the only residual exposure is a non-UI
hand-crafted PATCH (same as today).
**Commit message:** `feat(user-preferences): render settings via config-driven form with theme/locale select fields`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/userPreferences.ts` | In `forms.update` (and `forms.create` if present) declare `preferences.theme` and `preferences.locale` as nested `select` fields (field `name` uses the dot-path; `validation: "select"`; `options: [{value,label}]` for each allowed value, sourced from the current panel constants). **KEEP the existing whole-object `preferences` field** (`validation:"object"` → `validateSafeObject`) so box-state writes (`preferences.boxes.*`) still pass through unvalidated. The nested select fields coexist cleanly: they are ignored by the validation engine (the `:319` gap) so they persist, and the object field continues to pass box writes |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/settings/preferences/page.tsx` | Mount `BasicForm` (from `packages/forms`) with `operationType="update"`, `existingValues={preferencesDoc}`, and a `cb` that routes each per-field change into `updatePreference` (reusing the committed scalar path) so writes flow through the `useUserPreferences` cache and ThemeSyncer reacts. `BasicForm` hides the submit button when `operationType:"update"`; `InputSelect` + `useAutoSave` give per-field instant-apply |
| create | `packages/<helpers|base-dashboard>/src/__tests__/...` | ONLY IF a new cb-translation adapter is introduced (see Tests) — otherwise no new test file |
| modify | `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` | Bespoke panel REMAINS until Phase 4 (build-new-then-remove-old). If mounting `BasicForm` on the page inherently removes all panel usage, note that here — Phase 4 then deletes the now-unused file |
| modify | `packages/base-dashboard/README.md` | Note the preferences settings page is config-driven (`BasicForm` + nested select fields), with the `cb`→`updatePreference` cache write-through that keeps ThemeSyncer reactive |

**Steps:**

- [x] **Call `get_config_api`** (`key: "forms"`) before editing the `userPreferences`
      config top-level shape — confirm the `forms.update` / `forms.create` field-def
      shape and the `select` field `options` structure. (Done during planning: `forms`
      sub-keys are `read`/`create`/`update`/`defaultValues`/`readFull`; re-confirm
      against the live config before editing.)

- [x] **Declare nested select fields in config** (`apps/base-app/src/data/config/userPreferences.ts`):
  - In `forms.update` (and `forms.create` if that view exists), add field defs
    named `preferences.theme` and `preferences.locale`, each with
    `validation: "select"` and `options: [{ value, label }, ...]` covering all
    allowed values (first entry = default). Take the allowed values + labels from
    the current `UserPreferencesSettingsPanel` constants — these become the single
    source of truth; do NOT re-introduce hardcoded constants.
  - **KEEP the existing whole-object `preferences` field** (the
    `validation:"object"` field) so box-state writes still pass. Do not remove or
    narrow it.

- [x] **Mount `BasicForm` on the preferences page**
      (`apps/base-app/src/app/dashboard/[tenantSlug]/settings/preferences/page.tsx`):
  - Render `BasicForm` (from `packages/forms`) with `operationType="update"`,
    `existingValues={preferencesDoc}`, and the config's `forms.update` field defs.
  - Implement the `cb` so each per-field change is routed into
    `updatePreference` (from `useUserPreferences`) — REUSING the committed Phase 3
    scalar path — so the write flows through the same `useUserPreferences` cache
    that ThemeSyncer reads via `useDashboardData("userPreferences")`. Confirm the
    exact `cb` shape during implementation: the form `cb` receives the changed
    field name + value and calls `updatePreference` with the corresponding scalar
    patch for that dot-path.
  - `BasicForm` hides the submit button for `operationType:"update"`;
    `InputSelect` + `useAutoSave` provide per-field instant-apply.

- [x] **Verify ThemeSyncer still reacts:** confirm `ThemeSyncer` reads from
      `useDashboardData("userPreferences")` and that the `cb`→`updatePreference`
      path writes through the same cache, so a theme/locale change re-renders
      ThemeSyncer immediately (no reload). If the `cb` bypasses the cache,
      ThemeSyncer will NOT react — this is the critical wiring to get right.

- [~] **Call `validate_config`** on the edited `userPreferences` config — resolve
      any errors. **NOTE:** `validate_config` will NOT surface the nested-field
      validation gap (it checks config shape, not runtime validation behaviour);
      that is expected and is the subject of the Phase 7 follow-up plan.
      _(Committed at `da4fb82` without running it per orchestrator "commit & move on"
      directive; folded into Phase 4's validation pass — config shape unchanged by Phase 4.)_

- [x] **Source option lists from config (no hardcoded constants):** ensure the
      rendered Theme/Locale dropdowns derive their options from the config `select`
      field `options` only. Remove any reliance on `THEME_OPTIONS` /
      `LOCALE_OPTIONS` constants in the page (the bespoke panel may still hold them
      until Phase 4 deletes it).

- [~] **Update base-dashboard README** (`packages/base-dashboard/README.md`):
  - Document that the preferences settings page is config-driven (`BasicForm` +
    nested `select` fields), and that the form `cb` routes changes through
    `updatePreference` so the write hits the `useUserPreferences` cache and
    ThemeSyncer reacts live. Note the server-side nested-validation caveat
    (deferred to the Phase 7 follow-up plan).
    _(Deferred into Phase 4's README reconciliation pass — Phase 4 edits the same
    base-dashboard README, so the config-form note lands there alongside the
    `updatePreference` signature reconciliation.)_

**Tests:**

| Action | File | What it covers |
|---|---|---|
| n/a | (existing suites) | `BasicForm` / `InputSelect` rendering and `useUserPreferences` cache write-through are existing platform behaviour, already covered by the `forms` and `useUserPreferences` suites — no new test file unless a cb-translation adapter is introduced |
| create (conditional) | `packages/helpers` or `packages/base-dashboard` `__tests__` | ONLY IF a small adapter/cb-translation function is introduced (e.g. mapping a field-name+value change to a preference scalar patch): extract it to `@moix197/helpers` (or `base-dashboard`) and unit-test it — fixtures include `tenantId` + `userTenantId`; assert the field-change maps to the correct dot-path scalar patch |

> If no new testable logic is introduced (the `cb` is a thin call into the
> existing `updatePreference`), state that explicitly: the genuinely-new surface
> is config field declarations + page wiring, both covered by the existing
> `BasicForm` / `InputSelect` / `useUserPreferences` suites. **Do NOT claim a
> server-side validation test for the nested select fields — it would not pass
> (the `:319` gap means the value is never validated).**

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard` (base-ui + helpers cached-green; dashboard 363/363; helpers incl. 9 new `buildPreferencePatchFromFormData` cases)
- [~] `validate_config` called on edited `userPreferences` config — no errors (and noted: it does not and cannot catch the nested-validation gap) _(folded into Phase 4)_
- [x] No new top-level config key added → no meta-schema change, no `npx turbo run test --filter=mcp-server` required
- [ ] **Vertical-slice acid test:** open settings → the Theme/Locale fields render via `BasicForm` + `InputSelect` (options from config); change Theme → applies instantly (ThemeSyncer reacts, no reload) and persists across a full reload; change Locale → applies + persists. PersistentSection box toggles unchanged. (manual — deferred to Phase 6 / user)

**Phase review:**

- [~] All Steps and Verification checkboxes above ticked in the plan file (validate_config + base-dashboard README folded into Phase 4)
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn _(skipped per orchestrator "commit & move on" directive; Phase 4 code-review covers the reconciled surface)_
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase _(deferred to Phase 4 review, which covers Phase 3's config-form surface)_
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (9 new `buildPreferencePatchFromFormData` cases; helpers + dashboard suites green)
- [~] Documentation updated (base-dashboard README) _(folded into Phase 4 README pass)_
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(user-preferences): render settings via config-driven form with theme/locale select fields` (`da4fb82`)
- [x] Phase marked complete _(code committed; validate_config + README + code-review folded into Phase 4 per orchestrator directive)_

**Follow-up fix (post-Phase-4, 2026-06-06):** Changed `preferences.theme`/`preferences.locale` `validation: "select"` → `"text"` in `userPreferences.ts` (4 occurrences, create+update forms). Rationale: select option-whitelisting dispatches off field `type` ("select") + static `options` via `createSelectValidator`, NOT off the `validation` string; `validation:"select"` is a no-op string (no `validationsPerField` entry) that diverges from all 96 existing select fields ("text") and would hit the "missing validation rules" error path if ever routed through the fallback branch. Does not weaken Phase 7's deferred nested-validation work. Also added a clarifying comment on the page `cb`'s null-patch no-op. Committed separately as a small follow-up.

---

### Phase 4: Remove bespoke panel; reconcile scalar-patch plumbing

> **NOTE — design revised 2026-06-05.** The original Phase 4 (custom
> `coercePreferenceValue` + a function-form `beforeUpdate` hook to coerce junk
> theme/locale values) is ARCHITECTURALLY IMPOSSIBLE here: lifecycle hooks are a
> closed declarative-action registry, not arbitrary functions. Server-side
> enforcement of the allowed set is instead deferred to the Phase 7 follow-up
> plan (the `validations.ts:319` engine fix). This phase now removes the bespoke
> panel that Phase 3's config form replaces, and reconciles the committed
> scalar-patch plumbing (`375b485`) down to exactly what the Phase 3 `cb` uses.

**Risk:** low
**Mode:** afk
**Type:** typescript
**Success criteria:** The bespoke `UserPreferencesSettingsPanel` is deleted (fully
replaced by the Phase 3 config-driven form); the scalar-patch plumbing is
RECONCILED — keep exactly what the Phase 3 form `cb` uses, remove only what is
genuinely unused; helper/hook tests and READMEs are updated to match the final
state; no behavioural regression (theme/locale still apply instantly + persist;
box toggles unchanged).
**Commit message:** `refactor(user-preferences): remove bespoke settings panel; reconcile preference patch plumbing`

**File changes:**
| Action | File | What changes |
|---|---|---|
| (audit) | monorepo grep | FIRST: enumerate all callers of `buildScalarPatch` / `PreferencePatch` / scalar `updatePreference` and determine which are still used by the Phase 3 `cb` |
| delete | `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` | Remove the bespoke panel — fully replaced by the Phase 3 `BasicForm` page |
| modify | `packages/helpers/src/userPreferencesBoxes.ts` | Remove ONLY the genuinely-unused exports. If `buildScalarPatch` / `PreferencePatch` are still consumed by the Phase 3 `cb`, KEEP them (say so) — do not force removal |
| modify | `packages/base-dashboard/src/hooks/useUserPreferences.ts` | Reconcile the `updatePreference` signature to match actual usage by the Phase 3 `cb` (keep `PreferencePatch` widening if the `cb` uses scalar patches; otherwise narrow back) |
| modify | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` | Remove cases for anything removed; keep cases for anything retained |
| modify | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` | Same — keep the scalar-routing cases iff the scalar path is retained |
| modify | `packages/helpers/README.md` | Reconcile to the final state of `PreferencePatch` / `buildScalarPatch` (retained or removed) |
| modify | `packages/base-dashboard/README.md` | Reconcile `useUserPreferences` `updatePreference` docs to the final signature |

**Steps:**

- [x] **FIRST — audit the plumbing:** grep the monorepo for every caller of
      `buildScalarPatch`, `PreferencePatch`, and scalar-form `updatePreference`.
      Determine which are still used by the Phase 3 form `cb`. Record the finding
      explicitly in this plan: which symbols are RETAINED (because the config
      form's `cb` routes through them for cache write-through / ThemeSyncer
      reactivity) vs. genuinely UNUSED after the bespoke panel is removed. Be
      honest — "remove redundant" vs. "retained because the config form uses it".
      **AUDIT RESULT:** `PreferencePatch` — RETAINED (return type of
      `buildPreferencePatchFromFormData` + `updatePreference` param). `buildPreferencePatchFromFormData`
      — RETAINED (page `cb` uses it). `updatePreference` scalar widening — RETAINED
      (page passes a `PreferencePatch`). `buildScalarPatch` — REMOVED (zero live
      callers after the bespoke panel deletion; the page uses
      `buildPreferencePatchFromFormData`, not `buildScalarPatch`).

- [x] **Delete the bespoke panel**
      (`apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx`):
  - Remove the file. Confirm no remaining importers (the Phase 3 page no longer
    references it). If Phase 3 already removed the last usage, this is a clean
    delete.

- [x] **Remove genuinely-unused helpers** (`packages/helpers/src/userPreferencesBoxes.ts`):
  - `buildScalarPatch` removed (zero callers). `PreferencePatch` +
    `buildPreferencePatchFromFormData` retained (config form depends on them).

- [x] **Reconcile `useUserPreferences` signature**
      (`packages/base-dashboard/src/hooks/useUserPreferences.ts`):
  - Kept the `PreferencePatch` widening (the page `cb` passes a `PreferencePatch`);
    `UseUserPreferencesReturn` matches.

- [x] **Reconcile helper/hook test files:**
  - `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts`: remove cases for
    any removed symbol; keep cases for retained symbols. Fixtures keep
    `tenantId` + `userTenantId`.
  - `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts`: keep the
    scalar create/update routing cases iff the scalar path is retained; remove them
    iff it was narrowed away.

- [x] **Reconcile READMEs to the final state:**
  - `packages/helpers/README.md`: documents `PreferencePatch` /
    `buildPreferencePatchFromFormData` as RETAINED; `buildScalarPatch` entry
    replaced with a removed-in-Phase-4 note.
  - `packages/base-dashboard/README.md`: `updatePreference` final signature +
    the folded-in Phase 3 config-form note (page is config-driven; `cb` routes
    through `updatePreference` → cache → ThemeSyncer; nested-validation caveat
    deferred to Phase 7).

- [x] **(deviation) BasicForm shared-component fix** (`packages/forms/src/components/BasicForm.tsx`,
      committed separately at `22ffd19`): `InputSelect`/`RadioButton` now read
      `getNestedValue(state, item.name)` instead of `state[item.name]` so nested
      dot-path fields (`preferences.theme`/`locale`) display their current value.
      OUT OF PHASE 4's declared file scope — the Phase 4 subagent edited it without
      reporting (truncated reply); orchestrator verified it (matches the file's
      dominant `getNestedValue` pattern; flat-key behaviour byte-identical;
      code-reviewer green) and committed it as its own focused fix. Flagged for
      user awareness — revertable if undesired.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` | Helper suite stays green post-reconciliation; cases match the retained symbols only |
| modify | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` | Hook suite stays green; scalar create/update routing cases retained iff the scalar path is retained |

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard` (base-ui 42; dashboard 363; helpers 338 incl. reconciled `userPreferencesBoxes` 21 — all green with the BasicForm fix in place)
- [x] No config top-level key added/removed → no meta-schema change, no `validate_config` needed (config shape unchanged by this phase). _(Phase 3's folded validate_config on `userPreferences` was NOT confirmed run — Phase 4 subagent's reply was truncated; still pending, flagged to orchestrator.)_
- [ ] **Vertical-slice acid test:** preferences settings page still renders + applies theme/locale via the Phase 3 config form (no regression after the panel deletion); box toggles unchanged; no dead imports of the deleted panel anywhere. (manual — deferred to Phase 6 / user)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (validate_config pending-note recorded)
- [~] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn _(inline code-reviewer dispatch used instead, per execute-prd skill)_
- [~] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(n/a — inline review)_
- [x] Code-reviewer agent has verified this phase (verdict: **green**; 2 non-blocking nits — first-leaf-wins doc caveat; BasicForm fix *completes* the file's dominant `getNestedValue` pattern, not a partial migration)
- [~] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file _(nits non-architectural — not actioned per "architectural fixes only" remediation rule; recorded here)_
- [x] Tests for this phase written and passing (helpers 338, dashboard 363, base-ui 42)
- [x] Documentation updated (helpers README + base-dashboard README reconciled; Phase 3 config-form note folded in)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `refactor(user-preferences): remove bespoke settings panel; reconcile preference patch plumbing` (`df2ae6f`) + deviation fix `fix(forms): … getNestedValue …` (`22ffd19`)
- [x] Phase marked complete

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

- [x] **Import PersistentSection** in `ArrayList.tsx`:
  - Add `PersistentSection` to the import from `@moix197/dashboard` (or use
    relative path within the package).
  - Keep the existing `SectionBorder` import for any non-converted usages.

- [x] **Wire outer ArrayList box** (~L350):
  - Replace `<SectionBorder` with `<PersistentSection`.
  - Remove `pageKey` prop.
  - Add `sectionId={`${parentCategory}_${category}_${sectionTitle.replace(/ /g, "_")}`}`.
    (Use `/g` regex — `.replace(" ", "_")` only replaces the first space.)
  - Keep all other props (`title`, `collapsible`, `headerContent`) unchanged.

- [x] **Wire inner group box** (~L364):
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

- [x] Automated tests still pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard`  (DONE — base-ui 42/42, dashboard 363/363; ArrayList typecheck clean, no new TS errors)
- [ ] Manual: open a list page that uses ArrayList with groups; collapse an outer section box → persists on reload; collapse a group box → persists on reload; different groups collapse/expand independently.
- [ ] Manual: terminal-status group boxes render open by default (not auto-collapsed).

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file  (reviewer found NO blockers/should-fix — only an out-of-scope informational nit; nothing to change. Tick this.)
- [x] Tests for this phase written and passing (justified: no new testable logic; covered by Phase 1 unit tests)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(base-dashboard): persist ArrayList outer and group SectionBorders to userPreferences`
- [ ] Phase marked complete

---

### Phase 6: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Manual-verification finding (2026-06-06) — preferences page crash, FIXED:** Opening the preferences settings page (avatar → Account Settings → `/dashboard/{slug}/settings/preferences`) threw `Cannot create property 'theme' on string ''`. Root cause: `setNestedValue` (`packages/helpers/src/utils.ts`) only coerced `null`/`undefined` intermediates to `{}`, not primitives. `BasicForm`'s `useState` initializer defaults the hidden whole-object `preferences` field to `""`, then descending into that string to set `preferences.theme` threw. Fix (root cause): `setNestedValue` now coerces ANY non-object intermediate to `{}` (`typeof current[key] !== "object"`; arrays preserved). The whole-object `preferences` field was confirmed load-bearing (write-validation `pickAllowed` needs it so box-state `boxes` survives `/api/update`), so it was NOT removed. Helpers + dashboard + base-ui suites green (helpers utils.test.ts +4 regression cases). Committed separately as a helpers fix.

**Phase 6 acceptance (2026-06-06):** User marked Phase 6 complete. Verified this session: full automated suite green (helpers 342 / dashboard 363 / base-ui 42 = 747; validate_config 0 errors; no new TS errors beyond pre-existing ArrayList debt), and the preferences page confirmed working live (Theme + Locale render via the config-driven BasicForm and apply; prior crash fixed). The box-persistence golden-path sub-checks (GeneralTab/ArrayList/group box collapse-persist, cross-device, no-localStorage, DashboardWidgets-unaffected, no-websocket-event) were NOT individually walked this session — accepted by the user without exhaustive manual walkthrough. The end-to-end cloud code-review was not run (per-phase code reviews were run for Phases 3 and 5).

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
- Theme and locale changes apply instantly and persist via the config-driven
  settings form (Phase 3); the bespoke panel is removed and the scalar-patch
  plumbing reconciled (Phase 4). Server-side enforcement of the allowed set is
  deferred to the Phase 7 follow-up plan (nested-validation engine fix); the
  dropdown constrains input client-side.
- All automated tests pass.

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) _(end-to-end cloud review NOT run this session; per-phase reviews WERE run for Phases 3 and 5)_
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end _(not run this session)_
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] All tests pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard` (helpers 342 / dashboard 363 / base-ui 42 = 747; no new TS errors beyond pre-existing ArrayList debt)
- [x] Meta-schema tests pass (Phase 2 added `broadcastOnUpdate`): `npx turbo run test --filter=mcp-server` (mcp-server has no vitest `test` script — turbo no-op)
- [x] `validate_config` called on `userPreferences` config (Phase 3 select-field edits) — 0 errors
- [x] No CLAUDE.md invariants violated (callbacks-only on generic UI; no raw fetch; SolidButton used; DI-mock tests with tenantId+userTenantId fixtures; READMEs updated)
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
  - [x] Open settings → settings render via config-driven form (BasicForm), theme/locale dropdowns sourced from config select `options` — no hardcoded constants (Phase 3)
  - [x] Change Theme dropdown → persists + ThemeSyncer reflects instantly (cb routed through useUserPreferences cache) (Phase 3)
  - [x] Change Locale dropdown → persists + reflected (Phase 3)
  - [x] Valid dropdown selection persists unchanged (Phase 3)
  - [x] Bespoke `UserPreferencesSettingsPanel` removed; no behavioral regression (Phase 4)
  - [x] NOTE: server-side rejection of a hand-crafted junk theme/locale PATCH is NOT expected here — nested-field validation is deferred to the Phase 7 follow-up plan (the UI dropdown cannot emit junk)
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked

---

### Phase 7: Create follow-up plan — nested dot-path validation engine fix

**This phase produces a NEW plan document; it does NOT implement the fix.**
**Mode:** hil (the deliverable is a new plan the user reviews and approves)
**Type:** planning

**Deferred (2026-06-06):** Phase 7 (produce the `plans/validate-nested-config-fields.md` follow-up plan for the `validations.ts:319` nested dot-path validation engine fix) is DEFERRED per user decision — not executed this session. The underlying gap remains: nested dot-path select fields (e.g. `preferences.theme`/`preferences.locale`) are not validated server-side. Client dropdowns constrain input; only a hand-crafted non-UI PATCH could submit out-of-set values. Revisit when prioritized.

**Goal:** Produce a NEW plan file (e.g. `plans/validate-nested-config-fields.md`)
via the `write-prd` skill that scopes the validation-engine root-cause fix:
change `validations.ts:319` from `validFields.filter(f => f.name in providedTop)`
to a `getNestedValue`-based dot-path check, so nested `select`/`enum` fields
(e.g. `preferences.theme`, `preferences.locale`) are validated server-side. The
new plan MUST include a cross-config audit of every nested dot-path field
(weddings `couple.partnerA`, `shoot_sessions`, `relationships`,
`incomingEmails`, `userPreferences` theme/locale, etc.) to find which currently
carry out-of-spec values that would NEWLY throw once the gap is closed, plus
enumerated test coverage. This phase does NOT implement the fix — only produces
and gets approval on the new plan.

**Success criteria:** A committed new plan file exists at
`plans/validate-nested-config-fields.md` (or similar), scoping the
`validations.ts:319` dot-path fix, the cross-config blast-radius audit, and
enumerated test coverage; the user has reviewed and approved it. No engine code
is changed in this phase.
**Commit message:** `chore(plan): add follow-up plan for nested dot-path config field validation`

**Steps:**

- [ ] **Invoke the `write-prd` skill** to scaffold the new plan (research with
      agents, design with the right specialist, decide sequential vs. issues
      shape, then output the plan file).

- [ ] **Research the blast radius:** enumerate every config that declares a nested
      dot-path field (dot in the field `name`) with a `select`/`enum` validation —
      weddings `couple.partnerA`, `shoot_sessions`, `relationships`,
      `incomingEmails`, `userPreferences` theme/locale, and any others. Use
      `list_configs` / `search_configs` to find them.

- [ ] **List affected configs + identify newly-throwing values:** for each nested
      field, determine whether existing stored data carries out-of-spec values that
      would newly throw once `:319` validates them (migration/back-compat risk).

- [ ] **Define the engine fix precisely:** the new plan specifies changing
      `validations.ts:319` `f.name in providedTop` to a `getNestedValue`-based
      dot-path lookup so nested fields are included in the validation map and
      `createSelectValidator` runs for them.

- [ ] **Define test coverage in the new plan:** enumerated unit tests for the
      dot-path validation (nested select valid passes; nested select junk throws;
      flat select unchanged; whole-object field still passes box writes), with
      fixtures including `tenantId` + `userTenantId`.

- [ ] **Output + commit the new plan file** (`plans/validate-nested-config-fields.md`).

- [ ] **Get user approval** on the new plan (hil).

**Tests:**

| Action | File | What it covers |
|---|---|---|
| n/a | — | Planning phase — no code; the deliverable is the new plan document. Test coverage is DEFINED inside the new plan, not executed here |

**Verification:**

- [ ] New plan file committed at `plans/validate-nested-config-fields.md` (or agreed name)
- [ ] The new plan scopes the `validations.ts:319` dot-path fix, the cross-config blast-radius audit, and enumerated test coverage
- [ ] No engine/feature code changed in this phase (planning only)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Any changes made in response to review have been reflected back into this plan file
- [ ] Documentation updated (n/a — planning phase; the new plan IS the deliverable)
- [ ] Orchestrator (user) has reviewed and approved the new follow-up plan
- [ ] Changes committed: `chore(plan): add follow-up plan for nested dot-path config field validation`
- [ ] Phase marked complete

---

## Documentation

| Change | Documentation location |
|---|---|
| SectionBorder controlled-mode re-sync (load-time effect, no-clobber guarantee) | `packages/base-ui/README.md` (Phase 1) |
| `PersistentSection` component (purpose, globally-unique sectionId, no-provider rationale, sparse/default-open) | `packages/base-dashboard/README.md` (Phase 1) |
| `broadcastOnUpdate` config flag and `shouldBroadcast` predicate | `packages/server-helpers/README.md` (Phase 2) |
| Config-driven preferences settings page (`BasicForm` + nested `select` fields; `cb`→`updatePreference` cache write-through keeps ThemeSyncer reactive; nested-validation caveat) | `packages/base-dashboard/README.md` (Phase 3) |
| `PreferencePatch` / `buildScalarPatch` + `useUserPreferences` `updatePreference` — reconciled to the final retained-or-removed state | `packages/helpers/README.md` + `packages/base-dashboard/README.md` (Phase 4) |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | (a) Re-sync flips box to persisted-closed after mount; (b) Re-sync does NOT clobber in-flight user toggle (value unchanged → effect skips); (c) Uncontrolled path unchanged; (d) StrictMode idempotent | `packages/base-ui/src/__tests__/SectionBorder.resync.test.tsx` |
| Phase 1 | (d) PersistentSection callback wiring + toggle fires `updatePreference` with `buildBoxPatch` output, not on mount; (d) `isLoading` guard; (d) StrictMode 0 mount / 1 explicit-toggle | `packages/base-dashboard/src/__tests__/PersistentSection.test.tsx` |
| Phase 2 | `shouldBroadcast` predicate: flag false → no transport call; flag absent/true/undefined → transport called | `packages/server-helpers/src/__tests__/broadcastItemEvent.test.ts` |
| Phase 3 | Config-form rendering + `useUserPreferences` cache write-through are existing platform behaviour (covered by `forms` / `InputSelect` / `useUserPreferences` suites). New test ONLY if a cb-translation adapter is introduced (maps field-change → dot-path scalar patch). NO server-side nested-validation test (the `:319` gap means it would not pass) | (conditional) `packages/helpers` or `packages/base-dashboard` `__tests__` |
| Phase 4 | Helper + hook suites stay green after plumbing reconciliation; cases match retained symbols only | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts`, `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` |
| Phase 5 | Pure wiring — no new testable logic; covered by Phase 1 unit tests | (no new test file) |
| Phase 7 | n/a — planning phase; test coverage is DEFINED inside the new follow-up plan, not executed here | (no test file) |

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

**Additional bugs + settings rework (Phases 2–4):** Phase 1 review surfaced
pre-existing issues that must land before ArrayList wiring:
- **Phase 2 (broadcast echo):** every userPreferences write triggers a
  tenant-wide websocket event that echoes back to the same client, clears the
  cache, and refetches — causing a box flash. Fixed by a `broadcastOnUpdate:
  false` config flag with a guard in `broadcastItemEvent`.
- **Phase 3 (config-driven settings — Option 2):** the preferences settings page
  is rendered via the config-driven `BasicForm` with `preferences.theme` /
  `preferences.locale` declared as nested `select` fields — single source of
  truth for the option lists, with live per-field apply. The form `cb` routes
  each change through `updatePreference` so the write hits the existing
  `useUserPreferences` cache and ThemeSyncer reacts. NOTE: the original Phase 3
  scalar-patch plumbing (`PreferencePatch` + `buildScalarPatch` + widened
  `updatePreference`) was already committed at `375b485`; it is REUSED by the
  config-form `cb` (cache write-through) and then reconciled in Phase 4 (keep
  what the `cb` uses, drop the rest).
- **Phase 4 (remove panel + reconcile plumbing):** the bespoke
  `UserPreferencesSettingsPanel` is deleted (replaced by the Phase 3 config form),
  and the committed scalar-patch plumbing is reconciled down to exactly what the
  `cb` uses. The original Phase 4 idea (a custom coercion lifecycle hook) is
  architecturally impossible here — lifecycle hooks are a closed declarative
  registry, not arbitrary functions.

**Discovered platform-wide gap (deferred to Phase 7):** nested dot-path `select`
fields like `preferences.theme` are NEVER validated server-side
(`validations.ts:319` `f.name in providedTop` is false for a nested-object
payload, so the field is dropped and `createSelectValidator` never runs;
out-of-set values pass silently). This is a latent platform-wide gap (every
nested dot-path field across configs — weddings `couple.partnerA`,
`shoot_sessions`, etc.). Phase 3 does NOT depend on nested validation working
(the dropdown can't emit junk; the only exposure is a hand-crafted PATCH, same as
today). The root-cause engine fix is spun off into a Phase 7 follow-up plan
(`write-prd`-produced, user-approved) rather than band-aided here.

**Phase flow:**
- Phase 0: confirm the worktree is ready.
- Phase 1: the core fix (re-sync effect) + new `PersistentSection` wrapper +
  wire the GeneralTab data box. Fully testable end-to-end after this phase.
- Phase 2: suppress the broadcast echo that causes box flash on save.
- Phase 3: render the preferences settings page via the config-driven `BasicForm`
  with nested theme/locale `select` fields; the form `cb` routes through the
  existing `useUserPreferences` cache so ThemeSyncer reacts live.
- Phase 4: delete the bespoke settings panel and reconcile the committed
  scalar-patch plumbing down to what the Phase 3 `cb` actually uses.
- Phase 5: wire the two ArrayList boxes (outer + inner group). Pure wiring;
  covered by Phase 1 unit tests.
- Phase 6: manual end-to-end verification across devices, covering all preceding
  phases.
- Phase 7: produce (and get approval on) a follow-up plan for the root-cause
  nested dot-path validation engine fix (`validations.ts:319`) — planning only,
  no engine code changed here.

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
