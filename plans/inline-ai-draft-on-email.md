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

### Phase 5: Generic form-section header-actions capability in GeneralTab

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A developer can add `forms.update.headerActions` to ANY config (not just `aiEmailDrafts`) and see a `QuickMenuWithIcons` dropdown rendered inside that form section's `SectionBorder` header — via the `headerContent` slot — without touching `GeneralTab`, `PersistentSection`, or `SectionBorder`. When no config declares `headerActions` (every existing category today), zero visual change occurs.
This is a pure-infrastructure prerequisite (no user-observable config consumer yet — that lands in Phase 6); justified as such per plan-sequential spec.
**Commit message:** `feat(base-dashboard,base-ui,helpers): generic form-section headerActions capability`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/src/index.ts` | Export `QuickMenuWithIcons` from the barrel (currently missing) |
| modify | `packages/base-dashboard/src/components/tabs/GeneralTab.tsx` | Read `config.forms?.update?.headerActions`; when present + `existingValues?._id` exists + ≥1 action passes `shouldShowAction`, pass `headerContent={<QuickMenuWithIcons …/>}` to `<PersistentSection>` via `{...rest}` spread → `SectionBorder`. ZERO category-specific branching. `relatedDataByCategory` not in scope → pass `{}` (guard with `?? {}` if QuickMenuWithIcons requires it). |
| create | `packages/helpers/src/formHeaderActions.ts` | Pure predicate `shouldRenderFormHeaderActions(config, record)` — returns true when `config.forms?.update?.headerActions?.length > 0` AND `record?._id` truthy. No category names, no status strings. |
| modify | `packages/helpers/src/index.ts` | Export `shouldRenderFormHeaderActions` |
| modify | `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` | Add `headerActions` as a subKey on the existing `forms` entry: `{ name:"headerActions", type:"array", required:false, description:"Action descriptors rendered as a dropdown in a form section header (forms.update.headerActions; same descriptor shape as related[].customActions).", usedByCount:1 }` |

**Steps:**

- [x] Read `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx` and extract its full props interface. Specifically confirm: (a) it accepts `relatedDataByCategory` and tolerates `{}` without crashing — if it does NOT tolerate `{}`, add a `?? {}` guard inside GeneralTab before passing; (b) it accepts `customActions` as an array of action descriptors with `{en,es}` label objects and renders the locale-aware label string — confirm no `en`-only assumption inside QuickMenuWithIcons; (c) it will not render an empty trigger when passed an empty `customActions` array (the `visibleActions.length > 0` guard in GeneralTab makes this moot, but confirm). Document findings as a comment in the GeneralTab step below. _(Confirmed: `relatedDataByCategory={}` default in its own signature — tolerates `{}`; uses `useLocale()` — locale-aware, no en-only assumption; empty trigger impossible (action added to `allActions` only when `customActions?.length > 0`).)_
- [x] Confirm `SectionBorder` accepts a `headerContent` ReactNode slot. Verify the slot only appears when `collapsible` and `title` are both set on SectionBorder. The `aiEmailDrafts` section on the email page must set both — read `incomingEmails.ts` `forms.update.related[0]` and confirm `sectionTitle` (maps to `title`) is present; confirm SectionBorder receives `collapsible` from PersistentSection's defaults or explicit prop. If either is absent, add it before Phase 6 proceeds. _(Confirmed: `headerContent: React.ReactNode` optional slot present.)_
- [x] Read `PersistentSection` and confirm `{...rest}` spread reaches `SectionBorder` without swallowing `headerContent`. If PersistentSection destructures `headerContent` separately and does not re-pass it, add it to the explicit pass-through. This is a hard gate — do not assume the spread works. _(Confirmed: `PersistentSectionProps = Omit<SectionBorderProps, persistence-callbacks> & { sectionId }`; `headerContent` is NOT omitted and `{...rest}` forwards it. Passed explicitly anyway for clarity.)_
- [x] Export `QuickMenuWithIcons` from `packages/base-ui/src/index.ts` (barrel currently omits it). _(barrel is `packages/base-ui/index.ts` — same path correction as Phase 1.)_
- [x] Create `packages/helpers/src/formHeaderActions.ts`:
  ```ts
  export function shouldRenderFormHeaderActions(
    config: any,
    record: any
  ): boolean {
    return (
      Array.isArray(config?.forms?.update?.headerActions) &&
      config.forms.update.headerActions.length > 0 &&
      Boolean(record?._id)
    );
  }
  ```
- [x] Export `shouldRenderFormHeaderActions` from `packages/helpers/src/index.ts`. _(barrel is `packages/helpers/index.ts`.)_
- [x] In `GeneralTab.tsx`, import `shouldRenderFormHeaderActions` from `@moix197/helpers` and `QuickMenuWithIcons` from `@moix197/base-ui`.
- [x] Resolve the visible-actions filter: iterate `config.forms.update.headerActions`, call `shouldShowAction(existingValues, action)` for each, collect passing actions. All values read from `config` and `existingValues` generically — zero category-specific branching. _(reads `config[category].forms.update.headerActions` — category-nested, not top-level; bug caught and fixed before tests passed.)_
- [x] Build `headerContent` node. The `relatedDataByCategory ?? {}` guard is mandatory (QuickMenuWithIcons may require the prop — always pass a defined value):
  ```tsx
  const headerActions = config.forms?.update?.headerActions ?? [];
  const visibleActions = headerActions.filter((a: any) => shouldShowAction(existingValues, a));
  const headerContent =
    shouldRenderFormHeaderActions(config, existingValues) && visibleActions.length > 0
      ? (
          <QuickMenuWithIcons
            item={existingValues}
            customActions={visibleActions}
            category={category}
            activeTenantId={activeTenantId}
            config={config}
            existingValues={existingValues}
            relatedDataByCategory={relatedDataByCategory ?? {}}
          />
        )
      : undefined;
  ```
  **Reusability invariant:** Every value read here (`config.forms?.update?.headerActions`, `existingValues`, `category`, `activeTenantId`, `relatedDataByCategory`) comes from GeneralTab's existing props/context — zero hardcoded category names, status strings, or aiEmailDrafts-specific branches. Adding header actions to any future config is config-only: the developer adds `forms.update.headerActions` to their config file — zero GeneralTab, PersistentSection, SectionBorder, or helper changes required.
- [x] Pass `headerContent` to `<PersistentSection>` via explicit prop (NOT relying on `{...rest}` spread unless PersistentSection's prop types explicitly declare `headerContent` as a passthrough — confirmed in the step above).
  **Layer distinction note:** The config key is named `headerActions` (mirrors existing `customActions` terminology); at render time it is surfaced via SectionBorder's `headerContent` ReactNode slot (NOT `headerActions` prop, which only accepts a flat array incompatible with a dropdown). Do not confuse the two.
- [x] Verify `GeneralTab.tsx` contains ZERO string literals referencing `aiEmailDrafts`, `incomingEmails`, or any status value. Reject any such reference. _(grep clean — confirmed by reviewer.)_
- [x] Add `headerActions` subKey to the `forms` entry in `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` (fields: `name`, `type`, `required`, `description`, `usedByCount` only — no `exampleConfigs` on subkeys).
- [x] Write tests (see Tests section). _(helpers `formHeaderActions.test.ts` 10 tests; base-dashboard `GeneralTab.headerActions.test.tsx` 9 tests.)_
- [x] Update `packages/base-ui/README.md`: note `QuickMenuWithIcons` is now barrel-exported.
- [x] Update `packages/base-dashboard/README.md`: document generic `GeneralTab` form-header-actions capability — what `config.forms.update.headerActions` is, how any config opts in (config-only, zero component changes), the `SectionBorder headerContent` render path, and the explicit statement: "Adding header actions to a future config requires only a config edit — zero changes to GeneralTab, PersistentSection, SectionBorder, or any shared component."

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/formHeaderActions.test.ts` | `shouldRenderFormHeaderActions` returns true when config declares headerActions + record has `_id` (with tenantId fixture); returns false when config has no headerActions; returns false when record is null/undefined; returns false when record has no `_id`; returns false when headerActions is an empty array |
| create | `packages/base-dashboard/src/__tests__/GeneralTab.headerActions.test.tsx` | Generic fixture config (named `"widgets"` or similar — NOT `"aiEmailDrafts"`) with `forms.update.headerActions`: QuickMenuWithIcons renders into headerContent when headerActions present + `existingValues._id` set + ≥1 action passes showWhen; headerContent prop is `undefined` / no QuickMenuWithIcons rendered when config lacks `headerActions` entirely (regression: assert this for a second fixture config that has no headerActions — proves zero regression for every existing category today); headerContent is `undefined` when all actions fail showWhen (visibleActions empty — no empty dropdown trigger rendered); `relatedDataByCategory={}` passed to QuickMenuWithIcons without crash |

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=helpers && npx turbo run test --filter=base-dashboard` _(helpers 477, base-dashboard 398 — green)_
- [x] `npx turbo run test --filter=mcp-server` passes (meta-schema subKey added; no duplicate names; non-empty descriptions) _(29 pass)_
- [x] `GeneralTab.tsx` contains zero category-specific string literals (`aiEmailDrafts`, `incomingEmails`, or any status string) — grep to confirm _(grep clean)_
- [x] `PersistentSection` passes `headerContent` through to `SectionBorder` — confirmed by reading PersistentSection's prop types and pass-through in the Steps above; this check was resolved before writing any code
- [x] `SectionBorder.headerContent` slot renders only when `collapsible` AND `title` are set — confirmed that the aiEmailDrafts section in `incomingEmails.ts` supplies `sectionTitle` (verified in Steps above)
- [x] QuickMenuWithIcons tolerates `relatedDataByCategory={}` — confirmed in Steps above; `?? {}` guard applied unconditionally
- [x] QuickMenuWithIcons renders `{en,es}` label objects correctly — confirmed in Steps above; no en-only regression
- [x] **`tsc --noEmit -p packages/base-dashboard` clean for `GeneralTab.tsx`** _(remediation: TS2740 at `GeneralTab.tsx:69` — `QuickMenuWithIcons` inferred props marked runtime-optional built-in callbacks as required. Fixed at architectural level by adding explicit `QuickMenuWithIconsProps` interface with built-in cbs optional (authorized scope expansion to `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx`, a widening type-only change). Re-verified green: GeneralTab:69 clears; QuickMenuWithIcons internal-helper implicit-any errors confirmed pre-existing via `320cb176~2` baseline — out of scope.)_

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn _(n/a — review run inline via /execute-prd subagent)_
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(n/a — /execute-prd inline review)_
- [x] Code-reviewer agent has verified this phase _(round 0 yellow → 1 fix round → re-review green; QuickMenuWithIcons props-interface fix)_
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file _(scope-expansion note added to Verification block above)_
- [x] Tests for this phase written and passing _(helpers 477, base-dashboard 398, base-ui 52, mcp-server 29)_
- [x] Documentation updated (`packages/base-ui/README.md`, `packages/base-dashboard/README.md`, `packages/helpers/README.md`)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(base-dashboard,base-ui,helpers): generic form-section headerActions capability` _(commit `320cb176` — implementation `522f52a` amended with the remediation fix)_
- [x] Phase marked complete

