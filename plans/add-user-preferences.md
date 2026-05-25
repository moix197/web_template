# Plan: Add User Preferences Config Category

**Created:** 2026-05-25
**Branch:** feature/add-user-preferences
**Status:** not started

## Context

Several user-scoped settings (theme, locale, layout box open/closed states, active filter preset per category) currently live in `localStorage` with no user identity guarantee — they vanish on new devices and cannot be shared across sessions. Introducing a `userPreferences` config category gives each user a single persistent document per tenant, stored in MongoDB, that survives device changes and enables future personalization features. The category follows the `filterPresets` pattern: user-scoped, `Mixed` type, lazy creation on first write, hidden from nav.

## Risk: medium

Config registration touches 4 shared files; a mis-registration silently breaks dashboards. Lazy-creation write path needs idempotency guard. Theme and locale fallback chain must degrade gracefully when no doc exists.

## Dependencies & Risks

- `filterPresets.ts` and `FilterPreset.model.ts` are the reference templates — must be read before writing any new file
- 4 registration touchpoints must be edited atomically (configs.ts, models.ts, DashboardContext.tsx, registry.ts); partial registration causes dashboard load failure
- `new-config-category` skill must be invoked for the config scaffold — do not hand-write registration
- `get_config_api` must be called before writing the config shape
- `validate_config` must be called after every registration touchpoint edit
- **Circular dependency constraint:** `@moix197/dashboard` depends on `@moix197/base-ui`. Therefore `base-ui` components (`ThemeProvider`, `SectionBorder`) CANNOT import from `base-dashboard` (where `useUserPreferences` lives). The fix: make these components accept optional props/callbacks, and bridge them in the app layer which can import from both packages
- Locale integration: Phase 4 stores and surfaces the locale value only; wiring it to `LocaleProvider` is deferred to the `add-i18n-support` plan — the i18n plan will read from the DB preferences document instead of localStorage
- Security: `beforeNew` hook must inject `userTenantId` from session, not from the request body; built-in CRUD already scopes queries by `userTenantId` via `buildDataScopeFilter` — confirm this is configured correctly in the config
- Unique index `(userTenantId, tenantId)` must be set before any data is written; index migration on existing collection is safe (collection is new)
- PWA dismissal and `useUrlState` intentionally remain in `localStorage` — out of scope, do not migrate

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name `feature/add-user-preferences` and base ref `develop` with the user
- [ ] Run `git-wt create feature/add-user-preferences --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Config category registration

**Risk:** medium
**Mode:** afk
**Type:** config
**Success criteria:** The `userPreferences` category is fully registered. The built-in CRUD endpoints work: a signed-in user can create and read their preferences document through the platform's standard data fetching. The compound unique index on `(userTenantId, tenantId)` prevents duplicate documents. `validate_config` passes with zero errors.
**Commit message:** `feat(user-preferences): register config category and model`

**File changes:**
| Action | File | What changes |
|---|---|---|
| invoke skill | `new-config-category` | scaffold config, model, registration across all 4 touchpoints |
| create | `apps/base-app/src/data/config/userPreferences.ts` | config definition — `preferences: Mixed` field, `hideFromNav: true`, `beforeNew` hook injecting `userTenantId`+`tenantId` from session, user-scoped via `buildDataScopeFilter` |
| create | `apps/base-app/src/data/models/UserPreferences.model.ts` | Mongoose model with `tenantId`+`userTenantId` compound unique index, `preferences: Mixed` field |
| modify | `apps/base-app/src/data/config/configs.ts` | import + `basicConfigs` entry + `dashboardConfig.<all industries>` entries |
| modify | `apps/base-app/src/data/models/models.ts` | import + `basicModels` entry |
| modify | `apps/base-app/src/DashboardContext.tsx` | import + `_allImportedConfigs` array + `configMetadata` entry |
| modify | `apps/base-app/src/data/roles/registry.ts` | add `userPreferences` read+update+create permissions for all roles, all industries; self-only scope |
| create | `packages/helpers/src/userPreferencesDefaults.ts` | `DEFAULT_PREFERENCES` constant (theme: `"system"`, locale: `""`, boxes: `{}`, activeFilterPresets: `{}`) |

**Steps:**

- [ ] Call `get_config_api` to confirm authoritative config shape before writing `userPreferences.ts`
- [ ] Call `explain_category` on `filterPresets` to confirm the hook + scope pattern to replicate
- [ ] Invoke the `new-config-category` skill to scaffold the config and all registration touchpoints
- [ ] Verify `beforeNew` hook injects `userTenantId` and `tenantId` from session (mirror `filterPresets` pattern)
- [ ] Add compound unique index `{ userTenantId: 1, tenantId: 1 }` and compound query index `{ tenantId: 1, userTenantId: 1 }` to model
- [ ] Define `DEFAULT_PREFERENCES` constant in `packages/helpers/src/userPreferencesDefaults.ts`
- [ ] Call `validate_config` after all registration edits and resolve any errors

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/userPreferencesDefaults.test.ts` | `DEFAULT_PREFERENCES` shape — all required keys present, correct types |

