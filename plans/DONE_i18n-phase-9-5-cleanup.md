# Plan: i18n Phase 9.5 — Client-Side Chrome Cleanup [DONE]

**Created:** 2026-05-28
**Completed:** 2026-05-29
**Branch:** feature/add-i18n-support
**Status:** complete

## Context

Phases 1a–9 of `plans/i18n-translation-rollout.md` (commits 19f0331–2b8eb41) translated all in-scope config files and the majority of non-config UI chrome. A user walkthrough of the ES locale revealed a cohesive set of remaining English strings that were missed — primarily in the filter panel, QuickMenu row actions, header tooltips, the comments subdir, notifications badge labels, auth flows, and several dashboard pages. This plan is a focused sweep to close those gaps without introducing new architecture — purely applying the `uiStrings.*[locale]` / `useLocale()` pattern established in Phase 1a to the remaining surfaces. No config files, lifecycle hooks, RBAC, or `categoryConfigMetaSchema.ts` are touched.

**Parent plan position:** This plan executes as Phase 9.5, slotting between Phase 9 (final config + interpolate work) and Phase 10 (final hil walkthrough) of `plans/i18n-translation-rollout.md`.

## Scope

**In scope:**
- `packages/base-ui`: filters, QuickMenu, header/nav chrome, comments subdir, tables aria-labels, files subdir, modals/drawers sr-only fallbacks, skeleton a11y, SaveStatusIndicator, PDFExtractionModal
- `packages/forms`: DocumentFileInput, RelatedListInput, InputSelectSearchable, InputText
- `packages/notifications`: NotificationDropdown client chrome + badge type-enum labels
- `apps/base-app`: dashboard pages (category, home, manage, new, itemId, workspaces/new, acceptinvite, root) and auth flows (verify, pwa-bridge-done, pwa-bridge-start, PwaOAuthButton, ConnectGmailButton, OtpInput a11y, PreviewTable + BulkCreateForm aria-labels)

**Out of scope (by design):**
- Server-side notification content (title, message from MongoDB) — deferred to Phase 11
- Dev/error fallback `"Comments config not found"` — internal dev string, never shown to end users in production
- `components/ui/sidebar.tsx` and `components/ui/spinner.tsx` — shadcn-vendored primitives; do not touch
- Marketing / landing pages
- Dev-scratch pages (`test-paypal-payment`, `books/[itemId]`)
- All server-side thrown errors, lifecycle hook messages, email templates

## Pre-existing TS errors (ignore throughout all phases)

Do not attempt to fix these; they pre-date this branch:

- `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/route.ts`
- `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/create/route.ts`
- `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/BulkCreateForm.tsx`
- `packages/queue/` (multiple files)

BulkCreateForm and PreviewTable aria-label edits in Phase 7 must not introduce new TS errors beyond the pre-existing `Set<unknown>` error already present.

## Global Invariants

- `useLocale()` must only be called in Client Components (`'use client'` directive present). All files touched in this plan are already Client Components — no conversions are needed.
- No inline `{en, es}` object literals in component files — all strings through `uiStrings.*[locale]`.
- No `uiStrings` imports in config files.
- No MCP `explain_category` calls needed — this plan touches no configs, models, or RBAC.

## Risk: low

Sweep-style translation work following established Phase 1a patterns. The primary risk is a missed string (surfaces as visible English, not a crash) or a misplaced `useLocale()` in a Server Component (caught by `tsc --noEmit`). No new architecture is introduced.

## Dependencies & Risks

- `packages/i18n` `uiStrings` must have all new keys before any consuming component is edited — Phase 1 is a hard prereq for Phases 2–7
- All consuming packages (`base-ui`, `forms`, `notifications`) already have `@moix197/i18n` as a dependency from prior phases; verify before each package's first edit
- The bilingual-completeness namespace iterator test (`uiStrings-namespaces.test.ts`) auto-covers every new key added in Phase 1; no new test files are needed unless an interpolation token introduces a new code path
- BulkCreateForm and PreviewTable: pre-existing TS errors are exempt; the aria-label edits in Phase 7 must not add new type errors beyond those already present

---

## Phases

### Phase 1: Add all new uiStrings keys (infra prereq)

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Success criteria:** `packages/i18n/src/uiStrings.ts` contains two new namespaces (`filters.*`, `comments.*`) and all extensions to `common`, `nav`, `quickMenu`, `notifications`, `files`, `auth`, `confirmDialog`, `indicators` (or `common`) listed below; `npm test --filter i18n` is green; no component file is changed in this phase.

_Exception justification: this is a pure infrastructure prerequisite. Every phase 2–7 consumes keys defined here. There is no user-visible behavior change from this phase alone._

