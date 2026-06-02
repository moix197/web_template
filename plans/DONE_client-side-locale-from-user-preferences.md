# Plan: Client-Side Locale from User Preferences

**Created:** 2026-05-30
**Branch:** feature/server-side-i18n
**Status:** DONE (all phases complete, orchestrator-verified 2026-05-30)

## Context

Phase 1 (commit 73cd9e9) wired the SERVER response locale so API data is translated server-side. This plan is the CLIENT counterpart: the dashboard client UI must render in the locale stored in `userPreferences.preferences.locale`. The user's requirement is "change the entire language of the platform."

The core mechanism: `LocaleProvider` currently bootstraps from localStorage (`detectLocale`) and persists back there (`saveLocaleToStorage`). After this plan, the dashboard's `LocaleProvider` bootstraps from `"en"` (no storage read), and a bridge component mounted inside `DashboardContext` reads `useUserPreferences().preferences.locale` and calls `setLocale` once the preference resolves.

**Pre-auth locale path (confirmed by code inspection):** `login/page.tsx` and `auth/verify/page.tsx` both import `useLocale()` and render `uiStrings[locale]` strings. Neither page is wrapped in `LocaleProvider` (the root `layout.tsx` has no `LocaleProvider`; the provider is mounted only in `DashboardLayout`). These pages therefore receive the `LocaleContext` default `{ locale: "en", setLocale: noop }`. This is the correct behaviour — they already render English-only, they rely on no browser-detection logic today, and `detectLocale` from `storage.ts` is never called on these pages. Deleting `storage.ts` has zero impact on pre-auth pages. No pre-auth provider or browser-detection wiring is needed.

The TopBar language switcher is removed (locale is now preference-driven, not toggled ad-hoc). `storage.ts` and its dependents are deleted. All changes co-committed within each phase to prevent TS breakage.

## Risk: medium

## Dependencies & Risks

- **Sequencing invariant**: TopBar prop removal and its call-site in `[tenantSlug]/layout.tsx` MUST land in the same commit. Storage deletion MUST include index.ts re-exports, storage.test.ts, and LocaleProvider import removal in the same commit.
- **Bridge placement**: `useUserPreferences` requires `DashboardDataContext`, so the bridge component must be mounted INSIDE `<DashboardContext>`. `LocaleProvider` sits above `DashboardContext` (owner of `setLocale`), so the bridge must call up via `useLocale().setLocale` — this is valid because React context consumers can write back via exposed setters.
- **First-paint flash**: `LocaleProvider` defaults to `"en"` until the bridge fires after `useUserPreferences` resolves. Accepted — no render gate.
- **Pre-auth pages**: Confirmed by code inspection — `login/page.tsx` and `auth/verify/page.tsx` both call `useLocale()` and render `uiStrings[...][locale]` strings, but NO `LocaleProvider` is ever mounted for them (root `layout.tsx` contains only `ThemeProvider`; the dashboard `LocaleProvider` is never entered pre-auth). Both pages receive the `LocaleContext` hard-coded default `{ locale: "en", setLocale: () => {} }` (verified in `packages/i18n/src/context.ts`). Importantly, `detectLocale` from `storage.ts` is **never called on pre-auth pages** — it is called only from `LocaleProvider`'s `useState` initializer, which is never mounted pre-auth. Deleting `storage.ts` therefore has zero impact on pre-auth pages. The `detectBrowserLocale` call that IS present lives in `UserPreferencesSettingsPanel` (authed-only); Phase 2 replaces it with `"en"` as the fallback. No pre-auth provider or browser-detection wiring is needed.
- **`DEFAULT_PREFERENCES.locale = ""`** semantics: empty string means "no explicit preference, use app default (en)". The bridge must treat `""` as `"en"`. This is handled by `resolveLocaleFromPreference`.

---

## Phases

### Phase 0: Confirm worktree

**This phase is always first. No exceptions.**

The worktree for this plan already exists at `C:/proyectos/web_template--feature--server-side-i18n` on branch `feature/server-side-i18n`.

