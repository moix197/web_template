# Plan: Inline AI Draft on Email Page

**Created:** 2026-06-11
**Branch:** feat/inline-ai-draft-on-email
**Status:** not started

## Context

The `aiEmailDrafts` related entry on the `incomingEmails` item page currently
renders as an `ArrayList` table with a quickMenu. The four custom actions
(Approve, Send, Reject, Regenerate) only exist in that quickMenu path. The goal
is to flip the entry to an inline `MainWithTabs` embed (the default render path
when `showAsArrayList` is absent), surface the action buttons directly on the
inline form, and introduce a pending/empty state indicator for when no draft
exists or the AI pipeline is still running.

The one genuinely new piece of code is a reusable `CustomActionButtons`
component in `@moix197/base-ui`. All layout, hooks, and logic reuse existing
infrastructure. No new layout flags are invented.

## Risk: medium

## Dependencies & Risks

- **Weddings `fieldPermissions` is correct (verify only):** weddings
  `owner.fieldPermissions.aiEmailDrafts.update` is already
  `['editedReply', 'status']` — correct, no change needed. The action buttons
  all do `updateField: 'status'`, and `status` is whitelisted, so they mutate
  successfully. Verify via `get_rbac` (weddings only) — no registry edit.
- **OUT OF SCOPE — gyms:** Gyms has a pre-existing `fieldPermissions` gap
  (missing `status`) that makes its action buttons no-op; this is NOT introduced
  by this work and is intentionally left unfixed — gyms is out of scope.
- **Admin role (weddings):** `admin` has `aiEmailDrafts:update` with no
  `fieldPermissions` override, so the wildcard grant applies and all fields can
  be updated — no change needed.
- **Nested-related recursion:** `aiEmailDrafts.forms.update.related` contains
  `incomingEmails` (the "Original Email" back-link). Without suppression the
  inline embed would recursively render the parent email inside itself.
  `hideWhenNestedRelated` in `MainWithTabs` (L294) already gates on
  `!parentHasOwnTab` — Phase 3 must add `hideWhenNestedRelated: true` to that
  back-link entry in `aiEmailDrafts.ts`.
- **Config-native read-only:** `disabled: true` on a form field object is the
  standard (confirmed in `merchantAccount.ts` L196, honoured by
  `computeItemState.ts` L233/277/285). There is no `type: "badge"` for form
  fields — badge is an itemsTable column type only. The plan uses `disabled: true`
  for `status` and `draftReply` inline fields in `aiEmailDrafts.ts`.
- **`customActions` thread gap:** The inline `MainWithTabs` path in
  `RelatedItemWithList.tsx` passes `relatedItem` but neither
  `RelatedItemWithList` nor `MainWithTabs` read `relatedItem.customActions` on
  the inline path. Phase 2 closes this gap by wiring `customActions` from
  `relatedItem` into a `CustomActionButtons` render inside `MainWithTabs`.
- **1-draft-per-email invariant:** `values[0]` access is safe; no list
  iteration needed in the inline path.
- **`categoryConfigMetaSchema.ts` is NOT affected:** the changes to
  `incomingEmails.ts` remove sub-keys within `forms.update.related[0]`
  (`showAsArrayList`, `useDrawerToUpdate`, `itemsTable`) and add/change field
  properties — no top-level config key is introduced or removed. Skip the
  meta-schema update step entirely.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

---

**Risk:** low
**Mode:** hil
**Type:** mixed

Invoke the `git-wt` skill (`/.claude/skills/git-wt/SKILL.md`) to create a worktree for this plan's branch.

> **IMPORTANT:** Do not create the worktree until the user has explicitly confirmed the branch name and base ref. The `git-wt` skill requires user confirmation before any worktree is created.

**Steps:**