**Commit message:** `feat(i18n): add filters/comments namespaces and extend uiStrings for 9.5 cleanup`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/i18n/src/uiStrings.ts` | Add `filters.*` namespace (~14 keys), `comments.*` namespace (~10 keys); extend `common.*` (`clearAll`, `clear`, `item`, `search`, `panel`, `dialog`, `language`, `saving`, `previous`, `nothingHere`, `allItems`, `mine`, `upcoming`, `past`, `newPrefix` with `{{singularName}}`); extend `nav.*` (`openQuickNavigation`, `toggleNavigationMenu`, `languageSelection`, `loadingWorkspace`, `dashboard`, `welcomeToDashboard`, `selectOptionFromSidebar`, `manageYourWorkspace`, `allMembers`, `memberFilter`); extend `quickMenu.*` (`edit`, `view`, `openFull` with `{{category}}`, `action`); extend `notifications.*` (`notificationsList`, `deleteNotificationLabel` with `{{title}}`, `typeInfo`, `typeSuccess`, `typeWarning`, `typeError`); extend `files.*` (`loadingImage`, `loadingPdf`, `failedToLoadImage`, `deleteThisFile`, `deleteFileConfirm` with `{{name}}`, `fileUploadedSuccessfully` with `{{name}}`, `extractDataFromPdf`); extend `auth.*` (~25 keys for verify/pwa-bridge flows: `verifyingEmail`, `pleaseWaitSigningIn`, `emailVerified`, `redirectingNow`, `verificationFailed`, `backToLogin`, `invalidExpiredLink`, `gmailConnected`, `signedIn`, `closeTabReturnToApp`, `somethingWentWrong`, `somethingWentWrongTryAgain`, `missingSessionIdentifier`, `redirectingToGoogle`, `connectingToGoogle`, `waitingForSignIn`, `signInSessionExpired`, `failedToStartSignIn`, `waitingForGmail`, `connectGmail`, `gmailConnectSessionExpired`, `failedToStartGmailConnect`, `digitNOfM` with `{{n}}` `{{m}}`, `alreadyAdmin`); extend `confirmDialog.*` (`deleteThisFile`, `deleteComment`); extend `common.*` or add `indicators.unsavedChanges` for SaveStatusIndicator long-form string; all keys placed alphabetically within their namespace |

**Steps:**

- [x] Open `packages/i18n/src/uiStrings.ts`; add new `filters` namespace object with all ~14 keys in alphabetical order (both `en` and `es` values per key)
- [x] Add new `comments` namespace with all ~10 keys in alphabetical order
- [x] Extend `common` namespace: add `clearAll`, `clear`, `item`, `search`, `panel`, `dialog`, `language`, `saving`, `previous`, `nothingHere`, `allItems`, `mine`, `upcoming`, `past`, `newPrefix` — place each alphabetically
- [x] Extend `nav` namespace: add `openQuickNavigation`, `toggleNavigationMenu`, `languageSelection`, `loadingWorkspace`, `dashboard`, `welcomeToDashboard`, `selectOptionFromSidebar`, `manageYourWorkspace`, `allMembers`, `memberFilter`
- [x] Extend `quickMenu` namespace: add `edit`, `view`, `openFull`, `action`
- [x] Extend `notifications` namespace: add `notificationsList`, `deleteNotificationLabel`, `typeInfo`, `typeSuccess`, `typeWarning`, `typeError`
- [x] Extend `files` namespace: add `loadingImage`, `loadingPdf`, `failedToLoadImage`, `deleteThisFile`, `deleteFileConfirm`, `fileUploadedSuccessfully`, `extractDataFromPdf`
- [x] Extend `auth` namespace: add all ~25 verify/pwa-bridge/OtpInput keys including `alreadyAdmin`
- [x] Extend `confirmDialog` namespace: add `deleteThisFile`, `deleteComment`
- [x] Add `unsavedChanges` to `common` (or a new `indicators` namespace if `common` is already too wide) — whichever keeps `common` readable
- [x] Run `npm test --filter i18n` — all tests including the bilingual-completeness iterator must be green
- [x] Run `npx tsc --noEmit` scoped to `packages/i18n` — clean
- [x] Verify no component file was modified in this phase

**Tests:**

No new test files needed — the existing `uiStrings-namespaces.test.ts` bilingual-completeness iterator automatically covers every new key and namespace; the test will fail if any key is missing an `en` or `es` value.

| Action | File | What it covers |
|---|---|---|
| auto-covered | `packages/i18n/src/__tests__/uiStrings-namespaces.test.ts` | Existing iterator validates both `en`/`es` presence for all new keys; new namespaces auto-included |

**Verification:**

- [x] `npm test --filter i18n` passes (bilingual-completeness iterator green for all new keys)
- [x] `npx tsc --noEmit` clean for `packages/i18n`
- [x] Grep `packages/i18n/src/uiStrings.ts` for `filters`, `comments` — both namespaces present
- [x] Grep `packages/i18n/src/uiStrings.ts` for `common.item` — key present with both `en` and `es` values
- [x] No component files modified (confirm with `git diff --name-only`)

**Review Focus:**

- Every new key has both `en` and `es` values — no English-only stubs
- All keys are alphabetically ordered within their namespace
- Interpolation token names match the placeholders documented in the audit (`{{count}}`, `{{category}}`, `{{name}}`, `{{singularName}}`, `{{title}}`, `{{n}}`, `{{m}}`, `{{field}}`, `{{order}}`, `{{label}}`)
- `common.item` is present (needed by `RelatedListInput.tsx` and `InputSelectSearchable.tsx` in Phase 5)
- No inline `{en, es}` literals added to component files
- No lifecycle hook, config, or RBAC file touched

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (bilingual iterator auto-covers)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): add filters/comments namespaces and extend uiStrings for 9.5 cleanup`
- [x] Phase marked complete

---

### Phase 2: Filter panel chrome

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A user switching to ES locale and opening any filter panel sees fully-Spanish filter UI — "Filtros" button, "Resultados de filtros" header, "Presets de filtros" label, preset save/edit/delete modals and toasts — with no English strings visible.