No automated tests for the config registration itself — covered by `validate_config`. The built-in CRUD is already tested by the platform; we don't re-test it per category.

**Verification:**

- [ ] `pnpm test --filter @moix197/helpers` passes
- [ ] `validate_config` returns zero errors for `userPreferences`
- [ ] Manual verification: `useDashboardData("userPreferences", ...)` fetches data through the built-in CRUD (confirmed in Phase 2)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(user-preferences): register config category and model`
- [ ] Phase marked complete

---

### Phase 2: `useUserPreferences` hook + settings page scaffold

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** Navigating to `/settings/preferences` (or the equivalent app route) renders a settings page. The page loads the current preferences via `useDashboardData("userPreferences", ...)`. The existing "account settings" button in the top-bar dropdown links to this page. No visual styling required — functional skeleton is sufficient.
**Commit message:** `feat(user-preferences): add useUserPreferences hook and settings page scaffold`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/hooks/useUserPreferences.ts` | wraps `useDashboardData("userPreferences", ...)`, unwraps `data[0]` (array → single doc), falls back to `DEFAULT_PREFERENCES` when empty; exposes `preferences` object, `updatePreference(path, value)` (calls `/api/create` if no doc exists, `/api/update` if it does), `isLoading` |
| create | `apps/base-app/src/app/(dashboard)/settings/preferences/page.tsx` | thin route page, imports `UserPreferencesSettingsPanel` |
| create | `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` | presentational panel component; accepts `preferences`, `onUpdate` callback; no business logic inside component |
| modify | app-layer component that renders `TopBar` | wire `onUserSettingsClick` callback to navigate to `/settings/preferences` (the button already exists in `packages/base-ui/src/components/nav/UserMenu.tsx` as a callback prop — only the app-layer wiring needs to change) |

**Steps:**

- [ ] Locate the app-layer component that renders `TopBar` and passes `onUserSettingsClick` — wire it to navigate to `/settings/preferences`
- [ ] Create `useUserPreferences` hook in `packages/base-dashboard`:
  - Wraps `useDashboardData("userPreferences", setData)` — always returns an array
  - Unwraps `data[0]?.preferences` to expose a single `preferences` object; defaults to `DEFAULT_PREFERENCES` when array is empty
  - Tracks whether a doc exists (`data.length > 0`) to decide create vs update
  - `updatePreference(path, value)`: calls built-in `/api/create` (with full defaults + override) if no doc, or `/api/update` (with `$set` on nested path) if doc exists; invalidates `useDashboardData` cache after success
- [ ] Create the settings page route at the correct path within the app's `(dashboard)` layout
- [ ] Create `UserPreferencesSettingsPanel` as a generic presentational component (callback-only, no redirects, no DOM manipulation)
- [ ] Confirm `useDashboardData` fetches `"userPreferences"` (tenant-scoped, not `system.userPreferences`)

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` | unwraps `data[0]` correctly; returns `DEFAULT_PREFERENCES` when array is empty; `updatePreference` calls `/api/create` when no doc exists; `updatePreference` calls `/api/update` when doc exists; sends correct `$set` path for nested updates |

**Verification:**

- [ ] `pnpm test --filter @moix197/base-dashboard` passes
- [ ] Manually navigate to `/settings/preferences` — page renders without crash
- [ ] Top-bar "account settings" button routes to preferences page
- [ ] Browser network tab shows the built-in getData fetch for `userPreferences` category on page load

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(user-preferences): add useUserPreferences hook and settings page scaffold`
- [ ] Phase marked complete

