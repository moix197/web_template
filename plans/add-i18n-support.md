# Plan: Add i18n Support

**Created:** 2026-05-25
**Branch:** feature/add-i18n-support
**Status:** not started

## Context

The platform renders all user-facing strings (field labels, placeholders, descriptions, category names, nav labels, table headers, enum option names, custom action labels, validation messages) as plain English strings. There is no mechanism for tenants or users to switch locale. This plan adds infrastructure-level i18n support and validates it end-to-end on the `videography_projects` config, with Spanish as the second locale.

The scope is deliberately bounded: one new package (`@moix197/i18n`), locale preference stored in localStorage (matching the existing `lastTenantSlug` pattern), a header toggle in TopBar, and full translation of `videography_projects` only. All other configs retain plain English strings — backward compatibility is guaranteed by the `t()` helper's fallback behavior.

## Risk: medium

String rendering is scattered across multiple packages. Touching form and table components carries regression risk. Vertical slicing limits blast radius per phase.

## Dependencies & Risks

- `LocaleProvider` is rendered in the tenant layout — any concurrent work on that layout file requires coordination.
- Config string shape is intentionally loose (`any`) — the plan avoids adding TypeScript types that would tighten the contract prematurely.
- `InputText.tsx` hardcoded validation strings are coupled to form render logic — extraction must not change validation behavior.
- Phase 3 touches 10+ rendering components across 3 packages (including `InputSelect`, `InputTextArea`, `InputDate` which also render labels/placeholders); monolith risk is mitigated by keeping each component change minimal (wrap property reads with `t()`).
- `videography_projects` config translation (Phase 4) must pass `validate_config` — the MCP tool is the gate.
- No new DB models or API routes are introduced; no auth changes.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name `feature/add-i18n-support` and base ref `develop` with the user
- [ ] Run `git-wt create feature/add-i18n-support --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Create `@moix197/i18n` package

**Risk:** low
**Mode:** afk
**Type:** typescript
**Success criteria:** `pnpm test --filter @moix197/i18n` passes. `t("Name", "en")` returns `"Name"`. `t({ en: "Name", es: "Nombre" }, "es")` returns `"Nombre"`. `t({ en: "Name", es: "Nombre" }, "fr")` falls back to `"en"` value. `getLocaleFromStorage` / `saveLocaleToStorage` round-trip correctly. The package is importable from other packages in the monorepo.
**Commit message:** `feat(i18n): scaffold @moix197/i18n package with t() helper, TranslatableString type, and locale storage utilities`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/i18n/package.json` | Package manifest: `name: "@moix197/i18n"`, `main`, `types`, peer deps (`react`) |
| create | `packages/i18n/tsconfig.json` | Extends root tsconfig, includes `src/**/*` |
| create | `packages/i18n/src/types.ts` | `TranslatableString = string \| Record<string, string>` |
| create | `packages/i18n/src/t.ts` | `t(value: TranslatableString \| null \| undefined, locale: string): string` — null/undefined/non-string-non-object → `""`; plain string → as-is; object → `value[locale] ?? value["en"] ?? ""`; no XSS risk because `t()` returns a plain string — JSX renders it as text, not HTML |
| create | `packages/i18n/src/storage.ts` | `getLocaleFromStorage(userId)`, `saveLocaleToStorage(userId, locale)`, `detectLocale(userId)` (localStorage → navigator.language → "en" fallback chain); delegates to `setLocalStorage`/`getLocalStorage` from `@moix197/helpers` — do NOT re-implement localStorage try/catch; mirrors key pattern from `packages/helpers/src/lastTenantSlug.ts` |
| create | `packages/i18n/src/validationMessages.ts` | Static dict: `Record<string, Record<string, string>>` keyed by message key, then locale; covers all hardcoded validation strings found in `InputText.tsx` lines 119-122 and 250-253 |
| create | `packages/i18n/src/index.ts` | Barrel export: `t`, `TranslatableString`, `getLocaleFromStorage`, `saveLocaleToStorage`, `detectLocale`, `validationMessages` |
| create | `packages/i18n/src/__tests__/t.test.ts` | Unit tests for `t()` helper |
| create | `packages/i18n/src/__tests__/storage.test.ts` | Unit tests for `getLocaleFromStorage` / `saveLocaleToStorage` / `detectLocale` |
| modify | `package.json` (root) | Add `packages/i18n` to workspaces (if using pnpm workspaces manifest) |
| modify | `turbo.json` | Add `@moix197/i18n` to build pipeline if needed |