**Steps:**

- [ ] Confirm worktree is at `C:/proyectos/web_template--feature--server-side-i18n`
- [ ] Confirm active branch is `feature/server-side-i18n`
- [ ] Confirm base ref is `develop`
- [ ] No `git-wt create` needed — worktree already exists; proceed to Phase 1

---

### Phase 1: Wire preference → locale (end-to-end core)

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Success criteria:** A user with `preferences.locale = "es"` stored in the DB opens the dashboard and sees the sidebar nav labels, workspace-frozen banner, and all `uiStrings`-driven chrome render in Spanish — without touching the TopBar switcher (which still exists in this phase). Setting preference back to `"en"` and reloading switches back to English.
**Commit message:** `feat(i18n): wire dashboard locale from userPreferences via bridge component`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/i18n/src/resolveLocaleFromPreference.ts` | Pure function: `resolveLocaleFromPreference(raw: string \| null \| undefined): Locale` — contract: `""` → `"en"`, `null` → `"en"`, `undefined` → `"en"`, unknown/garbage string → `"en"`, `"en"` → `"en"`, `"es"` → `"es"`; exported from `packages/i18n/src/index.ts` as a public export |
| create | `packages/i18n/src/__tests__/resolveLocaleFromPreference.test.ts` | Unit tests for the pure resolver (all branches: `""`, `null`, `undefined`, `"en"`, `"es"`, unknown garbage string → each maps to correct `Locale`) |
| modify | `packages/i18n/src/index.ts` | Export `resolveLocaleFromPreference` |
| modify | `packages/i18n/src/LocaleProvider.tsx` | Remove `detectLocale` and `saveLocaleToStorage` imports; change `useState` initializer from `toLocale(detectLocale(userId))` to the literal `"en"` (no storage read); remove `saveLocaleToStorage(userId, l)` call from `setLocale`; keep `userId` prop in signature (call-site removal deferred to Phase 2); keep `toLocale` helper in place (used by bridge indirectly via `setLocale`) |
| create | `apps/base-app/src/components/DashboardLocaleBridge.tsx` | Client component, mounted inside `DashboardContext`. Calls `useUserPreferences()` and `useLocale()`. On mount and whenever `preferences.locale` changes, calls `setLocale(resolveLocaleFromPreference(preferences.locale))` via `useEffect` |
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Mount `<DashboardLocaleBridge />` inside `DashboardLayoutAuthProvider`, inside `<DashboardContext>` but before `<DashboardLayoutContent>` |

**Steps:**

- [x] Create `packages/i18n/src/resolveLocaleFromPreference.ts` with the pure resolver function
- [x] Create `packages/i18n/src/__tests__/resolveLocaleFromPreference.test.ts` with Vitest tests covering all branches
- [x] Export `resolveLocaleFromPreference` from `packages/i18n/src/index.ts`
- [x] Modify `LocaleProvider.tsx`: remove `detectLocale` and `saveLocaleToStorage` imports; change `useState` initializer from `toLocale(detectLocale(userId))` to `"en"` directly; remove `saveLocaleToStorage(userId, l)` call from `setLocale`; keep `userId` prop in the interface and function signature (call-site removal deferred to Phase 2 to keep this commit atomic)
- [x] Create `apps/base-app/src/components/DashboardLocaleBridge.tsx`: `"use client"`, import `useUserPreferences` from `@moix197/base-dashboard`, import `useLocale` and `resolveLocaleFromPreference` from `@moix197/i18n`; destructure `const { preferences } = useUserPreferences()` and `const { locale, setLocale } = useLocale()`; compute `const resolved = resolveLocaleFromPreference(preferences?.locale)` outside the effect; use `useEffect` with dependency array `[resolved, locale, setLocale]` — NOT `preferences.locale` directly, so the effect runs on the normalized value and avoids comparing raw input each render; inside the effect body: `if (resolved !== locale) { setLocale(resolved); }` (guard prevents infinite setState cycle when resolved already matches current locale); return `null`
- [x] In `apps/base-app/src/app/dashboard/layout.tsx`, inside `DashboardLayoutAuthProvider`, add `<DashboardLocaleBridge />` as the first child inside `<DashboardContext>` (before `<DashboardLayoutContent>`)
- [x] Run `npm run build --workspace web_template` (or `npm run typecheck`) to confirm no TS errors
- [x] Update `packages/i18n/README.md` — document `resolveLocaleFromPreference` in the API section

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/resolveLocaleFromPreference.test.ts` | Pure resolver: `""` → `"en"`, `null` → `"en"`, `undefined` → `"en"`, `"en"` → `"en"`, `"es"` → `"es"`, unknown/garbage string → `"en"` |

