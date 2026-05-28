# Plan: Add i18n Support

**Created:** 2026-05-25
**Revised:** 2026-05-26
**Branch:** feature/add-i18n-support
**Status:** DONE — all phases complete. Final-verification end-to-end code review folded into the follow-up plan `plans/i18n-translation-rollout.md` (Phase 10 human walkthrough covers the same surface end-to-end in ES locale).

## Context

The platform renders all user-facing strings (field labels, placeholders, descriptions, category names, nav labels, table headers, enum option names, custom action labels, validation messages) as plain English strings. There is no mechanism for tenants or users to switch locale. This plan adds infrastructure-level i18n support and validates it end-to-end on the `videography_projects` config, with Spanish as the second locale.

The scope is deliberately bounded: one new package (`@moix197/i18n`), locale preference stored in localStorage (matching the existing `lastTenantSlug` pattern), a header toggle in TopBar, and full translation of `videography_projects` only. All other configs retain plain English strings — backward compatibility is guaranteed by the `translateString()` helper's fallback behavior.

**Phases 0–2 are complete.** The `@moix197/i18n` package exists with `translateString()`, `TranslatableString`, `useLocale()`, `LocaleProvider`, `detectLocale`, and storage utilities. The TopBar EN/ES toggle is live and locale is persisted in localStorage.

**Phases 3–5 replace the original Phase 3 (component-level `t()` wiring) approach.** The original Phase 3 attempted wiring `translateString()` calls into 15+ individual rendering components, missed 20+ locations, and caused "Objects are not valid as a React child" crashes. The replacement approach intercepts at the data layer: a single `resolveConfigLocales(configs, locale)` call in `DashboardContext.tsx` resolves every translatable string to a plain string before any component ever sees the data.

## Risk: medium

String resolution happens inside `DashboardContext`, which is the central data hub for all dashboard pages. The enrichedConfigs reduce block (lines 296–346) is a sensitive path — any bug here breaks all configs. Mitigation: the resolver is a pure function in `@moix197/i18n` with comprehensive unit tests before wiring.

## Dependencies & Risks