---

### Phase 3: Theme persistence

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A user selects "dark" mode on the settings page, reloads the app (or opens a new tab/device), and their theme is restored from the database. The `ThemeProvider` falls back to `"system"` when no preference doc exists. `localStorage` theme key is no longer written or read by `ThemeProvider`.
**Commit message:** `feat(user-preferences): persist theme preference to database via useUserPreferences`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/src/providers/ThemeProvider.tsx` | add optional `theme` and `onThemeChange` props; when `theme` prop is provided, use it as the source of truth instead of localStorage; when absent, fall back to existing localStorage behavior (backwards compatible) |
| modify | app-layer provider wrapper (e.g. `apps/base-app/src/providers/` or equivalent) | wrap `ThemeProvider` with `useUserPreferences` — passes `preferences.theme` as the `theme` prop and `updatePreference("theme", value)` as `onThemeChange`; this avoids circular dep since the app layer can import from both `base-ui` and `base-dashboard` |
| modify | `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` | add theme selector UI (light / dark / system) using `SolidButton` or `shadcn` select; calls `onUpdate("theme", value)` callback |

**Steps:**

- [ ] Read current `ThemeProvider.tsx` implementation to understand existing localStorage usage
- [ ] Add optional `theme?: string` and `onThemeChange?: (theme: string) => void` props to `ThemeProvider`; when `theme` prop is provided, use it as controlled source of truth; when absent, fall back to existing localStorage behavior (no breaking change)
- [ ] In the app layer, create a wrapper that bridges `useUserPreferences` → `ThemeProvider`: reads `preferences.theme ?? "system"`, passes it as `theme` prop, and passes `updatePreference("theme", value)` as `onThemeChange`
- [ ] Add theme selector to `UserPreferencesSettingsPanel` — three options: `"light"`, `"dark"`, `"system"`
- [ ] Confirm the app handles the async load gracefully (show system default while `useUserPreferences` is loading, apply stored theme once resolved — no flash)
- [ ] Remove direct `localStorage.setItem("theme")` / `localStorage.getItem("theme")` usage from the app layer (ThemeProvider's internal localStorage fallback remains for backwards compat when no `theme` prop is passed)

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/base-ui/src/__tests__/ThemeProvider.test.tsx` | uses `theme` prop when provided (controlled mode); falls back to localStorage when no `theme` prop (uncontrolled mode); calls `onThemeChange` callback on toggle; falls back to `"system"` when `theme` prop is undefined/null |

**Verification:**

- [ ] `pnpm test --filter @moix197/base-ui` passes
- [ ] Select "dark" on settings page → reload → dark mode active
- [ ] Open incognito (no localStorage) → theme from DB still applied after sign-in
- [ ] No circular dependency: `packages/base-ui` does NOT import from `packages/base-dashboard` (grep to confirm)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(user-preferences): persist theme preference to database via useUserPreferences`
- [ ] Phase marked complete

---

### Phase 4: Locale field — store and surface preference

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** The settings page renders a locale selector dropdown. Selecting a locale calls `updatePreference("locale", value)` and the value is persisted to the DB. The `detectBrowserLocale()` helper exists and is tested. `LocaleProvider` is NOT created or modified in this phase — that integration is deferred to the `add-i18n-support` plan, which will read the locale from the DB preferences document instead of localStorage.
**Commit message:** `feat(user-preferences): add locale field selector to settings page`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/helpers/src/detectBrowserLocale.ts` | pure helper: returns `navigator.language` trimmed to language tag; falls back to `"en"` when undefined — no React dependency |
| modify | `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` | add locale selector UI (list of supported locales, e.g. `"en"`, `"es"`); calls `onUpdate("locale", value)` callback; displays current stored value or `detectBrowserLocale()` as placeholder |

**Steps:**

