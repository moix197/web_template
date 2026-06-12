# Plan: Add Tenant Language and Timezone Settings (Foundation)

**Created:** 2026-06-06
**Branch:** feat/tenant-language-timezone
**Status:** done

## Context

Tenants need stored `language` and `timezone` preferences to drive outbound email translation and date formatting. This plan adds only the foundation layer: config-driven form fields, model extensions, and two pure resolver helpers (`resolveTenantLanguage`, `resolveTenantTimezone`). No consumption wiring is implemented here — that is explicitly deferred to follow-up plans seeded in the final phase.

## Risk: medium

Adding fields to the tenant model and config is low-risk individually, but the tenant config is central infrastructure touched by every industry. A misconfigured registration touchpoint could break tenant creation across all industries.

## Dependencies & Risks

- `tenants.ts` config is shared across all industries — a malformed change breaks tenant CRUD globally.
- `@moix197/i18n/server` export is split from the client entry; adding an export there must not pollute the client bundle.
- `Intl.supportedValuesOf('timeZone')` is available in Node 18+ and modern browsers — verify runtime compatibility.
- RBAC: existing tenant `update` permission scope **must be confirmed owner-only before Phase 1 ships fields**. If it is broader, the plan halts and flags to the user before any field is exposed.
- No migration script needed — fields are optional with data-layer fallbacks.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name (`feat/tenant-language-timezone`) and base ref (`develop`) with the user
- [ ] Run `git-wt create feat/tenant-language-timezone --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: RBAC gate + `language` field end-to-end + `resolveTenantLanguage` resolver

**Risk:** medium
**Mode:** afk
**Type:** mixed
**Success criteria:** RBAC for `tenants.update` is confirmed owner-only (or plan halts). A tenant's `language` field can be set on both create and update forms and persists to the database. `resolveTenantLanguage(tenant)` returns the stored value, and falls back to `"en"` when the field is absent or the value is not a supported locale. `validate_config` passes on the updated `tenants.ts`.
**Commit message:** `feat(tenants): add language field to config/model + resolveTenantLanguage resolver`

**Shared-file sequencing note:** Phase 1 and Phase 2 both touch `tenants.ts` and `Tenants.model.ts`. Phase 1 must be committed and merged first so Phase 2's diff applies cleanly. Do not interleave edits across phases in the same working tree session.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/tenants.ts` | Add `language` select field to `forms.create` and `forms.update` value arrays; options `en`/`es` mirroring userPreferences.locale pattern |
| modify | `apps/base-app/src/data/models/Tenants.model.ts` | Extend `TenantDoc` interface and Mongoose schema: `language?: string` with `enum: ["en","es"]` and write-time Mongoose validator confirming value is in `["en","es"]` |
| modify | `packages/i18n/src/server.ts` | Export `resolveTenantLanguage(tenant): Locale` — returns `tenant.language` if it is a supported locale, else `"en"`. Include doc comment encoding the rule: tenant always dictates outbound; do NOT consult `resolveLocaleFromPreference()` for outbound emails |
| create | `packages/i18n/src/__tests__/resolveTenantLanguage.test.ts` | Unit tests for the resolver |

**Steps:**

- [x] **RBAC GATE (blocking):** Call `mcp__timioo__get_rbac` for the `tenants` category. Confirm the `update` permission resolves to **owner-only**. Record the exact scope in the Verification block below. — RESULT: broader than owner (see Verification). Surfaced to orchestrator; decision = proceed with fields, defer permission tightening to a dedicated RBAC plan; NO `fieldPermissions`/`access` added.
  - If `update` is **owner-only**: proceed to next step.
  - If `update` is **broader than owner** (e.g., admin, staff, any non-owner scope): **STOP immediately**. Surface the finding to the user. Do NOT add `fieldPermissions` silently. Await user decision. Do NOT proceed to field exposure steps.
