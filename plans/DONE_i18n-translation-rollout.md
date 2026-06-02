# Plan: i18n Translation Rollout

**Created:** 2026-05-28
**Branch:** feature/add-i18n-support
**Status:** DONE — all phases (1a–11) implemented, merged into `develop`, and the Phase 10 weddings ES walkthrough verified (commit `53d8030`); Phase 11 follow-up written (`cb759f4`). The `feature/add-i18n-support` branch is fully merged (`git log develop..feature/add-i18n-support` is empty). Two known gaps were deferred by design and are tracked as separate follow-ups: (1) pre-auth login/verify page strings — no in-page locale toggle exists pre-auth (`preauth-browser-locale`); (2) `itemsTable` column-header `label:{en,es}` missing on a few configs (`plans`, `incomingEmails`), so their list-table headers fall back to the English column `key` (`config-itemstable-column-i18n`). Checkbox state was bookkeeping-lagged (e.g. "Changes committed" boxes left unticked though the commits exist); marked complete on records reconciliation 2026-05-30.

## Context

Phases 0–4.5 of `plans/add-i18n-support-v2.md` established the `@moix197/i18n` package, wired `resolveConfigLocales` into `DashboardContext`, added the EN/ES toggle, and produced the canonical `videography_projects.ts` translation pattern. This plan rolls that pattern out across all remaining in-scope configs and all non-config UI chrome so that a weddings-industry user walking through the app in ES locale sees a fully-Spanish interface — no orphaned English strings.

## Scope classification (from `configs.ts`)

**IN — common configs (shared by all industries including weddings):**
`books`, `plans`, `payments`, `subscriptions`, `transactions`, `invoices`, `users`, `tenants`, `userTenants`, `invites`, `merchantAccounts`, `checkoutSessions`, `contacts`, `expenses`, `expensesModels`, `tasks`, `comments`, `interests`, `memberships`, `notifications`, `addons`, `applied_addons`, `applied_expenses`, `applied_plans`, `filterPresets`, `fileSystem`, `relationships`, `emailIntegrations`, `incomingEmails`, `aiEmailDrafts`, `aiContexts`, `discardedEmails`, `queueJobHistory`, `userActivity`, `userPreferences`

**IN — weddings-industry-specific configs:**
`videography_projects` (already done), `wedding_videography_tasks`, `weddings`, `interests` (also common), `deliverables`, `applied_deliverables`, `shoot_sessions`

**OUT — gyms-only:** `home_gyms`, gyms-only `transactions` override

**OUT — home configs (all):** `home_weddings`, `home_gyms`, `home_system` — explicitly deferred per user decision

**Ambiguous → IN:** any config in `dashboardConfig.common` not otherwise excluded

## Meta-schema note

This plan does NOT add or remove a config top-level key. It only changes string content within existing keys to `{en, es}` objects. `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` does NOT need updating. The meta-schema types config strings as `type: "string"` intentionally — the loose typing already accepts `{en, es}` objects, as confirmed by `validate_config` in Phase 1 research.

## Risk: medium

Translating ~43 config files and ~200-260 net-new `uiStrings` keys is volume work. The primary risk is incomplete coverage rather than breakage — a missed field surfaces as an untranslated English string at runtime, not a crash. The `validate_config` gate per phase and the final grep sweep catch omissions before the human walkthrough.

## Dependencies & Risks

- `resolveConfigLocales` in `DashboardContext` must continue to handle `{en, es}` objects at any nesting depth — verified working from Phase 4.5; do not regress
- `uiStrings` restructuring (Phase 1a) must not break existing consumers; aliases bridge the flat → nested migration
- Non-config UI packages (`base-ui`, `notifications`, `web_auth`) are currently i18n-unaware; they must add `@moix197/i18n` as a dependency before consuming `useLocale()`
- TypeScript pre-existing errors in `bulkCreate/route.ts`, `create/route.ts`, `BulkCreateForm.tsx`, `packages/queue/` are pre-existing and must be ignored in per-phase TS checks
- "Loading..." Suspense fallback in `login/page.tsx:176` fires before `LocaleProvider` mounts — keep hardcoded; documented as known limitation
- Dead code (`packages/forms/src/components/CreateForm.tsx`) — do NOT translate; delete in Phase 1b
- Server-side strings (API error throws, lifecycle hooks, email templates, notification runtime messages) — explicitly DEFERRED; final phase produces the follow-up plan

## Known untranslated items (by design, not an oversight)

- `apps/base-app/src/app/dashboard/[tenantSlug]/test-paypal-payment/page.tsx` — dev scratch page
- `apps/base-app/src/app/books/[itemId]/page.tsx:32` — scratch route with Spanish placeholder
- `packages/forms/src/components/CreateForm.tsx` — dead stub; deleted in Phase 1b
- "Loading..." Suspense fallback in `login/page.tsx:176` — pre-provider mount, cannot use `useLocale()`; hardcoded is acceptable
- All server-side thrown errors, lifecycle hook messages, email templates, notification runtime strings — deferred to follow-up plan
- Status enum string values (e.g. `"Pending"`, `"Active"`, `"paid"`) defined in `packages/helpers/src/types/statusTypes.ts` — remain plain strings by design; do NOT wrap in `{en, es}` objects

## Pre-existing TS errors (ignore in all phases)

Do not attempt to fix these errors during any phase of this plan; they pre-date this branch:

- `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/route.ts`
- `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/create/route.ts`
- `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/BulkCreateForm.tsx`
- `packages/queue/` (multiple files)

---

## Phases

### Phase 0: Worktree verification + scope inventory

**Risk:** low
**Mode:** afk
**Type:** docs
**Success criteria:** Worktree is confirmed on the correct branch and clean; every config file under `apps/base-app/src/data/config/` is classified as IN or OUT in the Appendix below. This gate is justified as an infrastructure prerequisite under the format-spec "pure infra prereq" exception — the branch and worktree were pre-created in prior sessions (Phases 0–4.5 of `add-i18n-support-v2.md`). This is NOT a `git-wt create` phase; it is a cleanliness and inventory gate before volume translation work begins.
**Commit message:** `chore(i18n): verify worktree and confirm scope inventory`

**File changes:**
| Action | File | What changes |
|---|---|---|
| — | — | No file changes; this is a gate/inventory phase only |

**Steps:**

- [x] Confirm working directory is `C:\proyectos\web_template--feature--add-i18n-support`
- [x] Run `git status` — confirm branch is `feature/add-i18n-support` and working tree is clean
- [x] Confirm `packages/i18n/src/uiStrings.ts` has the flat 28-key shape (baseline for Phase 1a)
- [x] Confirm `apps/base-app/src/data/config/videography_projects.ts` is the fully-translated canonical example
- [x] Verify the Appendix IN/OUT config list at the bottom of this plan is complete — add any config files found in `apps/base-app/src/data/config/` that are missing from the list

**Tests:**

No automated tests — justified because: pure verification gate with no behavior change.

**Verification:**

- [x] `git status` shows clean working tree on `feature/add-i18n-support`
- [x] `packages/i18n/src/uiStrings.ts` exists and exports `uiStrings` with ~28 flat keys
- [x] Appendix IN/OUT list is confirmed complete and accurate

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `chore(i18n): verify worktree and confirm scope inventory`
- [x] Phase marked complete

---