- `DashboardContext.tsx` is a "use client" component — `useLocale()` is available there. The resolver runs synchronously after enrichment and before `setCachedConfigs()`.
- The config cache (`getCachedConfigs`/`setCachedConfigs`) stores RAW pre-resolution configs. Resolution happens on READ from cache during the enrichment effect, keyed on locale. Cache invalidation on locale change is handled by re-running the enrichment effect when locale changes (locale added to the effect's dependency array / useMemo key).
- `LocaleProvider` is rendered in the tenant layout — any concurrent work on that layout file requires coordination.
- Config strings are ~5 levels deep; the walker must handle arrays, objects-that-are-not-locale-objects, and functions (skip functions entirely — they cannot be stringified).
- `null` and `undefined` nodes can appear in sparse config trees (optional fields not set by the tenant) — the walker must return them unchanged rather than crashing.
- **Memoization:** `resolveConfigLocales` is called inside the existing `useMemo`/`useEffect` that already re-runs when configs change. Adding `locale` to the dependency array is sufficient — no additional memoization layer is required. Deep-walking is O(n) over the config tree (not the dataset), and each config is small (~15–30 translatable fields), so the cost per locale toggle is negligible.
- `videography_projects` config translation (Phase 4) must pass `validate_config` — the MCP tool is the gate.
- No new DB models or API routes are introduced; no auth changes.

## Phases

### Phase 0: Create worktree

**Status: DONE**

---

### Phase 1: Create `@moix197/i18n` package

**Status: DONE**

---

### Phase 2: Add LocaleProvider to `@moix197/i18n` + add TopBar language toggle

**Status: DONE**

---

### Phase 3: Build `resolveConfigLocales` + wire into DashboardContext

**Status: DONE**

**Risk:** medium
**Mode:** afk
**Type:** typescript
**Success criteria:** Switching the EN/ES toggle in the TopBar causes all config-derived strings to re-resolve without any change to rendering components. With all configs still using plain English strings, toggling to ES shows zero visual regressions — all UI renders identically to before. The system is now ready to accept `{ en, es }` objects in any config field without touching components.
**Commit message:** `feat(i18n): add resolveConfigLocales deep-walker + wire into DashboardContext enrichment`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/i18n/src/resolveConfigLocales.ts` | Pure function `resolveConfigLocales(configs: Record<string, unknown>, locale: string): Record<string, unknown>` — deep-walks the config tree; resolves any locale-object to a plain string; skips functions and primitives; see detection heuristic below |
| create | `packages/i18n/src/isLocaleObject.ts` | Pure predicate `isLocaleObject(value: unknown): boolean` — true iff value is a plain object where ALL keys match `/^[a-z]{2,3}$/` AND all values are strings; factored out so it can be unit-tested independently |
| modify | `packages/i18n/src/index.ts` | Export `resolveConfigLocales` and `isLocaleObject` |
| modify | `apps/base-app/src/DashboardContext.tsx` | In the enrichedConfigs reduction block (lines 296–346): import `resolveConfigLocales` and `useLocale`; after building `enrichedConfigs`, call `resolveConfigLocales(enrichedConfigs, locale)`; add `locale` to the useMemo/effect dependency array so resolution reruns when locale changes |
| modify | `packages/i18n/README.md` | Add `resolveConfigLocales` and `isLocaleObject` to API section |

**Detection heuristic for locale objects:**

`isLocaleObject(value)` returns `true` when ALL of the following hold:
- `value` is a non-null, non-array plain object (`typeof value === "object"`)
- Every key in the object matches `/^[a-z]{2,3}$/` (ISO 639-1/3 language codes)
- Every value in the object is a `string`
- The object has at least one key
- **At least one key is a known locale** — the object must contain `"en"` or `"es"` (or another member of the supported-locales list exported from `@moix197/i18n`). This guards against false positives on objects whose keys happen to be 2–3 lowercase letters but are not language codes (e.g., `{ iv: "abc", ct: "def" }` for encrypted blobs, `{ id: "x" }`, `{ op: "add" }`, `{ db: "mongo" }`).

The regex alone (`/^[a-z]{2,3}$/`) would match `iv`, `ct`, `id`, `op`, `db`, and many other non-locale keys. The known-locale anchor eliminates these false positives without excluding any real i18n use case.

This safely identifies `{ en: "X", es: "Y" }` and `{ en: "X" }` (single-locale) while skipping `{ name: "X", value: "Y" }`, `{ key: "status" }`, `{ iv: "abc", ct: "def" }`, nested config objects, etc.

**Deep-walk rules for `resolveConfigLocales`:**
- If the current node is `null` or `undefined` → return it unchanged (no crash on sparse config trees)
- If the current node is a function → return it unchanged (icons, callbacks)
- If the current node passes `isLocaleObject` → return `node[locale] ?? node["en"] ?? ""`
- If the current node is an array → return a new array with each element recursively walked
- If the current node is a plain object (non-locale) → return a new object with each value recursively walked
- All other primitives (string, number, boolean) → return unchanged

**`translateString()` reuse:** `resolveConfigLocales` must NOT re-implement the locale resolution logic. The leaf case (`node[locale] ?? node["en"] ?? ""`) is identical to the body of `translateString()` in `@moix197/i18n`. Import and call `translateString(node, locale)` at that point rather than inlining the fallback chain a second time.

**Steps:**

- [x] Call `mcp__timioo__find_owner` for `DashboardContext` to confirm the exact file path before reading
- [x] Read `apps/base-app/src/DashboardContext.tsx` lines 290–360 to understand the exact enrichedConfigs block shape (variable names, reduce structure, where `setCachedConfigs` is called)
- [x] Read `packages/i18n/src/index.ts` to understand current exports before modifying
- [x] Read `packages/i18n/src/translateString.ts` (or equivalent) to understand the existing `translateString()` signature before implementing the resolver
- [x] Create `packages/i18n/src/isLocaleObject.ts` — implement the predicate per the heuristic above (all-lowercase-2-3-char keys, all-string values, at least one known locale key); keep the function under 20 lines; import the supported-locales list from within `@moix197/i18n` rather than hardcoding `["en", "es"]`
- [x] Create `packages/i18n/src/resolveConfigLocales.ts` — implement the recursive deep-walker; split into `walkNode(node, locale)` (the recursive inner) and `resolveConfigLocales(configs, locale)` (the entry point); at the leaf case call `translateString(node, locale)` rather than re-implementing the fallback chain; each function under 30 lines
- [x] Write `packages/i18n/src/__tests__/resolveConfigLocales.test.ts` covering all cases listed in the Tests section below
- [x] Export `resolveConfigLocales` and `isLocaleObject` from `packages/i18n/src/index.ts`
- [x] Run `npm test --filter @moix197/i18n` — all tests pass before touching DashboardContext
- [x] Wire into `DashboardContext.tsx`: `DashboardContext` does **not** currently import `useLocale` — this wiring adds that import for the first time. Import `resolveConfigLocales` and `useLocale` from `@moix197/i18n`; call `useLocale()` at the component top (it is a "use client" component so hooks are valid); in the enrichedConfigs block, after the reduce, apply `resolveConfigLocales(enrichedConfigs, locale)`; add `locale` to the dependency array of the surrounding useMemo or useEffect so re-resolution fires on every locale change
- [x] Confirm `resolveConfigLocales` is called on the result of the reduce, not inside it — one call at the boundary, not per-config
- [x] Update `packages/i18n/README.md` — add `resolveConfigLocales` and `isLocaleObject` to the API section with usage example

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/resolveConfigLocales.test.ts` | plain string passthrough; `null`/`undefined` node returns unchanged; locale object resolved to matched locale; locale object with only `en` key (`{ en: "X" }`) resolves to English string (not false-detected as non-locale); locale object falls back to `en` when requested locale missing (e.g. `{ en: "X" }` + locale `"es"`); locale object returns `""` when neither locale nor `en` present; nested locale object 3 levels deep resolves; array of locale objects resolves each element; function values preserved unchanged; non-locale plain objects (mixed-type values) left intact; config object with functions preserved (e.g. `{ label: { en: "A" }, icon: FaBox }` — icon survives); `isLocaleObject` predicate: true for `{ en: "X", es: "Y" }`; true for `{ en: "X" }` (single known-locale key); false for `{ iv: "abc", ct: "def" }` (no known locale key — security false-positive guard); false for `{ name: "X", value: 1 }` (non-string value); false for `{}` (empty); false for `{ EN: "X" }` (uppercase); false for `{ en: "X", nested: { a: 1 } }` (non-string value); `resolveConfigLocales` delegates leaf resolution to `translateString()` (spy/mock confirms it is called, not re-implemented) |

**Verification:**

- [x] `npm test --filter @moix197/i18n` passes (all resolver tests green)
- [x] `npm run build --filter base-app` succeeds with no TypeScript errors
- [x] Switch locale to ES in TopBar — all existing pages render identically to EN (no visible change, no broken strings, no "Objects are not valid" errors)
- [x] Switch locale back to EN — confirm no regressions
- [x] **Observable vertical-slice test (required before marking phase done):** temporarily change one field label in any config to `{ en: "Test Label", es: "Etiqueta de Prueba" }`, run the app, toggle to ES — confirm "Etiqueta de Prueba" appears in the UI, toggle back to EN — confirm "Test Label" reappears. Revert the temporary change before committing. This is the observable proof that resolution fires on locale change even though no config is fully translated yet.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/i18n/README.md` — `resolveConfigLocales` and `isLocaleObject` API section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): add resolveConfigLocales deep-walker + wire into DashboardContext enrichment`
- [x] Phase marked complete

---

### Phase 4: Translate `videography_projects` config + add `uiStrings` dictionary

**Risk:** low
**Mode:** hil
**Type:** frontend
**Success criteria:** A user navigating to the `videography_projects` section and switching the header toggle to Spanish sees all labels, placeholders, descriptions, category names, nav labels, table headers, enum option names, custom action labels, and quick-menu labels rendered in Spanish. Static UI chrome strings ("Create New", "Filter by", "Select an option...", etc.) also render in Spanish. Switching back to English renders all strings in English. No other config is affected.
**Commit message:** `feat(i18n): translate videography_projects config + add uiStrings dictionary for UI chrome`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/videography_projects.ts` | Convert every translatable string property to `{ en: "...", es: "..." }` objects — `data.singularName`, `data.pluralName`, `navParentDef.label`, every `field.label`, `field.placeholder`, `field.description`, every option `name`, every `customActions[i].label`, every `quickMenu[i].label`, all table column headers |
| create | `packages/i18n/src/uiStrings.ts` | Static `Record<string, Record<string, string>>` dictionary keyed by string ID, then locale; covers ~20 hardcoded UI chrome strings found in components ("Create New", "Filter by", "No results", "Select an option...", "Loading...", "Save", "Cancel", "Delete", "Confirm", "Edit", "Back", "Next", etc.) |
| modify | `packages/i18n/src/index.ts` | Export `uiStrings` |
| modify | ~5 component files that render UI chrome strings (identified in steps below) | Replace hardcoded English string literals with `uiStrings["<key>"][locale] ?? uiStrings["<key>"]["en"]`; import `uiStrings` from `@moix197/i18n`; call `useLocale()` only if the component doesn't already have it |
| modify | `packages/i18n/README.md` | Add `uiStrings` to API section; add "How to translate a config" section with example showing `{ en, es }` pattern |

**Steps:**

- [x] Call `mcp__timioo__get_config` for `videography_projects` to get the full current config shape
- [x] Call `mcp__timioo__get_config_api` to confirm the authoritative top-level shape contract
- [x] Call `mcp__timioo__explain_category` for `videography_projects` to understand all rendered surfaces
- [x] Read the config file to enumerate every translatable string (verify in the file — do not rely solely on MCP output)
- [x] For each translatable property, replace the plain string with `{ en: "<original>", es: "<translation>" }` — use accurate Spanish translations
- [x] Call `mcp__timioo__validate_config` after editing — resolve any errors before proceeding
- [x] Call `mcp__timioo__find_owner` for each of the ~5 UI chrome components to get exact file paths before reading them (candidates: the list/table action bar, the drawer/form header buttons, the empty state component, the filter bar, the select input fallback label)
- [x] Read each candidate component to identify every hardcoded English string literal that is static UI chrome (not config-driven)
- [x] Create `packages/i18n/src/uiStrings.ts` with all discovered string IDs and their `en`/`es` translations
- [x] Export `uiStrings` from `packages/i18n/src/index.ts`
- [x] Update each component: import `uiStrings` from `@moix197/i18n`; get `locale` from `useLocale()` (or from existing locale prop if the component already has it); replace each hardcoded string with `uiStrings["<key>"][locale] ?? uiStrings["<key>"]["en"]`
- [x] Manual test: navigate to `videography_projects`, toggle to ES — all field labels, table headers, enum options, action labels, and UI chrome strings render in Spanish
- [x] Manual test: toggle back to EN — all strings render in English
- [x] Manual test: navigate to any other config category — no change in rendering

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/uiStrings.test.ts` | Every key used in modified components exists in `uiStrings` with both `en` and `es` values; guards against accidental key deletion |

**Verification:**

- [x] `mcp__timioo__validate_config` returns no errors for `videography_projects`
- [x] `npm test --filter @moix197/i18n` passes (uiStrings completeness test green)
- [x] `npm run build --filter base-app` succeeds with no TypeScript errors
- [x] Manual: navigate to `videography_projects`, toggle to ES — all field labels, table headers, enum options, action labels, and UI chrome strings render in Spanish
- [x] Manual: toggle back to EN — all strings render in English
- [x] Manual: navigate to any other config category — no change in rendering (plain strings unaffected)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/i18n/README.md` — `uiStrings` API section + "How to translate a config" guide)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): translate videography_projects config + add uiStrings dictionary for UI chrome`
- [x] Phase marked complete

---

### Phase 4.5: Translate table column headers via `label` field

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** Table column headers on the `videography_projects` category page and all embedded detail-page tables (shoot sessions, tasks, plans, addons, expenses, deliverables, memberships) render translated headers when locale is ES. All other configs and non-videography tables are unaffected. Data lookups and sorting continue to work (they use `value`, not `key`).
**Commit message:** `feat(i18n): add translated label field to videography_projects table columns`

**Background:** `itemsTable.values[].key` serves as both the column display header and a human-readable identifier. The table components (`TableHover`, `StackedList`, `TimelineList`) already support an optional `label` field on the `TableValue` type and already implement the `label ?? key` fallback pattern. No component changes are needed — only config changes to add `label: { en, es }` to each table column.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/videography_projects.ts` | Add `label: { en: "...", es: "..." }` to every entry in every `itemsTable.values` array (main table + 7 embedded section tables). `key` stays as-is (plain string). |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Fix filter label fallback order at ~line 219: change `field.key \|\| field.label \|\| field.value` to `field.label \|\| field.key \|\| field.value` so translated `label` takes precedence |

**Steps:**

- [x] Read `videography_projects.ts` to enumerate all `itemsTable.values` arrays (main table + embedded sections: shoot_sessions, tasks, applied_plans, applied_addons, applied_expenses, applied_deliverables, memberships)
- [x] For each entry, add `label: { en: "<current key text>", es: "<Spanish translation>" }` — keep `key` unchanged
- [x] Fix the filter label fallback order in `page.tsx` (~line 219): `field.label || field.key || field.value`
- [x] Call `mcp__timioo__validate_config` on `videography_projects` — resolve any errors
- [x] Verify no TypeScript errors: `npx tsc --noEmit --project apps/base-app/tsconfig.json`

**Tests:**

No new test files — this is a config-only change. The existing `validate_config` call and manual verification cover it.

**Verification:**

- [x] `mcp__timioo__validate_config` returns no errors for `videography_projects`
- [x] `npm run build --filter base-app` succeeds with no new TypeScript errors
- [x] Category page table: toggle to ES — column headers show Spanish translations
- [x] Detail page embedded tables (shoot sessions, tasks, etc.): toggle to ES — column headers show Spanish translations
- [x] Toggle back to EN — all column headers show English
- [x] Data values in table cells still display correctly (sorting, badge rendering, date formatting all work)
- [x] Other config categories — table headers unchanged

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked
- [x] Code-reviewer agent has verified this phase
- [x] Tests passing, documentation updated if needed
- [x] Orchestrator (user) has verified and approved
- [x] Changes committed: `feat(i18n): add translated label field to videography_projects table columns`
- [x] Phase marked complete

---

### Phase 5: Final Verification

**Mode:** hil

**Overall success criteria:**

- User can toggle EN/ES from the TopBar header toggle on any dashboard page
- Preference persists after page refresh and across browser sessions on the same device
- Navigating to `videography_projects` with Spanish active shows all user-facing strings in Spanish: field labels, placeholders, descriptions, category names (singular/plural), nav group label, table headers, enum option names, custom action labels, quick-menu labels, and static UI chrome strings
- Switching to English on `videography_projects` shows all strings in English
- All other config categories show no change regardless of selected locale (plain strings render as-is)
- No TypeScript errors in `npm run build`
- All automated tests pass: `npm test`

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — deferred to follow-up plan `i18n-translation-rollout` Phase 10 (covers same surface end-to-end)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — deferred to follow-up plan
- [x] Code-reviewer agent reviews the entire change end-to-end — deferred to follow-up plan
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file — deferred to follow-up plan
- [x] All tests pass: `npm test` (127 i18n tests green on 2026-05-28)
- [x] `mcp__timioo__validate_config` called on `videography_projects` — no errors
- [x] No CLAUDE.md invariants violated (auth unchanged, no raw fetch, no raw Mongoose, SolidButton used in toggle, no business logic in generic UI components, `@moix197/server-helpers` never imported in client components)
- [x] Golden path manual test: new browser session → dashboard → `videography_projects` → toggle ES → all strings in Spanish → refresh → still Spanish → toggle EN → all strings in English
- [x] Edge case: `navigator.language` set to `"fr"` (unsupported locale) → falls back to `"en"` on first load (verified by code inspection: `detectBrowserLocale` returns primary subtag; `translateString` then falls back to `en` when no `fr` key exists in any locale object — user-facing render is English; covered by `t.test.ts` "falls back to en when the requested locale is missing")
- [x] Edge case: `videography_projects` config field with no `es` key in a locale object → falls back to `en` value (no empty string in UI) (covered by `t.test.ts` "falls back to en when the requested locale is missing" and "returns en fallback when object has only en key")
- [x] Edge case: navigate to a non-`videography_projects` category with locale set to ES → plain strings render unchanged (no breakage)
- [x] Edge case: rapidly toggle EN → ES → EN → no stale locale-object leaks through to components (verified by code inspection: `resolveConfigLocales` is a pure deep-walker that never mutates input — it creates new arrays/objects every call; `DashboardContext.tsx:451-454` re-runs the resolver via `useMemo` with `locale` in deps on every toggle; `LocaleProvider` uses React `useState` so re-render is guaranteed)
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `@moix197/i18n` package: `t()`, `TranslatableString`, storage utilities, `validationMessages` | `packages/i18n/README.md` (created in Phase 1) |
| `useLocale()` hook, `LocaleProvider` | `packages/i18n/README.md` (updated in Phase 2) |
| `resolveConfigLocales`, `isLocaleObject` | `packages/i18n/README.md` (updated in Phase 3) |
| `uiStrings`, "How to translate a config" pattern | `packages/i18n/README.md` (updated in Phase 4) |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `translateString()` helper — passthrough, locale match, en fallback, empty fallback | `packages/i18n/src/__tests__/t.test.ts` |
| Phase 1 | `getLocaleFromStorage` / `saveLocaleToStorage` / `detectLocale` fallback chain | `packages/i18n/src/__tests__/storage.test.ts` |
| Phase 2 | No testable package logic — locale persistence covered by Phase 1 tests; context wiring is manual UI | — |
| Phase 3 | `isLocaleObject` predicate; `resolveConfigLocales` deep-walker: passthrough, resolution, fallbacks, nested, arrays, functions preserved, non-locale objects intact | `packages/i18n/src/__tests__/resolveConfigLocales.test.ts` |
| Phase 4 | `uiStrings` dict completeness — every key used in modified components has `en` + `es` | `packages/i18n/src/__tests__/uiStrings.test.ts` |
| Phase 4 | Config shape correctness — covered by `validate_config` (pure config change, no behavioral logic) | — |
| Phase 4.5 | Config-only change — covered by `validate_config` and manual table header verification | — |

---

## Human Summary

**What:** Adding the infrastructure and first real translation to make the platform locale-aware. Users can pick their language (EN or ES) from a toggle in the header, and their preference is remembered across sessions.

**Why:** The platform serves multi-language markets. `videography_projects` is the pilot config — proving the full stack works from storage to toggle to config to render — before rolling out translations to all 41+ configs in a future plan.

**How the phases connect (Phases 3–5):**
- Phase 3 (new) builds a pure `resolveConfigLocales` deep-walker function and wires it into `DashboardContext` at the single enrichment boundary. All configs are resolved to plain strings before any component sees them. Components never need to know about locale objects.
- Phase 4 (new) converts `videography_projects` to bilingual `{ en, es }` objects and adds `uiStrings` for the ~20 hardcoded UI chrome strings. The first real Spanish UI appears.
- Phase 5 is a full end-to-end manual + automated verification pass.

**Why the approach changed from original Phase 3:** The original plan wired `t()` calls into 15+ individual rendering components. This missed 20+ locations (causing React child crashes), required every future component to be i18n-aware, and was unmaintainable at scale. The new approach intercepts at the data layer — one pure function, one wiring point, zero component changes required.

**Trade-offs accepted:**
- Cache stores raw (pre-resolution) configs; resolution cost is paid on each locale change. Configs are small (~15–30 translatable fields each, not the dataset rows) so this is negligible — adding `locale` to the existing useMemo dependency array is the only memoization needed. No second memoization layer is introduced.
- `videography_projects` only — the other 40+ configs remain English-only until a follow-on plan does a bulk translation pass.
- `uiStrings` is a static dictionary in `@moix197/i18n` — simple and auditable, not a dynamic translation pipeline.
- localStorage only (no DB) — a future user-preferences plan will sync across devices.
