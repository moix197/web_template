# Plan: Localize In-App Notifications by Tenant Language

**Created:** 2026-06-12
**Branch:** feat/tenant-language-notifications
**Status:** not started

## Context

QA bug: creating a new project/task fires an English in-app notification even when the tenant's language is "es". The `sendNotification` lifecycle hook runner (`addValuesFromConfig.ts` L553-601) queues a payload to Redis with zero locale resolution. The worker (`notificationWorker.ts` `processNotificationJob` L129-219) interpolates title/message to final plain strings and inserts `NotificationRecord[]` into the `notifications` collection — this is the single correct localization point because the realtime-server relays stored strings verbatim over websocket, and the frontend renders them verbatim.

This plan is the sibling of the completed `wire-tenant-language-emails` plan, which deliberately excluded the `sendNotification` pipeline. It follows the same `translateString` + `resolveTenantLocaleById` primitive pair and introduces one reusable shared helper (`localizeFieldsForTenant`) that both the worker and the existing sendEmail inline block will consume.

## Risk: medium

## Dependencies & Risks

- `resolveTenantLocaleById` hits the database; must not be imported into `@moix197/i18n` (db-free). Helper lives in `@moix197/server-helpers` — dependency direction is safe.
- `translateString` receives a plain string → returns it unchanged (no-op), so existing en-only configs and any config not yet converted are backward-compatible.
- Config `{en,es}` value changes are in-place (no new top-level key), so `categoryConfigMetaSchema.ts` does NOT need updating and the MCP meta-schema test suite does NOT need to run. This is intentional — state changes to field values are not schema-level changes.
- Phase 4 (DRY refactor of sendEmail inline block) must keep the existing `sendEmailActionRunner.i18n.test.ts` green; no behavior change is introduced.
- Commented-out hooks in `comments.ts` and `wedding_videography_tasks.ts` are localized preemptively. They will be inert until un-commented by a future change — localizing now is zero-risk.
- Worker DI (`models`, `addItemToDb`, `checkIfItemExistsOnDb`) is injected at L134-135 — helper can receive the same deps without touching the DI boundary.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name (`feat/tenant-language-notifications`) and base ref (`develop`) with the user
- [ ] Run `git-wt create feat/tenant-language-notifications --from develop --local`
- [ ] Verify worktree is active and on the correct branch
- [ ] Confirm the new worktree has its own `.env.local` (see memory: pre-existing worktrees need manual port fix)

---

### Phase 1: Add `localizeFieldsForTenant` helper to `@moix197/server-helpers`

**Risk:** low
**Mode:** afk
**Type:** backend
**Vertical-slice exception:** Pure infrastructure prerequisite — every downstream phase (worker wiring, DRY sendEmail refactor) depends on this helper. Justified as the one allowed thin-infra phase per the plan spec. Phase 2 is the first user-exercisable slice.
**Success criteria:** Unit tests pass proving: es-tenant → Spanish strings returned, en-tenant/plain-string → unchanged passthrough, missing/undefined fields handled defensively (including `tenantId` unresolvable → falls back to "en" via `resolveTenantLocaleById` default), `resolveTenantLocaleById` called exactly once per invocation. Helper is exported from the package public API.
**Commit message:** `feat(server-helpers): add localizeFieldsForTenant reusable i18n helper`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/server-helpers/src/localizeFieldsForTenant.ts` | New helper: resolves tenant locale once, maps over specified fields calling `translateString`, returns new object (no mutation), defensive on missing/undefined fields |
| modify | `packages/server-helpers/src/index.ts` | Export `localizeFieldsForTenant` |
| create | `packages/server-helpers/src/__tests__/localizeFieldsForTenant.test.ts` | Unit tests with DI mocks |

**Steps:**

- [x] Call MCP `search_helpers` to confirm no existing helper covers this before writing
- [x] Create `packages/server-helpers/src/localizeFieldsForTenant.ts`:
  - Signature: `localizeFieldsForTenant<T extends Record<string, unknown>>(payload: T, fields: (keyof T)[], tenantId: string, deps: { getDataFromDb: ..., models: ... }): Promise<T>`
  - Call `resolveTenantLocaleById(tenantId, deps)` once and capture the locale
  - For each field in `fields`: if `payload[field]` is `undefined`/missing, leave it unchanged; otherwise replace with `translateString(payload[field] as string | {en: string; es: string}, locale)`
  - Return a new object (`{ ...payload, ...translatedFields }`) — no mutation
- [x] Export `localizeFieldsForTenant` from `packages/server-helpers/src/index.ts`
- [x] Write unit tests in `packages/server-helpers/src/__tests__/localizeFieldsForTenant.test.ts`:
  - es-tenant: `{ en: "Hello", es: "Hola" }` value → `"Hola"` returned
  - en-tenant: `{ en: "Hello", es: "Hola" }` value → `"Hello"` returned
  - plain string (either locale): value returned unchanged (backward-compat no-op)
  - undefined field in `fields` list: field left as-is, no throw
  - `resolveTenantLocaleById` called exactly once regardless of field count
  - returned object is a new reference (not the same object as input)
  - `tenantId` unresolvable (DB returns null/undefined): `resolveTenantLocaleById` falls back to `"en"` (its own default), result is the `en` string — notification still sends, no throw
  - locale object missing the resolved locale key (e.g., `{ en: "Hello" }` with locale `"es"`): `translateString` falls back to `en` string — no throw, graceful degradation
  - `expect.objectContaining()` for all call assertions; fixtures include `tenantId`

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/server-helpers/src/__tests__/localizeFieldsForTenant.test.ts` | es/en locale resolution, plain-string passthrough, undefined-field defensive, single DB call, immutability |