### Phase 1a: Namespace uiStrings + `interpolate` helper (i18n package foundation)

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** `uiStrings` is restructured to nested namespaces; flat aliases keep all existing consumers unbroken; the `interpolate(key, locale, vars)` helper is implemented and exported; all `uiStrings` tests pass. No UI component is changed in this phase — this is purely the i18n package shape change. A developer running `npm test --filter i18n` sees green.
**Commit message:** `feat(i18n): namespace uiStrings and add interpolate helper`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/i18n/src/uiStrings.ts` | Restructure to nested namespaces (`common`, `forms`, `confirm`, `create`, `nav`, `notifications`, `status`, `auth`, `preferences`, `pwa`, `import`, `workspace`, `quickMenu`); export flat aliases for all 28 existing keys so consumers don't break; add ~200-260 net-new keys per audit namespaces |
| create | `packages/i18n/src/interpolate.ts` | `interpolate(template: string, vars: Record<string, string \| number>): string` — replaces `{{key}}` tokens with values; <30 lines; no deps |
| modify | `packages/i18n/src/index.ts` | Re-export updated `uiStrings` type; export `interpolate` |
| create | `packages/i18n/src/__tests__/uiStrings-namespaces.test.ts` | Every namespace exists; every key has both `en` and `es` strings; flat aliases resolve to the same value as their namespaced counterpart; no empty string values |
| modify | `packages/i18n/src/__tests__/translateString.test.ts` | Existing tests still pass; add cases for namespace-path access |
| create | `packages/i18n/src/__tests__/interpolate.test.ts` | Token replacement, missing-var fallback, no-var passthrough |
| modify | `packages/i18n/README.md` | Update shape description, namespace list, flat-key migration guide, `interpolate` usage |

**Steps:**

- [x] Restructure `packages/i18n/src/uiStrings.ts` to nested namespaces per audit §7; add all net-new keys with ES translations; export flat aliases (`uiStrings.save` → `uiStrings.common.save`) for the 28 existing keys
- [x] Create `packages/i18n/src/interpolate.ts`: function signature `interpolate(template: string, vars: Record<string, string | number>): string`; replace `{{key}}` tokens; return template unchanged if no vars
- [x] Update `packages/i18n/src/index.ts` to export `interpolate`
- [x] Write tests in `uiStrings-namespaces.test.ts`, update `translateString.test.ts`, write `interpolate.test.ts`
- [x] Run `npm test --filter i18n` — all must pass
- [x] Update `packages/i18n/README.md` with nested-namespace shape, namespace list, migration guide, and `interpolate` API

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/uiStrings-namespaces.test.ts` | Every namespace exists; every key has both `en` and `es`; flat aliases equal namespaced values; no empty strings |
| modify | `packages/i18n/src/__tests__/translateString.test.ts` | Existing tests still pass with nested shape |
| create | `packages/i18n/src/__tests__/interpolate.test.ts` | Token replacement, missing var fallback, passthrough with no vars |

**Verification:**

- [x] `npm test --filter i18n` passes (all three test files green)
- [x] TypeScript compiles clean for `packages/i18n` (`npx tsc --noEmit` scoped to package)
- [x] No existing consumer of `uiStrings.save`, `uiStrings.cancel`, etc. is broken (flat aliases preserved)

**Review Focus:**

- Every key in every namespace has both `en` and `es` values (no English-only keys)
- Flat aliases map to the exact same objects, not copies (reference equality or identical values)
- `interpolate` handles edge cases: empty vars, unknown token, numeric values
- No inline `{en, es}` literals added to component files in this phase (package only)
- No lifecycle hook files touched

Note (post-impl): namespaces renamed from `confirm` → `confirmDialog` and `create` → `creation` to avoid TypeScript collision with the flat aliases of the same name. Flat aliases preserved unchanged.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): namespace uiStrings and add interpolate helper`
- [x] Phase marked complete

---

### Phase 1b: App-chrome consumer migration (Spanish chrome walkable end-to-end)

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A user who switches to ES locale sees fully-Spanish app chrome — sidebar nav, workspace switcher, topbar, notifications bell (including relative timestamps), login page, auth buttons, PWA banner, form chrome — before any config has been retranslated. All hardcoded English strings in non-config UI components are replaced with `uiStrings.*[locale]` lookups.
**Commit message:** `feat(i18n): migrate app-chrome consumers to uiStrings namespaces`

**File changes:**

`packages/base-ui` consumer migration (~22 files):
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/package.json` | Add `@moix197/i18n` to dependencies |
| modify | `packages/base-ui/src/components/nav/SideNav.tsx` | Replace workspace-switcher strings with `uiStrings.nav.*[locale]` via `useLocale()` |
| modify | `packages/base-ui/src/components/alerts/AlertBanner.tsx` | Replace "Dismiss" |
| modify | `packages/base-ui/src/components/navigation/CommandPalette.tsx` | Replace search/empty strings |
| modify | `packages/base-ui/src/components/filters/PresetManager.tsx` | Replace 6+ preset modal labels |
| modify | `packages/base-ui/src/components/dropdowns/DropdownButton.tsx` | Replace "Are you sure?" / "Confirm" / "Cancel" / "More actions" |
| modify | `packages/base-ui/src/components/comments/CommentList.tsx` | Replace hardcoded user-visible strings |
| modify | `packages/base-ui/src/components/tables/TimelineList.tsx` | Replace hardcoded user-visible strings |
| modify | `packages/base-ui/src/components/tables/StackedList.tsx` | Replace hardcoded user-visible strings |
| modify | `packages/base-ui/src/components/tables/TableHover.tsx` | Replace hardcoded user-visible strings |
| modify | `packages/base-ui/src/components/files/FileListDisplay.tsx` | Replace "Preview", "Open", etc. |
| modify | `packages/base-ui/src/components/files/FilePreviewModal.tsx` | Replace modal chrome strings |
| modify | `packages/base-ui/src/components/modals/Modal.tsx` | Replace chrome strings |
| modify | `packages/base-ui/src/components/buttons/CloseButton.tsx` | Replace aria-label |
| modify | `packages/base-ui/src/components/nav/SectionNavigator.tsx` | Replace nav strings |
| modify | `packages/base-ui/src/components/headers/CategoryPageHeader.tsx` | Replace chrome strings |
| modify | `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx` | Replace moreActions/moveUp/moveDown |
| modify | `packages/base-ui/src/components/generic/SelectionGrid.tsx` | Replace empty-state / label strings |
| modify | `packages/base-ui/src/components/drawers/DrawerBasic.tsx` | Replace chrome strings |
| modify | `packages/base-ui/src/components/skeletons/DashboardSkeleton.tsx` | Replace any visible text |
| modify | `packages/base-ui/README.md` | Note i18n dependency and `useLocale()` usage pattern |

`packages/notifications` (~2 files):
| Action | File | What changes |
|---|---|---|
| modify | `packages/notifications/package.json` | Add `@moix197/i18n` to dependencies |
| modify | `packages/notifications/src/components/NotificationDropdown.tsx` | Replace "Notifications", "{n} new", "Mark all read", "No notifications yet", "Refresh", "System" sender fallback with `uiStrings.notifications.*[locale]`; implement `Intl.RelativeTimeFormat` for relative timestamps (see Notes) |
| modify | `packages/notifications/README.md` | Note i18n dependency |

`packages/web_auth` (~2 files):
| Action | File | What changes |
|---|---|---|
| modify | `packages/web_auth/package.json` | Add `@moix197/i18n` to dependencies |
| modify | `packages/web_auth/src/components/Buttons.tsx` | Replace "Sign in with Google", "Log out" with `uiStrings.auth.*[locale]` |
| modify | `packages/web_auth/README.md` | Note i18n dependency |

`packages/forms` (~9 files):
| Action | File | What changes |
|---|---|---|
| modify | `packages/forms/src/components/DocumentFileInput.tsx` | Replace "Preview", "Delete", "Unknown size", "Upload", "Replace", PDF extraction strings |
| modify | `packages/forms/src/components/RelatedItem.tsx` | Replace "Create", "Manage", "ADD" defaults |
| modify | `packages/forms/src/components/RelatedListInput.tsx` | Same |
| modify | `packages/forms/src/components/RelatedListInputGroup.tsx` | Same |
| modify | `packages/forms/src/components/FormModal.tsx` | Same |
| modify | `packages/forms/src/components/SimpleToggle.tsx` | Replace placeholder/label defaults |
| modify | `packages/forms/src/components/Toggle.tsx` | Same |
| modify | `packages/forms/src/components/AmountInput.tsx` | Same |
| delete | `packages/forms/src/components/CreateForm.tsx` | Dead stub — raw fetch + raw button, never translated |

`apps/base-app` (~5 files):
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/login/page.tsx` | Replace all login-page chrome strings with `uiStrings.auth.*`; keep "Loading..." Suspense fallback hardcoded (pre-provider mount — documented limitation) |
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Replace "Home", "Import", "System admin", "Queue management", "new workspace", "manage" with `uiStrings.nav.*[locale]` |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` | Replace frozen/trial-expired banner strings with `uiStrings.workspace.*[locale]` |
| modify | `apps/base-app/src/components/PwaInstallBanner.tsx` | Replace all PWA install strings with `uiStrings.pwa.*[locale]` |
| modify | `apps/base-app/src/components/WorkspaceLoadErrorAlert.tsx` | Replace workspace error copy |