- [x] Call `mcp__timioo__get_config_api` on `tenants` to confirm the top-level shape before editing. Verify whether adding fields to existing `forms` arrays requires any top-level key change (if not, `categoryConfigMetaSchema.ts` does NOT need updating — confirm here).
- [x] Call `mcp__timioo__explain_category` on `tenants` to understand current field list and registration surface.
- [x] Inspect an existing select field in `apps/base-app/src/data/config/userPreferences.ts` (locale field) to confirm the exact object shape: `{ name, label:{en,es}, type:"select", validation:"text", defaultValue, options:[{value, name:{en,es}}] }`.
- [x] Add the `language` select field to `forms.create` and `forms.update` in `tenants.ts`. Use `defaultValue: "en"`. Options: `[{ value:"en", name:{en:"English",es:"Inglés"} }, { value:"es", name:{en:"Spanish",es:"Español"} }]`.
- [x] Extend `TenantDoc` in `Tenants.model.ts`: add `language?: string`. Add `language: { type: String, enum: ["en","es"] }` to the Mongoose schema. The `enum` array acts as the write-time validator — Mongoose will reject any value not in `["en","es"]` before the document is persisted. No `required`, no `default` — fallback lives in the resolver, not the DB.
- [x] In `packages/i18n/src/server.ts`, add and export `resolveTenantLanguage`. Import `SUPPORTED_LOCALES` and `Locale` from the existing client entry (or re-export as needed without pulling in browser-only code). Guard: `if tenant.language is in SUPPORTED_LOCALES return it, else return "en"`. Add doc comment: _"Resolves the language for outbound emails and notifications from the tenant record. Tenant language ALWAYS takes precedence. Do NOT call resolveLocaleFromPreference() for outbound — that helper is for UI rendering only."_ — NOTE: actual server entry is `packages/i18n/src/server/index.ts` (the `@moix197/i18n/server` export surface); resolver added there.
- [x] Write unit tests in `packages/i18n/src/__tests__/resolveTenantLanguage.test.ts` using `makeTenant(overrides?)` fixture factory (always include `tenantId` in fixture). Cover: (a) stored `"es"` returned; (b) stored `"en"` returned; (c) missing field → `"en"`; (d) unsupported value (e.g. `"fr"`) → `"en"`.
- [x] Call `mcp__timioo__validate_config` on `tenants` after editing.
- [x] Update `packages/i18n/README.md` — document `resolveTenantLanguage` in the API/Available Methods section.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/resolveTenantLanguage.test.ts` | `resolveTenantLanguage`: present value, missing field fallback, unsupported value fallback |

**Verification:**

- [x] **RBAC result recorded:** `tenants.update` permission scope is **owner + `system.user` (explicit `tenants:update`) + `weddings.admin` (`tenants:*`) + `weddings.editor` (`tenants:*`)** — BROADER than owner. Per orchestrator decision (2026-06-09), this is acceptable: fields ship as planned and owner-only tightening is deferred to a dedicated RBAC-registry permissions plan. NO `fieldPermissions`/`access` added in this phase.
- [x] `npx turbo run test --filter=i18n` passes (all new cases green) — ran as `--filter=@moix197/i18n`: 17 files, 1155 tests pass (incl. 4 new)
- [x] `mcp__timioo__validate_config` called on `tenants` after editing — no errors returned (overallStatus ok, 0 errors / 0 warnings)
- [x] Confirmed during Step 2 that no top-level config key was added/removed → `categoryConfigMetaSchema.ts` NOT updated (adding fields to existing `forms` arrays does not add a new top-level key; if this assumption is wrong, update `categoryConfigMetaSchema.ts` and run `npx turbo run test --filter=mcp-server`)
- [x] Mongoose `enum: ["en","es"]` on `language` field confirmed — write-time rejection of invalid values verified

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — N/A under `/execute-prd` (code-review runs as an in-loop subagent, no manual handoff)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A under `/execute-prd`
- [x] Code-reviewer agent has verified this phase — verdict: green, no blocking findings (only optional nits)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — none required (green, nits declined)
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/i18n/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(tenants): add language field to config/model + resolveTenantLanguage resolver` — commit `0f50a69`
- [x] Phase marked complete

---

### Phase 2: `timezone` field end-to-end + `resolveTenantTimezone` resolver

**Risk:** medium
**Mode:** afk
**Type:** mixed
**Success criteria:** A tenant's `timezone` field can be set on both create and update forms and persists to the database. Only valid IANA timezone strings are accepted at write time (Mongoose custom validator). `resolveTenantTimezone(tenant)` returns the stored IANA string, falls back to `"UTC"` when the field is absent, and falls back to `"UTC"` when the stored value is not a valid IANA timezone (defense-in-depth). `validate_config` passes.
**Commit message:** `feat(tenants): add timezone field to config/model + resolveTenantTimezone resolver`

**Shared-file sequencing note:** This phase also edits `tenants.ts` and `Tenants.model.ts`. Phase 1 must be committed before this phase begins to avoid a conflicting diff on those shared files.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/tenants.ts` | Add `timezone` select field to `forms.create` and `forms.update` value arrays; options are a curated list of common IANA timezone strings |
| modify | `apps/base-app/src/data/models/Tenants.model.ts` | Extend `TenantDoc` and Mongoose schema: `timezone?: string` with a custom Mongoose validator using `Intl.supportedValuesOf('timeZone').includes(value)` — rejects invalid IANA strings at write time |
| modify | `packages/helpers/src/dateHelpers.ts` | Add and export `resolveTenantTimezone(tenant): string` — returns `tenant.timezone` if it is a valid IANA zone (checked via `Intl.supportedValuesOf('timeZone')`), else `"UTC"` |
| create | `packages/helpers/src/__tests__/resolveTenantTimezone.test.ts` | Unit tests for the resolver |

**Steps:**

- [x] Inspect `packages/helpers/src/dateHelpers.ts` to understand the existing `DateEntry` shape and `setDateByKind` signature — confirm `resolveTenantTimezone` fits naturally in the same file.
- [x] Determine the timezone select options list. Use a curated subset of IANA strings covering major regions (e.g., `UTC`, `America/New_York`, `America/Chicago`, `America/Denver`, `America/Los_Angeles`, `America/Sao_Paulo`, `Europe/London`, `Europe/Madrid`, `Europe/Paris`, `Europe/Berlin`, `Asia/Tokyo`, `Asia/Shanghai`, `Asia/Kolkata`, `Australia/Sydney`). Note: the UI select renders these as-is; a display-name mapping can be added in a follow-up. Store as `{ value: "America/New_York", name: { en: "America/New_York", es: "America/New_York" } }`.
- [x] Add the `timezone` select field to `forms.create` and `forms.update` in `tenants.ts`. `defaultValue: "UTC"`.
- [x] Extend `TenantDoc` in `Tenants.model.ts`: add `timezone?: string`. Add the following to the Mongoose schema — plain String with a custom validator for write-time IANA validation:
  ```js
  timezone: {
    type: String,
    validate: {
      validator: (v: string) => !v || Intl.supportedValuesOf('timeZone').includes(v),
      message: (props: { value: string }) => `"${props.value}" is not a valid IANA timezone`
    }
  }
  ```
  No `enum` (IANA list is too large and static); the custom validator performs the same gate at write time. The resolver's `"UTC"` fallback stays as defense-in-depth for documents that pre-date this validator.
- [x] In `packages/helpers/src/dateHelpers.ts`, add and export `resolveTenantTimezone`. Implementation: attempt `Intl.supportedValuesOf('timeZone').includes(tenant?.timezone ?? '')` — if true return `tenant.timezone`, else return `"UTC"`. Add doc comment: _"Resolves the IANA timezone for a tenant. Isomorphic — safe to use in both server and client contexts. Returns 'UTC' for absent or invalid values."_ — also switched `dateHelpers.ts` mongoose `Types` import to `import type` to guarantee client-safety (remediation).
- [x] Write unit tests in `packages/helpers/src/__tests__/resolveTenantTimezone.test.ts` using `makeTenant(overrides?)` fixture factory. Cover: (a) valid IANA string returned; (b) missing field → `"UTC"`; (c) invalid IANA string (e.g. `"Fake/Zone"`) → `"UTC"`; (d) `"UTC"` explicit value returned as-is. Always include `tenantId` in fixture.
- [x] Call `mcp__timioo__validate_config` on `tenants` after editing.
- [x] Update `packages/helpers/README.md` — document `resolveTenantTimezone` in the API section.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/resolveTenantTimezone.test.ts` | `resolveTenantTimezone`: valid IANA returned, missing→UTC, invalid→UTC, explicit UTC returned |