**Steps:**

- [ ] Call `mcp__timioo__search_helpers` to confirm no existing locale/translation utility in `@moix197/helpers` before writing new code
- [ ] Scaffold `packages/i18n/` directory structure
- [ ] Implement `src/types.ts` — `TranslatableString` type
- [ ] Implement `src/t.ts` — resolution logic: plain string passes through; object reads `value[locale]` with `value["en"]` fallback, then `""` if neither exists
- [ ] Implement `src/storage.ts` — follow exact key pattern `userLocale_${userId}` mirroring `lastTenantSlug_${userId}`; import and delegate to `setLocalStorage` / `getLocalStorage` from `@moix197/helpers` (these already guard against SSR and private-browsing localStorage unavailability via try/catch — do not re-implement); `detectLocale` checks localStorage first, then `navigator.language` (strip region code to base language, e.g. `"en-US"` → `"en"`), then `"en"`
- [ ] Read `packages/forms/src/components/InputText.tsx` lines 110-260 to extract exact hardcoded validation message strings
- [ ] Implement `src/validationMessages.ts` with extracted strings keyed by a stable message key and translated to `en`/`es`
- [ ] Write `src/__tests__/t.test.ts`: plain string passthrough, locale match, fallback to en, fallback to empty string when neither locale nor en exists
- [ ] Write `src/__tests__/storage.test.ts`: round-trip save/get, `detectLocale` localStorage path, `detectLocale` navigator fallback (mock `navigator.language`), `detectLocale` ultimate fallback to `"en"`
- [ ] Write `src/index.ts` barrel
- [ ] Register package in monorepo workspace manifest and turbo pipeline
- [ ] Update `packages/i18n/README.md` with API section documenting `t()`, `TranslatableString`, storage utilities, and `validationMessages`

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/t.test.ts` | `t()`: plain string passthrough, locale hit, en fallback, empty fallback |
| create | `packages/i18n/src/__tests__/storage.test.ts` | localStorage round-trip; `detectLocale` all three fallback paths |

**Verification:**

- [ ] `pnpm test --filter @moix197/i18n` passes
- [ ] `pnpm build --filter @moix197/i18n` succeeds (types emitted, no TS errors)
- [ ] Package importable: add a temporary `import { t } from "@moix197/i18n"` in a consumer and confirm no resolution error (remove after check)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (`packages/i18n/README.md`)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(i18n): scaffold @moix197/i18n package with t() helper, TranslatableString type, and locale storage utilities`
- [ ] Phase marked complete

---

### Phase 2: Add LocaleProvider to `@moix197/i18n` + add TopBar language toggle

**Risk:** low
**Mode:** hil
**Type:** frontend
**Success criteria:** A user can open the dashboard, click the language toggle in the header (next to ThemeToggle), and the selected locale persists after a page refresh (localStorage round-trip). The toggle renders correctly and shows the active locale. No strings change yet — this phase only proves the context is live and preference is saved.
**Commit message:** `feat(i18n): add LocaleProvider and language toggle in TopBar`

**Separation of concerns note:** `LocaleProvider` is fully self-contained inside `@moix197/i18n` — it owns the context, state, and localStorage persistence. `DashboardContext.tsx` is NOT touched. The tenant layout renders `<LocaleProvider userId={userId}>` as a sibling wrapper alongside the existing dashboard providers. This keeps locale as an independent concern with zero coupling to dashboard data.