**Commit message:** `feat(i18n): translate filter panel chrome (DataFilter, PresetManager)`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/src/components/filters/DataFilter.tsx` | Add `useLocale()`, replace all ~10 hardcoded strings with `uiStrings.filters.*[locale]` lookups; `filtersActive` and `filterByPlaceholder` use `interpolate()`; the `Filter\nPresets` label uses the single `filters.filterPresets` key (line break handled via CSS, not `\n` in the string) |
| modify | `packages/base-ui/src/components/filters/PresetManager.tsx` | Replace all ~8 remaining hardcoded strings (title tooltips, `<span>Save</span>`, `emptyMessage`, modal headers, toast messages) with `uiStrings.filters.*[locale]` |

**Steps:**

- [x] In `DataFilter.tsx`: add `import { useLocale } from '@moix197/i18n'` and `import { interpolate } from '@moix197/i18n'`; call `const locale = useLocale()`; replace each hardcoded string per the audit inventory; use `interpolate(uiStrings.filters.filtersActive[locale], { count: n })` for the active-count string; use `interpolate(uiStrings.filters.filterByPlaceholder[locale], { label: field.label.toLowerCase() })` for the search placeholder
- [x] In `PresetManager.tsx`: replace L219 title, L222 span, L229 label, L231 emptyMessage, L247/257 titles, L281/354 modal headers, all toast `message:` strings with `uiStrings.filters.*[locale]`; `sortBy` interpolation: `interpolate(uiStrings.filters.sortBy[locale], { field: currentSort.field, order: currentSort.order })`
- [x] Run `npx tsc --noEmit -p packages/base-ui/tsconfig.json` — clean (ignoring pre-existing exemptions)
- [x] Grep `packages/base-ui/src/components/filters/` for bare English patterns (see Verification)

**Tests:**

No automated tests — justified because: pure string-replacement in React render output; the bilingual-completeness iterator covers key presence; visual correctness is verified by locale walkthrough.

**Verification:**

- [x] `npx tsc --noEmit` clean for `packages/base-ui` (pre-existing errors exempted)
- [x] Grep `packages/base-ui/src/components/filters/` for `"Filters"`, `"Filter Results"`, `"Filter Presets"`, `"Clear All"`, `"Save"`, `"Presets"`, `"No saved presets"` — all absent
- [x] Switch app to ES, open a category with filters — "Filtros", "Resultados de filtros", preset labels, save/edit/delete all render in Spanish

**Review Focus:**

- `interpolate()` called correctly for `filtersActive` (count token) and `filterByPlaceholder` (label token)
- `DataFilter.tsx` is a Client Component — `'use client'` directive is present before `useLocale()` call
- The `Filter\nPresets` line break is not baked into the translation string (CSS handles wrapping)
- No config, lifecycle hook, or RBAC file touched

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate filter panel chrome (DataFilter, PresetManager)`
- [x] Phase marked complete

---

### Phase 3: Header chrome + QuickMenu + table/indicator aria-labels

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** Switching to ES and hovering the theme toggle shows "Cambiar a modo claro"; hovering a row's primary action shows "Editar"/"Ver"; topbar language/nav tooltips are in Spanish; table Spinner and Timeline aria-labels are Spanish; the SaveStatusIndicator popover shows the Spanish unsaved-changes message.

**Commit message:** `feat(i18n): translate header chrome, QuickMenu edit/view, table aria-labels, SaveStatusIndicator`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/src/components/buttons/ThemeToggle.tsx` | Replace L15–16 tooltip and L25–26 aria-label with `uiStrings.common.*[locale]` / `uiStrings.nav.*[locale]` lookups |
| modify | `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx` | Replace L426 `popoverText={canEdit ? "Edit" : "View"}` with `uiStrings.quickMenu.edit/view[locale]`; replace L176–181 "Open full {category}" with `interpolate(uiStrings.quickMenu.openFull[locale], { category })`; replace L272 `"Action"` fallback with `uiStrings.quickMenu.action[locale]` |
| modify | `packages/base-ui/src/components/nav/TopBar.tsx` | Replace L68 `"Language selection"`, L92/93 `"Open quick navigation (⌘+K)"`, L122 `"Toggle navigation menu"` with `uiStrings.nav.*[locale]` |
| modify | `packages/base-ui/src/components/tables/TableHover.tsx` | Replace `aria-label="Saving…"` with `uiStrings.common.saving[locale]` |
| modify | `packages/base-ui/src/components/tables/StackedList.tsx` | Replace `aria-label="Saving…"` with `uiStrings.common.saving[locale]` |
| modify | `packages/base-ui/src/components/tables/TimelineList.tsx` | Replace `aria-label="Timeline"` and `aria-label="Saving…"` with nav/common lookups |
| modify | `packages/base-ui/src/components/indicators/SaveStatusIndicator.tsx` | Replace L89 popoverText with `uiStrings.common.unsavedChanges[locale]` (or `uiStrings.indicators.unsavedChanges[locale]` per Phase 1 decision) |

**Steps:**

- [x] `ThemeToggle.tsx`: add `useLocale()`; replace both tooltip and aria-label instances using whichever `nav.*` or `common.*` key was assigned in Phase 1
- [x] `QuickMenuWithIcons.tsx`: locate L426 `canEdit ? "Edit" : "View"` — replace both branches with `uiStrings.quickMenu.edit[locale]` and `uiStrings.quickMenu.view[locale]`; locate `openFull` interpolation block (L176–181); replace L272 `"Action"`
- [x] `TopBar.tsx`: replace the 4 aria/title strings with `nav.*` keys
- [x] `TableHover.tsx`, `StackedList.tsx`, `TimelineList.tsx`: replace Saving/Timeline aria-labels
- [x] `SaveStatusIndicator.tsx`: replace popoverText string
- [x] Run `npx tsc --noEmit -p packages/base-ui/tsconfig.json` — clean
- [x] Grep for bare strings (see Verification)

**Tests:**

No automated tests — justified because: pure aria-label and tooltip string replacements; visual/a11y correctness verified by locale walkthrough.

**Verification:**

- [x] `npx tsc --noEmit` clean for `packages/base-ui`
- [x] Grep `packages/base-ui/src/components/buttons/ThemeToggle.tsx` for `"Switch to"` — absent
- [x] Grep `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx` for `"Edit"`, `"View"`, `"Action"`, `"Open full"` — absent
- [x] Grep `packages/base-ui/src/components/nav/TopBar.tsx` for `"Language"`, `"navigation"`, `"Toggle"` — absent
- [x] Switch to ES: theme toggle tooltip = "Cambiar a modo claro"; row edit popover = "Editar"; topbar tooltips = Spanish

**Review Focus:**

- `QuickMenuWithIcons.tsx` L426 fix: confirm `canEdit ? uiStrings.quickMenu.edit[locale] : uiStrings.quickMenu.view[locale]` — not a static string
- `openFull` interpolation: `{{category}}` token matches the Phase 1 key definition
- All 7 files are Client Components — `'use client'` present in each before `useLocale()` call
- No config, lifecycle hook, or RBAC file touched

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate header chrome, QuickMenu edit/view, table aria-labels, SaveStatusIndicator`
- [x] Phase marked complete