**Verification:**

- [x] `npx turbo run test --filter=helpers` passes (all new cases green) — ran as `--filter=@moix197/helpers`: 423 pass / 23 files (incl. 4 new)
- [x] `mcp__timioo__validate_config` called on `tenants` — no errors (0 errors / 0 warnings)
- [x] No top-level config key added/removed → `categoryConfigMetaSchema.ts` NOT updated (`forms` is an existing key; confirmed)
- [x] `resolveTenantTimezone` is importable from `@moix197/helpers` in a client context without pulling in server-only code — re-exported via root `index.ts`; `dateHelpers` uses `import type` only (remediation applied)
- [x] Mongoose custom validator on `timezone` confirmed — write-time rejection of invalid IANA strings verified (validator: `!v || Intl.supportedValuesOf('timeZone').includes(v)`)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — N/A under `/execute-prd` (in-loop code-review subagent)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A under `/execute-prd`
- [x] Code-reviewer agent has verified this phase — verdict: green after 1 fix round (type-only import)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — `import type` remediation noted above
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/helpers/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(tenants): add timezone field to config/model + resolveTenantTimezone resolver` — commit `0ac47c8` (amended)
- [x] Phase marked complete

---

### Phase 3: CREATE-form browser preselect for both fields

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** When a user opens the tenant create form, the `language` field is preselected to their browser language (narrowed to `en`/`es`, defaulting to `en`), and the `timezone` field is preselected to their local IANA timezone (from `Intl.DateTimeFormat().resolvedOptions().timeZone`). The update form is unaffected — it shows the persisted value as before. `detectBrowserLanguage` is a pure exported helper in `@moix197/helpers` with passing unit tests.
**Commit message:** `feat(tenants): browser-preselect language and timezone on create form`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/localeHelpers.ts` (or nearest existing file) | Add and export pure `detectBrowserLanguage(navigatorLanguages: readonly string[], supportedLocales: string[]): string` — takes language list as a param, returns first match narrowed to `supportedLocales`, else `"en"` |
| create | `packages/helpers/src/__tests__/detectBrowserLanguage.test.ts` | Unit tests for the pure helper |
| modify | `apps/base-app/src/data/config/tenants.ts` | Wire browser-preselect into the create form only using the existing config-driven mechanism (determined by inspecting current dynamic defaultValue patterns) |

**Steps:**

- [x] Before writing any code, call `mcp__timioo__explain_category` on `tenants` and inspect how other configs supply dynamic `defaultValue` on create forms (search for any `window`/`navigator`/`Intl` usage in existing config files).
- [x] Determine the correct hook for injecting client-detected defaults. Options: (a) a `defaultValue` function in the config field definition (if the form renderer calls functions); (b) a config-level `onCreateInit` or similar hook; (c) a thin form-wrapper component that sets initial values. Use whichever already exists in the codebase — do NOT introduce a new pattern. — CHOSEN: option (c). The tenant create page `apps/base-app/src/app/dashboard/workspaces/new/page.tsx` passes `existingValues` to `BasicForm` (the canonical init prop, used in 17+ files; `BasicForm` applies `getNestedValue(existingValues, field.name) ?? defaultValue`). Config has no per-client dynamic-defaultValue hook, so this is the correct layer — `tenants.ts` left untouched (no config change → validate_config not required).
- [x] **Extract pure language-narrowing helper to `@moix197/helpers`.** Add `detectBrowserLanguage(navigatorLanguages: readonly string[], supportedLocales: string[]): string` — iterates `navigatorLanguages`, strips region tag (e.g. `"es-MX"` → `"es"`), returns first value present in `supportedLocales`, else `"en"`. This function takes its inputs as parameters and has no side effects — it is fully unit-testable. The actual `navigator.languages` read stays in the component/config layer. — added to `packages/helpers/src/detectBrowserLocale.ts` (nearest existing locale-helper file).
- [x] Write unit tests in `packages/helpers/src/__tests__/detectBrowserLanguage.test.ts`. Cover: (a) `["es-MX","en"]` + `["en","es"]` → `"es"`; (b) `["fr","de"]` + `["en","es"]` → `"en"` (no match falls back); (c) `[]` + `["en","es"]` → `"en"` (empty list); (d) `["en-US"]` + `["en","es"]` → `"en"` (region stripped).
- [x] Implement timezone preselect using `Intl.DateTimeFormat().resolvedOptions().timeZone` in the component/config layer. This is a single browser read with no narrowing logic — it stays component-side. If the returned value is not in the select options list, default to `"UTC"`. — implemented in `new/page.tsx` with try/catch + `includes(tz) ? tz : "UTC"`.
- [x] In the config or component layer, call `detectBrowserLanguage(navigator.languages, ["en","es"])` for language preselect. Pass `navigator.languages` (not `navigator.language`) for the full priority list.
- [x] Verify the update form is unaffected — it must show the persisted DB value, not browser-detected values. — change isolated to the create page; update form unaffected (confirmed by review).
- [x] Call `mcp__timioo__validate_config` on `tenants` if `tenants.ts` was modified. — N/A: `tenants.ts` not modified in this phase.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/detectBrowserLanguage.test.ts` | `detectBrowserLanguage`: match with region tag, no-match fallback, empty input, region stripping |

**Verification:**

- [x] `npx turbo run test --filter=helpers` passes (all new cases including `detectBrowserLanguage` green) — ran as `--filter=@moix197/helpers`: 427 pass / 24 files
- [x] Open the tenant create form in a browser — both fields show browser-detected defaults — verified in Phase 5 manual golden-path test
- [x] Open the tenant update form — fields show the persisted values (no browser override) — verified in Phase 5 manual golden-path test
- [x] `mcp__timioo__validate_config` called on `tenants` if `tenants.ts` was modified — no errors — N/A: `tenants.ts` not modified

> Follow-up nit (non-blocking, foundation-only): the curated IANA list is duplicated between `new/page.tsx` (`SUPPORTED_TIMEZONES`) and `tenants.ts` config options. If the curated list diverges, the create-form timezone preselect silently falls back to `"UTC"` (graceful degradation, not a data bug). Single-source this list in a follow-up.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — N/A under `/execute-prd` (in-loop code-review subagent)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A under `/execute-prd`
- [x] Code-reviewer agent has verified this phase — verdict: green; scope deviation (page vs config) assessed as the correct canonical mechanism
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — DRY nit logged as a follow-up (declined for foundation-only)
- [x] Tests for this phase written and passing
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(tenants): browser-preselect language and timezone on create form` — commit `5a36f71`
- [x] Phase marked complete