- [ ] Confirm branch name `feat/inline-ai-draft-on-email` and base ref `develop` with the user
- [ ] Run `git-wt create feat/inline-ai-draft-on-email --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: CustomActionButtons component in base-ui

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A developer can import `CustomActionButtons` from
`@moix197/base-ui`, pass it an `item`, `actions` array, `activeTenantId`, and
`category`, and see the correct subset of `SolidButton` instances rendered
(filtered by `shouldShowAction`), with loading state, confirm-modal wiring, and
disabled state from `shouldDisableAction`. Tests pass.
Phase 1 is a base-ui primitive; it is not user-observable on its own beyond unit tests. Phase 2 is the first user-observable slice.
**Commit message:** `feat(base-ui): add CustomActionButtons reusable component`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/base-ui/src/components/others/CustomActionButtons.tsx` | New component: renders a row of `SolidButton` for each visible custom action |
| modify | `packages/base-ui/src/index.ts` | Export `CustomActionButtons` |

**Steps:**

- [x] Create `CustomActionButtons.tsx` as a `"use client"` component.
  Props interface:
  ```ts
  interface CustomActionButtonsProps {
    item: any;
    actions: any[];
    activeTenantId: string;
    category: string;
    relatedDataByCategory?: any;
    userTenant?: any;
    className?: string;
  }
  ```
- [x] Inside the component, call `useCustomActionHandler({ activeTenantId, category })` to get `{ handleAction, loadingItems }`.
- [x] For each entry in `actions`, call `shouldShowAction(item, action)` to filter. Do not render hidden actions.
- [x] For each visible action, call `shouldDisableAction(action, item, relatedDataByCategory ?? {}, userTenant ?? {})` to determine disabled state.
- [x] Render each visible action as a `SolidButton` with:
  - `color={action.color}`
  - `isLoading={!!loadingItems[item._id]}`
  - `disabled={isDisabled}`
  - `checkConfirmation={action.confirmModal?.active ? true : undefined}`
  - `confirmationData` mapped from `action.confirmModal` (`titleText`, `bodyText`, `confirmText`, `closeText`)
  - `onClick={() => handleAction(item, action)}`
  - label: `action.label?.en ?? action.label` (use locale-aware label; en fallback for now — Phase 2 can thread locale)