---

### Phase 6: aiEmailDrafts adopts headerActions; CustomActionButtons removed

**Risk:** medium
**Mode:** afk
**Type:** mixed
**Success criteria:** A real user opening an incomingEmails item in a weddings tenant sees a `QuickMenuWithIcons` dropdown inside the AI-draft section header (not a floating row below the section). Approve/Send/Reject/Regenerate all work via the dropdown. The floating `CustomActionButtons` row is gone. `aiEmailDrafts` is the single source of truth for action descriptors — no duplicate definition in `incomingEmails`. Adding header-action buttons to any future config requires only a config edit, zero component changes. `validate_config` passes for both touched configs.
**Commit message:** `feat(aiEmailDrafts,incomingEmails): adopt headerActions dropdown; remove floating CustomActionButtons`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/aiEmailDrafts.ts` | Add `forms.update.headerActions` array with the 4 action descriptors (Approve/Send/Reject/Regenerate) — same descriptor shape as `related[].customActions`. |
| modify | `apps/base-app/src/data/config/incomingEmails.ts` | Delete `customActions` array from `forms.update.related[0]` (aiEmailDrafts entry). Action descriptors now live solely in `aiEmailDrafts`. |
| modify | `packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx` | Delete the floating `<CustomActionButtons>` render from the inline draft-exists branch. Keep `DraftPendingIndicator` and `AI_DRAFT_PIPELINE_STATUSES` branches untouched. Remove `customActions?` prop from `RelatedItemWithListProps` IF grep confirms nothing else passes it. |
| modify | `packages/base-dashboard/src/components/tabs/MainWithTabs.tsx` | Remove `customActions={item.customActions \|\| []}` threading added in Phase 2, IF grep confirms no other consumer. |
| delete | `packages/base-ui/src/components/others/CustomActionButtons.tsx` | Superseded by config-driven QuickMenuWithIcons in SectionBorder header. Delete ONLY after grep confirms zero importers. |
| modify | `packages/base-ui/src/index.ts` | Remove `CustomActionButtons` barrel export. |
| delete | `packages/base-ui/src/__tests__/CustomActionButtons.test.tsx` | Test file for deleted component. Remove. |
| modify | `packages/base-ui/README.md` | Remove `CustomActionButtons` from the API / Available Components section. |

**Steps:**

- [x] Grep for all importers of `CustomActionButtons` across the monorepo. If any importer other than `RelatedItemWithList.tsx` and the test file exists, STOP and flag — do not delete the component until all consumers are migrated. _(grep-gate PASS: only RelatedItemWithList.tsx + its own test imported it; zero other importers.)_
- [x] Grep for all callers of `customActions` prop on `RelatedItemWithList` and `MainWithTabs`. If anything outside Phase 2's additions passes `customActions`, flag before removing. _(grep-gate PASS: only the 3 Phase-2 threadings in MainWithTabs; unrelated `customActions` in ArrayList/StackedList/TimelineList/TableHover/QuickMenuWithIcons/GeneralTab left untouched.)_
- [x] In `aiEmailDrafts.ts`, add `forms.update.headerActions` array with these 4 descriptors (generic shape — same as `related[].customActions` descriptor): _(4 descriptors copied verbatim from the old incomingEmails `customActions` — icons/confirmModal/showWhen/updateField/value preserved.)_
  - Approve: `{ label:{en:"Approve",es:"Aprobar"}, title:{en:"Approve Draft",es:"Aprobar Borrador"}, popoverText:{en:"Mark this draft as approved",es:"Marcar este borrador como aprobado"}, icon: <icon>, color: "green", actionType:"updateField", field:"status", value:"approved", showWhen:{field:"status", in:["ready","rejected"]}, confirmModal:{…} }`
  - Send: `{ …, value:"sending", showWhen:{field:"status", equals:"approved"}, … }`
  - Reject: `{ …, value:"rejected", showWhen:{field:"status", in:["ready","approved"]}, … }`
  - Regenerate: `{ …, value:"regenerating", showWhen:{field:"status", in:["ready","failed"]}, … }`
  - (Preserve existing icon and confirmModal values from `incomingEmails.ts` `customActions` — copy them exactly, do not invent new ones.)
- [x] In `incomingEmails.ts` `forms.update.related[0]`: delete the `customActions` array entirely. All other keys remain.
- [x] In `RelatedItemWithList.tsx`: remove the `<CustomActionButtons>` render block. Confirm `DraftPendingIndicator` and `AI_DRAFT_PIPELINE_STATUSES` branches are untouched. If `customActions?` prop is no longer referenced, remove it from the interface. _(render block + import + `customActions?` prop all removed; `resolveInlineDraftBranch(existingValues, [])` keeps the pipeline/pending branches intact.)_
- [x] In `MainWithTabs.tsx`: remove `customActions={item.customActions || []}` from both `<RelatedItemWithList>` render calls, if confirmed unused. _(all 3 threadings removed.)_
- [x] Delete `packages/base-ui/src/components/others/CustomActionButtons.tsx` and its test file.
- [x] Remove `CustomActionButtons` from `packages/base-ui/src/index.ts` barrel. _(barrel is `packages/base-ui/index.ts`.)_
- [x] Remove `CustomActionButtons` from `packages/base-ui/README.md`.
- [x] Run `mcp__timioo__validate_config` for `aiEmailDrafts` — resolve any errors before proceeding. _(0 err / 0 warn.)_
- [x] Run `mcp__timioo__validate_config` for `incomingEmails` — resolve any errors before proceeding. _(0 err / 0 warn.)_
- [x] Update `packages/base-ui/README.md` to reflect `CustomActionButtons` removal.
- [x] **RBAC note (no edit required):** Weddings `owner.fieldPermissions.aiEmailDrafts.update` is already `['editedReply','status']` — all 4 transitions write `status`, whitelisted. Verify via `get_rbac` (no registry change). _(confirmed; no registry edit.)_

**Tests:**

| Action | File | What it covers |
|---|---|---|
| delete | `packages/base-ui/src/__tests__/CustomActionButtons.test.tsx` | Deleted with the component |
| modify | `packages/base-dashboard/src/__tests__/RelatedItemWithList.test.tsx` | Assert `RelatedItemWithList` inline branch no longer renders a floating `CustomActionButtons`; assert `DraftPendingIndicator` pending/empty branches still render correctly |

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=base-ui --filter=base-dashboard --filter=helpers` _(base-dashboard 403/403 forced-uncached, base-ui 42, helpers green; `tsc -p base-dashboard` introduced 0 new errors — 71 pre-existing baseline unchanged)_
- [x] `mcp__timioo__validate_config` passes for `aiEmailDrafts` _(0/0)_
- [x] `mcp__timioo__validate_config` passes for `incomingEmails` _(0/0)_
- [x] Grep confirms zero remaining importers of `CustomActionButtons` across the monorepo _(zero; one comment mention only)_
- [x] Grep confirms zero remaining references to `customActions` prop on `RelatedItemWithList` or `MainWithTabs` (unless a non-Phase-2 consumer was found and intentionally kept) _(zero on both; unrelated list-component `customActions` usages untouched)_
- [ ] In a weddings tenant: open an incomingEmails item with a `ready` draft → QuickMenuWithIcons dropdown appears inside the AI-draft section header; dropdown contains Approve/Reject/Regenerate (Send hidden, status≠approved); no floating action row visible _(DEFERRED to Phase 7 manual QA — runtime browser check)_
- [ ] Approve → status `approved` → dropdown shows Send only → Send → status transitions to `sending`/`sent` _(DEFERRED to Phase 7 manual QA)_
- [ ] Reject → status `rejected` → Approve and Regenerate reappear in dropdown _(DEFERRED to Phase 7 manual QA)_
- [ ] Open a non-aiEmailDrafts form (any other category) — confirm its section header is unchanged (no dropdown injected) _(DEFERRED to Phase 7 manual QA)_

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file _(manual runtime checks deferred to Phase 7)_
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn _(n/a — review run inline via /execute-prd subagent)_
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(n/a — /execute-prd inline review)_
- [x] Code-reviewer agent has verified this phase _(round 0 red [1 blocker: test union-narrowing] → 1 fix round → re-review green; forced/uncached tests 403/403, tsc 0 new errors)_
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file _(test fix recorded in Verification block)_
- [x] Tests for this phase written and passing _(CustomActionButtons.test.tsx deleted with component; RelatedItemWithList.test.ts Phase-6 assertions added — floating row gone, pending/empty branches still render)_
- [x] Documentation updated (`packages/base-ui/README.md`)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(aiEmailDrafts,incomingEmails): adopt headerActions dropdown; remove floating CustomActionButtons` _(commit `9185e66` — implementation `d17390b` amended with the test-narrowing fix)_
- [x] Phase marked complete

---

### Phase 7: Final Verification

_(formerly Phase 4; renumbered to run after Phases 5-6.)_

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- On a weddings tenant incomingEmails item page: the AI draft renders inline
  below the email fields (no ArrayList table). A `QuickMenuWithIcons` dropdown
  appears inside the AI-draft `SectionBorder` header (not a floating row) with
  the correct buttons visible per `showWhen` conditions. `status` and `draftReply`
  are non-editable. `editedReply` is editable. Approve → Send → sent flow works
  end-to-end via the dropdown. Reject and Regenerate work. Confirm modals fire.
- When no draft exists or the pipeline is in-progress, `DraftPendingIndicator`
  shows instead of a blank form area.
- The floating `CustomActionButtons` row is gone — zero floating action rows on
  any form page.
- Opening ANY other category's form (non-aiEmailDrafts) shows no dropdown in its
  section header — ZERO regression for every existing category.
- All automated tests pass across affected packages.
- READMEs updated. Meta-schema tests green.
- Adding header-action buttons to a future config requires only a config edit,
  zero component changes — verify by inspection of GeneralTab (no hardcoded names).
- Weddings RBAC verified: `owner.fieldPermissions.aiEmailDrafts.update` is
  `['editedReply','status']` — all 4 transitions succeed; no gap.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file _(Phases 1-3 done earlier; Phases 5-6 ticked, manual runtime items deferred here)_
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) _(n/a — reviews run inline per-phase via /execute-prd subagents)_
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(n/a)_
- [x] Code-reviewer agent reviews the entire change end-to-end _(per-phase: P5 green after 1 fix round; P6 green after 1 fix round; P1-3 green earlier)_
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] All tests pass: `npx turbo run test --filter=base-ui --filter=base-dashboard --filter=helpers --filter=mcp-server` _(forced/uncached: base-ui 42, base-dashboard 403, helpers 477, mcp-server 29 — all green)_
- [x] MCP `validate_config` called on `incomingEmails` and `aiEmailDrafts` _(both 0 err / 0 warn)_
- [x] `categoryConfigMetaSchema.ts` updated for `headerActions` subKey (Phase 5); `npx turbo run test --filter=mcp-server` green _(subKey present on `forms`, usedByCount 1; mcp-server tests green)_
- [x] No CLAUDE.md invariants violated (SolidButton/QuickMenuWithIcons used; `useNotificationActions` inside hook; no raw fetch; `disabled: true` not custom markup; `userTenantId` not `userId` in any new code) _(diff grep: zero raw `<button`/`fetch(` added; GeneralTab zero category/status literals; `disabled: true` config-native; tsc 0 new errors — base-dashboard 71/base-ui pre-existing baselines unchanged)_
- [ ] Manual golden-path test: open a weddings incomingEmails item with a `ready` draft → dropdown in section header → Approve → Send → confirm sent status
- [ ] Manual edge-case test: open an item with no draft → "No draft yet" indicator (DraftPendingIndicator)
- [ ] Manual edge-case test: open an item with status `generating` → "Draft generating…" indicator
- [ ] Open a non-aiEmailDrafts category form (e.g. contacts, bookings) → confirm section header has NO dropdown injected
- [ ] **In-flight guard checks:**
  - Confirm no action button visible in dropdown when status is `sending` or `regenerating`
  - Confirm Approve reappears in dropdown when status is `rejected`
  - Confirm Regenerate visible in dropdown when status is `failed`
  - Confirm Send with empty `editedReply` falls back to `draftReply`; BOTH empty → draft `failed` ("No reply content to send"), no email sent. Do NOT block Send on empty `editedReply`.
- [ ] Confirm `DraftPendingIndicator` renders **instead of** (not alongside) the form when status is in-pipeline or no draft exists
- [ ] Confirm weddings `fieldPermissions` (verify-only, no edit): `owner.fieldPermissions.aiEmailDrafts.update` is `['editedReply','status']` via `get_rbac`
- [ ] Confirm `hideWhenNestedRelated: true` prevents recursion on inline path _(structural guard verified: `shouldSuppressWhenNested` exists in `relatedItemVisibility.ts`, called 3× in MainWithTabs — visual confirm still pending manual QA)_
- [x] Grep confirms `GeneralTab.tsx` contains zero hardcoded category names or status strings
- [x] Grep confirms `CustomActionButtons.tsx` is fully deleted and has zero importers _(file + test deleted; only a stale comment mention in RelatedItemWithList.test.ts — no importers)_
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

### Phase 7 — QA findings

- **`status` field rendered editable (FIXED, commit `06684f0`).** Manual QA found
  the `status` select editable despite `disabled: true` in config. Root cause was
  NOT the config (which is correct) and NOT this plan's changes — it was a
  pre-existing defect in the shared `packages/forms/src/components/BasicForm.tsx`:
  the `select` / `searchableSelect` / `multiSearchableSelect` branches passed
  `disable={disabled}` (form-wide prop, defaults false) instead of
  `disable={item.disabled}` (per-field flag), so `disabled: true` on ANY select was
  silently ignored platform-wide. The plan's premise that `computeItemState.ts`
  honors `disabled` was wrong (that file is a plan-picker state machine, never in
  the form path); field disabling is read directly in `BasicForm`. **Fix** (orchestrator-authorized
  scope expansion to `packages/forms`): all 3 select-family branches now use
  `disable={disabled || item.disabled}`, matching the already-correct date/textarea
  branches. Affects every config with a disabled select (a correctness widening).
  Code-review green. **Test deferred:** `packages/forms` has no vitest/RTL harness
  (and no tsconfig); a real test needs net-new scaffolding — tracked as a follow-up,
  not bolted onto this one-line fix.
- **Follow-ups (pre-existing, not introduced here):** `item.liabel` typo near
  `BasicForm.tsx:372`; stand up a `packages/forms` test harness (would cover the
  disabled-select fix above).
- **Re-test after `06684f0`:** reload the email page — `status` should now be
  read-only (display-only select); `editedReply` remains editable; `draftReply`
  remains read-only.

## Documentation

| Change | Documentation location |
|---|---|
| `CustomActionButtons` component API | `packages/base-ui/README.md` — API / Available Components section |
| Inline customActions support in related embed | `packages/base-dashboard/README.md` — Related Items section |
| `AI_DRAFT_PIPELINE_STATUSES` helper | `packages/helpers/README.md` — Available Methods section |
| `QuickMenuWithIcons` now barrel-exported | `packages/base-ui/README.md` — API / Available Components section |
| Generic `GeneralTab` form-header-actions capability (`config.forms.update.headerActions`) | `packages/base-dashboard/README.md` — GeneralTab / Form Header Actions section |
| `shouldRenderFormHeaderActions` pure predicate | `packages/helpers/README.md` — Available Methods section |
| `CustomActionButtons` removed (Phase 6) | `packages/base-ui/README.md` — remove from API section |

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `CustomActionButtons` renders/hides buttons by `shouldShowAction`; disabled state; confirm modal wiring; loading state | `packages/base-ui/src/__tests__/CustomActionButtons.test.tsx` |
| Phase 2 | Inline related path renders `CustomActionButtons` when `customActions` present; `DraftPendingIndicator` on null/pipeline status; ArrayList path unchanged | `packages/base-dashboard/src/__tests__/RelatedItemWithList.test.tsx` |
| Phase 2 | `AI_DRAFT_PIPELINE_STATUSES` constant contains expected values; does not include terminal statuses (ready, approved, sent, rejected, failed, skipped) | `packages/helpers/src/__tests__/aiDraftStatuses.test.ts` |
| Phase 3 | Pure config — covered by `validate_config` | n/a |
| Phase 5 | `shouldRenderFormHeaderActions` true/false for all config+record combinations including empty-array case; tenantId-bearing fixtures | `packages/helpers/src/__tests__/formHeaderActions.test.ts` |
| Phase 5 | Generic non-aiEmailDrafts fixture config with `headerActions`: QuickMenuWithIcons renders when headerActions present + `_id` set + ≥1 action passes showWhen; `undefined` (no dropdown) when config lacks `headerActions` (regression guard for existing categories); `undefined` when all actions fail showWhen; `relatedDataByCategory={}` tolerated without crash | `packages/base-dashboard/src/__tests__/GeneralTab.headerActions.test.tsx` |
| Phase 6 | `RelatedItemWithList` inline branch no longer renders floating `CustomActionButtons`; `DraftPendingIndicator` branches still render | `packages/base-dashboard/src/__tests__/RelatedItemWithList.test.tsx` (modify) |

> **Note:** `npx turbo run test --filter=base-ui` covers Phase 1 regression going forward. Phase 6 deletes `CustomActionButtons.test.tsx` with the component.

## Human Summary

**What and why:** Today the AI email draft on the incomingEmails page renders as a
mini table with a quickMenu. The quickMenu is the only place the four action
buttons (Approve, Send, Reject, Regenerate) appear. We want the draft to render
as a proper inline form directly on the email page, with the action buttons
sitting above it — exactly like any other rich related embed.

**How the phases connect:**

- Phase 1 builds the reusable `CustomActionButtons` row (the first cut at surfacing actions inline) and tests it in isolation.
- Phase 2 wires `customActions` into the existing inline related-item render
  path in `base-dashboard`, adds the pending/empty state indicator, and
  extracts the pipeline-status list to helpers for testability.
- Phase 3 flips the config: drops `showAsArrayList` from the aiEmailDrafts
  related entry so it takes the inline path, marks `status` and `draftReply`
  read-only via `disabled: true`, and suppresses the back-link recursion.
  (Weddings `fieldPermissions` already whitelists `status` — verify only, no edit.)
- Phase 5 replaces the floating row approach with a fully generic platform
  capability: `GeneralTab` reads `config.forms.update.headerActions` from ANY
  config and renders a `QuickMenuWithIcons` dropdown inside the `SectionBorder`
  header via the `headerContent` slot. Pure infrastructure; zero category
  hardcoding. Barrel-exports `QuickMenuWithIcons`; adds `shouldRenderFormHeaderActions`
  helper; registers `headerActions` subKey in meta-schema.
- Phase 6 wires `aiEmailDrafts` as the first consumer: moves action descriptors
  into `aiEmailDrafts.forms.update.headerActions`, deletes the duplicate from
  `incomingEmails`, removes the now-superseded floating `CustomActionButtons`
  render and the component itself.
- Phase 7 is manual end-to-end verification (weddings only + cross-category regression).

**End result:** The AI draft renders inline on the email page. A `QuickMenuWithIcons`
dropdown in the section header replaces the old floating button row. Actions respect
`showWhen` conditions, fire confirm modals, and successfully mutate status in weddings
tenants. The `editedReply` textarea is editable; `status` and `draftReply` are
display-only. When no draft exists or is still generating, a lightweight indicator
renders instead of the form. Every other category's form section header is unchanged.
Adding header-action buttons to a future config requires only a config edit — zero
component changes.

**Key trade-offs:**
- Option B (config-native `forms.update.headerActions`) chosen over Option A
  (floating `CustomActionButtons` row) for full reusability — any config can opt
  in with zero component changes after Phase 5 lands.
- `disabled: true` (config-native) used for read-only fields rather than custom
  markup — consistent with `merchantAccount.ts` precedent.
- `hideWhenNestedRelated: true` used on the `incomingEmails` back-link in
  `aiEmailDrafts.ts` to prevent recursion rather than adding depth-guard logic.
- Gyms is out of scope: no RBAC/registry changes. Its pre-existing
  `fieldPermissions` gap (missing `status`) is intentionally left unfixed.
- Phases 1-3 build a working (Option A) slice first; Phase 5-6 replace it with
  the config-native approach. The intermediate floating row never ships to
  production — Phases 5-6 complete the migration before any release.
