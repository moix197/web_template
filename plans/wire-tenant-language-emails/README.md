# Plan: Wire Tenant Language into Outbound Emails

**Created:** 2026-06-10
**Branch:** feat/tenant-language-timezone
**Status:** not started

## Context

The foundation plan (`add-tenant-language-timezone.md`) added `tenant.language`,
`resolveTenantLanguage()`, and `translateString()`. Outbound emails are still
English-only. This plan wires the tenant's language into every send-site so
each tenant's emails render in their configured language.

Scope: language/email only — timezone is explicitly excluded.

## Scope

**In scope:**
- Thin shared helper `resolveTenantLocaleById(tenantId, deps)` in
  `@moix197/server-helpers` (C01) — eliminates repeated "fetch tenant →
  resolveTenantLanguage" at each of the 7 tenant-context send-sites.
- `generateWorkspaceInvite/route.ts` — workspace invite email (C02).
- `interests.ts` afterUpdate — accepted/declined application emails (C03).
- `wedding_videography_tasks.ts` beforeNew — new task email (C04).
- `notifyDisconnected.ts` (gmail package) — gmail disconnect email (C05).
- `subscriptionLifecycle.ts` (payments package) — trial warning + trial expired
  emails (C06).
- `send-magic-link/route.ts` — design spike: investigate pre-auth locale
  approach and coordinate with `plans/preauth-browser-locale.md` (C07, `mode: hil`).
- `scheduledJobs.ts` (mailer package) — daily notification digest and daily
  tasks digest emails (C10). These are standalone `sendCustomEmail` calls, not
  config `sendEmail` actions; the C09 runner fix does NOT cover them.
- Final end-to-end verification (C08, `mode: hil`).

**Out of scope:**
- Timezone wiring (separate follow-up).
- In-app notifications (only email bodies/subjects).
- New mailer API surface — content is resolved to a plain string BEFORE calling
  the mailer; no `locale` param added to `sendEmails`/`sendWorkspaceInviteEmail`/`sendCustomEmail`.
- Per-notification `title`/`message` and per-task `priority`/`status` label
  translations inside digest body HTML — these are user-generated data values,
  not template strings (C10 out-of-scope, deferred).
- `categoryConfigMetaSchema.ts` — no config top-level key is added or removed;
  `subject`/`body` inside existing `sendEmail` action objects are not top-level
  config keys. Confirmed: no meta-schema update needed.

## Architecture decisions

**C00 helper justified:** All 7 tenant-context sites repeat the pattern
`fetch tenant doc → resolveTenantLanguage(tenant)`. Extracting
`resolveTenantLocaleById` to `@moix197/server-helpers` removes real duplication
(7 call-sites), uses `getDataFromDb` (invariant), and is trivially unit-testable
with DI mocks. It is the only shared dependency — all conversion cards (C02–C06)
are parallel after C01 completes.

**Content storage:** `{en, es}` inline objects at each send-site, resolved via
`translateString(content, locale)` from `@moix197/i18n`. No new dictionary
namespace. Config `sendEmail` action `subject`/`body` fields become
`{en, es}` objects; the action runner already calls `translateString` (or will
be verified to do so in each card).

**server-only guard:** `@moix197/i18n/server` (for `resolveTenantLanguage`) and
`@moix197/server-helpers` (for the helper) are backend-only. All 7 sites are
routes, config hooks, or package-level functions — never client components.
Final verification card explicitly checks for accidental client imports.

## How to execute

**Option A — `/execute-prd wire-tenant-language-emails` (recommended).**
The orchestrator runs `/execute-prd wire-tenant-language-emails` inside the
plan worktree. C01 must complete before C02–C06 run (it is the shared
dependency). C02–C06 can run in parallel once C01 is done. C07 and C08 are
`mode: hil` and require orchestrator action.

**Option B — manual parallel sessions.**
Complete C00 and C01 in sequence, then open up to 5 parallel sessions for
C02–C06. C07 and C08 are manual.

## Documentation

| Change | Documentation location |
| --- | --- |
| `resolveTenantLocaleById` added to `@moix197/server-helpers` | `packages/server-helpers/README.md` — API/Available Methods section |

Documentation is added as a step within C01.