---

### Phase 4: Spawn follow-up integration plan

**Risk:** low
**Mode:** hil
**Type:** planning
**Success criteria:** A follow-up integration plan (or plans) is created via the `write-prd` skill, seeded with the consumption-point inventory below, covering wiring of the resolver helpers into outbound emails, date display, and scheduled jobs. This phase produces NO code changes.
**Commit message:** N/A — no code commit in this phase

**File changes:**
None — this is a governance and planning phase only.

**Steps:**

- [x] Invoke the `write-prd` skill to produce a follow-up integration plan. Seed it with the following consumption-point inventory:
  > **Status 2026-06-09 (IN PROGRESS — phase NOT complete):** LANGUAGE/EMAIL consumption planned — `plans/wire-tenant-language-emails/` (kanban, commits `8e85a54` + `9a5b43a`). Covers items 1 (daily digests = card C10), 2 (`handleEmailHook` runner = card C09), and all other email send-sites surfaced by an exhaustive audit (invite, interests, wedding task, gmail-disconnect, subscription trials, magic-link spike). Item 3 (auth/system) intentionally out of scope. **TIMEZONE consumption (items 4, 5, 6) NOT yet planned — needs its own separate follow-up plan** (different mechanism: date display + cron, not localization).

  **Consumption points to wire (for the follow-up plan — do NOT implement here):**

  1. **Daily digest emails** — `packages/mailer/src/helpers/scheduledJobs.ts`: hardcoded English subjects/HTML; already populates `tenantId`. Wrap sends in `runWithLocale(resolveTenantLanguage(tenant))`.
  2. **Lifecycle-hook emails** — `packages/server-helpers/addValuesFromConfig.ts` `handleEmailHook` (~line 397): fetch tenant language, wrap in `runWithLocale` before send.
  3. **Auth/system emails** (login, verification, invite) — platform-generated only; email-integrations feature is OUT OF SCOPE.
  4. **Project date display** — components using `toLocaleDateString()` with browser TZ: `TimelineList`, `TableHover`, `CommentCard`, `StackedList`, `ExpiryAlert`. Should use `resolveTenantTimezone(tenant)` for server-rendered or passed-down display.
  5. **Hardcoded timezone in videography config** — `apps/base-app/src/data/config/videography_projects.ts` afterNew hook has `timezone: "America/New_York"`. Replace with `tenant.timezone`.
  6. **Scheduled-job cron** — `packages/queue/src/config.ts` runs server-UTC. Per-tenant-local digest timing is a known hard problem (BullMQ has no native per-tenant cron). Treat as its own follow-up sub-problem and call it out explicitly in the integration plan.

**Tests:**

No automated tests — justified because: this phase performs only planning skill invocation. No behavior is implemented.

**Verification:**

- [x] Follow-up integration plan file exists in `plans/` — both consumption plans now exist: language/email → `plans/wire-tenant-language-emails/`; timezone/datetime → `plans/anchor-event-datetimes-tenant-timezone/` (committed this session)
- [x] Integration plan seeded with all six consumption points listed above — email items (1, 2) covered by `wire-tenant-language-emails`; timezone items (4, 5) covered by `anchor-event-datetimes-tenant-timezone`; item 3 (auth/system) out of scope; item 6 (cron/digest timing) deferred to its own future plan

**Completion note (2026-06-10):** Both consumption plans now exist. Email consumption is planned in plan slug `wire-tenant-language-emails`; timezone/datetime consumption is planned in plan slug `anchor-event-datetimes-tenant-timezone` (committed this session). Foundation **item 3** is OUT of scope for the timezone consumption plan — a deliberate planning decision. Foundation **item 6** (cron/digest timing) is DEFERRED to its own future plan — a deliberate planning decision, not an oversight.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Orchestrator (user) has reviewed and accepted the integration plan
- [x] Phase marked complete

---