- [ ] Create `detectBrowserLocale` helper in `packages/helpers` (pure function, no React — safe for universal use)
- [ ] Add locale selector to `UserPreferencesSettingsPanel`; read current value from `preferences.locale || detectBrowserLocale()`
- [ ] On selection call `onUpdate("locale", value)` — the parent page wires this to `updatePreference`
- [ ] Do NOT touch any `LocaleProvider` or i18n wiring — that belongs to the `add-i18n-support` plan

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/detectBrowserLocale.test.ts` | returns `navigator.language` when available; falls back to `"en"` when undefined |
| modify | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` | `updatePreference("locale", "es")` sends correct PATCH payload |

**Verification:**

- [ ] `pnpm test --filter @moix197/helpers` passes
- [ ] `pnpm test --filter @moix197/base-dashboard` passes
- [ ] Locale selector renders on settings page and selecting a value triggers a PATCH (visible in network tab)
- [ ] Stored locale value is shown as the selected option on page reload
- [ ] No `LocaleProvider` file created or modified

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(user-preferences): add locale field selector to settings page`
- [ ] Phase marked complete

---

### Phase 5: Layout box state persistence

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A user collapses a dashboard box (e.g., a stats panel), reloads, and the box remains collapsed. Expanding it and reloading confirms the expanded state is also persisted. Default state (all boxes open) is used when no preference doc exists.
**Commit message:** `feat(user-preferences): persist layout box open/closed states via useUserPreferences`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/src/components/borders/SectionBorder.tsx` | add optional `getPersistedState?: (sectionId: string) => boolean` and `onPersistState?: (sectionId: string, isOpen: boolean) => void` props; when provided, use these instead of localStorage for persistence; when absent, fall back to existing localStorage behavior (backwards compatible) |
| create | `packages/helpers/src/userPreferencesBoxes.ts` | pure helper `getBoxState(preferences, boxId): boolean` and `buildBoxPatch(boxId, state): Partial<Preferences>` — extracted so they can be unit-tested |
| modify | app-layer component that renders `SectionBorder` instances | pass `getPersistedState` (reads from `preferences.boxes[sectionId]`) and `onPersistState` (calls `updatePreference("boxes.${sectionId}", isOpen)`) via `useUserPreferences` from the dashboard package |

**Steps:**

- [ ] Read current `SectionBorder.tsx` to understand `persistState` / localStorage usage (lines 98, 109)
- [ ] Add optional `getPersistedState` and `onPersistState` callback props to `SectionBorder`; when provided and `persistState={true}`, use callbacks instead of localStorage; when absent, preserve existing localStorage fallback (no breaking change)
- [ ] Extract `getBoxState` and `buildBoxPatch` helpers into `packages/helpers`
- [ ] In the app layer where `SectionBorder` is rendered, bridge `useUserPreferences` → `SectionBorder` props using the extracted helpers
- [ ] Confirm `updatePreference` uses dot-notation path (`boxes.statsPanel`) so nested `$set` merges correctly without overwriting other boxes
- [ ] Verify no circular dependency: `packages/base-ui` does NOT import from `packages/base-dashboard`

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` | `getBoxState` returns `true` when key absent; returns stored value when present; `buildBoxPatch` produces correct dot-notation path |
| create | `packages/base-ui/src/__tests__/SectionBorder.test.tsx` | uses `getPersistedState` callback when provided (controlled mode); falls back to localStorage when no callback (uncontrolled mode); calls `onPersistState` on toggle |

**Verification:**

- [ ] `pnpm test --filter @moix197/helpers` passes
- [ ] `pnpm test --filter @moix197/base-ui` passes
- [ ] Collapse a box → reload → box is collapsed
- [ ] Expand box → reload → box is expanded
- [ ] New user (no doc) → all boxes open by default
- [ ] No circular dependency: `packages/base-ui` does NOT import from `packages/base-dashboard` (grep to confirm)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(user-preferences): persist layout box open/closed states via useUserPreferences`
- [ ] Phase marked complete

---

### Phase 6: Final Verification

**Mode:** hil

**Overall success criteria:**