---

### Phase 4: Comments subdir + files/modal chrome

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** Switching to ES and opening any item with a comments section shows fully-Spanish comment UI ("Comentarios", placeholder, "Eliminar comentario" confirm, timestamps). File preview modals show Spanish loading/error/delete strings. Modal and Drawer sr-only fallback titles and dashboard skeleton aria-label are Spanish.

**Commit message:** `feat(i18n): translate comments subdir, files/modal chrome, sr-only fallbacks, skeleton aria-label`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/src/components/comments/CommentList.tsx` | Replace L59 `title="Comments"` and L85 "No comments yet" with `uiStrings.comments.*[locale]`; skip L44 dev-error fallback (out of scope) |
| modify | `packages/base-ui/src/components/comments/CommentCard.tsx` | Replace L82 "Just now", L104 toast "Comment cannot be empty", L189/198 alt "User"/"Unknown User", L228 "Delete Comment", L231 "Delete", L251 placeholder with `uiStrings.comments.*[locale]` |
| modify | `packages/base-ui/src/components/comments/InlineCommentForm.tsx` | Replace L74 toast, L125/140 alt, L148 placeholder with `uiStrings.comments.*[locale]` |
| modify | `packages/base-ui/src/components/files/FilePreviewModal.tsx` | Replace L107, L121, L138 loading/error strings with `uiStrings.files.*[locale]` |
| modify | `packages/base-ui/src/components/files/FileListDisplay.tsx` | Replace L190 title "Download", L209–211 delete confirm strings with `uiStrings.files.*[locale]`; `deleteFileConfirm` uses `interpolate()` with `{{name}}` |
| modify | `packages/base-ui/src/components/modals/PDFExtractionModal.tsx` | Replace L89 `title="Extract Data from PDF"` with `uiStrings.files.extractDataFromPdf[locale]` |
| modify | `packages/base-ui/src/components/modals/Modal.tsx` | Replace L98 `<DialogTitle>Dialog</DialogTitle>` sr-only fallback with `uiStrings.common.dialog[locale]` |
| modify | `packages/base-ui/src/components/drawers/DrawerBasic.tsx` | Replace L72 `<SheetTitle>Panel</SheetTitle>` sr-only fallback with `uiStrings.common.panel[locale]` |
| modify | `packages/base-ui/src/components/skeletons/DashboardSkeleton.tsx` | Replace L15 `aria-label="Loading workspace"` with `uiStrings.nav.loadingWorkspace[locale]` |

**Steps:**

- [x] `CommentList.tsx`, `CommentCard.tsx`, `InlineCommentForm.tsx`: add `useLocale()` if not already imported; replace all in-scope strings per audit inventory; skip the L44 dev-error string in `CommentList`
- [x] `FilePreviewModal.tsx`, `FileListDisplay.tsx`, `PDFExtractionModal.tsx`: add/verify `useLocale()` import; replace all string literals; use `interpolate()` for `deleteFileConfirm` `{{name}}`
- [x] `Modal.tsx`: confirm `'use client'` directive is present (verified); add `useLocale()` if not already imported; replace sr-only `"Dialog"` fallback
- [x] `DrawerBasic.tsx`: confirm `'use client'` directive is present (verified); add `useLocale()` if not already imported; replace sr-only `"Panel"` fallback
- [x] `DashboardSkeleton.tsx`: add `useLocale()`, replace aria-label
- [x] Run `npx tsc --noEmit -p packages/base-ui/tsconfig.json`
- [x] Grep for bare strings (see Verification)

**Tests:**

No automated tests — justified because: pure string-replacement; bilingual iterator covers key presence; visual/a11y walkthrough covers correctness.

**Verification:**

- [x] `npx tsc --noEmit` clean for `packages/base-ui`
- [x] Grep `packages/base-ui/src/components/comments/` for `"Comments"`, `"Just now"`, `"Delete Comment"`, `"Write a comment"` — absent (dev-error string L44 exempted)
- [x] Grep `packages/base-ui/src/components/files/` for `"Loading image"`, `"Loading PDF"`, `"Delete this file"`, `"Download"` — absent
- [x] Grep `packages/base-ui/src/components/modals/Modal.tsx` for `"Dialog"` — absent; same for `DrawerBasic.tsx` `"Panel"`
- [x] Switch to ES: item comments panel fully Spanish; file delete confirm modal Spanish; skeleton aria-label Spanish

**Review Focus:**

- `deleteFileConfirm` interpolation token `{{name}}` matches key definition from Phase 1
- `CommentList.tsx` L44 dev-error string deliberately skipped — confirm it is NOT translated
- `Modal.tsx` and `DrawerBasic.tsx` already have `'use client'` — no conversion needed, simply add `useLocale()`
- No config, lifecycle hook, or RBAC file touched

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate comments subdir, files/modal chrome, sr-only fallbacks, skeleton aria-label`
- [x] Phase marked complete