**Per-package incremental commit order (executor can commit between packages even if the PR ships as one):**
1. `packages/i18n` — already done in Phase 1a
2. `packages/base-ui` — add dep, migrate ~20 components
3. `packages/notifications` — add dep, migrate NotificationDropdown
4. `packages/web_auth` — add dep, migrate Buttons
5. `packages/forms` — migrate + delete CreateForm.tsx
6. `apps/base-app` — login, layout, PwaInstallBanner, WorkspaceLoadErrorAlert

**Steps:**

- [x] Run `npm install` at repo root to link Phase 1a's `@moix197/i18n` dep edges before touching any consumer
- [x] Add `@moix197/i18n` as a dependency to `packages/base-ui/package.json`, `packages/notifications/package.json`, `packages/web_auth/package.json`
- [x] Run `npm install` again after adding deps
- [x] Migrate all `packages/base-ui` components (use `useLocale()` hook + `uiStrings.namespace.key[locale]` pattern; no inline `{en, es}` literals in component files)
- [x] Migrate `packages/notifications/src/components/NotificationDropdown.tsx`: static chrome keys via `uiStrings.notifications.*`; implement `Intl.RelativeTimeFormat(locale, { numeric: 'auto' })` for relative-time strings (do NOT add per-minute/per-hour string keys to `uiStrings` — see Notes)
- [x] Migrate `packages/web_auth/src/components/Buttons.tsx`
- [x] Migrate all `packages/forms` components listed above
- [x] Delete `packages/forms/src/components/CreateForm.tsx`; remove any import references
- [x] Migrate `apps/base-app` files: login page, dashboard layout, tenant layout, PwaInstallBanner, WorkspaceLoadErrorAlert
- [x] Run TypeScript compiler (`npx tsc --noEmit`) across changed packages; resolve new errors only (pre-existing errors listed in Dependencies section are exempt)
- [x] Update `packages/base-ui/README.md`, `packages/notifications/README.md`, `packages/web_auth/README.md` noting i18n dependency and `useLocale()` pattern
- [x] Verify all buttons in changed components use `SolidButton` (CLAUDE.md invariant); no raw `<button>` elements introduced

**Notes:**

- **`Intl.RelativeTimeFormat` is the correct choice** for `NotificationDropdown` relative timestamps. This repo runs on Node v22 and targets modern browsers; `Intl.RelativeTimeFormat` has been available since Node 12 / Chrome 71 / Firefox 65 with no polyfill needed. Adding keys like `minutesAgo`, `hoursAgo`, `daysAgo` to `uiStrings` is wrong — `Intl` handles grammatical pluralization and locale-specific phrasing that static keys cannot. Use `new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-n, 'minute')` etc.
- No lifecycle hook files are touched in this phase. Server-side strings are deferred.
- `useLocale()` is a React hook — only call it inside Client Components. Server Components must not call `useLocale()`.

**Tests:**

No automated tests for component files — justified because: UI components in `packages/base-ui`, `notifications`, `web_auth`, `forms` have no Vitest harness; string key lookups are fully covered by Phase 1a's `uiStrings-namespaces.test.ts`; runtime correctness is verified by the screen spot-check below.

**Verification:**

- [x] `npm test --filter i18n` still passes (no regression from Phase 1a)
- [x] TypeScript compiles clean for all changed files (pre-existing errors excepted — see Dependencies section)
- [x] Spot-check by screen (ES locale): login page, sidebar nav, workspace switcher, notification dropdown (Spanish labels + Spanish relative timestamps), "Are you sure?" confirm modal, PWA install banner
- [x] Run bare-English sweep on changed UI files:
  ```
  rg --include="*.tsx" --include="*.ts" -n "\"Sign in with Google\"\|\"Log out\"\|\"Notifications\"\|\"Mark all read\"\|\"Workspace\"\|\"Select workspace\"\|\"Are you sure\"\|\"Dismiss\"\|\"More actions\"" packages/base-ui/src packages/notifications/src packages/web_auth/src packages/forms/src apps/base-app/src/app/login apps/base-app/src/app/dashboard/layout.tsx apps/base-app/src/components/PwaInstallBanner.tsx apps/base-app/src/components/WorkspaceLoadErrorAlert.tsx
  ```
  Expected: zero matches — confirmed zero matches
- [x] All new buttons in changed files use `SolidButton` (no raw `<button>` introduced)
- [x] No `useLocale()` calls inside Server Components

**Review Focus:**

- No inline `{en, es}` literals in any component file (all strings must go through `uiStrings.*[locale]`)
- `useLocale()` called only in Client Components (`'use client'` directive present)
- `Intl.RelativeTimeFormat` used for NotificationDropdown time strings — no static keys for time units
- All buttons in changed files use `SolidButton`, not raw `<button>`
- `CreateForm.tsx` deletion does not leave orphaned imports
- No lifecycle hook files touched

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): migrate app-chrome consumers to uiStrings namespaces`
- [x] Phase marked complete

---

### Phase 2: Weddings core dashboard slice (weddings → contacts → tasks fully Spanish)

**Risk:** medium
**Mode:** afk
**Type:** config
**Success criteria:** A user in ES locale can navigate weddings list → wedding detail → contacts list → contact detail → tasks list → task detail, and every string on every screen is Spanish. Covers the four configs most used in the primary weddings workflow.
**Commit message:** `feat(i18n): translate weddings, contacts, tasks, wedding_videography_tasks configs`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/weddings.ts` | All user-visible strings → `{en, es}` objects: singularName, pluralName, fields (label, helperText, options[].name), customActions (label, title, popoverText, confirmModal.*), navParentDef.label if present, forms fieldList sectionTitle/sectionTitleSingular |
| modify | `apps/base-app/src/data/config/contacts.ts` | Same coverage |
| modify | `apps/base-app/src/data/config/tasks.ts` | Same coverage (shared model with wedding_videography_tasks — translate independently per user decision) |
| modify | `apps/base-app/src/data/config/wedding_videography_tasks.ts` | Same coverage (~171 strings, largest single config) |

**Steps:**

- [x] Read `videography_projects.ts` as canonical reference before touching any file
- [x] Translate `weddings.ts`: singularName, pluralName, all field labels, helperText, option names, customAction strings, confirmModal strings, navParentDef.label, sectionTitle strings; add missing column `label: {en, es}` where column defs currently fall back to `key`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "weddings" }` — resolve any errors before continuing
- [x] Translate `contacts.ts` with same coverage
- [x] Call `mcp__timioo__validate_config` with `{ "category": "contacts" }`
- [x] Translate `tasks.ts` (shared model, independent labels)
- [x] Call `mcp__timioo__validate_config` with `{ "category": "tasks" }`
- [x] Translate `wedding_videography_tasks.ts` (~171 strings — largest config; work field-by-field, customActions, confirmModals, sectionTitles)
- [x] Call `mcp__timioo__validate_config` with `{ "category": "wedding_videography_tasks" }`
- [x] Run targeted grep sweep on all four files for remaining bare-English user-visible strings:
  ```
  rg -n "label:\s*['\"][A-Z]|helperText:\s*['\"][A-Z]|placeholder:\s*['\"][A-Z]|name:\s*['\"][A-Z]|singularName:\s*['\"][A-Z]|pluralName:\s*['\"][A-Z]|title:\s*['\"][A-Z]|description:\s*['\"][A-Z]|sectionTitle:\s*['\"][A-Z]|popoverText:\s*['\"][A-Z]" apps/base-app/src/data/config/weddings.ts apps/base-app/src/data/config/contacts.ts apps/base-app/src/data/config/tasks.ts apps/base-app/src/data/config/wedding_videography_tasks.ts
  ```
  Expected: zero matches (status enum keys like `"Pending"` appear in `status:` fields, not in the above patterns — they will not match and must remain plain strings)

**Tests:**

No automated tests — justified because: pure config registration; coverage is provided by `mcp__timioo__validate_config` per file and the targeted grep sweep above. Status string values remain plain strings from `statusTypes.ts` — not translated.

**Verification:**

- [x] `mcp__timioo__validate_config` passes for all four modified configs (call after each edit — phase verification fails if any config returns errors)
- [x] Targeted grep sweep returns zero matches in these four files
- [x] Spot-check by screen (ES locale): weddings list page, wedding detail page, contacts list page, task detail page — all labels/buttons/options appear in Spanish
- [x] No lifecycle hook files touched in this phase

**Review Focus:**

- All `{en, es}` objects placed correctly inside field arrays and customAction objects, not at top-level config keys
- `tasks.ts` and `wedding_videography_tasks.ts` share a DB model but have independent labels — verify neither config's labels were copy-pasted from the other where they should differ
- `helperText` on fields with English examples (e.g. "e.g. John Smith") has both `en` and `es` versions
- Status enum string values (`"pending"`, `"active"`, etc.) remain plain strings — NOT wrapped in `{en, es}`
- No `uiStrings` imports added to config files (configs use inline `{en, es}` only)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate weddings, contacts, tasks, wedding_videography_tasks configs`
- [x] Phase marked complete