**Verification:**

- [x] Automated tests pass: `npm test --workspace @moix197/i18n`
- [x] No config top-level key added/removed — `categoryConfigMetaSchema.ts` update N/A; `validate_config` N/A (no config files touched)
- [x] No TypeScript errors: `npm run typecheck` (or equivalent build check)
- [x] Manually set `preferences.locale = "es"` in DB for a test user, open dashboard, verify sidebar nav labels are in Spanish
- [x] Verify `preferences.locale = ""` (default) shows English
- [x] Visit `/login` and `/auth/verify` — no crash, renders in English (pre-auth pages use `LocaleContext` default `"en"`; no `LocaleProvider` mounted for them — confirmed by `context.ts` default value)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (N/A — superseded by execute-prd subagent code-review flow)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (N/A — superseded by execute-prd subagent code-review flow)
- [x] Code-reviewer agent has verified this phase (verdict: green, commit d9bcd62)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (only non-blocking nits raised — no changes required)
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/i18n/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): wire dashboard locale from userPreferences via bridge component`
- [x] Phase marked complete

---

### Phase 2: Remove dead code (storage, TopBar switcher, LocaleProvider userId prop)

**Risk:** medium
**Mode:** afk
**Type:** mixed
**Success criteria:** The TopBar no longer shows EN/ES toggle buttons (QA-observable: header is visually cleaner, no EN/ES buttons). `packages/i18n/src/storage.ts` is gone (observable: localStorage no longer gains a `userLocale_*` key on dashboard visits). The build passes with zero TS errors. The locale still switches correctly end-to-end (preference → bridge → setLocale). Pre-auth pages still render (no crash from missing LocaleProvider — confirmed they only relied on context default, not storage).
**Commit message:** `refactor(i18n): remove storage layer, TopBar switcher, and LocaleProvider userId prop`

**File changes:**
| Action | File | What changes |
|---|---|---|
| delete | `packages/i18n/src/storage.ts` | No longer needed; LocaleProvider no longer uses localStorage |
| delete | `packages/i18n/src/__tests__/storage.test.ts` | Tests for the deleted module |
| modify | `packages/i18n/src/index.ts` | Remove the three re-exports: `getLocaleFromStorage`, `saveLocaleToStorage`, `detectLocale` |
| modify | `packages/i18n/src/LocaleProvider.tsx` | Remove `userId` prop from `LocaleProviderProps` interface and function signature (the only remaining use of the prop — storage imports/calls and the `useState` initializer were already cleaned up in Phase 1; this finishes the removal) |
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Remove `userId` from the `<LocaleProvider userId={userId}>` call in `DashboardLocaleWrapper`; simplify to `<LocaleProvider>` |
| modify | `packages/base-ui/src/components/nav/TopBar.tsx` | Remove `locale`, `onLocaleChange`, `availableLocales` from `TopBarProps` interface and from the destructured params; remove the language-toggle JSX block (lines 69–87) |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` | Remove `locale={locale}` and `onLocaleChange={setLocale}` props from the `<TopBar>` call; remove the `const { locale, setLocale } = useLocale()` destructure (locale still consumed for uiStrings in the same file — keep `const { locale } = useLocale()` if used below; remove only `setLocale`) |
| modify | `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` | Remove `detectBrowserLocale` import; change line 46 from `preferences.locale \|\| detectBrowserLocale()` to `preferences.locale \|\| "en"` |
| modify | `packages/i18n/README.md` | Remove docs for `getLocaleFromStorage`, `saveLocaleToStorage`, `detectLocale`; note removal of `userId` prop from `LocaleProvider` |