---

### Phase 5: NotificationDropdown badge labels + forms package

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** Switching to ES shows notification badge type rendered as a Spanish label ("Información", "Éxito", "Advertencia", "Error") instead of raw enum; NotificationDropdown chrome aria-labels are Spanish. Forms-package fallback strings ("Elemento" instead of "Item") and the admin-email error message are Spanish.

**Commit message:** `feat(i18n): translate NotificationDropdown badge labels, notifications chrome, forms fallbacks`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/notifications/src/components/NotificationDropdown.tsx` | Replace L201 `aria-label="Notifications list"` with `uiStrings.notifications.notificationsList[locale]`; replace L304 delete label with `interpolate(uiStrings.notifications.deleteNotificationLabel[locale], { title: notification.title })`; replace L271 raw `notification.type` badge with a label map using `uiStrings.notifications.typeInfo/Success/Warning/Error[locale]` |
| modify | `packages/forms/src/components/DocumentFileInput.tsx` | Add `useLocale()`; replace all ~5 in-scope strings; `fileUploadedSuccessfully` uses `interpolate()` with `{{name}}`; read full confirm-modal block to capture any title/body strings missed in the audit |
| modify | `packages/forms/src/components/RelatedListInput.tsx` | Replace L67 fallback `"Item"` with `uiStrings.common.item[locale]` (key added in Phase 1) |
| modify | `packages/forms/src/components/InputSelectSearchable.tsx` | Replace L115 fallback `"Item"` with `uiStrings.common.item[locale]` (key added in Phase 1) |
| modify | `packages/forms/src/components/InputText.tsx` | Replace L227 `"That address is already an admin"` with `uiStrings.auth.alreadyAdmin[locale]` (key added in Phase 1) |

**Steps:**

- [x] `NotificationDropdown.tsx`: add `useLocale()` if not present; replace the 2 chrome strings; build a type-to-label map using the four `typeInfo/Success/Warning/Error` keys; render the label instead of `notification.type` at L271; unrecognised type falls back to raw value (do not crash)
- [x] `DocumentFileInput.tsx`: read L85–230 in full to capture the complete confirm-modal text block; replace all in-scope strings; use `interpolate()` for `fileUploadedSuccessfully`
- [x] `RelatedListInput.tsx`, `InputSelectSearchable.tsx`: replace fallback `"Item"` with `uiStrings.common.item[locale]` — key is guaranteed present from Phase 1
- [x] `InputText.tsx`: replace the admin-email error string with `uiStrings.auth.alreadyAdmin[locale]`
- [x] Run `npx tsc --noEmit` for `packages/notifications` and `packages/forms`
- [x] Grep for bare strings (see Verification)

**Tests:**

No automated tests — justified because: pure string-replacement; bilingual iterator covers key presence; UI walkthrough covers notification badge labels.

**Verification:**

- [x] `npx tsc --noEmit` clean for `packages/notifications` and `packages/forms`
- [x] Grep `packages/notifications/src/components/NotificationDropdown.tsx` for `"Notifications list"`, `"Delete notification"`, `"info"`, `"success"`, `"warning"`, `"error"` as raw rendered strings — absent
- [x] Grep `packages/forms/src/components/DocumentFileInput.tsx`, `RelatedListInput.tsx`, `InputSelectSearchable.tsx`, `InputText.tsx` for target English strings — absent
- [x] Switch to ES: notifications badge shows "Información"/"Éxito"/"Advertencia"/"Error"; file-input delete confirm Spanish; "Item" fallbacks show "Elemento"

**Review Focus:**

- Type-badge label map covers all four enum values; unrecognised type falls back gracefully (do not crash — use raw value as fallback)
- `deleteNotificationLabel` interpolation: `{{title}}` token matches Phase 1 key definition
- `DocumentFileInput.tsx` confirm-modal full text captured (not just L219 `confirmText`) — agent must read the full block
- `RelatedListInput` / `InputSelectSearchable`: `common.item` is sourced from Phase 1 — no gap expected
- No config, lifecycle hook, or RBAC file touched

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate NotificationDropdown badge labels, notifications chrome, forms fallbacks`
- [x] Phase marked complete

---