- [x] Update `packages/server-helpers/README.md` API/Methods section: add `localizeFieldsForTenant` with signature, params, return type, and a usage example showing both the es-tenant and plain-string cases

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=server-helpers`
- [x] No new config top-level key added — `categoryConfigMetaSchema.ts` NOT touched (correct)
- [x] `localizeFieldsForTenant` visible in `packages/server-helpers/src/index.ts` exports
- [x] `packages/server-helpers/README.md` updated with `localizeFieldsForTenant` API entry

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(server-helpers): add localizeFieldsForTenant reusable i18n helper`
- [ ] Phase marked complete

---

### Phase 2: Wire helper into notification worker + convert first two configs (vertical slice)

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** QA creates a task/project in an es-tenant and sees the Spanish in-app notification in the dropdown and over websocket. The English notification is unchanged in an en-tenant. This is the end-to-end acid test for the entire pipeline.
**Commit message:** `feat(notifications): localize in-app notifications by tenant language`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/server-helpers/src/workers/notificationWorker.ts` | Call `localizeFieldsForTenant(payload, ['title', 'message'], tenantId, deps)` before `buildNotifications` at L167; use the returned (new) payload for interpolation |
| modify | `apps/base-app/src/data/config/wedding_videography_tasks.ts` | Convert afterNew L233-248 title/message to `{en,es}` objects; localize active `notifyVideographers` hook (afterNew, roles:videographer) and commented `membershipNotifications` block preemptively |
| modify | `apps/base-app/src/data/config/interests.ts` | Convert afterNew L88-103, afterUpdate accepted L163-182, afterUpdate declined L186-205 to `{en,es}` objects |

**Steps:**

- [x] Call MCP `explain_category` on `wedding_videography_tasks` and `interests` before touching either config
- [x] In `notificationWorker.ts`, import `localizeFieldsForTenant` from `@moix197/server-helpers`
- [x] Before the `buildNotifications` call (~L167), add:
  ```ts
  const localizedPayload = await localizeFieldsForTenant(
    notifConfig,
    ['title', 'message'],
    enrichedData.tenantId,
    { getDataFromDb: deps.getDataFromDb, models: deps.models }
  );
  ```
  Pass `localizedPayload` (not `notifConfig`) into `buildNotifications`. **Order is critical: translate first (convert `{en,es}` object → locale string), then `interpolateWithEmptyFallback` runs inside `buildNotifications`. Never interpolate before translating — tokens like `{title}` would be embedded in the `{en,es}` selection string and lost.** `localizeFieldsForTenant` must receive the raw `{en,es}` object so `translateString` can pick the locale string; interpolation runs after, inside `buildNotifications`, on the already-resolved plain string.
- [x] **Inline-fallback coverage:** `processNotificationJob` is called both (a) from the BullMQ queue worker and (b) directly from the sendNotification runner when Redis is unavailable (inline path). Because localization is wired at the `processNotificationJob` level — not at the queue-enqueue step — both paths are covered by this single placement. No additional change is needed for the inline fallback. Confirm this by tracing the inline fallback call site and asserting it calls `processNotificationJob` directly.
- [x] Convert `wedding_videography_tasks.ts` afterNew hook (L233-248):
  - `title`: `{ en: "New Task Created", es: "Nueva tarea creada" }`
  - `message`: `{ en: "A new task '{title}' was added to the project", es: "Se agregó una nueva tarea '{title}' al proyecto" }`
  - Convert active `notifyVideographers` hook (roles:videographer): `title: { en: "New Task Available", es: "Nueva tarea disponible" }`, `message: { en: "Check out this {kind} - {subkind} task: {title}", es: "Revisa esta tarea de {kind} - {subkind}: {title}" }`
  - Localize commented `membershipNotifications` block preemptively: `title: { en: "Task Access Granted", es: "Acceso a tarea otorgado" }`, `message: { en: "You've been added to task: {title}", es: "Se te agregó a la tarea: {title}" }`
- [x] Convert `interests.ts` three hooks:
  - afterNew L88-103: `title: { en: "New Application Received", es: "Nueva solicitud recibida" }`, `message: { en: "{userDisplay.name} applied for your task", es: "{userDisplay.name} aplicó a tu tarea" }`
  - afterUpdate accepted L163-182: `title: { en: "Application Accepted!", es: "¡Solicitud aceptada!" }`, `message: { en: "Your application has been accepted", es: "Tu solicitud ha sido aceptada" }`
  - afterUpdate declined L186-205: `title: { en: "Application Update", es: "Actualización de solicitud" }`, `message: { en: "Your application was not accepted this time", es: "Tu solicitud no fue aceptada esta vez" }`
- [x] Verify interpolation tokens (`{userDisplay.name}`, `{title}`) are verbatim in both en and es strings
- [x] Run `validate_config` on both touched configs
- [x] Write/extend worker tests in `packages/server-helpers/src/__tests__/processNotificationJob.test.ts`:
  - es-tenant fixture: assert `addItemToDb` called with Spanish title/message (post-interpolation — verify token `{title}` was substituted into the Spanish string, not left as literal)
  - en-tenant fixture: assert `addItemToDb` called with English title/message (unchanged)
  - `tenantId` present in every fixture; use status values from `statusTypes.ts` for any status fields in fixtures
  - `localizeFieldsForTenant` mock verifies it is called with `['title', 'message']` and correct `tenantId`; use `expect.objectContaining()` for call assertions
  - Assert `addItemToDb` NOT called when `localizeFieldsForTenant` throws (error path)
  - Token-survival assertion: es-tenant with `{title}` token in message → interpolated Spanish output contains the resolved title value, not the literal token string (confirms translate-then-interpolate order)

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/server-helpers/src/__tests__/processNotificationJob.test.ts` | Worker calls helper; es-tenant gets Spanish; en-tenant unchanged; no insert on helper throw |

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=server-helpers`
- [x] MCP `validate_config` called on `wedding_videography_tasks` and `interests` — no errors
- [x] No `categoryConfigMetaSchema.ts` change (in-place value change, not a new top-level key — correct)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(notifications): localize in-app notifications by tenant language`
- [ ] Phase marked complete