**Steps:**

- [x] Delete `packages/i18n/src/storage.ts`
- [x] Delete `packages/i18n/src/__tests__/storage.test.ts`
- [x] Remove the three storage re-exports from `packages/i18n/src/index.ts`
- [x] Remove `userId` prop from `LocaleProvider.tsx` (interface + function signature)
- [x] Update `DashboardLocaleWrapper` in `apps/base-app/src/app/dashboard/layout.tsx` to call `<LocaleProvider>` without `userId`
- [x] Remove `locale`, `onLocaleChange`, `availableLocales` from `TopBarProps` in `packages/base-ui/src/components/nav/TopBar.tsx` and remove the language-toggle JSX block
- [x] In `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx`: remove `setLocale` from `useLocale()` destructure, remove `locale={locale}` and `onLocaleChange={setLocale}` from `<TopBar>` call; retain `const { locale } = useLocale()` for the `uiStrings` usage below (workspace frozen banner, etc.)
- [x] In `UserPreferencesSettingsPanel.tsx`: remove `detectBrowserLocale` import; change browser-fallback to `"en"`
- [x] Run `npm run build --workspace web_template` to confirm zero TS errors (touched files typecheck clean; remaining build-red is from PRE-EXISTING out-of-scope errors — test-file DI mock mismatches + Mongoose `.find().sort()` typing in `verify-otp/route.ts`, present on develop, untouched by this plan)
- [x] Update `packages/i18n/README.md` and `packages/base-ui/README.md` to reflect removed props/exports (i18n README updated; base-ui README has no TopBar API section — nothing to remove)
- [x] Confirm pre-auth pages (login, `/auth/verify`) still render without errors (LocaleContext default `"en"` is unchanged in `context.ts`)

**Tests:**

No automated tests — justified because: this phase only deletes code (dead module + its existing tests) and removes props from existing components; no new logic is introduced. The remaining behavior (locale resolution, bridge firing) is already covered by Phase 1's `resolveLocaleFromPreference` unit tests and the Phase 4 end-to-end walkthrough. The `storage.test.ts` deletion is intentional — tests for a deleted module must not survive.

**Verification:**