- [x] Wrap the button row in a `<div className={cn("flex flex-wrap gap-2", className)}>`.
- [x] Export `CustomActionButtons` from `packages/base-ui/index.ts` (real package barrel; plan's `src/index.ts` path was wrong).
- [x] Import `shouldDisableAction` from `@moix197/helpers` (confirm export path before importing).
- [x] Import `shouldShowAction` from `../helpers/shouldShowAction`.
- [x] Import `useCustomActionHandler` from `../helpers/useCustomActionHandler`.
- [x] Write tests (see Tests section).
- [x] Update `packages/base-ui/README.md`: add `CustomActionButtons` to the API / Available Components section.
- [x] **i18n:** All user-visible label text in `CustomActionButtons` uses `{en, es}` object form (e.g. `action.label?.en` for English, with `action.label?.es` for Spanish). The component renders the locale-aware label string — do not hardcode English-only strings.
- [x] **SolidButton-only:** No raw `<button>` elements. Every action button uses `SolidButton` from `@moix197/base-ui`.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/base-ui/src/__tests__/CustomActionButtons.test.tsx` | renders correct buttons per visible actions; hides buttons when `shouldShowAction` returns false; marks button disabled when `shouldDisableAction` returns true; fires `handleAction` on click; shows loading state when item is in flight |

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=base-ui`
- [x] No new top-level config key introduced — `categoryConfigMetaSchema.ts` update NOT required
- [x] `npx turbo run test --filter=base-ui` covers Phase 1 regression going forward

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn _(n/a — review run inline via /execute-prd subagent)_
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(n/a — /execute-prd inline review)_
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/base-ui/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(base-ui): add CustomActionButtons reusable component`
- [x] Phase marked complete

---

### Phase 2: Wire customActions + pending state into inline MainWithTabs path

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Success criteria:** On a real incomingEmails item page (before the config
flip in Phase 3), a developer can manually set `showAsArrayList: false` on the
`aiEmailDrafts` related entry and see: (a) the inline draft form rendered, (b)
a `CustomActionButtons` row above the form showing the correct action buttons
for the current draft status, (c) a "Draft generating…" or "No draft" inline
indicator **renders instead of the form** when `values[0]` is absent or status is a pipeline-in-progress value (pending/classifying/building_context/generating/validating/regenerating); the form and action bar only render when status is terminal/actionable (ready/approved/sent/rejected/failed).
Existing `ArrayList` behaviour for all other related entries is unchanged. Tests
pass.
**Commit message:** `feat(base-dashboard): wire customActions and pending state into inline related embed`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/components/tabs/MainWithTabs.tsx` | In the `showAtMain` and `showAtMainTop` `RelatedItemWithList` render loops, pass `relatedItem.customActions` down via a new optional prop |
| modify | `packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx` | Accept `customActions?: any[]` prop; in the default (inline) branch, render `<CustomActionButtons>` above the `<MainWithTabs>` embed when `customActions` is non-empty; render pending/empty state when `existingValues` is absent or status is in-pipeline |
| create | `packages/base-dashboard/src/components/lists/DraftPendingIndicator.tsx` | Lightweight inline indicator: "Draft generating…" spinner or "No draft yet" message, keyed off status value |

**Steps:**

- [x] In `MainWithTabs.tsx`: in both the `relatedItemsDataMainTop` (L301) and `relatedItemsDataMain` (L370) `<RelatedItemWithList>` render calls, add prop `customActions={item.customActions || []}`. _(applied at all 3 RelatedItemWithList sites)_
- [x] Add `customActions?: any[]` to `RelatedItemWithListProps` interface.
- [x] In `RelatedItemWithList.tsx`, in the default (inline `MainWithTabs`) else-branch (L268–L291): before rendering `<MainWithTabs>`, insert:
  ```tsx
  {customActions && customActions.length > 0 && existingValues && (
    <CustomActionButtons
      item={existingValues}
      actions={customActions}
      activeTenantId={activeTenantId}
      category={category}
    />
  )}
  ```
- [x] Determine pending status values: `['pending', 'classifying', 'building_context', 'generating', 'validating', 'regenerating']`. Extract this constant to `packages/helpers/src/aiEmailDraftHelpers.ts` as `AI_DRAFT_PIPELINE_STATUSES` so it can be tested and reused. _(typed `as const satisfies readonly AiDraftStatus[]`; the 3-branch decision is extracted to a shared `resolveInlineDraftBranch(existingValues, customActions)` helper that BOTH the component and test consume — single source of truth, no duplicated logic)_
- [x] In the default branch, before rendering `<MainWithTabs>`, check the following conditions and render accordingly:
  - If `!existingValues` (no draft record exists): render `<DraftPendingIndicator status={null} />` **instead of** the form. Do NOT render `<MainWithTabs>` or `<CustomActionButtons>` in this case.
  - If `existingValues` exists AND `AI_DRAFT_PIPELINE_STATUSES.includes(existingValues.status)` (status is pending/classifying/building_context/generating/validating/regenerating): render `<DraftPendingIndicator status={existingValues.status} />` **instead of** the form. Do NOT render `<MainWithTabs>` or `<CustomActionButtons>` in this case.
  - Otherwise (status is ready/approved/sent/rejected/failed or any terminal/non-pipeline value): render `<CustomActionButtons>` row + `<MainWithTabs>` form as normal.
  - **Rationale:** The indicator replaces the form entirely during pipeline states — it does not sit alongside it. The form only renders once a draft is ready for human interaction.
- [x] Create `DraftPendingIndicator.tsx`: accepts `status: string | null`; renders a small inline banner — "No draft yet" when null, "Draft generating… (`{status}`)" with a spinner icon when status is in-pipeline. Use Tailwind only, no custom CSS.
- [x] Import `CustomActionButtons` from `@moix197/base-ui`.
- [x] Import `AI_DRAFT_PIPELINE_STATUSES` from `@moix197/helpers`. _(component consumes the shared `resolveInlineDraftBranch` helper, which owns the `AI_DRAFT_PIPELINE_STATUSES` check)_
- [x] Write tests (see Tests section).
- [x] Update `packages/base-dashboard/README.md`: document that inline related entries with `customActions` now render a `CustomActionButtons` row, and describe the pending/empty state behaviour.
- [x] **i18n:** `DraftPendingIndicator` text strings ("No draft yet", "Draft generating…") must use `{en, es}` object form or accept a locale prop. _(implemented as optional `locale?: "en"|"es"` prop, default "en" — no locale context exists in base-dashboard)_

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/base-dashboard/src/__tests__/RelatedItemWithList.test.tsx` | inline path renders `CustomActionButtons` when `relatedItem.customActions` is non-empty; renders `DraftPendingIndicator` when `existingValues` is null; renders `DraftPendingIndicator` when status is in-pipeline; does NOT render `CustomActionButtons` when `showAsArrayList: true` (ArrayList path unchanged) |
| create | `packages/helpers/src/__tests__/aiDraftStatuses.test.ts` | `AI_DRAFT_PIPELINE_STATUSES` constant contains expected values; does not include terminal statuses (ready, approved, sent, rejected, failed, skipped) |

> **Note:** `DraftPendingIndicator` render-path testing (INSTEAD-OF vs alongside) is verified via Phase 2 QA observation, not automated tests. The `RelatedItemWithList` test above covers the branching logic.

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=base-dashboard && npx turbo run test --filter=helpers` _(377 base-dashboard + 467 helpers pass; real `tsc --noEmit` clean on all touched files)_
- [x] No new top-level config key introduced — `categoryConfigMetaSchema.ts` update NOT required
- [ ] **In-flight guards:** _(DEFERRED to Phase 4 manual QA — these are runtime button-visibility checks gated by config `showWhen`, not automated-testable in Phase 2)_ Verify the following status-transition edge cases:
  - Action fired while already in-flight (status=`sending` or `regenerating`): `showWhen` guards on the config actions already gate these via `status` `in`/`equals` — confirm no action button is visible/enabled in these states.
  - `rejected` → Approve re-enabled: confirm Approve button reappears when status is `rejected`.
  - `failed` → Regenerate re-enabled: confirm Regenerate button is visible when status is `failed`.
  - **Empty `editedReply` on Send (behavior already defined by the pipeline — do NOT add new validation):** The send job at `packages/ai-email/src/pipeline/pipelineOrchestrator.ts:684` uses `const replyBody = draft.editedReply || draft.draftReply` — empty `editedReply` falls back to the AI's `draftReply`. If BOTH are empty, line 685 marks the draft `failed` with `errorMessage: "No reply content to send"` (no empty email is ever sent). The inline UI must NOT block Send on empty `editedReply` (that would break the intended fallback). Verification only confirms the fallback path still holds end-to-end.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file _(in-flight guards deferred to Phase 4 manual QA)_
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn _(n/a — review run inline via /execute-prd subagent)_
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(n/a — /execute-prd inline review)_
- [x] Code-reviewer agent has verified this phase _(2 fix rounds: typed constant + single-source-of-truth extraction; independently re-verified with real tsc)_
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/base-dashboard/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(base-dashboard): wire customActions and pending state into inline related embed`
- [x] Phase marked complete

---

### Phase 3: Flip incomingEmails config to inline

**Risk:** medium
**Mode:** afk
**Type:** config
**Success criteria:** On the incomingEmails item page in a weddings tenant, the
AI draft renders inline (not as a table), the Approve/Send/Reject/Regenerate
buttons appear above the draft form and respect their `showWhen` conditions,
`status` and `draftReply` fields are non-editable (disabled), `editedReply` is
editable, and the action buttons successfully mutate `aiEmailDrafts.status`
(no silent strip — weddings `fieldPermissions` already whitelists `status`).
`validate_config` passes for both touched configs.
**Commit message:** `config(incomingEmails,aiEmailDrafts): inline ai draft embed, disable read-only fields`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/incomingEmails.ts` | On `forms.update.related[0]` (aiEmailDrafts entry): remove `showAsArrayList: true`, remove `useDrawerToUpdate: true`, remove `itemsTable` sub-object. Keep `showAtMain: true`, `relatedValue`, `passedValue`, `sectionTitle`, `allowAddNew: false`, `customActions` array unchanged. |
| modify | `apps/base-app/src/data/config/aiEmailDrafts.ts` | (a) Add `disabled: true` to `status` field in `forms.update.values`. (b) Add `disabled: true` to `draftReply` field in `forms.update.values`. (c) Add `hideWhenNestedRelated: true` to `forms.update.related[0]` (the `incomingEmails` back-link) to prevent recursion when the draft is embedded inside the email page. |

**Steps:**

- [x] Before editing: run `mcp__timioo__get_config` for `incomingEmails` and `aiEmailDrafts` to confirm current shape.
- [x] In `incomingEmails.ts` `forms.update.related[0]`:
  - Remove `showAsArrayList: true`
  - Remove `useDrawerToUpdate: true`
  - Remove the `itemsTable` object entirely
  - Leave all other keys (`name`, `showAtMain`, `relatedValue`, `passedValue`, `sectionTitle`, `sectionTItleSingular`, `allowAddNew`, `customActions`) unchanged.
- [x] In `aiEmailDrafts.ts` `forms.update.values`:
  - Find the `status` field object and add `disabled: true`.
  - Find the `draftReply` field object and add `disabled: true`.
  - `editedReply` remains as-is (no `disabled`).
- [x] In `aiEmailDrafts.ts` `forms.update.related[0]` (the `incomingEmails` back-link):
  - Add `hideWhenNestedRelated: true`.
- [x] **Recursion guard verification:** Review found `hideWhenNestedRelated` was a NO-OP on the back-link's actual render path (it lives in the `regular`/tab bucket; the guard only existed in `showAtMainTop`). Infinite recursion was already structurally prevented by `visitedCategories.includes(category)`, but a stray empty "Original Email" tab could render. **RESOLVED** (commit `58af151`): extended the guard to the `showAtMain` and `regular` render loops in `MainWithTabs.tsx` via a shared `shouldSuppressWhenNested(item, parentHasOwnTab)` predicate (`relatedItemVisibility.ts`), consumed by all 3 loops + the test (single source of truth). The flag now genuinely suppresses the nested back-link. _(base-dashboard scope expansion authorized by orchestrator; landed as separate `fix(base-dashboard)` commit.)_
- [x] **fieldPermissions (weddings — verify only, no edit):** `mcp__timioo__get_rbac` confirms weddings `owner.fieldPermissions.aiEmailDrafts.update` = `['editedReply', 'status']`. No registry edit made — `status` whitelisted, action buttons (`updateField: 'status'`) mutate successfully.
  - **OUT OF SCOPE:** No gyms registry file edited. Gyms pre-existing gap left unfixed.
- [x] **Reuse confirmation:** `CustomActionButtons` (Phase 1) reuses `useCustomActionHandler`, `shouldShowAction`, `shouldDisableAction`, `SolidButton`, `confirmModal` — no reimplementation (verified in Phase 1 review).
- [x] **Read-only fields:** `disabled: true` is the config-native mechanism for `status` and `draftReply` — no custom markup, no `type: "badge"`, no wrapper components.
- [x] **NOTE — `categoryConfigMetaSchema.ts`:** No update required — only sub-key changes, no top-level config key added/removed. Meta-schema step skipped.
- [x] Run `mcp__timioo__validate_config` for `incomingEmails` — PASS (0 err/0 warn).
- [x] Run `mcp__timioo__validate_config` for `aiEmailDrafts` — PASS (0 err/0 warn).
- [x] Re-run both `validate_config` calls after any fix to confirm clean pass.
- [x] Confirm no top-level config key added or removed (only sub-key changes inside `forms.update.related[0]` and `forms.update.values`) — `categoryConfigMetaSchema.ts` update is NOT required.

**Tests:**

No automated tests — justified because: this phase is pure config registration.
`validate_config` provides contract coverage. The behaviour this config enables
is already covered by Phase 2 tests (inline path renders action bar, pending
state, disabled fields are a UI rendering concern exercised in Phase 4 manual
verification).

**Verification:**

- [x] `mcp__timioo__validate_config` passes for `incomingEmails`
- [x] `mcp__timioo__validate_config` passes for `aiEmailDrafts`
- [x] Confirm `categoryConfigMetaSchema.ts` update NOT needed (no top-level key change)
- [x] **fieldPermissions (weddings, verify-only):** `mcp__timioo__get_rbac` confirms weddings `owner.fieldPermissions.aiEmailDrafts.update` is already `['editedReply', 'status']` — no registry edit made
- [x] Confirm no infinite/duplicate render of `incomingEmails` inside the inline `aiEmailDrafts` embed (recursion guard) _(RESOLVED: `shouldSuppressWhenNested` now honoured on the regular/tab path — commit `58af151`; covered by base-dashboard tests)_
- [x] **RISK NOTE — RESOLVED:** `MainWithTabs` now honours `hideWhenNestedRelated` on the regular/tab path (was a no-op; fixed in `58af151`). Phase 4 manual verification should still confirm visually, but the structural fix is in place and unit-tested.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn _(n/a — review run inline via /execute-prd subagent)_
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(n/a — /execute-prd inline review)_
- [x] Code-reviewer agent has verified this phase _(config diff green; recursion-guard yellow finding fixed at component level + re-verified green; predicate extracted to single source of truth)_
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted) _(config = no-tests justification; the authorized recursion-guard fix added base-dashboard tests, 389 pass)_
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `config(incomingEmails,aiEmailDrafts): inline ai draft embed, disable read-only fields` _(+ `fix(base-dashboard): honour hideWhenNestedRelated …` `58af151`)_
- [x] Phase marked complete