**TopBar generic-component note:** `TopBar.tsx` is a generic UI component in `@moix197/base-ui` — per CLAUDE.md it must accept callbacks only and contain no business logic. `LanguageToggle` must not call `setLocale` directly inside `TopBar`; instead `TopBar` accepts an `onLocaleChange` callback and a `locale` prop, and the caller (`apps/base-app`) wires those to the context.

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/i18n/src/LocaleProvider.tsx` | Self-contained provider component: accepts `userId` prop; initializes locale state via `detectLocale(userId)`; wraps setter to call `saveLocaleToStorage`; renders `<LocaleContext.Provider value={{ locale, setLocale }}>{children}</LocaleContext.Provider>` |
| create | `packages/i18n/src/context.ts` | Define `LocaleContext = React.createContext<{ locale: string; setLocale: (l: string) => void }>({ locale: "en", setLocale: () => {} })`; export `useLocale()` hook as thin wrapper over `useContext(LocaleContext)` |
| modify | `packages/i18n/src/index.ts` | Export `LocaleProvider`, `LocaleContext`, and `useLocale` |
| modify | `packages/base-ui/src/components/nav/TopBar.tsx` | Add `locale?: string` and `onLocaleChange?: (l: string) => void` props; render `LanguageToggle` (two `SolidButton` elements, EN / ES) next to `ThemeToggle` when `onLocaleChange` is provided; no context import — purely prop-driven |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` | Import `LocaleProvider` from `@moix197/i18n`; wrap children with `<LocaleProvider userId={userId}>` (userId from session, already available in layout); wire `locale` and `onLocaleChange` props from `useLocale()` down to `TopBar` |

**Steps:**

- [ ] Read `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` to understand the existing provider tree and where `TopBar` is rendered
- [ ] Read `packages/base-ui/src/components/nav/TopBar.tsx` to confirm ThemeToggle location and import patterns
- [ ] Create `packages/i18n/src/context.ts` — define `LocaleContext` with default `{ locale: "en", setLocale: () => {} }`; export `useLocale()` hook
- [ ] Create `packages/i18n/src/LocaleProvider.tsx` — self-contained component: accepts `userId` and `children` props; `const [locale, setLocaleState] = useState(() => detectLocale(userId))`; `setLocale = (l: string) => { saveLocaleToStorage(userId, l); setLocaleState(l); }`; renders `<LocaleContext.Provider>`
- [ ] Export `LocaleProvider`, `LocaleContext`, and `useLocale` from `packages/i18n/src/index.ts`
- [ ] In tenant layout: import `LocaleProvider` from `@moix197/i18n`; wrap children with `<LocaleProvider userId={userId}>` alongside (not inside) existing dashboard providers
- [ ] In the layout component that renders `TopBar`: use `useLocale()` to get `locale` and `setLocale`; pass as `locale` and `onLocaleChange` props to `TopBar`
- [ ] In `TopBar.tsx`: add `locale` and `onLocaleChange` props; render two `SolidButton` elements (EN / ES) with active state highlighted; pass through `onLocaleChange` on click — no context import
- [ ] Manual test: toggle EN→ES, refresh, confirm toggle initializes to ES

**Tests:**

No automated tests — justified because: `TopBar.tsx` is an app/UI file with no package-level test harness. The locale persistence logic (`detectLocale`, `saveLocaleToStorage`) is already covered in Phase 1 tests in `@moix197/i18n`. The provider and toggle are UI interactions verified manually per the success criteria.

**Verification:**