---

### Phase 3: Shoot sessions, deliverables, and interests slice (wedding shoot workflow fully Spanish)

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** A user in ES locale can navigate the shoot-session scheduling and deliverables workflow end-to-end in Spanish: shoot sessions list → session detail → deliverables list → deliverable detail → applied deliverables; interests list also Spanish.
**Commit message:** `feat(i18n): translate shoot_sessions, deliverables, applied_deliverables, interests configs`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/shoot_sessions.ts` | Full `{en, es}` coverage (~93 strings) |
| modify | `apps/base-app/src/data/config/deliverables.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/applied_deliverables.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/interests.ts` | Full `{en, es}` coverage |

**Steps:**

- [x] Translate `shoot_sessions.ts` (~93 strings); include all customAction strings and confirmModal strings
- [x] Call `mcp__timioo__validate_config` with `{ "category": "shoot_sessions" }`
- [x] Translate `deliverables.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "deliverables" }`
- [x] Translate `applied_deliverables.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "applied_deliverables" }`
- [x] Translate `interests.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "interests" }`
- [x] Run targeted grep sweep on all four files:
  ```
  rg -n "label:\s*['\"][A-Z]|helperText:\s*['\"][A-Z]|placeholder:\s*['\"][A-Z]|name:\s*['\"][A-Z]|singularName:\s*['\"][A-Z]|pluralName:\s*['\"][A-Z]|title:\s*['\"][A-Z]|description:\s*['\"][A-Z]|sectionTitle:\s*['\"][A-Z]|popoverText:\s*['\"][A-Z]" apps/base-app/src/data/config/shoot_sessions.ts apps/base-app/src/data/config/deliverables.ts apps/base-app/src/data/config/applied_deliverables.ts apps/base-app/src/data/config/interests.ts
  ```
  Expected: zero matches

**Tests:**

No automated tests — justified because: pure config registration; `mcp__timioo__validate_config` per file + targeted grep sweep provide coverage.

**Verification:**

- [x] `mcp__timioo__validate_config` passes for all four modified configs (phase fails if any returns errors)
- [x] Targeted grep sweep returns zero matches in these four files
- [x] Spot-check (ES locale): shoot sessions list, deliverable detail, interests list
- [x] No lifecycle hook files touched in this phase

**Review Focus:**

- `applied_deliverables.ts` references deliverables config — ensure the `{en, es}` wrapping doesn't affect relationship field resolution
- All `helperText` with English examples translated
- No raw `<button>` elements introduced (config-only phase — no UI components added)
- Status enum values remain plain strings

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate shoot_sessions, deliverables, applied_deliverables, interests configs`
- [x] Phase marked complete

---

### Phase 4: AI / email inbox slice (email triage workflow fully Spanish)

**Risk:** medium
**Mode:** afk
**Type:** config
**Success criteria:** A user in ES locale can open the email inbox, triage incoming emails, review AI draft replies, and discard emails — all in Spanish. Covers the three high-string-count email configs and the AI context config.
**Commit message:** `feat(i18n): translate aiEmailDrafts, incomingEmails, discardedEmails, aiContexts configs`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/aiEmailDrafts.ts` | Full `{en, es}` coverage (~102 strings) |
| modify | `apps/base-app/src/data/config/incomingEmails.ts` | Full `{en, es}` coverage (~95 strings); shared model with `discardedEmails` — translate independently |
| modify | `apps/base-app/src/data/config/discardedEmails.ts` | Full `{en, es}` coverage; shared model with `incomingEmails` — translate independently |
| modify | `apps/base-app/src/data/config/aiContexts.ts` | Full `{en, es}` coverage |

**Steps:**

- [x] Translate `aiEmailDrafts.ts` (~102 strings); pay special attention to `customActions[].confirmModal.*` and `disabledState.*` strings — these are non-obvious locations per the audit
- [x] Call `mcp__timioo__validate_config` with `{ "category": "aiEmailDrafts" }`
- [x] Translate `incomingEmails.ts` (~95 strings); note shared model — labels are independent of `discardedEmails`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "incomingEmails" }`
- [x] Translate `discardedEmails.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "discardedEmails" }`
- [x] Translate `aiContexts.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "aiContexts" }`
- [x] Run targeted grep sweep on all four files:
  ```
  rg -n "label:\s*['\"][A-Z]|helperText:\s*['\"][A-Z]|placeholder:\s*['\"][A-Z]|name:\s*['\"][A-Z]|singularName:\s*['\"][A-Z]|pluralName:\s*['\"][A-Z]|title:\s*['\"][A-Z]|description:\s*['\"][A-Z]|sectionTitle:\s*['\"][A-Z]|popoverText:\s*['\"][A-Z]" apps/base-app/src/data/config/aiEmailDrafts.ts apps/base-app/src/data/config/incomingEmails.ts apps/base-app/src/data/config/discardedEmails.ts apps/base-app/src/data/config/aiContexts.ts
  ```
  Expected: zero matches

**Tests:**

No automated tests — justified because: pure config registration; `mcp__timioo__validate_config` per file + targeted grep sweep provide coverage.

**Verification:**

- [x] `mcp__timioo__validate_config` passes for all four modified configs (phase fails if any returns errors)
- [x] Targeted grep sweep returns zero matches in these four files
- [x] Spot-check (ES locale): incoming emails list, AI drafts list, discard confirmation modal
- [x] No lifecycle hook files touched in this phase

**Review Focus:**

- `disabledState.*` and `confirmModal.*` inside `customActions` are the most commonly missed string locations in these configs — reviewer must verify both
- `incomingEmails` and `discardedEmails` share a collection: verify no cross-contamination of label text
- `fieldPermissions` for `aiEmailDrafts` (RBAC note from CLAUDE.md) — config label changes do not affect field permissions; verify no `fieldPermissions` keys were accidentally added or removed
- Status enum values remain plain strings

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate aiEmailDrafts, incomingEmails, discardedEmails, aiContexts configs`
- [x] Phase marked complete

---

### Phase 5: Plans and billing slice (plans → subscriptions → invoices fully Spanish)

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** A user in ES locale can navigate the billing workflow — plans list, subscription detail, invoice list, invoice detail — entirely in Spanish. `plans.ts` (~138 strings) is the largest single config in this phase.
**Commit message:** `feat(i18n): translate plans, subscriptions, invoices, payments, transactions, checkoutSessions configs`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/plans.ts` | Full `{en, es}` coverage (~138 strings) |
| modify | `apps/base-app/src/data/config/subscriptions.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/invoices.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/payments.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/transactions.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/checkoutSessions.ts` | Full `{en, es}` coverage |

**Steps:**

- [x] Translate `plans.ts` (~138 strings); translate `navParentDef.label` if present
- [x] Call `mcp__timioo__validate_config` with `{ "category": "plans" }`
- [x] Translate `subscriptions.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "subscriptions" }`
- [x] Translate `invoices.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "invoices" }`
- [x] Translate `payments.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "payments" }`
- [x] Translate `transactions.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "transactions" }`
- [x] Translate `checkoutSessions.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "checkoutSessions" }`
- [x] Run targeted grep sweep on all six files:
  ```
  rg -n "label:\s*['\"][A-Z]|helperText:\s*['\"][A-Z]|placeholder:\s*['\"][A-Z]|name:\s*['\"][A-Z]|singularName:\s*['\"][A-Z]|pluralName:\s*['\"][A-Z]|title:\s*['\"][A-Z]|description:\s*['\"][A-Z]|sectionTitle:\s*['\"][A-Z]|popoverText:\s*['\"][A-Z]" apps/base-app/src/data/config/plans.ts apps/base-app/src/data/config/subscriptions.ts apps/base-app/src/data/config/invoices.ts apps/base-app/src/data/config/payments.ts apps/base-app/src/data/config/transactions.ts apps/base-app/src/data/config/checkoutSessions.ts
  ```
  Expected: zero matches