---

### Phase 4: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- On a weddings tenant incomingEmails item page: the AI draft renders inline
  below the email fields (no ArrayList table). The `CustomActionButtons` row
  appears above the draft form with the correct buttons visible per `showWhen`
  conditions. `status` and `draftReply` are non-editable. `editedReply` is
  editable. Approve → Send → sent flow works end-to-end. Reject and Regenerate
  work. Confirm modals fire correctly.
- When no draft exists or the pipeline is in-progress, the `DraftPendingIndicator`
  shows instead of a blank form area.
- No regression in ArrayList rendering for other related entries.
- All automated tests pass across affected packages.
- READMEs updated.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) _(n/a — reviews run inline per-phase via /execute-prd subagents)_
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(n/a)_
- [x] Code-reviewer agent reviews the entire change end-to-end _(per-phase: Phase 1 green, Phase 2 green after 2 rounds, Phase 3 config green + hideWhenNestedRelated fix green)_
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] All tests pass: `npx turbo run test --filter=@moix197/base-ui --filter=@moix197/dashboard --filter=@moix197/helpers` _(base-ui 52, dashboard 389, helpers 467 — all pass)_
- [x] MCP `validate_config` called on `incomingEmails` and `aiEmailDrafts` _(both 0 err / 0 warn)_
- [x] Confirm `categoryConfigMetaSchema.ts` NOT modified (no top-level key changes introduced by this plan) _(empty diff vs develop)_
- [x] No CLAUDE.md invariants violated (SolidButton used; no raw fetch in dashboard components; `disabled: true` used not custom markup) _(grep-verified)_
- [ ] Manual golden-path test: open a weddings incomingEmails item with a `ready` draft → Approve → Send → confirm sent status
- [ ] Manual edge-case test: open an item with no draft → see "No draft yet" indicator
- [ ] Manual edge-case test: open an item with status `generating` → see "Draft generating…" indicator
- [ ] Confirm ArrayList on all other related entries (non-aiEmailDrafts) is unchanged
- [ ] **In-flight guard checks:**
  - Confirm no action button visible/enabled when status is `sending` or `regenerating`
  - Confirm Approve button reappears when status is `rejected`
  - Confirm Regenerate button is visible when status is `failed`
  - Confirm Send with empty `editedReply` falls back to `draftReply` (sends the AI text); Send with BOTH empty marks draft `failed` ("No reply content to send"), sends no email. Do NOT block Send on empty `editedReply`.