- [ ] `pnpm build --filter base-app` succeeds with no TS errors
- [ ] Manual: toggle renders next to ThemeToggle; clicking EN/ES updates displayed locale state; preference survives page refresh

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing (manual-only, justified above)
- [ ] Documentation updated (`packages/i18n/README.md` — add `LocaleProvider` and `useLocale()` hook to API section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(i18n): add LocaleProvider and language toggle in TopBar`
- [ ] Phase marked complete

---

### Phase 3: Update rendering components to resolve strings through `t()`

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Success criteria:** With all configs still using plain English strings, switching to Spanish shows no regressions — all UI renders identically to before. The rendering layer is now locale-aware: any config field that switches to a `{ en: "...", es: "..." }` object will immediately render the correct locale without further component changes. Validation error messages in InputText also route through the translations dictionary.
**Commit message:** `feat(i18n): wire t() through rendering components and replace hardcoded validation messages`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/forms/src/components/BasicForm.tsx` | Wrap `item.label` and `item.placeholder` reads with `t(value, locale)` — import `useLocale` from `@moix197/i18n` |
| modify | `packages/forms/src/components/InputText.tsx` | Replace hardcoded validation message strings (lines 119-122, 250-253) with `validationMessages[key][locale] ?? validationMessages[key]["en"]`; wrap `label` and `placeholder` props with `t()`; import `useLocale`, `t`, `validationMessages` from `@moix197/i18n` |
| modify | `packages/forms/src/components/InputSelect.tsx` | Wrap `label` and `placeholder` props with `t(value, locale)`; import `useLocale`, `t` from `@moix197/i18n` |
| modify | `packages/forms/src/components/InputTextArea.tsx` | Wrap `label` and `placeholder` props with `t(value, locale)`; import `useLocale`, `t` from `@moix197/i18n` |
| modify | `packages/forms/src/components/InputDate.tsx` | Wrap `label` and `placeholder` props with `t(value, locale)`; import `useLocale`, `t` from `@moix197/i18n` |
| modify | `packages/base-ui/src/components/tables/TableHover.tsx` | Wrap column header key renders with `t(col.label ?? col.key, locale)` |
| modify | `packages/base-ui/src/components/tables/StackedList.tsx` | Wrap field label renders with `t(field.label, locale)` |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Wrap `config[category]?.data?.pluralName`, `singularName`, and `field.label` reads with `t(value, locale)`; import `useLocale` |
| modify | `packages/base-dashboard/src/components/lists/ArrayList.tsx` | Wrap `sectionTitle` and `v.label` reads with `t(value, locale)` |
| modify | `packages/base-dashboard/src/components/tabs/GeneralTab.tsx` | Wrap `singularName` section title read with `t(value, locale)` |

**Note on coverage completeness:** `FormLabel.tsx` is a pure passthrough (`children` prop) — it does not access config strings directly; translation must happen at the caller level (the input components above) before the string reaches `FormLabel`. `FormDrawer.tsx` passes its `title` prop through to `DrawerBasic` without rendering config strings itself — wrapping happens at the call site. `InputSelectSearchable.tsx` and `InputMultiSelectSearchable.tsx` also accept `label`/`placeholder` — confirm during implementation whether they use `FormLabel` or inline rendering, and add `t()` wrapping if they do.

**Steps:**

- [ ] Call `mcp__timioo__find_owner` for `BasicForm`, `InputText`, `InputSelect`, `InputTextArea`, `InputDate`, `TableHover`, `StackedList`, `ArrayList`, `GeneralTab` to confirm exact file paths before reading
- [ ] Read each target file to understand the exact property access expression to wrap (do not guess from research notes)
- [ ] Read `packages/forms/src/components/InputSelectSearchable.tsx` and `InputMultiSelectSearchable.tsx` to check whether they render `label`/`placeholder` inline or delegate to `FormLabel`; add `t()` wrapping if they render directly
- [ ] Add `@moix197/i18n` as a dependency in `packages/forms/package.json`, `packages/base-ui/package.json`, and `packages/base-dashboard/package.json`
- [ ] Update `BasicForm.tsx`: call `useLocale()` at component top, wrap `item.label` and `item.placeholder` with `t(item.label, locale)` / `t(item.placeholder, locale)` wherever rendered
- [ ] Update `InputText.tsx`: call `useLocale()`, wrap `label` and `placeholder` props, replace hardcoded validation strings with `validationMessages` dict lookups using the message keys defined in Phase 1
- [ ] Update `InputSelect.tsx`: call `useLocale()`, wrap `label` and `placeholder` with `t()`
- [ ] Update `InputTextArea.tsx`: call `useLocale()`, wrap `label` and `placeholder` with `t()`
- [ ] Update `InputDate.tsx`: call `useLocale()`, wrap `label` and `placeholder` with `t()`
- [ ] Update `TableHover.tsx`: call `useLocale()`, wrap column header text with `t()`
- [ ] Update `StackedList.tsx`: call `useLocale()`, wrap field label text with `t()`
- [ ] Update `CategoryPage` (page.tsx): call `useLocale()`, wrap all config string accesses with `t()`
- [ ] Update `ArrayList.tsx`: call `useLocale()`, wrap `sectionTitle` and `v.label`
- [ ] Update `GeneralTab.tsx`: call `useLocale()`, wrap `singularName`
- [ ] Confirm `t(plainString, anyLocale)` returns the plain string unchanged — no regressions for untranslated configs
- [ ] Extract locale-resolution logic used in component wrapping into a testable helper in `@moix197/i18n` if any non-trivial logic emerges beyond `t()` calls

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/i18n/src/__tests__/t.test.ts` | Add cases: `t(undefined, "en")` → `""`, `t(null, "en")` → `""`, `t(0, "en")` → `""`, `t("", "en")` → `""`, `t({ en: "X" }, "es")` → `"X"` (en fallback when locale missing) |
| create | `packages/i18n/src/__tests__/validationMessages.test.ts` | Confirms every key used in `InputText.tsx` exists in the dict with both `en` and `es` values; guards against key deletion |

**Verification:**

- [ ] `pnpm test --filter @moix197/i18n` passes
- [ ] `pnpm build` (full monorepo) succeeds with no TS errors
- [ ] Switch locale to ES in TopBar — all existing pages render identically to EN (no visible change, no broken strings)
- [ ] Switch locale back to EN — confirm no regressions

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (no new public API; no README change needed)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(i18n): wire t() through rendering components and replace hardcoded validation messages`
- [ ] Phase marked complete

---

### Phase 4: Translate `videography_projects` config to `{ en, es }` objects

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** A user navigating to the `videography_projects` section and switching the header toggle to Spanish sees all labels, placeholders, descriptions, category names, nav labels, table headers, enum option names, custom action labels, and quick-menu labels rendered in Spanish. Switching back to English renders all strings in English. No other config is affected.
**Commit message:** `feat(i18n): translate videography_projects config strings to { en, es } locale objects`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/videography_projects.ts` (or equivalent path) | Convert every translatable string property (`label`, `placeholder`, `description`, `singularName`, `pluralName`, `navParentDef.label`, column key labels, option `name` values, `customActions[].label`, `quickMenu` labels) from plain strings to `{ en: "...", es: "..." }` objects |

**Steps:**

- [ ] Call `mcp__timioo__get_config` for `videography_projects` to get the full current config shape before touching any file
- [ ] Call `mcp__timioo__get_config_api` to confirm the authoritative top-level shape contract
- [ ] Call `mcp__timioo__explain_category` for `videography_projects` to understand all rendered surfaces
- [ ] Read the config file to enumerate every translatable string (do not rely solely on MCP — verify in the file)
- [ ] For each translatable property, replace the plain string with `{ en: "<original>", es: "<translation>" }` — use accurate Spanish translations
- [ ] Translatable properties to convert: `data.singularName`, `data.pluralName`, `navParentDef.label`, every `field.label`, every `field.placeholder`, every `field.description`, every option `name`, every `customActions[i].label`, every `quickMenu[i].label`, all table column headers
- [ ] Call `mcp__timioo__validate_config` after editing — resolve any errors before proceeding
- [ ] Confirm no other config file references `videography_projects` strings directly (shared string literals that would also need updating)

**Tests:**

No automated tests — justified because: config shape correctness is verified by `mcp__timioo__validate_config`. The rendering path (component wrapping with `t()`) is covered in Phase 3 tests. String translation accuracy is a content concern, not a behavioral one — manual review per success criteria is the appropriate gate.

**Verification:**

- [ ] `mcp__timioo__validate_config` returns no errors for `videography_projects`
- [ ] `pnpm build --filter base-app` succeeds with no TS errors
- [ ] Manual: navigate to `videography_projects`, toggle to ES — all field labels, table headers, enum options, action labels render in Spanish
- [ ] Manual: toggle back to EN — all strings render in English
- [ ] Manual: navigate to any other config category — no change in rendering (plain strings unaffected)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing (manual-only, justified above)
- [ ] Documentation updated (`packages/i18n/README.md` — add note on how to translate a config; document `TranslatableString` shape with example)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(i18n): translate videography_projects config strings to { en, es } locale objects`
- [ ] Phase marked complete

---

### Phase 5: Final Verification

**Mode:** hil

**Overall success criteria:**

- User can toggle EN/ES from the TopBar header toggle on any dashboard page
- Preference persists after page refresh and across browser sessions on the same device
- Navigating to `videography_projects` with Spanish active shows all user-facing strings in Spanish: field labels, placeholders, descriptions, category names (singular/plural), nav group label, table headers, enum option names, custom action labels, quick-menu labels, and form validation error messages
- Switching to English on `videography_projects` shows all strings in English
- All other config categories show no change regardless of selected locale (plain strings render as-is)
- No TypeScript errors in `pnpm build`
- All automated tests pass: `pnpm test`

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `pnpm test`
- [ ] `mcp__timioo__validate_config` called on `videography_projects` — no errors
- [ ] No CLAUDE.md invariants violated (auth unchanged, no raw fetch, no raw Mongoose, SolidButton used in toggle, no business logic in UI components)
- [ ] Golden path manual test: new browser session → dashboard → videography_projects → toggle ES → all strings in Spanish → refresh → still Spanish → toggle EN → all strings in English
- [ ] Edge case: `navigator.language` set to `"fr"` (unsupported locale) → falls back to `"en"` on first load
- [ ] Edge case: `videography_projects` config field with no `es` key → falls back to `en` value (no empty string in UI)
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `@moix197/i18n` package: `t()`, `TranslatableString`, storage utilities, `validationMessages` | `packages/i18n/README.md` (created in Phase 1) |
| `useLocale()` hook | `packages/i18n/README.md` (updated in Phase 2) |
| How to translate a config (pattern + example) | `packages/i18n/README.md` (updated in Phase 4) |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `t()` helper — passthrough, locale match, en fallback, empty fallback | `packages/i18n/src/__tests__/t.test.ts` |
| Phase 1 | `getLocaleFromStorage` / `saveLocaleToStorage` / `detectLocale` fallback chain | `packages/i18n/src/__tests__/storage.test.ts` |
| Phase 2 | No testable package logic — locale persistence covered by Phase 1 tests; context wiring is manual UI | — |
| Phase 3 | Edge cases for `t()`: undefined, null, 0, empty string, missing locale key | `packages/i18n/src/__tests__/t.test.ts` (modified) |
| Phase 3 | `validationMessages` dict completeness — all keys used in `InputText.tsx` present with en + es | `packages/i18n/src/__tests__/validationMessages.test.ts` |
| Phase 4 | Config shape correctness — covered by `validate_config` (pure config change, no behavioral logic) | — |

---

## Human Summary

**What:** Adding the infrastructure and first real translation to make the platform locale-aware. Users can pick their language (EN or ES) from a toggle in the header, and their preference is remembered across sessions via localStorage.

**Why:** The platform serves multi-language markets. `videography_projects` is the pilot config — proving the full stack works from storage to toggle to config to render — before rolling out translations to all 41+ configs in a future plan.

**How the phases connect:**
- Phase 1 builds the standalone `@moix197/i18n` package — the translation engine, storage utilities, and validation message dictionary. Zero risk: nothing consumes it yet.
- Phase 2 adds `LocaleProvider` (self-contained in `@moix197/i18n`) to the tenant layout and the visible toggle in TopBar. DashboardContext is untouched — locale is an independent concern. Users can now switch locale even though nothing translates yet — the infrastructure is provably live.
- Phase 3 makes the rendering layer locale-aware. All input and display components now route string resolution through `t()`. Because all configs still use plain strings, nothing changes visually — but the system is ready.
- Phase 4 converts `videography_projects` to bilingual objects. The first real Spanish UI appears.
- Phase 5 is a full end-to-end manual verification pass.

**Trade-offs accepted:**
- localStorage only (no DB) — a future user-preferences plan will sync across devices.
- `videography_projects` only — the other 40+ configs remain English-only until a follow-on plan does a bulk translation pass.
- No formal FieldConfig TypeScript interface — the config contract is intentionally loose per platform conventions; the `TranslatableString` union type works within that looseness without tightening the schema.
- Generic `Record<string, string>` locale shape — supports any future language without code changes.