- Config registration is clean: `validate_config` returns zero errors for `userPreferences`
- Built-in CRUD works: `useDashboardData("userPreferences", ...)` returns the user's stored preferences document
- Compound unique index prevents duplicate documents per user per tenant
- Theme and box states persist across page reloads and across devices (sign out → sign in on different browser → preferences restored)
- Locale value is stored and shown as selected in the settings page; active locale application is deferred to the `add-i18n-support` plan
- Settings page is reachable from the top-bar "account settings" dropdown
- All industries and all roles can access their own preferences; no user can read or modify another user's preferences (`buildDataScopeFilter` scopes by session `userTenantId`; `beforeNew` hook injects `userTenantId` from session — never from request body)
- No `localStorage` reads/writes remain for theme, locale, or box states
- All automated tests pass: `pnpm test`

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `pnpm test`
- [ ] MCP `validate_config` called on `userPreferences` — zero errors
- [ ] No CLAUDE.md invariants violated (auth pattern, DB helpers, notification pattern, button pattern)
- [ ] Feature tested manually: golden path (new user → set theme/locale/boxes → reload → all restored) and edge cases (no doc exists, user with no `userTenantId`)
- [ ] Cross-device test: sign out, sign into different browser, confirm preferences load from DB
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `useUserPreferences` hook API | `packages/base-dashboard/README.md` — new section "User Preferences" |
| `DEFAULT_PREFERENCES` constant | `packages/helpers/README.md` — document shape and keys |
| `getBoxState` / `buildBoxPatch` helpers | `packages/helpers/README.md` — API reference |
| `detectBrowserLocale` helper | `packages/helpers/README.md` — API reference |
| `userPreferences` config category | `apps/base-app/src/data/config/` — inline JSDoc on config file |
| Settings page route | Root `README.md` — note the `/settings/preferences` route and its access point |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `DEFAULT_PREFERENCES` shape | `packages/helpers/src/__tests__/userPreferencesDefaults.test.ts` |
| Phase 2 | array unwrap; create-vs-update routing; `$set` path; defaults fallback | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` |
| Phase 3 | `ThemeProvider` controlled mode (prop); uncontrolled fallback (localStorage); `onThemeChange` callback | `packages/base-ui/src/__tests__/ThemeProvider.test.tsx` |
| Phase 4 | `detectBrowserLocale` fallback chain | `packages/helpers/src/__tests__/detectBrowserLocale.test.ts` |
| Phase 4 | `updatePreference("locale", ...)` patch payload | `packages/base-dashboard/src/__tests__/useUserPreferences.test.ts` (extended) |
| Phase 5 | `getBoxState` default open; `buildBoxPatch` dot-notation | `packages/helpers/src/__tests__/userPreferencesBoxes.test.ts` |
| Phase 5 | `SectionBorder` controlled mode (callback); uncontrolled fallback (localStorage) | `packages/base-ui/src/__tests__/SectionBorder.test.tsx` |

---

## Human Summary

**What and why:** User preferences (theme, locale, layout box states) currently live only in `localStorage`, so they are lost when switching devices or browsers. This plan introduces a `userPreferences` MongoDB document per user-per-tenant that persists these settings server-side, following the same pattern as `filterPresets`. A dedicated settings page lets users change their preferences explicitly.

**How the phases connect:** Phase 1 is the foundation — config + model + API. Nothing else can work without it. Phase 2 adds the hook and page skeleton so subsequent phases have a UI surface to wire into. Phases 3–5 each add one persistence dimension (theme, locale, boxes) as independent vertical slices — each is independently shippable and testable. Phase 6 is the end-to-end human sign-off.

**End result:** Users set their preferences once and see them on any device. The top-bar "account settings" button leads to a preferences page. No more theme flickers on refresh. Locale is remembered. Dashboard box states survive reloads.

**Key trade-offs:**
- PWA dismissal and `useUrlState` session state remain in `localStorage` — the cost of migrating them outweighs the benefit at this stage.
- No tenant-level defaults — hardcoded app defaults only. This keeps the schema simple and avoids a second config category.
- Lazy creation (doc created on first PATCH, not on sign-in) keeps the collection sparse and avoids write overhead for users who never change a preference.