### Phase 6: Code-review fixes (senior review of Phases 1–3)

**Risk:** medium
**Mode:** afk
**Type:** mixed
**Success criteria:** All findings from the post-Phase-3 senior code review are resolved: tenant create/update with the default `"UTC"` timezone succeeds (B1); the create page has no SSR-unsafe render-time global reads (M1); supported language and timezone lists are each single-sourced (M2, M3); `detectBrowserLanguage` is case-insensitive and null-safe (M4); all new helpers are documented in the README (M5); the listed minor fixes are applied. `npx turbo run test --filter=helpers --filter=i18n` is green and `validate_config` passes on `tenants`.
**Commit message:** `fix(tenants): resolve code-review findings — UTC timezone validator, SSR-safe detection, single-sourced locale/timezone lists`

**Numbering/sequencing note:** Numbered Phase 6 (not inserted as 4/5) because completed Phase 3 references "Phase 5" by number and renumbering would corrupt the executed record. **Execution order: this phase runs BEFORE Phase 5 (Final Verification)** — B1 blocks Phase 5's manual golden-path test (tenant create with default timezone currently fails Mongoose validation).

**Review findings being fixed (severity tags from the review):**

- **BLOCKING B1** — `Intl.supportedValuesOf("timeZone")` does NOT contain `"UTC"` (verified Node 22; V8 returns canonical location zones only), so the Mongoose timezone validator in `apps/base-app/src/data/models/Tenants.model.ts:66-72` rejects the config's own `defaultValue: "UTC"` → tenant create/update with the default TZ fails. Also: per-call 418-element array rebuild, `TypeError` on runtimes lacking ES2023 `supportedValuesOf`, and model/helper logic duplication.
- **MAJOR M1** — SSR-unsafe render-time `navigator.languages` read in `apps/base-app/src/app/dashboard/workspaces/new/page.tsx:38-52` (`?? []` does not guard an undeclared `navigator`; ReferenceError on Node <21.2).
- **MAJOR M2** — supported lists duplicated: language ×5 (`page.tsx:12`, `tenants.ts` create + update options, model enum, `packages/i18n/src/supportedLocales.ts`); timezone ×3 (`page.tsx:13-28`, `tenants.ts:192-207`, `tenants.ts:400-415`).
- **MAJOR M3 (USER DECISION, 2026-06-09)** — Spanish market is **Argentina only** for now: add exactly `America/Argentina/Buenos_Aires` to `TENANT_TIMEZONES` (no other LatAm zones).
- **MAJOR M4** — `detectBrowserLanguage` is case-sensitive (`packages/helpers/src/detectBrowserLocale.ts:41-42`): `["ES"]` → `"en"`. Needed before the pre-auth Accept-Language plan consumes it.
- **MAJOR M5** — `detectBrowserLanguage` was never documented in `packages/helpers/README.md` (plan line ~310 promised it; only `resolveTenantTimezone` was added). New helpers from this phase need documenting too.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/dateHelpers.ts` (or new sibling `timezones.ts`) | (B1) Add and export `isValidIanaTimezone(tz: string): boolean` — `try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true } catch { return false }` with a module-level `Map` memo. Rewire `resolveTenantTimezone` to use it (replacing `supportedValuesOf`). (M3) Add `export const TENANT_TIMEZONES = [...] as const` — existing curated list + `America/Argentina/Buenos_Aires` only. Re-export both from root `index.ts` |
| modify | `apps/base-app/src/data/models/Tenants.model.ts` | (B1) Replace the `supportedValuesOf` validator with `isValidIanaTimezone` from `@moix197/helpers`. (M2) Derive `language` enum from `SUPPORTED_LOCALES` |
| modify | `packages/helpers/src/detectBrowserLocale.ts` | (M1) Add and export `detectBrowserTimezone(supported: readonly string[]): string` with `typeof navigator === "undefined"` / `typeof Intl` try-catch guards inside, returning `"UTC"` on any failure. (M4) `detectBrowserLanguage`: `const primary = lang.toLowerCase().split("-")[0]`. (minor) Null-safe iteration (`navigatorLanguages ?? []` inside the helper) so the JSDoc fallback claim is true |
| modify | `packages/i18n/src/supportedLocales.ts` | (minor) `export const SUPPORTED_LOCALES = ["en","es"] as const`; derive `export type Locale = (typeof SUPPORTED_LOCALES)[number]` so the type can't drift from the array |
| modify | `apps/base-app/src/app/dashboard/workspaces/new/page.tsx` | (M1, M2) Delete local language/timezone list literals; import `SUPPORTED_LOCALES` from `@moix197/i18n` (already imported package) and `TENANT_TIMEZONES`, `detectBrowserTimezone`, `detectBrowserLanguage` from `@moix197/helpers`. Page reduces to one `useMemo` calling pure helpers; drop caller-side `?? []` guard (now inside the helper) |
| modify | `apps/base-app/src/data/config/tenants.ts` | (M2) Build language options ONCE at module level from `SUPPORTED_LOCALES` and timezone options ONCE via `TENANT_TIMEZONES.map(tz => ({ value: tz, name: { en: tz, es: tz } }))`; reuse in both `forms.create` and `forms.update`. (minor) Drop `defaultValue` from the UPDATE-form copies of `language`/`timezone` (keep on create) so legacy tenants aren't silently backfilled on unrelated settings saves — preserves "never set" for resolver fallback |
| modify | `packages/i18n/server.ts` | (minor) Add `import "server-only";` |
| modify | `packages/db/server/crud.ts` | (minor) Add `runValidators: true` to `findOneAndUpdateInDb` (~lines 279-283) — pre-existing gap, cheap close |
| modify | `packages/helpers/README.md` | (M5) Document `detectBrowserLanguage`, `detectBrowserTimezone`, `isValidIanaTimezone`, `TENANT_TIMEZONES` in the API/Available Methods section |
| create | `packages/helpers/src/__tests__/isValidIanaTimezone.test.ts` | Unit tests for the new validator helper |
| create | `packages/helpers/src/__tests__/detectBrowserTimezone.test.ts` | Unit tests for the new detection helper |
| modify | `packages/helpers/src/__tests__/resolveTenantTimezone.test.ts` | Regression + edge-case additions (B1) |
| modify | `packages/helpers/src/__tests__/detectBrowserLanguage.test.ts` | Case-insensitivity + null-safety additions (M4) |
| modify | `packages/i18n/src/__tests__/resolveTenantLanguage.test.ts` | Edge-case additions |

**Steps:**

- [x] (B1) Add `isValidIanaTimezone(tz: string): boolean` to `@moix197/helpers` (`packages/helpers/src/dateHelpers.ts` or new `timezones.ts`): `DateTimeFormat` probe with module-level `Map` memo. Export from root `index.ts`. — implemented in NEW `packages/helpers/src/timezones.ts`, re-exported from root `index.ts`.
- [x] (B1) Rewire `resolveTenantTimezone` in `packages/helpers/src/dateHelpers.ts` to use `isValidIanaTimezone` instead of `Intl.supportedValuesOf('timeZone').includes(...)`. Guard non-string/empty input → `"UTC"`.
- [x] (B1) Replace the Mongoose validator in `apps/base-app/src/data/models/Tenants.model.ts` with `(v: string) => !v || isValidIanaTimezone(v)` — single shared implementation, no `supportedValuesOf`.
- [x] (M3) Add `export const TENANT_TIMEZONES = [...] as const` to `@moix197/helpers` — the existing curated list plus exactly `America/Argentina/Buenos_Aires` (USER DECISION: Argentina-only Spanish market for now; no other LatAm zones). — 15 zones total.
- [x] (M4 + minor) In `packages/helpers/src/detectBrowserLocale.ts`: lowercase-normalize before region strip (`lang.toLowerCase().split("-")[0]`) and make iteration null-safe (`navigatorLanguages ?? []` inside the helper).
- [x] (M1) Add `detectBrowserTimezone(supported: readonly string[]): string` to `packages/helpers/src/detectBrowserLocale.ts` — all `navigator`/`Intl` access guarded inside (`typeof` checks + try-catch), returns detected zone if in `supported`, else `"UTC"`.
- [x] (minor) In `packages/i18n/src/supportedLocales.ts`: `as const` array + derived `Locale` type. — DEVIATION (justified): public `SUPPORTED_LOCALES` kept typed `readonly string[]` (a bare `as const` tuple breaks `.includes(string)` typechecks in out-of-scope i18n files); it derives from a private `as const` `LOCALE_VALUES` literal, and `Locale = (typeof LOCALE_VALUES)[number]` — type and runtime cannot drift. Remediation round additionally consolidated the duplicate hand-written `Locale` union in `context.ts` to import/re-export this canonical type; barrel exports `Locale` once from `supportedLocales`.
- [x] (M1, M2) Refactor `apps/base-app/src/app/dashboard/workspaces/new/page.tsx`: delete local list literals (lines 12-28) and the render-time `navigator.languages` read; import `SUPPORTED_LOCALES` from `@moix197/i18n` and `TENANT_TIMEZONES` + both detect helpers from `@moix197/helpers`; reduce to one `useMemo` calling the pure helpers; drop the caller-side `?? []` guard. — uses SSR-safe `globalThis.navigator?.languages` (reviewer-assessed: meets intent).
- [x] (M2) Call `mcp__timioo__get_config_api` on `tenants` BEFORE editing `tenants.ts` (project rule — authoritative top-level shape contract).
- [x] (M2 + minor) In `tenants.ts`: build the language options array once at module level from `SUPPORTED_LOCALES` and the timezone options array once via `TENANT_TIMEZONES.map(tz => ({ value: tz, name: { en: tz, es: tz } }))`; reuse both in `forms.create` and `forms.update`. Drop `defaultValue` from the UPDATE-form copies only (keep on create).
- [x] (M2) Derive the `language` enum in `Tenants.model.ts` from `SUPPORTED_LOCALES` instead of a literal `["en","es"]`.
- [ ] (minor) Add `import "server-only";` to `packages/i18n/server.ts`. — SKIPPED (justified, reviewer-accepted): `server-only` package is not installed anywhere in the monorepo; adding it requires `packages/i18n/package.json` + lockfile edits (out of this phase's scope). FOLLOW-UP: `npm i server-only -w @moix197/i18n` + add the import. Mitigation today: `server/als.ts` imports `node:async_hooks`, which fails a client build loudly.
- [x] (minor) Add `runValidators: true` to `findOneAndUpdateInDb` in `packages/db/server/crud.ts:279-283`. — note (reviewer watch item): this is global to all categories; update validators only run on `$set` paths, low risk, watch for legacy-doc update failures.
- [x] Write/extend all test files listed in the Tests table below.
- [x] Call `mcp__timioo__validate_config` on `tenants` after editing (project rule). — ok, 0 errors / 0 warnings.
- [x] (M5) Update `packages/helpers/README.md` API section: `detectBrowserLanguage`, `detectBrowserTimezone`, `isValidIanaTimezone`, `TENANT_TIMEZONES`.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/isValidIanaTimezone.test.ts` | `"UTC"` → true; `"Etc/GMT+5"` → true; `"America/Argentina/Buenos_Aires"` → true; `"Fake/Zone"` → false; `""` → false; memoization does not change results (repeat calls identical) |
| modify | `packages/helpers/src/__tests__/resolveTenantTimezone.test.ts` | Additions: null/undefined tenant → `"UTC"`; `""` → `"UTC"`; `"Etc/GMT+5"` returned as-is (B1 regression); non-string value → `"UTC"` |
| modify | `packages/i18n/src/__tests__/resolveTenantLanguage.test.ts` | Additions: null/undefined tenant → `"en"`; `""` → `"en"`; `"ES"` → `"en"`; `"es-MX"` → `"en"`; non-string value → `"en"` |
| modify | `packages/helpers/src/__tests__/detectBrowserLanguage.test.ts` | Additions: `["ES"]` → `"es"` (post-M4); null/undefined languages → `"en"`; `[""]`; malformed `["-", "es-"]`; supported `[]` → `"en"`; preference order `["en-GB","es"]` + `["es","en"]` → `"en"` |
| create | `packages/helpers/src/__tests__/detectBrowserTimezone.test.ts` | Returns `"UTC"` when `navigator`/`Intl` unavailable (mocked); detected zone in `supported` → zone; detected zone not in `supported` → `"UTC"` |