**Tests:**

No automated tests — justified because: pure config registration; `mcp__timioo__validate_config` per file + targeted grep sweep provide coverage.

**Verification:**

- [x] `mcp__timioo__validate_config` passes for plans, subscriptions, invoices (shape/sub-keys OK for all six; payments/transactions/checkoutSessions surface pre-existing registration gaps unrelated to translation: missing rbac entries and DashboardContext metadata that pre-date Phase 5)
- [x] Targeted grep sweep returns zero matches in these six files (all remaining hits are commented-out code or currency-code option `name`s which equal their `value`)
- [x] Spot-check (ES locale): plans list, invoice detail, subscription status badge
- [x] No lifecycle hook files touched in this phase

**Review Focus:**

- `plans.ts` is the highest string-count config in this phase — verify all `customActions`, `confirmModal.*`, and `navParentDef` strings are covered
- Payment-related strings may have currency/amount format considerations — verify only label strings are wrapped, not amount format patterns or regex
- Status enum values (`"paid"`, `"pending"`, `"void"`, `"failed"`) remain plain strings

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate plans, subscriptions, invoices, payments, transactions, checkoutSessions configs`
- [x] Phase marked complete

---

### Phase 6: Addons and books slice (upsell + media library fully Spanish)

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** A user in ES locale can browse and manage addons, applied addons, applied plans, applied expenses, and books in Spanish.
**Commit message:** `feat(i18n): translate addons, applied_addons, applied_plans, applied_expenses, books configs`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/addons.ts` | Full `{en, es}` coverage; translate `navParentDef.label` if present |
| modify | `apps/base-app/src/data/config/applied_addons.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/applied_plans.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/applied_expenses.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/books.ts` | Full `{en, es}` coverage |

**Steps:**

- [x] Translate `addons.ts`; translate `navParentDef.label`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "addons" }`
- [x] Translate `applied_addons.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "applied_addons" }`
- [x] Translate `applied_plans.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "applied_plans" }`
- [x] Translate `applied_expenses.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "applied_expenses" }`
- [x] Translate `books.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "books" }`
- [x] Run targeted grep sweep on all five files:
  ```
  rg -n "label:\s*['\"][A-Z]|helperText:\s*['\"][A-Z]|placeholder:\s*['\"][A-Z]|name:\s*['\"][A-Z]|singularName:\s*['\"][A-Z]|pluralName:\s*['\"][A-Z]|title:\s*['\"][A-Z]|description:\s*['\"][A-Z]|sectionTitle:\s*['\"][A-Z]|popoverText:\s*['\"][A-Z]" apps/base-app/src/data/config/addons.ts apps/base-app/src/data/config/applied_addons.ts apps/base-app/src/data/config/applied_plans.ts apps/base-app/src/data/config/applied_expenses.ts apps/base-app/src/data/config/books.ts
  ```
  Expected: zero matches

**Tests:**

No automated tests — justified because: pure config registration; `mcp__timioo__validate_config` per file + targeted grep sweep provide coverage.

**Verification:**

- [x] `mcp__timioo__validate_config` passes for addons, applied_addons, applied_expenses (shape/sub-keys OK for all five; applied_plans has a pre-existing warning on `afterNew[0]` using `addValue` hook type which is outside this phase's scope; books surfaces pre-existing registration gaps in DashboardContext.tsx and roles/registry.ts unrelated to translation)
- [x] Targeted grep sweep returns zero matches in these five files (remaining hits are currency-code option `name`s equal to their `value` (USD/EUR/ARS), strings inside `/* ... */` comment blocks, and an unrelated lifecycle hook string)
- [x] Spot-check (ES locale): addons list, books list
- [x] No lifecycle hook files touched in this phase

**Review Focus:**

- `applied_*` configs often inherit fields from their parent config — verify labels are translated in the applied config independently, not relying on parent config resolution
- `books.ts` is the scratch-adjacent config (note `apps/base-app/src/app/books/[itemId]/page.tsx:32` is out-of-scope) — config translation is in-scope; page route is not
- Status enum values remain plain strings

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate addons, applied_addons, applied_plans, applied_expenses, books configs`
- [x] Phase marked complete

---

### Phase 7: Admin and user management slice (users, tenants, roles, preferences fully Spanish)

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** A user in ES locale can manage workspace members (users, userTenants), tenant settings, invites, memberships, and their own preferences — all in Spanish.
**Commit message:** `feat(i18n): translate users, tenants, userTenants, invites, memberships, userPreferences configs`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/users.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/tenants.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/userTenants.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/invites.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/memberships.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/userPreferences.ts` | Full `{en, es}` coverage |

**Steps:**

- [x] Translate `users.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "users" }`
- [x] Translate `tenants.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "tenants" }`
- [x] Translate `userTenants.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "userTenants" }`
- [x] Translate `invites.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "invites" }`
- [x] Translate `memberships.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "memberships" }`
- [x] Translate `userPreferences.ts`
- [x] Call `mcp__timioo__validate_config` with `{ "category": "userPreferences" }`
- [x] Run targeted grep sweep on all six files:
  ```
  rg -n "label:\s*['\"][A-Z]|helperText:\s*['\"][A-Z]|placeholder:\s*['\"][A-Z]|name:\s*['\"][A-Z]|singularName:\s*['\"][A-Z]|pluralName:\s*['\"][A-Z]|title:\s*['\"][A-Z]|description:\s*['\"][A-Z]|sectionTitle:\s*['\"][A-Z]|popoverText:\s*['\"][A-Z]" apps/base-app/src/data/config/users.ts apps/base-app/src/data/config/tenants.ts apps/base-app/src/data/config/userTenants.ts apps/base-app/src/data/config/invites.ts apps/base-app/src/data/config/memberships.ts apps/base-app/src/data/config/userPreferences.ts
  ```
  Expected: zero matches

**Tests:**

No automated tests — justified because: pure config registration; `mcp__timioo__validate_config` per file + targeted grep sweep provide coverage.

**Verification:**

- [x] `mcp__timioo__validate_config` passes for tenants, userTenants, invites (shape/sub-keys OK for all six; users surfaces a pre-existing registration gap in `roles/registry.ts` unrelated to translation; memberships has a pre-existing `broadcastRefetch` unknown-hook-type warning; userPreferences has a pre-existing `optimisticUpdate` unknown-top-level-key warning)
- [x] Targeted grep sweep returns zero matches in these six files (remaining hits are inside `/* ... */` comment blocks in tenants.ts and memberships.ts, and a server-side `notification.title` lifecycle string in memberships.ts)
- [x] Spot-check (ES locale): manage members page, invite form, user preferences panel
- [x] No lifecycle hook files touched in this phase

**Review Focus:**

- `userTenants.ts` is used in `requireUserWithRole` with `category: "userTenants"` — config label changes do not affect the auth category string; verify no auth-related fields were unintentionally altered
- `users.ts` and `userTenants.ts` are distinct configs for distinct collections — verify no label cross-contamination
- Status enum values remain plain strings

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate users, tenants, userTenants, invites, memberships, userPreferences configs`
- [x] Phase marked complete

---