### Phase 6: Dashboard pages chrome

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** Switching to ES and visiting any dashboard page (category list, category detail, dashboard home, manage, new-item, workspaces/new, accept-invite, dashboard root) shows fully-Spanish page chrome — filter tabs ("Míos", "Todos", "Próximos", "Pasados"), pagination ("Anterior"/"Siguiente"), empty states ("No hay nada aquí"), member labels, and new-item titles.

**Commit message:** `feat(i18n): translate dashboard pages chrome (category, home, manage, new, itemId, acceptinvite)`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Replace ~9 strings: tab labels ("Mine"→`uiStrings.common.mine`, "All"→`uiStrings.common.allItems`, "Upcoming"→`uiStrings.common.upcoming`, "Past"→`uiStrings.common.past`), pagination ("Previous"→`uiStrings.common.previous`, "Next"→`uiStrings.nav.*`), empty state, "All Members", "New " prefix with `interpolate` |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/page.tsx` | Replace dashboard home chrome strings with `nav.*` / `common.*` keys |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/manage/page.tsx` | Replace manage-page chrome strings |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/new/page.tsx` | Replace new-item page title using `interpolate(uiStrings.common.newPrefix[locale], { singularName })` |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/[itemId]/[[...tab]]/page.tsx` | Replace any remaining chrome strings (title suffix `uiStrings.creation.updateTitleSuffix` if present) |
| modify | `apps/base-app/src/app/dashboard/workspaces/new/page.tsx` | Replace chrome strings |
| modify | `apps/base-app/src/app/dashboard/page.tsx` | Replace root dashboard chrome |
| modify | `apps/base-app/src/app/dashboard/acceptinvite/page.tsx` | Replace accept-invite page chrome strings |

**Steps:**

- [x] For each page file: all pages in this scope already have `'use client'` — add `useLocale()` and proceed with string replacement
- [x] `[category]/page.tsx`: replace all 9 strings; `newPrefix` uses `interpolate()` with the config's `singularName`
- [x] Remaining 7 page files: replace strings per audit inventory (~17 total across all 7)
- [x] Run `npx tsc --noEmit -p apps/base-app/tsconfig.json` (pre-existing errors exempted)
- [x] Grep for bare strings (see Verification)

**Tests:**

No automated tests — justified because: page-level chrome in app/ has no test harness; strings are pure render output; locale walkthrough is the verification surface.

**Verification:**

- [x] `npx tsc --noEmit` for `apps/base-app` (pre-existing errors exempted)
- [x] Grep `apps/base-app/src/app/dashboard/` (non-auth subdirs) for `"Mine"`, `"All"`, `"Upcoming"`, `"Past"`, `"Previous"`, `"Next"`, `"There's nothing"`, `"All Members"`, `"New "` — absent
- [x] Switch to ES: category list tabs = "Míos"/"Todos"/"Próximos"/"Pasados"; empty state Spanish; new-item title Spanish

**Review Focus:**

- `newPrefix` interpolation: `{{singularName}}` comes from the category config — confirm it resolves at the right point (after `DashboardContext` has resolved locale strings)
- All 8 page files are `'use client'` — `useLocale()` calls are valid with no conversion required
- No config, lifecycle hook, or RBAC file touched

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate dashboard pages chrome (category, home, manage, new, itemId, acceptinvite)`
- [x] Phase marked complete

---

### Phase 7: Auth flows + bulk-create aria-labels

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** Switching to ES and going through the email-verify flow, PWA bridge, or OTP input shows fully-Spanish auth chrome. BulkCreate preview table and form aria-labels are Spanish. No new TS errors introduced beyond the pre-existing exempt set.

**Commit message:** `feat(i18n): translate auth flows (verify, pwa-bridge, OtpInput) and bulk-create aria-labels`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/auth/verify/page.tsx` | Replace ~6 verify-flow strings with `uiStrings.auth.*[locale]` |
| modify | `apps/base-app/src/app/auth/pwa-bridge-done/page.tsx` | Replace ~5 bridge-done strings |
| modify | `apps/base-app/src/app/auth/pwa-bridge-start/page.tsx` | Replace ~4 bridge-start strings |
| modify | `apps/base-app/src/components/auth/PwaOAuthButton.tsx` | Replace ~4 button/status strings |
| modify | `apps/base-app/src/components/dashboard/ConnectGmailButton.tsx` | Replace ~5 Gmail-connect strings |
| modify | `apps/base-app/src/components/auth/OtpInput.tsx` | Replace `digitNOfM` aria-label using `interpolate()` with `{{n}}` `{{m}}` |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/PreviewTable.tsx` | Replace 3 aria/title strings; do NOT fix pre-existing TS errors |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/BulkCreateForm.tsx` | Replace 4 aria-labels; do NOT touch pre-existing `Set<unknown>` error |

**Steps:**

- [x] `verify/page.tsx`: confirm `'use client'` is present; add `useLocale()`; replace all ~6 strings
- [~] `pwa-bridge-done/page.tsx`, `pwa-bridge-start/page.tsx`: same pattern (pwa-bridge-done DEFERRED to Phase 11 — Server Component; pwa-bridge-start done)
- [x] `PwaOAuthButton.tsx`, `ConnectGmailButton.tsx`: add `useLocale()`; replace all strings
- [x] `OtpInput.tsx`: add `useLocale()`; apply `interpolate(uiStrings.auth.digitNOfM[locale], { n, m })` to the digit aria-label
- [x] `PreviewTable.tsx`, `BulkCreateForm.tsx`: add `useLocale()`; replace aria/title strings only; run tsc to confirm no new errors beyond pre-existing
- [x] Run `npx tsc --noEmit -p apps/base-app/tsconfig.json` — new errors must be zero (pre-existing exempt)
- [x] Grep for bare strings (see Verification)