---

### Phase 3: Convert remaining three configs to `{en,es}`

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** All in-app notifications across comments, incomingEmails, and memberships configs are localized. An es-tenant user who receives a mention, email-arrival, or membership notification sees Spanish. `validate_config` passes on all three configs.
**Commit message:** `feat(config): localize remaining sendNotification hooks to {en,es}`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/comments.ts` | Convert active afterNew L40-55 and commented hook L21-38 to `{en,es}` |
| modify | `apps/base-app/src/data/config/incomingEmails.ts` | Convert afterNew L353-368 to `{en,es}` |
| modify | `apps/base-app/src/data/config/memberships.ts` | Convert afterNew L79-112 to `{en,es}` |

**Steps:**

- [ ] Call MCP `explain_category` on `comments`, `incomingEmails`, and `memberships` before editing
- [ ] Convert `comments.ts` active afterNew L40-55:
  - `title: { en: "You were mentioned", es: "Te mencionaron" }`
  - `message: { en: "{createdByDisplay.name} mentioned you in a comment", es: "{createdByDisplay.name} te mencionó en un comentario" }`
  - Repeat for commented-out hook L21-38 (same strings, preemptive)
- [ ] Convert `incomingEmails.ts` afterNew L353-368:
  - `title: { en: "New Email Received", es: "Nuevo correo recibido" }`
  - `message: { en: "New email from {from.email}: {subject}", es: "Nuevo correo de {from.email}: {subject}" }`
- [ ] Convert `memberships.ts` afterNew L79-112:
  - `title: { en: "Access Granted", es: "Acceso otorgado" }`
  - `message: { en: "You've been granted access to: {title}", es: "Se te ha otorgado acceso a: {title}" }`
- [ ] Verify all interpolation tokens (`{createdByDisplay.name}`, `{from.email}`, `{subject}`, `{title}`) are verbatim in both locale strings
- [ ] Run `validate_config` on all three configs
- [ ] Add data-driven test cases in `processNotificationJob.test.ts` — one fixture per config shape:
  - `comments` payload (es-tenant): assert Spanish output contains interpolated `createdByDisplay.name` value, not the literal token
  - `incomingEmails` payload (es-tenant): assert `{from.email}` and `{subject}` tokens are interpolated into the Spanish string
  - `memberships` payload (es-tenant): assert `{title}` token is interpolated into the Spanish string
  - All fixtures include `tenantId`; all status fields use values from `statusTypes.ts`; use `expect.objectContaining()` for assertions

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/server-helpers/src/__tests__/processNotificationJob.test.ts` | es-tenant gets es strings for comments / incomingEmails / memberships payloads; interpolation tokens survive translation |