- [ ] Confirm `DraftPendingIndicator` renders **instead of** (not alongside) the form when status is in-pipeline or no draft exists
- [ ] Confirm weddings `fieldPermissions` (verify-only, no edit): `owner.fieldPermissions.aiEmailDrafts.update` is already `['editedReply', 'status']` via `get_rbac`
- [ ] Confirm `hideWhenNestedRelated: true` prevents recursion on inline path — no `incomingEmails` rendered inside inline `aiEmailDrafts`
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

## Documentation

| Change | Documentation location |
|---|---|
| `CustomActionButtons` component API | `packages/base-ui/README.md` — API / Available Components section |
| Inline customActions support in related embed | `packages/base-dashboard/README.md` — Related Items section |
| `AI_DRAFT_PIPELINE_STATUSES` helper | `packages/helpers/README.md` — Available Methods section |

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `CustomActionButtons` renders/hides buttons by `shouldShowAction`; disabled state; confirm modal wiring; loading state | `packages/base-ui/src/__tests__/CustomActionButtons.test.tsx` |
| Phase 2 | Inline related path renders `CustomActionButtons` when `customActions` present; `DraftPendingIndicator` on null/pipeline status; ArrayList path unchanged | `packages/base-dashboard/src/__tests__/RelatedItemWithList.test.tsx` |
| Phase 2 | `AI_DRAFT_PIPELINE_STATUSES` constant contains expected values; does not include terminal statuses (ready, approved, sent, rejected, failed, skipped) | `packages/helpers/src/__tests__/aiDraftStatuses.test.ts` |
| Phase 3 | Pure config — covered by `validate_config` | n/a |