**Tests:**

No automated tests — justified because: auth page chrome in app/ has no test harness; `digitNOfM` interpolation token is covered by the existing `interpolate.test.ts` pattern; visual/a11y walkthrough is the verification surface.

**Verification:**

- [x] `npx tsc --noEmit` for `apps/base-app` — new errors = 0 beyond pre-existing exempt list
- [x] Grep `apps/base-app/src/app/auth/` for `"Verifying"`, `"Please wait"`, `"Email verified"`, `"Close tab"`, `"Something went wrong"`, `"Missing session"`, `"Redirecting"` — absent (pwa-bridge-done deferred to Phase 11)
- [x] Grep `apps/base-app/src/components/auth/` and `apps/base-app/src/components/dashboard/ConnectGmailButton.tsx` for `"Connect Gmail"`, `"Waiting for"`, `"Sign in session"` — absent
- [x] Grep `BulkCreateForm.tsx`, `PreviewTable.tsx` for target English aria-label strings — absent
- [x] Switch to ES: navigate to `/auth/verify` — Spanish; PWA bridge pages — Spanish; OTP digit inputs show Spanish aria-labels; bulk-create preview — Spanish (pwa-bridge-done deferred to Phase 11)

**Review Focus:**

- `OtpInput.tsx` `digitNOfM` interpolation: `{{n}}` and `{{m}}` match Phase 1 key token names exactly
- `BulkCreateForm.tsx` and `PreviewTable.tsx`: confirm the pre-existing `Set<unknown>` TS error is unchanged after the aria-label edits (do not accidentally fix or worsen it)
- Auth pages in scope (`verify/page.tsx`, `pwa-bridge-*`) are `'use client'` — no Server Component concern
- No config, lifecycle hook, or RBAC file touched

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate auth flows (verify, pwa-bridge, OtpInput) and bulk-create aria-labels`
- [x] Phase marked complete

---

### Phase 8: Walkthrough re-verification + bare-English sweep gate

**Risk:** low
**Mode:** hil
**Type:** mixed
**Success criteria:** A complete ES-locale walkthrough of all user-reported screens (filter panel, QuickMenu row, header tooltips, comments, notifications badge, dashboard tabs, auth flows) shows no English strings in the UI chrome layer. The automated bare-English grep sweep returns no new findings in any in-scope file.

**File changes:**
| Action | File | What changes |
|---|---|---|
| — | — | No file changes expected; commit only if a missed string is found and fixed |

**Steps:**

- [x] Confirm all preceding phases (1–7) have their Phase review checkboxes ticked and commits in place
- [x] Run the full bare-English grep sweep across in-scope paths (see Verification)
- [x] Walk the app in ES locale — visit each screen from the user's original report:
  - [x] Open a category with filters — click "Filters" button / open filter panel / save a preset
  - [x] Hover a row's primary action (Edit/View)
  - [x] Hover the theme toggle; inspect TopBar tooltips
  - [x] Open an item with comments
  - [x] Open the notification dropdown — check badge type labels
  - [x] Visit `/dashboard/[tenantSlug]/[category]` — check tabs, pagination, empty state
  - [x] Visit `/auth/verify` and `/auth/pwa-bridge-start`
  - [x] Go through the OTP input flow
  - [x] Open the bulk-create page
- [x] For any found English string: identify the source file, add/correct the key, implement the fix, re-run grep, re-walk the screen (walkthrough surfaced: `Size:`/`Uploaded:`/`Uploaded by:` in FilePreviewModal, `No files uploaded yet` in FileListDisplay, `There's no Item to show here` in StackedList/TableHover/TimelineList, `Account Settings`/`Log Out`/user-menu aria in UserMenu — all fixed in c53a7d1)
- [x] Update `packages/i18n/README.md` to document the new namespaces (`filters`, `comments`) and all key extensions made in this plan (namespace tables, interpolation tokens, new-key listing) — committed in d378bd7
- [x] Run `npm test --filter i18n` — green (853 tests)

**Tests:**

No new test files — final integration of the bilingual iterator + manual walkthrough.

**Verification:**

- [x] Grep `packages/base-ui/src/components/filters/` — no bare English string literals
- [x] Grep `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx` — no bare "Edit"/"View"/"Action"/"Open full"
- [x] Grep `packages/base-ui/src/components/comments/` — no bare English user-visible strings (L44 dev-error exempt)
- [x] Grep `packages/base-ui/src/components/files/` — no bare English loading/delete strings (`Size:`/`Uploaded:`/`Uploaded by:` were missed by audit, surfaced in walkthrough, fixed in c53a7d1)
- [x] Grep `packages/notifications/src/components/NotificationDropdown.tsx` — no bare "info"/"success"/"warning"/"error" render strings
- [x] Grep `packages/forms/src/components/` (DocumentFileInput, RelatedListInput, InputSelectSearchable, InputText) — no bare English fallbacks
- [x] Grep `apps/base-app/src/app/dashboard/` — no bare English tab/pagination/empty-state strings
- [x] Grep `apps/base-app/src/app/auth/` and `apps/base-app/src/components/auth/` — no bare English chrome strings (pwa-bridge-done deferred to Phase 11 server-side i18n)
- [x] `npm test --filter i18n` — green (853 tests)
- [x] Manual walkthrough complete with no English visible in ES locale chrome (out-of-scope deferrals documented separately)