**Verification:**

- [ ] Automated tests pass: `npx turbo run test --filter=server-helpers`
- [ ] MCP `validate_config` called on `comments`, `incomingEmails`, `memberships` — no errors
- [ ] No `categoryConfigMetaSchema.ts` change (in-place value change — correct)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(config): localize remaining sendNotification hooks to {en,es}`
- [ ] Phase marked complete

---

### Phase 4: DRY — refactor sendEmail inline block to consume `localizeFieldsForTenant`

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** The sendEmail inline block in `addValuesFromConfig.ts` (~L405-434) no longer contains its own `resolveTenantLocaleById` + `translateString` calls; it delegates to `localizeFieldsForTenant`. **No behavior change is introduced** — this is a pure structural refactor; the pre-existing `sendEmailActionRunner.i18n.test.ts` (already green before this phase) must stay green after it, which is the mechanical verification that behavior is unchanged. The helper is proven genuinely shared.
**Commit message:** `refactor(server-helpers): DRY sendEmail locale resolution via localizeFieldsForTenant`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/server-helpers/src/addValuesFromConfig.ts` | Replace inline `resolveTenantLocaleById` + `translateString` block (~L405-434) with `localizeFieldsForTenant(emailPayload, ['subject', 'body'], tenantId, deps)` |

**Steps:**