> **Note:** `npx turbo run test --filter=base-ui` covers Phase 1 regression going forward.

## Human Summary

**What and why:** Today the AI email draft on the incomingEmails page renders as a
mini table with a quickMenu. The quickMenu is the only place the four action
buttons (Approve, Send, Reject, Regenerate) appear. We want the draft to render
as a proper inline form directly on the email page, with the action buttons
sitting above it — exactly like any other rich related embed.

**How the phases connect:**

- Phase 1 builds the reusable `CustomActionButtons` row (the one genuinely new
  piece) and tests it in isolation.
- Phase 2 wires `customActions` into the existing inline related-item render
  path in `base-dashboard`, adds the pending/empty state indicator, and
  extracts the pipeline-status list to helpers for testability.
- Phase 3 flips the config: drops `showAsArrayList` from the aiEmailDrafts
  related entry so it takes the inline path, marks `status` and `draftReply`
  read-only via `disabled: true`, and suppresses the back-link recursion.
  (Weddings `fieldPermissions` already whitelists `status` — verify only, no edit.)
- Phase 4 is manual end-to-end verification (weddings only).

**End result:** The AI draft renders inline on the email page. Action buttons
appear above the form, respect `showWhen` conditions, fire confirm modals, and
successfully mutate status in weddings tenants. The `editedReply`
textarea is editable; `status` and `draftReply` are display-only. When no draft
exists or is still generating (pipeline statuses: pending/classifying/building_context/generating/validating/regenerating), a lightweight indicator renders **instead of** the form entirely — the form only appears once the draft is ready for human interaction.
The ArrayList path for all other related entries is untouched.

**Key trade-offs:**
- `disabled: true` (config-native) used for read-only fields rather than custom
  markup — consistent with `merchantAccount.ts` precedent.
- `hideWhenNestedRelated: true` used on the `incomingEmails` back-link in
  `aiEmailDrafts.ts` to prevent recursion rather than adding depth-guard logic.
- Gyms is out of scope: no RBAC/registry changes. Its pre-existing
  `fieldPermissions` gap (missing `status`) is intentionally left unfixed.