> Note on model-validator coverage: the Mongoose `timezone` validator's behavior is covered **indirectly** via the `isValidIanaTimezone` unit tests (the validator delegates to that helper) — model tests live outside `packages/` per repo convention, so no direct model test is added. Stated explicitly per review requirement.

**Verification:**

- [x] `npx turbo run test --filter=helpers --filter=i18n` passes (use npm/npx, NOT pnpm) — all new and modified cases green — ran as `--filter=@moix197/helpers --filter=@moix197/i18n`: helpers 456 pass / 26 files, i18n 1161 pass / 17 files
- [x] `mcp__timioo__validate_config` called on `tenants` after editing — clean result (0 errors / 0 warnings)
- [x] No top-level config key added/removed → `categoryConfigMetaSchema.ts` unchanged (options arrays and `defaultValue` removal touch existing keys only; if wrong, update it and run `npx turbo run test --filter=mcp-server`)
- [x] Manual golden-path: create a workspace in the browser with the **default** timezone (`"UTC"`) — create succeeds (B1 regression check) — verified in Phase 5 manual golden-path test (also smoke-verified via tsx: model accepts `UTC`/`America/Argentina/Buenos_Aires`, rejects `Fake/Zone`/`fr`)
- [x] Single-source confirmed by grep: no remaining literal language/timezone list duplicates in `page.tsx`, `tenants.ts`, or `Tenants.model.ts` (reviewer grep: zero remaining `supportedValuesOf` outside comments/test names)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (exceptions noted inline: `server-only` skipped/justified; browser golden-path deferred to Phase 5)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — N/A under `/execute-prd` (in-loop code-review subagent)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A under `/execute-prd`
- [x] Code-reviewer agent has verified this phase — verdict: green (1 remediation round: `Locale` type consolidation; declined: `runValidators` watch item)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — `Locale` consolidation + `server-only` deviation noted in Steps above
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/helpers/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(tenants): resolve code-review findings — UTC timezone validator, SSR-safe detection, single-sourced locale/timezone lists` — commit `4bcf7bd` (amended)
- [x] Phase marked complete

**Independent orchestrator review (post-Fable, 2026-06-09):** `/execute-prd` ran an independent `code-reviewer` pass over the three Fable-authored commits (`4bcf7bd`, `942d13b` db `getTenantsForUser` projection, `2014cd7` plan). Verdict **green**, no blocking findings. Orchestrator re-ran `validate_config` on `tenants` → clean (0/0, high confidence). A-strict scope grep → clean (zero resolver call-sites in feature code). Two nits remediated in commit **`a037e0b`** (re-reviewed green):
1. `Tenants.model.ts` imported `SUPPORTED_LOCALES` from the `@moix197/i18n` root barrel (re-exports `"use client"` modules) → switched to a new server-safe `@moix197/i18n/supportedLocales` subpath export (added to `packages/i18n/package.json`).
2. `getTenantsForUser` projection (942d13b) was untested → added `packages/db/src/__tests__/getTenantsForUser.test.ts` (6 tests, via `joinDocuments` DI seam). Tests: db 18 / helpers 456 / i18n 1161 — all green.
Outstanding watch items for Phase 5: `runValidators: true` is global to all categories (legacy-doc update risk); `server-only` import still deferred (package not installed).

---

### Phase 5: Final Verification

**Mode:** hil

**Overall success criteria:**

- Both `language` and `timezone` fields appear on tenant create and update forms and persist correctly to the database.
- Write-time validation is confirmed: `language` rejects values outside `["en","es"]`; `timezone` rejects non-IANA strings via Mongoose custom validator.
- Browser preselect works on the create form; update form shows stored values.
- `resolveTenantLanguage(tenant)` and `resolveTenantTimezone(tenant)` are exported from their respective packages, unit-tested, and return correct fallbacks.
- `detectBrowserLanguage` is exported from `@moix197/helpers` and unit-tested.
- `validate_config` passes on the final state of `tenants.ts`.
- All resolver and helper unit tests are green.
- RBAC: tenant `update` is owner + `system.user` + `weddings.admin` + `weddings.editor` (broader than owner) — verified in Phase 1; per-field owner-tightening of `language`/`timezone` was DEFERRED as an explicit decision (2026-06-09) to a future RBAC plan. The new fields inherit the existing category-level `tenants:update` gate; no new exposure. APPROVED as-is.
- No consumption wiring exists (confirmed by grep — no call sites to `resolveTenantLanguage` or `resolveTenantTimezone` outside their test files and their own package exports).
- Follow-up integration plan exists and is seeded.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in this plan file
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — N/A: review run in-session via code-reviewer subagent (execute-prd loop)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A: in-session subagent review
- [x] Code-reviewer agent reviews the entire change end-to-end — per-phase green throughout
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] `npx turbo run test --filter=i18n` and `npx turbo run test --filter=helpers` both pass — i18n 1161, helpers 462
- [x] `mcp__timioo__validate_config` called on `tenants` — clean result (0 errors / 0 warnings)
- [x] No top-level config key was added/removed (confirmed in Phase 1/2) — `categoryConfigMetaSchema.ts` unchanged
- [x] No CLAUDE.md invariants violated (auth pattern, db helpers, validation, tenantId in all fixtures)
- [x] Manual golden-path test: create a tenant with non-default language/timezone → persists; update it → persists new values; update form loads stored values; create form preselects browser values
- [x] Manual edge-case test: create a tenant without setting language/timezone → resolvers return `"en"` and `"UTC"` respectively
- [x] Manual write-validation test: attempt to save a tenant with `language: "fr"` → rejected by Mongoose; attempt to save `timezone: "Fake/Zone"` → rejected by Mongoose custom validator
- [x] Grep confirms zero call sites to `resolveTenantLanguage`/`resolveTenantTimezone` outside their own package and test files
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `resolveTenantLanguage` exported from `@moix197/i18n/server` | `packages/i18n/README.md` — API/Available Methods section |
| `resolveTenantTimezone` exported from `@moix197/helpers` | `packages/helpers/README.md` — API/Available Methods section |
| `detectBrowserLanguage` exported from `@moix197/helpers` | `packages/helpers/README.md` — API/Available Methods section |
| `detectBrowserTimezone`, `isValidIanaTimezone`, `TENANT_TIMEZONES` exported from `@moix197/helpers` | `packages/helpers/README.md` — API/Available Methods section (Phase 6) |

Documentation is added as a step within each relevant phase (Phase 1, Phase 2, Phase 3, and Phase 6 respectively).

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `resolveTenantLanguage` — present value, missing fallback, unsupported-value fallback | `packages/i18n/src/__tests__/resolveTenantLanguage.test.ts` |
| Phase 2 | `resolveTenantTimezone` — valid IANA, missing→UTC, invalid→UTC, explicit UTC | `packages/helpers/src/__tests__/resolveTenantTimezone.test.ts` |
| Phase 3 | `detectBrowserLanguage` — region stripping, no-match fallback, empty input | `packages/helpers/src/__tests__/detectBrowserLanguage.test.ts` |
| Phase 4 | No testable logic — planning skill invocation only | N/A |
| Phase 6 | `isValidIanaTimezone` — UTC/Etc-GMT/Buenos_Aires true, fake/empty false, memoization | `packages/helpers/src/__tests__/isValidIanaTimezone.test.ts` |
| Phase 6 | `detectBrowserTimezone` — no-globals fallback, supported match, unsupported→UTC | `packages/helpers/src/__tests__/detectBrowserTimezone.test.ts` |
| Phase 6 | `resolveTenantTimezone` edge cases — null tenant, empty, `Etc/GMT+5` regression, non-string | `packages/helpers/src/__tests__/resolveTenantTimezone.test.ts` (additions) |
| Phase 6 | `resolveTenantLanguage` edge cases — null tenant, empty, `"ES"`, `"es-MX"`, non-string | `packages/i18n/src/__tests__/resolveTenantLanguage.test.ts` (additions) |
| Phase 6 | `detectBrowserLanguage` — case-insensitivity, null-safety, malformed tags, preference order | `packages/helpers/src/__tests__/detectBrowserLanguage.test.ts` (additions) |

---

## Human Summary

**What:** Adds two optional fields — `language` and `timezone` — to the tenant settings, surfaced on both create and update forms. Backed by two pure resolver helpers that other packages will call to look up the tenant's preference.

**Why:** Outbound emails and date displays are currently hardcoded to English and a fixed timezone. Storing these preferences on the tenant is the prerequisite that unlocks proper localization in follow-up plans.

**How the phases connect:**
- Phase 1 opens with an RBAC gate — confirms `tenants.update` is owner-only before any field is exposed. Then ships the `language` field end-to-end with its resolver — usable and testable on its own.
- Phase 2 ships the `timezone` field end-to-end with its resolver and write-time IANA validation.
- Phase 3 adds the UX polish of browser-detected defaults on the create form, including a pure `detectBrowserLanguage` helper with unit tests.
- Phase 4 spawns the follow-up integration plan so consumption wiring can be planned cleanly.
- Phase 5 is the final end-to-end verification gate.

**End result:** Two tenant settings stored in the DB, write-time validated, exposed via config-driven forms, and readable via zero-dependency helper functions. No email or display code changes yet — those are intentionally deferred.

**Key trade-offs:**
- `language` uses Mongoose `enum: ["en","es"]` — enum is the write-time gate and is exhaustive enough to enumerate.
- `timezone` uses a Mongoose custom validator (`Intl.supportedValuesOf('timeZone').includes(v)`) instead of enum — the IANA list is too large and changes across Node versions; the validator is the authoritative write-time gate.
- Resolver fallbacks (`"en"` / `"UTC"`) remain as defense-in-depth for pre-validator documents, not as the primary guard.
- `resolveTenantLanguage` goes in `@moix197/i18n/server` (not helpers) to co-locate with `SUPPORTED_LOCALES` and enforce the no-client-import rule.
- `detectBrowserLanguage` is a pure helper in `@moix197/helpers` — the `navigator.languages` read stays in the component layer; only the narrowing logic is extracted and tested.
- RBAC is verified before field exposure (Phase 1, Step 1), not after shipping — a correctness gate, not a retrospective audit.
- Browser preselect is purely a UI nicety — it does NOT change the data-layer fallback, which remains `"en"` / `"UTC"` at the resolver level.