- [ ] Read `packages/server-helpers/src/addValuesFromConfig.ts` L395-450 to understand exact inline block structure before touching it
- [ ] Replace the inline locale-resolution block with a single `localizeFieldsForTenant` call on `['subject', 'body']` (or whichever fields the inline block currently translates — confirm by reading)
- [ ] Ensure `tenantId` source in the sendEmail branch is the same variable used in the original inline block
- [ ] Remove now-unused local `resolveTenantLocaleById`/`translateString` imports if they are no longer referenced elsewhere in the file (check before removing)
- [ ] Run the full server-helpers test suite to confirm `sendEmailActionRunner.i18n.test.ts` is green

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/server-helpers/src/__tests__/sendEmailActionRunner.i18n.test.ts` | Existing green — must stay green (no new cases needed; behavior unchanged) |

**Verification:**

- [ ] Automated tests pass (including pre-existing i18n test): `npx turbo run test --filter=server-helpers`
- [ ] No behavior change: diff of `addValuesFromConfig.ts` shows only the inline block replaced, not logic added/removed

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `refactor(server-helpers): DRY sendEmail locale resolution via localizeFieldsForTenant`
- [ ] Phase marked complete

---

### Phase 5: Final Verification

**Mode:** hil

**Overall success criteria:**

- Creating a task/project in an es-tenant produces a Spanish in-app notification in the dropdown AND over the websocket realtime channel
- An en-tenant is unaffected (English notifications, no regression)
- All five sendNotification configs (interests, wedding_videography_tasks, comments, incomingEmails, memberships) produce localized notifications
- `sendEmailActionRunner.i18n.test.ts` still green (sendEmail DRY refactor introduced no regression)
- Full `server-helpers` test suite passes
- `packages/server-helpers/README.md` documents `localizeFieldsForTenant` in the API/Methods section

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `npx turbo run test --filter=server-helpers`
- [ ] MCP `validate_config` called on all five touched configs — no errors
- [ ] MCP meta-schema NOT changed (confirmed: no new config top-level key introduced in this plan — `{en,es}` is an in-place value change to existing `title`/`message` fields)
- [ ] No CLAUDE.md invariants violated (auth unchanged, useDashboardData unchanged, addItemToDb pattern unchanged, no raw Mongoose)
- [ ] Live smoke test — es-tenant: create project/task → Spanish notification in dropdown and websocket; create comment mentioning someone → Spanish mention notification; new membership → Spanish access notification; incoming email arrival → Spanish notification
- [ ] Live smoke test — en-tenant: same actions → English notifications, no regression
- [ ] Verify inline-fallback path (Redis unavailable): confirm that when the queue is bypassed the sendNotification runner calls `processNotificationJob` directly and the output notification is still localized (Spanish for es-tenant) — proving worker-level placement covers both the queued and inline paths
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `localizeFieldsForTenant` helper added | `packages/server-helpers/README.md` — API/Methods section; add signature, params, return type, usage example (Phase 1) |
| Worker wired for locale-aware notifications | `packages/server-helpers/README.md` — note in processNotificationJob description that output is tenant-locale-aware (Phase 2) |

Documentation steps are embedded within Phase 1 and Phase 2 respectively, not deferred to a separate phase.

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `localizeFieldsForTenant` — es/en resolution, plain-string passthrough, undefined-field defensive, single DB call, immutability | `packages/server-helpers/src/__tests__/localizeFieldsForTenant.test.ts` |
| Phase 2 | `processNotificationJob` — es-tenant gets Spanish; en-tenant unchanged; helper invoked with correct args; no insert on throw | `packages/server-helpers/src/__tests__/processNotificationJob.test.ts` |
| Phase 3 | Worker with comments/incomingEmails/memberships payloads — es-tenant gets es strings; interpolation tokens survive | `packages/server-helpers/src/__tests__/processNotificationJob.test.ts` |
| Phase 4 | sendEmail DRY refactor — existing i18n test stays green; no new cases needed | `packages/server-helpers/src/__tests__/sendEmailActionRunner.i18n.test.ts` |

---

## Human Summary

**What and why:** The `sendNotification` lifecycle hook pipeline has always stored notification `title` and `message` as plain English strings, regardless of the tenant's configured language. This plan fixes the QA bug by localizing at the worker (the single correct point — websocket and stored record both inherit the already-interpolated strings).

**How the phases connect:**
- Phase 0 creates the isolated worktree so work stays off `develop` until merged.
- Phase 1 adds the reusable `localizeFieldsForTenant` helper — a thin composition of the two existing i18n primitives (`resolveTenantLocaleById` + `translateString`). Justified thin infra slice: everything downstream depends on this.
- Phase 2 is the acid test: wire the helper into the worker and convert the most visible configs (wedding tasks + interests). After this commit, a QA tester with an es-tenant can confirm the fix end-to-end.
- Phase 3 completes coverage for the remaining three configs (comments, incomingEmails, memberships). At the end of this phase, all sendNotification hooks are localized.
- Phase 4 pays down the DRY debt by replacing the sendEmail inline locale block with the same shared helper. No behavior change — proves the helper is genuinely shared infrastructure, not notification-only.
- Phase 5 is manual smoke testing confirming the full pipeline (dropdown, websocket, all tenant scenarios) and final code review.

**End result:** Any tenant with `language: "es"` will receive Spanish in-app notifications. English tenants are unaffected. The `localizeFieldsForTenant` helper is the single canonical pattern for tenant-locale field translation across both the email and notification pipelines.

**Key decisions:**
- Localize at worker (not runner) — single insertion point, both websocket relay and stored record inherit the result.
- `{en,es}` is an in-place config value change — no new top-level config key, no `categoryConfigMetaSchema.ts` update needed.
- Commented-out hooks localized preemptively — zero risk, saves a follow-up PR when they are eventually activated.
- Spanish uses neutral/informal "tú" register, matching existing email i18n precedent.