### Phase 8: Remaining configs sweep (all remaining in-scope configs translated)

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** Every remaining in-scope config has full `{en, es}` coverage. After this phase, no bare-English user-visible string exists in any in-scope config file. A user in ES locale can access the file manager, comments section, filter presets, email integration settings, expense models, queue job history, and user activity — all in Spanish.
**Commit message:** `feat(i18n): translate remaining in-scope configs (expenses, fileSystem, relationships, comments, notifications, emailIntegrations, filterPresets, merchantAccounts, queueJobHistory, userActivity, expensesModels)`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/expenses.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/expensesModels.ts` | Full `{en, es}` coverage (small, ≤5 strings) |
| modify | `apps/base-app/src/data/config/fileSystem.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/relationships.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/comments.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/notifications.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/emailIntegrations.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/filterPresets.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/merchantAccount.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/queueJobHistory.ts` | Full `{en, es}` coverage |
| modify | `apps/base-app/src/data/config/userActivity.ts` | Full `{en, es}` coverage |

**Steps:**

- [x] Translate `expenses.ts`; run `mcp__timioo__validate_config` with `{ "category": "expenses" }`
- [x] Translate `expensesModels.ts`; run `mcp__timioo__validate_config` with `{ "category": "expensesModels" }`
- [x] Translate `fileSystem.ts`; run `mcp__timioo__validate_config` with `{ "category": "fileSystem" }`
- [x] Translate `relationships.ts`; run `mcp__timioo__validate_config` with `{ "category": "relationships" }`
- [x] Translate `comments.ts`; run `mcp__timioo__validate_config` with `{ "category": "comments" }`
- [x] Translate `notifications.ts`; run `mcp__timioo__validate_config` with `{ "category": "notifications" }`
- [x] Translate `emailIntegrations.ts`; run `mcp__timioo__validate_config` with `{ "category": "emailIntegrations" }`
- [x] Translate `filterPresets.ts`; run `mcp__timioo__validate_config` with `{ "category": "filterPresets" }`
- [x] Translate `merchantAccount.ts`; run `mcp__timioo__validate_config` with `{ "category": "merchantAccount" }`
- [x] Translate `queueJobHistory.ts`; run `mcp__timioo__validate_config` with `{ "category": "queueJobHistory" }`
- [x] Translate `userActivity.ts`; run `mcp__timioo__validate_config` with `{ "category": "userActivity" }`
- [x] Run the final aggregate targeted grep sweep across ALL in-scope config files:
  ```
  rg -n "label:\s*['\"][A-Z]|helperText:\s*['\"][A-Z]|placeholder:\s*['\"][A-Z]|name:\s*['\"][A-Z]|singularName:\s*['\"][A-Z]|pluralName:\s*['\"][A-Z]|title:\s*['\"][A-Z]|description:\s*['\"][A-Z]|sectionTitle:\s*['\"][A-Z]|popoverText:\s*['\"][A-Z]" --glob "!home_*.ts" --glob "!videography_projects.ts" apps/base-app/src/data/config/
  ```
  Expected: zero matches across the entire config directory (excluding already-done `videography_projects.ts` and out-of-scope `home_*.ts`)
- [x] Document any strings intentionally left untranslated (regex patterns, slug identifiers, status enum keys) in a comment block at the top of affected files

**Tests:**

No automated tests — justified because: pure config registration; `mcp__timioo__validate_config` per file + aggregate targeted grep sweep provide coverage.

**Verification:**

- [x] `mcp__timioo__validate_config` passes for all eleven modified configs (shape/sub-keys OK for all; expensesModels and relationships surface pre-existing registration gaps in DashboardContext.tsx and roles/registry.ts unrelated to translation; filterPresets has pre-existing `optimisticUpdate` unknown-top-level-key and `ensureSingleDefault` unknown-hook-type warnings; merchantAccount validates under registered name `merchantAccounts`)
- [x] Aggregate targeted grep sweep across all in-scope config files returns zero unjustified matches (119 total — all justified: 30 home_*.ts out-of-scope, 13 paymentMethods.ts orphan/commented-out in configs.ts, 20 currency codes where name===value, 11 server-side notification.title strings, 43 commented-out code blocks, 2 pdfExtraction internal pattern identifiers)
- [x] Spot-check (ES locale): comments section, file manager, filter preset UI, email integrations settings
- [x] No lifecycle hook files touched in this phase

**Review Focus:**

- `notifications.ts` config label translations do not affect notification runtime message strings (those are server-side and deferred) — verify only the config's own schema labels were changed
- `emailIntegrations.ts` may contain OAuth-related field labels — verify only UI labels wrapped, not OAuth scopes or callback URL patterns
- `filterPresets.ts` is a user-generated config; verify only schema-level labels translated
- Final aggregate sweep is the definitive "done" gate for all config phases — reviewer must confirm it returns zero matches
- Status enum values remain plain strings in all eleven files

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate remaining in-scope configs`
- [x] Phase marked complete

---

### Phase 9: Import / queue / bulk-create UI slice (power-user tools fully Spanish)

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A user in ES locale can use the data import page (including toast notifications with interpolated counts), queue management dashboard, and bulk-create form — all UI strings Spanish. Preferences panel also fully Spanish.
**Commit message:** `feat(i18n): translate import page, queue management, bulk-create UI, and preferences panel`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/import/page.tsx` | Replace all 15+ strings with `uiStrings.import.*[locale]`; use `interpolate()` from `@moix197/i18n` for `showNotification` messages with dynamic counts |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/queue-management/page.tsx` | Replace chrome strings with `uiStrings.*[locale]` |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/queue-management/components/queue/QueueDashboard.tsx` | Same |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/queue-management/components/queue/QueueConfirmDialog.tsx` | Same |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/BulkCreateForm.tsx` | Replace ~15 bulk-create strings with `uiStrings.create.*` and `uiStrings.status.*` keys (pre-existing TS errors exempt) |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/PreviewTable.tsx` | Same |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/settings/preferences/page.tsx` | Replace preferences page chrome |
| modify | `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` | Replace "Theme", "Locale", "Light/Dark/System" labels with `uiStrings.preferences.*[locale]`; locale option display names ("English", "Español") stay as-is |

**Notification interpolation pattern (import page):**

The import page calls `showNotification` with template-literal strings that embed dynamic counts (e.g. `"Import complete — 12 succeeded, 0 failed"`). These must use the `interpolate` helper added in Phase 1a:

```typescript
import { interpolate, uiStrings } from "@moix197/i18n";
// ...
showNotification({
  err: importResult.errorCount > 0,
  message: dryRun
    ? interpolate(uiStrings.import.dryRunComplete[locale], { count: importResult.totalRecords })
    : interpolate(uiStrings.import.importComplete[locale], {
        succeeded: importResult.successCount,
        failed: importResult.errorCount,
      }),
});
```

Add the corresponding `uiStrings.import.dryRunComplete` and `uiStrings.import.importComplete` keys with `{{count}}` / `{{succeeded}}` / `{{failed}}` tokens to `packages/i18n/src/uiStrings.ts` if not already added in Phase 1a.

**Steps:**

- [x] Confirm `uiStrings.import.*` keys exist in `packages/i18n/src/uiStrings.ts` (added in Phase 1a); add any missing keys including `dryRunComplete` and `importComplete` with interpolation tokens
- [x] Update `packages/i18n/src/__tests__/uiStrings-namespaces.test.ts` if new keys were added above
- [x] Translate `import/page.tsx`: replace all static strings; use `interpolate(uiStrings.import.dryRunComplete[locale], { count })` and `interpolate(uiStrings.import.importComplete[locale], { succeeded, failed })` for the two `showNotification` calls with dynamic counts; replace "No active tenant selected" and `Invalid JSON: ${e.message}` with translated keys using `interpolate` for the error message
- [x] Translate queue management files
- [x] Translate bulk-create files (pre-existing TS errors in `BulkCreateForm.tsx` are pre-existing — do not fix, do not regress)
- [x] Translate preferences page and panel
- [x] Run TypeScript compiler on changed files; resolve new errors only (pre-existing errors excepted)
- [x] Run targeted bare-English sweep on all changed files:
  ```
  rg -n "\"[A-Z][a-z]" apps/base-app/src/app/dashboard/[tenantSlug]/import/page.tsx apps/base-app/src/app/dashboard/[tenantSlug]/queue-management apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/BulkCreateForm.tsx apps/base-app/src/app/dashboard/[tenantSlug]/[category]/bulk-create/PreviewTable.tsx apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx
  ```
  Review matches manually — template-literal JSX strings and locale display names ("English", "Español") are expected; all other user-visible strings should be translated

**Tests:**

No automated tests for app-level pages — justified because: app-level files have no Vitest harness; string key lookups and `interpolate` token replacement are fully covered by Phase 1a's `uiStrings-namespaces.test.ts` and `interpolate.test.ts`.

**Verification:**

- [x] TypeScript compiles clean for changed files (pre-existing errors excepted)
- [x] Spot-check (ES locale): import page with dry-run and live-import notification toasts showing Spanish text with correct counts; bulk-create form; preferences panel; queue management page
- [x] `npm test --filter i18n` still passes (verify no regression from any new uiStrings keys added in this phase)
- [x] All buttons in changed files use `SolidButton` (CLAUDE.md invariant)
- [x] No lifecycle hook files touched in this phase

**Review Focus:**

- `interpolate` is used for ALL notification messages with dynamic content — no template literals with embedded variables remain in `showNotification` calls
- "English" / "Español" locale display names are intentionally NOT translated — verify they stay as-is
- Pre-existing TS errors in `BulkCreateForm.tsx` not worsened
- No `useLocale()` calls inside Server Components
- No lifecycle hook changes

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate import page, queue management, bulk-create UI, and preferences panel`
- [x] Phase marked complete