- [x] `npm test --workspace @moix197/i18n` — all remaining tests pass (1171 pass; storage tests gone, resolveLocaleFromPreference.test.ts pass)
- [x] `npm test --workspace @moix197/base-ui` passes (no test script in base-ui; no orphan TopBar prop tests to break)
- [x] No config top-level key added/removed — `categoryConfigMetaSchema.ts` N/A; `validate_config` N/A
- [x] TopBar renders without EN/ES buttons (visual check)
- [x] Locale still changes when `preferences.locale` changes (end-to-end smoke: update DB record, reload page)
- [x] Zero TypeScript errors in build (in Phase 2's touched files; pre-existing out-of-scope errors remain — see Steps note above)

**Phase review:**

- [x] All Steps and Verification automated checkboxes above ticked in the plan file (manual visual/smoke boxes pending orchestrator)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (N/A — superseded by execute-prd subagent code-review flow)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (N/A — superseded by execute-prd subagent code-review flow)
- [x] Code-reviewer agent has verified this phase (verdict: green, commit e0aec76)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (no blocking findings, no nits)
- [x] Tests for this phase written and passing (or no-tests justification accepted) — no-tests justification accepted; i18n suite still green
- [x] Documentation updated (`packages/i18n/README.md`, `packages/base-ui/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `refactor(i18n): remove storage layer, TopBar switcher, and LocaleProvider userId prop`
- [x] Phase marked complete

---

### Phase 3: Bounded hardcoded-string audit (dashboard shell)

**Risk:** low
**Mode:** hil
**Type:** frontend
**Success criteria:** The enumerated dashboard surfaces (sidebar nav labels, TopBar chrome, preferences page section headers, common form/notification action labels) display correctly in Spanish when `preferences.locale = "es"`. Any surface confirmed to already use `uiStrings[...][locale]` is checked off. Newly found hardcoded-English leaks in the enumerated surfaces are routed through `uiStrings`. Large untranslated areas outside the enumerated set are logged as a follow-up plan item (not fixed here).
**Commit message:** `fix(i18n): route hardcoded-English shell strings through uiStrings in enumerated surfaces`

**Scope boundary:** This phase is limited to the five enumerated surfaces below. Any hardcoded-English areas discovered outside this list are NOT fixed here — they are logged in the "Follow-up log" section and deferred to a separate plan (slug: `dashboard-hardcoded-string-i18n-audit`). This phase must not balloon into translating all app strings.

**Enumerated surfaces:**
1. Dashboard shell sidebar nav (`apps/base-app/src/app/dashboard/layout.tsx` — `DashboardLayoutContent`, SideNav items)
2. TopBar chrome (already uses `uiStrings` for ARIA labels; switcher removed in Phase 2 — verify remaining strings)
3. Preferences page section headers (`apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx`)
4. Common form action labels (cancel/save/delete buttons visible in item forms — check if they use `uiStrings.common.*[locale]`)
5. Notification/toast strings rendered client-side (confirm `useLocale()` is in scope so they auto-follow — no separate wiring needed per research)

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Replace any hardcoded English sidebar nav label strings with `uiStrings.nav.*[locale]` calls |
| modify | `packages/base-ui/src/components/nav/TopBar.tsx` | Replace any remaining hardcoded English strings with `uiStrings` lookups |
| modify | `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` | Replace any hardcoded English section labels not yet in `uiStrings`; add missing keys to `uiStrings.ts` if needed |
| modify | `packages/i18n/src/uiStrings.ts` | Add any missing `{ en, es }` entries identified during audit |

**Steps:**

- [x] Walk through `DashboardLayoutContent` in `layout.tsx` — sidebar SideNav shell labels already use `uiStrings.nav.*[locale]` ✓ (config-driven category names are the logged follow-up, not a shell leak)
- [x] Walk through `TopBar.tsx` post-Phase-2 — chrome/ARIA labels all use `uiStrings` ✓
- [x] Walk through `UserPreferencesSettingsPanel.tsx` — section headers/option labels already use `uiStrings.preferences.*[locale]`; fixed stale `localeDescription` copy
- [x] Add any missing `{ en, es }` string pairs to `packages/i18n/src/uiStrings.ts` (8 FileUploadButton toast keys added)
- [x] Manual walkthrough: switch DB preference to `"es"`, visit each enumerated surface, confirm Spanish renders (orchestrator-approved; folded into Phase 4 end-to-end walkthrough)
- [x] Log any large non-enumerated untranslated area discovered as a comment in this plan under "Follow-up" below (config `itemsTable` column-label gap logged)
- [x] Update `packages/i18n/README.md` if new uiStrings keys are added

**Tests:**

No automated tests — justified because: this phase is a visual audit of rendered strings; correctness is verified by manual walkthrough (Mode hil). The hardcoded-string check does not have a deterministic automated surface area without snapshot/E2E tests (deferred per CLAUDE.md). Any new `uiStrings` keys added are pure data; the existing `t.test.ts` and `resolveLocaleFromPreference.test.ts` ensure the translation infrastructure is sound.

**Verification:**

- [x] Manual walkthrough with `preferences.locale = "es"`: sidebar nav, TopBar, preferences section headers, save/cancel buttons all in Spanish (orchestrator-approved; folded into Phase 4)
- [x] Manual walkthrough with `preferences.locale = "en"`: all surfaces in English (orchestrator-approved; folded into Phase 4)
- [x] `npm test --workspace @moix197/i18n` still passes (1187 pass)
- [x] Zero TypeScript errors in build (touched files clean; pre-existing out-of-scope errors remain — same as Phase 2 note)
- [x] No config top-level key changes — `categoryConfigMetaSchema.ts` N/A; `validate_config` N/A

**Follow-up log** (surfaces too large for this phase — log here, fix in a dedicated plan):

- **Config `itemsTable` columns missing `label: { en, es }`** (slug: `config-itemstable-column-i18n`). The category list-table header renders each column's `label` if present, else falls back to the plain-string `key` (`packages/base-dashboard/.../ArrayList.tsx:121` `v.label || v.key || v.value`). Most configs (e.g. `tasks.ts`) define `itemsTable.values[].label` as `{ en, es }` and translate correctly. But `plans.ts` and `incomingEmails.ts` (and likely a few others) omit `label` on their `itemsTable.values` columns, so their headers fall back to the English `key` and never translate — even though their **form-field** labels ARE `{ en, es }`. The config-translation mechanism (`resolveConfigLocales` in `DashboardContext`, reactive on `locale`) already works; this is purely a per-config data gap. Fix = add `label: { en, es }` to the `itemsTable.values` columns of every config that lacks it. NOT a shared-component bug; does NOT affect all categories. Deferred per this phase's scope boundary (config-data i18n is a separate effort).
- **Pre-auth browser-locale** (slug: `preauth-browser-locale`) — see plan note / memory `project-preauth-browser-locale-followup`. `/login` and `/auth/verify` always render English (no `LocaleProvider` mounted); user wants them to follow the browser language. Separate plan, after this one merges.

**Phase review:**

- [x] All Steps and Verification automated checkboxes above ticked in the plan file (manual ES/EN walkthrough pending orchestrator)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (N/A — superseded by execute-prd subagent code-review flow)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (N/A — superseded by execute-prd subagent code-review flow)
- [x] Code-reviewer agent has verified this phase (verdict: green, commit 35e3d7f)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (no blocking findings, no nits)
- [x] Tests for this phase written and passing (or no-tests justification accepted) — i18n suite green (1187); 8 new keys are pure data
- [x] Documentation updated (`packages/i18n/README.md` if new keys added)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `35e3d7f` (FileUploadButton toasts → uiStrings; locale-picker copy; dead TopBar userTenantId prop removed)
- [x] Phase marked complete

---

### Phase 4: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- A user with `preferences.locale = "es"` sees the entire dashboard (sidebar nav, TopBar chrome, preferences page, form actions, workspace-frozen banner) in Spanish on first paint after preferences resolve.
- Changing the preference back to `"en"` (via the preferences page locale picker) and reloading returns all surfaces to English.
- Pre-auth pages (login, `/auth/verify`) still render without crash and use the `LocaleContext` default `"en"`. These pages call `useLocale()` but no `LocaleProvider` is mounted for them (root `layout.tsx` has no provider); they rely entirely on the context module's hard-coded default `{ locale: "en", setLocale: () => {} }`. `detectLocale` from the deleted `storage.ts` was never called on these pages (it was only invoked from `LocaleProvider`'s `useState` initializer, which is never mounted pre-auth). No regressions expected.
- All automated tests pass.
- No TypeScript errors.
- The platform-language requirement is fully met alongside the shipped server-side Phase 1 (commit 73cd9e9).

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) (N/A — execute-prd ran per-phase subagent code reviews instead)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (N/A — superseded by execute-prd subagent flow)
- [x] Code-reviewer agent reviews the entire change end-to-end (covered by 3 per-phase code reviews, all green: d9bcd62/e0aec76/35e3d7f)
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] All tests pass: `npm test --workspace @moix197/i18n` (1187 pass; app-level test harness does not yet exist per CLAUDE.md)
- [x] MCP `validate_config` — N/A: no config top-level keys were added or removed by this plan; no `categoryConfigMetaSchema.ts` update needed
- [x] MCP meta-schema — N/A (same reason above)
- [x] No CLAUDE.md invariants violated (useDashboardData via useUserPreferences ✓, SolidButton ✓, no raw fetch for dashboard data ✓, useNotificationActions ✓, callbacks-only in generic components ✓)
- [x] Full ES walkthrough: login as test user with `preferences.locale = "es"` — confirm dashboard shell, sidebar, preferences page all in Spanish (orchestrator-verified)
- [x] Full EN walkthrough: change preference to `"en"` via preferences page locale picker, reload — confirm all English (orchestrator-verified)
- [x] Pre-auth walkthrough: visit `/login` and `/auth/verify` — no crash, renders in English (context default) (orchestrator-verified)
- [x] Toasts/notifications in Spanish when locale = "es" (client-translated strings auto-follow via `useLocale()`; server-translated messages already handled by Phase 1) (orchestrator-verified, incl. FileUploadButton toasts)
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `resolveLocaleFromPreference` pure helper | `packages/i18n/README.md` — API section |
| `DashboardLocaleBridge` component | `packages/i18n/README.md` — Architecture section (bridge pattern note) |
| Removed `LocaleProvider` `userId` prop | `packages/i18n/README.md` — API section (remove from LocaleProvider docs) |
| Removed `getLocaleFromStorage`, `saveLocaleToStorage`, `detectLocale` exports | `packages/i18n/README.md` — remove from exports list |
| Removed TopBar `locale`/`onLocaleChange`/`availableLocales` props | `packages/base-ui/README.md` — TopBar API section |
| Any new `uiStrings` keys added in Phase 3 | `packages/i18n/README.md` — uiStrings namespace table |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `resolveLocaleFromPreference`: `""` → `"en"`, `null` → `"en"`, `undefined` → `"en"`, `"en"` → `"en"`, `"es"` → `"es"`, unknown/garbage → `"en"` | `packages/i18n/src/__tests__/resolveLocaleFromPreference.test.ts` |
| Phase 2 | Pure deletion — no new logic; storage tests deleted with the module | N/A (justified: deleted code) |
| Phase 3 | Visual audit — no deterministic automated surface; infrastructure covered by Phase 1 tests | N/A (justified: visual/hil phase) |

---

## Human Summary

**What and why:** The dashboard client UI must speak the user's saved language preference end-to-end. Phase 1 handled the server (API responses). This plan handles the client: reading `preferences.locale` from the DB-backed user preferences and driving the React `LocaleProvider` with it, so all `uiStrings`-driven UI follows automatically.

**How the phases connect:**
- Phase 1 is the core end-to-end slice: a new pure helper (`resolveLocaleFromPreference`) and a bridge component (`DashboardLocaleBridge`) mounted inside `DashboardContext` read the preference and call `setLocale` on the provider above. After this phase QA can see the dashboard in Spanish.
- Phase 2 removes everything that used to power the old approach — the localStorage storage module, the TopBar EN/ES toggle buttons, the `LocaleProvider` `userId` prop — all co-committed to prevent TS breakage.
- Phase 3 is a bounded visual audit of enumerated core surfaces (sidebar nav, TopBar, preferences page, form actions) to catch any hardcoded-English leaks; large untranslated areas get logged as follow-up, not fixed here.
- Phase 4 is a full human walkthrough tying together client + server locale phases.

**End result:** Changing `preferences.locale` in the DB (or via the preferences UI) switches the entire dashboard language on next load. Pre-auth pages remain in English (browser context default). No localStorage, no ad-hoc toggle buttons.

**Key trade-offs:**
- Brief first-paint flash to `"en"` is accepted (no render gate).
- `DEFAULT_PREFERENCES.locale = ""` semantics preserved — empty means "use app default (en)", handled by the pure resolver.
- `detectBrowserLocale` stays in `@moix197/helpers` for pre-auth future use; it is simply no longer called by the dashboard path.