**Review Focus:**

- End-to-end review: every user-reported English string from the original walkthrough is gone
- No regressions introduced (EN locale still renders correctly — spot-check 3–4 screens)
- `packages/i18n/README.md` updated with new namespace documentation

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has reviewed the full end-to-end diff (each phase reviewed independently — verdicts all green)
- [x] Any changes made in response to the final code-reviewer review reflected back into this plan file
- [x] All tests pass (853/853 in packages/i18n)
- [x] No CLAUDE.md invariants violated
- [x] Feature tested manually (golden path + edge cases per Steps above)
- [x] Overall success criteria met
- [x] All preceding phase checkboxes ticked
- [x] Changes committed if any missed strings were found and fixed during walkthrough (c53a7d1)
- [x] Phase marked complete

---

## Documentation

| Change | Documentation location |
|---|---|
| New `filters.*` and `comments.*` namespaces; extensions to `common`, `nav`, `quickMenu`, `notifications`, `files`, `auth`, `confirmDialog`, `indicators` | `packages/i18n/README.md` — update namespace list, add new-namespace tables with all keys and interpolation tokens, document `filters.*` and `comments.*` in full |

Documentation is added as a step within Phase 8 (final walkthrough), not as a separate phase.

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | New namespace keys have both `en` and `es` values; no empty strings; `common.item` present | `packages/i18n/src/__tests__/uiStrings-namespaces.test.ts` (auto-covers via bilingual iterator) |
| Phase 2 | Pure string-replacement in React render — no testable logic | Phase 2 — no extracted logic; bilingual iterator covers key presence |
| Phase 3 | Pure string-replacement in React render — no testable logic | Phase 3 — same justification |
| Phase 4 | Pure string-replacement in React render — no testable logic | Phase 4 — same justification |
| Phase 5 | Pure string-replacement in React render — no testable logic | Phase 5 — same justification |
| Phase 6 | Page-level chrome in app/; no test harness | Phase 6 — app/ has no test harness; chrome strings not extractable to helpers |
| Phase 7 | Auth page chrome in app/; `digitNOfM` interpolation pattern covered by `interpolate.test.ts` | Phase 7 — `interpolate.test.ts` covers token-replacement; no new test file needed |
| Phase 8 | End-to-end — manual walkthrough | Phase 8 — hil; manual only |

---

## Reviewer Handoff Prompt Template

```
You are a code reviewer. Review the i18n Phase 9.5 cleanup changes on branch `feature/add-i18n-support`
in worktree `C:\proyectos\web_template--feature--add-i18n-support`.

Scope for this review: [PHASE N — description, e.g. "Phase 2: Filter panel chrome"]

Files changed in this phase:
[list from the File changes table above]

Focus:
[copy the Review Focus block for the phase]

Invariants to check (from CLAUDE.md):
- `useLocale()` called only in Client Components (`'use client'` directive present)
- No inline `{en, es}` literals in component files — all strings via `uiStrings.*[locale]`
- No `uiStrings` imports in config files
- No config, lifecycle hook, or RBAC file touched
- Pre-existing TS errors (BulkCreateForm Set<unknown>, bulkCreate/route, create/route, packages/queue) are EXEMPT — do not flag
- `interpolate()` used for all `{{token}}` patterns — no manual string concatenation

Run:
- `npm test --filter i18n` — must be green
- `npx tsc --noEmit` scoped to changed packages — must be clean (exempt list above)

Please output findings as a short bulleted list grouped by file. Flag any bare English string literals remaining in the changed files and any `useLocale()` calls outside a `'use client'` component.
```

---

## Human Summary

**What and why:** Phases 1a–9 of the parent rollout plan translated all config files and most UI chrome. A user walkthrough of the ES locale found a cohesive set of remaining English strings: the entire filter panel, the QuickMenu Edit/View tooltip, header aria-labels, the comments subdir (never migrated), notification badge type labels, files chrome, Modal/Drawer sr-only fallbacks, forms package fallbacks, dashboard page tabs/pagination/empty states, and the auth verify/pwa-bridge flows.

**How the phases connect:** Phase 1 is a pure key-addition prereq that all subsequent phases consume. `common.item` is added in Phase 1 so Phase 5 has a clean reference with no backfill gap. Phases 2–7 are vertical slices, each targeting a walkable screen or package surface. Phase 8 is the human-in-the-loop final sweep and README update.

**End result:** After Phase 8, a user switching to ES locale sees no English in the UI chrome layer across all surfaces the parent plan covered — filters, tables, comments, files, auth flows, dashboard pages, and notifications.

**Key decisions baked in:**
- Wording style: noun/section style ("Filtros", "Míos", "Todos") per user preference
- NotificationDropdown: badge type enum rendered as translated label, not raw enum string
- Modal/Drawer sr-only fallback titles: in scope and translated (accessibility); both files already have `'use client'` — no conversion needed
- Dev-error fallback `"Comments config not found"`: out of scope (never shown to end users)
- Shadcn-vendored `sidebar.tsx` / `spinner.tsx`: out of scope
- Server-side notification content (title, message from DB): deferred to Phase 11 per parent plan
- All in-scope pages and components are already Client Components — no RSC conversion work in any phase