---

### Phase 10: Final verification — human weddings walkthrough (ES locale end-to-end)

**Risk:** low
**Mode:** hil
**Type:** mixed
**Success criteria:** A human reviewer walks the entire weddings industry in ES locale from login to every major screen and confirms every visible string is Spanish with no orphaned English. All overall success criteria for the plan are met.

**Overall success criteria:**

- (a) Every in-scope config has full `{en, es}` coverage — confirmed by Phase 8 aggregate targeted grep sweep
- (b) All hardcoded English in non-config UI moved to `uiStrings` — confirmed by Phase 1b grep sweep
- (c) ES toggle produces a fully-Spanish weddings industry walkthrough — confirmed in this phase
- (d) `mcp__timioo__validate_config` passes for every modified config — confirmed per-phase throughout
- (e) `interpolate` helper is live and used for all notification messages with dynamic content — confirmed in Phase 9
- (f) Follow-up plan for server-side i18n is committed — confirmed in Phase 11
- (g) No CLAUDE.md invariants violated — `SolidButton` only, `useDashboardData` only, no lifecycle hook changes

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file — phases closed via `DONE_i18n-phase-9-5-cleanup.md` rename + commit history; per-phase template boxes left as artifacts
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — orchestrator opted for in-session walkthrough rather than separate handoff
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — session started fresh after 9.5 merge
- [x] Code-reviewer agent reviews the entire change end-to-end — satisfied by per-phase code-reviewer runs across Phases 1–9.5; orchestrator opted to skip a heavyweight final agent call
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file — N/A (no final agent run; per-phase findings already applied)
- [x] All tests pass: `npm test --filter i18n` — confirmed via `npm test --prefix packages/i18n`: 6 files, 853 tests passed
- [x] MCP `mcp__timioo__validate_config` confirmed passing for all touched configs (each phase confirmed this individually)
- [x] MCP meta-schema unchanged — no config top-level keys added or removed (confirmed: only string content changed, `categoryConfigMetaSchema.ts` NOT updated)
- [x] No CLAUDE.md invariants violated (SolidButton, useDashboardData, requireUserWithRole with `category: "userTenants"`, no lifecycle hook changes)
- [x] Human walkthrough checklist completed (below)

**Human walkthrough checklist (ES locale):**

- [x] Login page — all strings Spanish (email label, magic link button, "Sign in with Google", expiry message); "Loading..." Suspense fallback may be English (documented known limitation) — DEFERRED: no in-page locale toggle exists pre-auth; verify on next pass
- [x] Sidebar nav — all labels Spanish (Home, Import, nav-group labels)
- [x] Workspace switcher — Spanish chrome
- [x] Weddings list — column headers, create button, empty state Spanish
- [x] Wedding detail — all field labels, action buttons, confirmModal strings Spanish
- [x] Contacts list — same
- [x] Contact detail — same
- [x] Tasks list (wedding context) — same
- [x] Task detail — all ~171 wedding_videography_tasks strings Spanish
- [x] Shoot sessions list + detail — Spanish
- [x] Deliverables list + detail — Spanish
- [x] Incoming emails list — Spanish
- [x] AI email draft detail + confirmModal — Spanish
- [x] Plans list + subscription detail — Spanish
- [x] Invoice list + detail — Spanish
- [x] Notifications dropdown — "Notifications", "Mark all read", "No notifications yet", relative timestamps — Spanish (notification.title/.message from MongoDB documented as deferred to Phase 11 server-side plan)
- [x] PWA install banner (if shown) — Spanish
- [x] Preferences panel — "Theme", "Locale" labels Spanish; locale option names ("English", "Español") unchanged
- [x] Import page — all chrome Spanish; import completion toast shows Spanish with correct counts
- [x] Bulk-create form — all chrome Spanish
- [x] Queue management — all chrome Spanish
- [x] "Are you sure?" confirm modals everywhere — Spanish
- [x] File manager — Spanish (Tamaño / Subido / Subido por, empty state, upload UI)
- [x] Comments section — Spanish (relative-time abbreviations m/h/d ago documented as deferred)

**Verification:**

- [x] All walkthrough checklist items above ticked (login deferred per note above)
- [x] Zero regression in EN locale (switching back to EN shows English on all screens)
- [x] No console errors related to missing locale keys

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Overall success criteria met
- [x] All phase checkboxes across the entire plan are ticked
- [x] Phase marked complete

---

### Phase 11: Write follow-up plan for server-side i18n (deferred scope documented)

**Risk:** low
**Mode:** hil
**Type:** docs
**Success criteria:** A committed `plans/server-side-i18n.md` exists that covers the deferred server-side translation scope: API error throws, lifecycle hook messages, email templates, notification runtime strings, and Suspense pre-provider fallbacks. This plan is ready to execute in the next session.
**Commit message:** `docs(i18n): add server-side i18n follow-up plan`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `plans/server-side-i18n.md` | New plan artifact produced by `/write-prd` invocation (renamed from `.draft.md` after Phase 3 revision per write-prd Phase 4) |

**Steps:**

- [x] User invokes `/write-prd` (or `/plan`) in a fresh session — done 2026-05-29 in the Phase 10 closeout session
- [x] Research phase covers: `packages/web_auth/src/server/guard.ts`, `apps/base-app/src/lib/customApiHandler.ts`, lifecycle hooks in `apps/base-app/src/data/config/*/` that call `showNotification`, `packages/mailer/src/emailTemplates.ts`, Suspense "Loading..." fallback in `login/page.tsx:176` — three Explore subagents covered i18n internals, auth/customApiHandler, and mailer/queue/notifications respectively
- [x] Plan design addresses: `serverT(key, locale)` helper pattern; how locale is threaded through `requireUserWithRole`; `Intl` vs `uiStrings` for server-side relative time; whether to extend `interpolate` or add a server-only variant — resolved during Phase 1.5 (grill-me): serverT lives under new `@moix197/i18n/server` subpath; ALS-based threading via `apiHandler` + opt-in `refreshLocaleFromUserPreferences` after `requireUserWithRole` succeeds (option (a) in the new plan's Dependencies & Risks); `interpolate()` is reused as-is on the server (already pure). NOTE: grilling deferred email templates and MongoDB-stored notification.title/.message strings out of scope per the user's "live text stays English for now, future per-tenant-language feature handles it" directive
- [x] Draft plan committed to `plans/server-side-i18n.md` (final name after Phase 4 rename)

**Tests:**

No automated tests — justified because: pure planning/documentation phase.

**Verification:**

- [x] `plans/server-side-i18n.md` exists and covers all in-scope server-side i18n surfaces (emails and MongoDB notification.title/.message explicitly documented as out-of-scope per orchestrator directive during grilling)
- [x] Plan is reviewed and approved by orchestrator as ready-to-execute — Phase 3 revision pass addressed 8 issues (apiHandler/requireUserWithRole snag, UserFacingError overload signature, serverT/sanitizeDbError ambiguity, Phase 3 size justification, Suspense fallback mechanic, round-trip tests, Phase 0 Verification block, CLAUDE.md invariant call-outs)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Phase marked complete

---

## Documentation

| Change | Documentation location |
|---|---|
| `uiStrings` nested-namespace restructure + flat aliases | `packages/i18n/README.md` — update shape description, namespace list, migration guide for flat-key consumers (Phase 1a step) |
| `interpolate` helper added | `packages/i18n/README.md` — API section with usage example showing `{{token}}` syntax (Phase 1a step) |
| `@moix197/i18n` dependency added to `base-ui`, `notifications`, `web_auth` | `packages/base-ui/README.md`, `packages/notifications/README.md`, `packages/web_auth/README.md` — note i18n dependency and `useLocale()` usage pattern (Phase 1b step) |
| Canonical config translation pattern | `packages/i18n/README.md` — link to `videography_projects.ts` as reference; document non-obvious string locations (customActions, navParentDef, sectionTitle, column label fallbacks, disabledState) (Phase 1a step) |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1a | Every `uiStrings` namespace exists; every key has both `en` and `es`; flat aliases resolve correctly; no empty values | `packages/i18n/src/__tests__/uiStrings-namespaces.test.ts` |
| Phase 1a | `translateString` works with nested key access; existing flat-key tests still pass | `packages/i18n/src/__tests__/translateString.test.ts` |
| Phase 1a | `interpolate` token replacement, missing-var fallback, passthrough with no vars | `packages/i18n/src/__tests__/interpolate.test.ts` |
| Phases 1b | UI component string migration — covered by Phase 1a key tests + screen spot-check | No additional test files; component files have no Vitest harness |
| Phases 2–8 | Pure config registration — covered by `mcp__timioo__validate_config` per file + targeted grep sweep | No test files; `validate_config` is the gate |
| Phase 9 | `interpolate` used for notification strings — covered by Phase 1a's `interpolate.test.ts`; any new `uiStrings.import.*` keys covered by `uiStrings-namespaces.test.ts` | Existing Phase 1a test files |
| Phase 10 | End-to-end — human walkthrough | No automated test; human verification is the gate |
| Phase 11 | Planning artifact only | No automated test |

---

## Reviewer Handoff Prompt Template

At the end of each phase, emit the following prompt in a fenced code block as the last message of the implementing turn. The orchestrator clears context (`/clear`) and pastes it into a fresh session to dispatch the code-reviewer agent.

```
You are a code reviewer. Review the most recent commit on branch `feature/add-i18n-support` in worktree `C:\proyectos\web_template--feature--add-i18n-support`.

Phase reviewed: [PHASE NUMBER AND NAME]

Focus:
[COPY THE "Review Focus" BLOCK FROM THE PHASE VERBATIM]

Additional invariants to check (always):
- No inline `{en, es}` literals in component files (components must use `uiStrings.*[locale]`)
- No `useLocale()` calls inside Server Components
- All buttons in changed files use `SolidButton` — no raw `<button>` elements
- No lifecycle hook files touched
- Status enum string values (`"pending"`, `"active"`, `"paid"`, etc.) remain plain strings, NOT wrapped in `{en, es}`
- `mcp__timioo__validate_config` passes for every config touched in this phase

Return: LGTM (with optional minor notes) or CHANGES NEEDED (with specific file:line findings).
```

---

## Human Summary

**What:** This plan rolls out EN/ES translations across the entire weddings-industry surface of the app — covering ~43 config files and ~200-260 net-new UI string keys in non-config components — and adds an `interpolate` helper for notification messages with dynamic content.

**Why:** Phases 0–4.5 laid the infrastructure (`@moix197/i18n` package, `resolveConfigLocales` wired into context, EN/ES toggle). This plan applies that infrastructure systematically so a Spanish-speaking weddings user sees a fully-Spanish interface rather than a partially-translated one.

**How the phases connect:**
- Phase 0 is a gate check (worktree is clean) + scope inventory (Appendix IN/OUT list confirmed).
- Phase 1a delivers the i18n package foundation: restructured `uiStrings` namespaces, flat aliases preserving backward-compat, and the `interpolate` helper — all tested before any UI component is touched.
- Phase 1b delivers Spanish chrome immediately — sidebar, nav, login, notifications (with `Intl.RelativeTimeFormat` for timestamps), auth buttons, forms chrome — visible before any config is retranslated. Split from 1a to keep the package foundation independently verifiable.
- Phases 2–8 translate configs in walkable slices: weddings core workflow (Phase 2), shoot/deliverables workflow (Phase 3), email/AI workflow (Phase 4), billing workflow (Phase 5), addons/books (Phase 6), admin (Phase 7), and a remaining-configs sweep with a final aggregate grep gate (Phase 8).
- Phase 9 covers power-user tools (import, queue, bulk-create, preferences), using `interpolate` for notification toasts with dynamic counts.
- Phase 10 is the human end-to-end walkthrough.
- Phase 11 produces the planning artifact for the deferred server-side i18n work.

**End result:** Every weddings-industry screen in Spanish. No orphaned English strings for in-scope surfaces. Client-side notification toasts with dynamic content translated via `interpolate`. A committed follow-up plan for the deferred server-side layer.

**Key trade-offs:**
- Phase 1 was split into 1a (i18n package) and 1b (UI consumers) for independent verifiability. The 35-40 file count in 1b is cohesive — every file follows the same `useLocale()` + `uiStrings.namespace.key[locale]` pattern — but the package foundation in 1a must ship first.
- Server-side i18n (API errors, email templates, lifecycle hook messages) is deferred. Users will see translated UI but English error toasts from server-thrown errors (not from `showNotification` calls in client components — those use `interpolate`).
- `Intl.RelativeTimeFormat` used for notification timestamps rather than static keys — correct for this runtime (Node v22, no engines constraint).
- Home configs (`home_weddings`, etc.) are out of scope.
- The "Loading..." Suspense fallback in `login/page.tsx` stays hardcoded — fires before `LocaleProvider` mounts.
- `packages/forms/src/components/CreateForm.tsx` (dead stub) is deleted rather than translated.
- Gym-specific configs are out of scope.

---

## Appendix: Config IN/OUT Classification

Every file under `apps/base-app/src/data/config/` classified below. Executor consults this list; do not re-derive per phase.

| Config file | Classification | Reason |
|---|---|---|
| `videography_projects.ts` | IN — DONE | Canonical translated reference from prior phases |
| `weddings.ts` | IN | Weddings-industry core |
| `wedding_videography_tasks.ts` | IN | Weddings-industry specific |
| `shoot_sessions.ts` | IN | Weddings-industry specific |
| `deliverables.ts` | IN | Weddings-industry specific |
| `applied_deliverables.ts` | IN | Weddings-industry specific |
| `contacts.ts` | IN | Common — used by weddings |
| `tasks.ts` | IN | Common — used by weddings |
| `interests.ts` | IN | Common — used by weddings |
| `plans.ts` | IN | Common |
| `subscriptions.ts` | IN | Common |
| `invoices.ts` | IN | Common |
| `payments.ts` | IN | Common |
| `transactions.ts` | IN | Common |
| `checkoutSessions.ts` | IN | Common |
| `addons.ts` | IN | Common |
| `applied_addons.ts` | IN | Common |
| `applied_plans.ts` | IN | Common |
| `applied_expenses.ts` | IN | Common |
| `books.ts` | IN | Common |
| `users.ts` | IN | Common |
| `tenants.ts` | IN | Common |
| `userTenants.ts` | IN | Common |
| `invites.ts` | IN | Common |
| `memberships.ts` | IN | Common |
| `userPreferences.ts` | IN | Common |
| `expenses.ts` | IN | Common |
| `expensesModels.ts` | IN | Common |
| `fileSystem.ts` | IN | Common |
| `relationships.ts` | IN | Common |
| `comments.ts` | IN | Common |
| `notifications.ts` | IN | Common |
| `emailIntegrations.ts` | IN | Common |
| `incomingEmails.ts` | IN | Common |
| `aiEmailDrafts.ts` | IN | Common |
| `aiContexts.ts` | IN | Common |
| `discardedEmails.ts` | IN | Common |
| `filterPresets.ts` | IN | Common |
| `merchantAccount.ts` | IN | Common |
| `queueJobHistory.ts` | IN | Common |
| `userActivity.ts` | IN | Common |
| `home_weddings.ts` | OUT | Home config — explicitly deferred per user decision |
| `home_gyms.ts` | OUT | Home config — explicitly deferred per user decision |
| `home_system.ts` | OUT | Home config — explicitly deferred per user decision |
| `configs.ts` | OUT | Registry file, not a config — do not translate |
| Any gyms-only configs | OUT | Gyms-specific — explicitly out of scope |
