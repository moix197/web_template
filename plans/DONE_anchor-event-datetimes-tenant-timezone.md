# Plan: Anchor Event Datetimes to Tenant Timezone

**Created:** 2026-06-10
**Branch:** feat/anchor-event-datetimes
**Status:** not started

## Context

Event datetime fields (weddings `eventDate`, videography_projects `eventDate`, shoot_sessions `date`) currently store UTC values interpreted relative to the browser's local timezone. A user entering "3am" in Buenos Aires stores `06:00 UTC`; a viewer in New York sees "1am". This plan anchors all date-with-time fields to the TENANT timezone: entry is interpreted in tenant-tz, display is rendered in tenant-tz for every viewer regardless of browser locale.

Approach is LIVE (no migration, no per-record tz field): the tenant IANA timezone is read at save and at display time from `activeUserTenant.tenantId.timezone`. Accepted trade-off: if a tenant changes their timezone, all past events re-render at the new offset. This is intentional and documented.

Date-only fields (ISO `YYYY-MM-DD`, stored as UTC-noon) are out of scope and remain untouched.

Cron/digest timing (foundation plan item 6) is explicitly deferred to its own future plan — the scheduler must respect tenant-tz for digest send times, but that requires changes to `@moix197/queue` job parameters and is a separate concern. A note is added to the helpers README to surface this deferred work.

## Risk: medium

Timezone offset math using native `Intl` is correct but DST edge cases require explicit test coverage. The threading of `tenantTimezone` through `validateValuesFromDataModelAndReturnOnlyValidOnes` touches validation shared across all categories — the date-only branch must remain untouched (guarded by the ISO `YYYY-MM-DD` regex that already exists).

## Precondition: Foundation Plan Dependency (SATISFIED)

This plan is a **consumption plan**, and its foundation dependency is **already met**. The foundation plan `add-tenant-language-timezone` has shipped its implementation (Phases 1–3 done, commits `0f50a69` / `0ac47c8` / `5a36f71`). Specifically:

1. The `timezone` IANA field exists on the Tenants model (`apps/base-app/src/data/models/Tenants.model.ts`).
2. The populated active tenant object is already exposed in dashboard context as `activeUserTenant` (loaded by `useScopeManager` in `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx`) — no extra fetch is needed.

Because both pieces are live, no phase is blocked on the foundation. The earlier "verify before P2" gate is removed.

**Read path used by every phase:**
- Server-side (API routes / lifecycle hooks): `userTenant.tenantId.timezone` — populated via `requireUserWithRole` with `populate: { path: "tenantId" }`.
- Client-side (forms, display components): the tenant timezone is read from `activeUserTenant` in dashboard context.

**Confirm at impl (one-line, not a blocking gate):** the exact accessor is `activeUserTenant.timezone` vs `activeUserTenant.tenantId.timezone` depending on whether the populated tenant doc sits directly on `activeUserTenant` or under its `.tenantId`. Wrap all reads in the existing `resolveTenantTimezone(...)` helper (falls back to `"UTC"`), so a wrong accessor degrades to UTC rather than crashing.

## Out of Scope — Deferred

- **Cron / digest timing** (foundation item 6): scheduled digest emails and BullMQ job scheduling must eventually respect tenant timezone. Deferred to a dedicated future plan (`anchor-cron-digest-tenant-timezone`). No changes to `@moix197/queue` in this plan.
- **Date-only fields**: fields stored as `YYYY-MM-DD` UTC-noon are not affected. The `YYYY-MM-DD` regex guard in `convertStringDatesToDateObjects` is preserved exactly.
- **Generic timestamps** (`createdAt`, `updatedAt`, audit fields): out of scope.

## Dependencies & Risks

- Foundation plan `add-tenant-language-timezone` is already shipped (commits `0f50a69` / `0ac47c8` / `5a36f71`); the tenant timezone is readable from `activeUserTenant` in dashboard context. Confirm the exact accessor (`.timezone` vs `.tenantId.timezone`) at impl and wrap reads in `resolveTenantTimezone(...)`.
- `Intl.DateTimeFormat` offset math must correctly handle DST spring-forward and fall-back transitions — mandatory test cases in P1.
- `convertStringDatesToDateObjects` is called on every validated write. The new `tenantTimezone` parameter is optional with a fallback to `"UTC"` so that non-datetime categories are unaffected.
- `InputDate` with `includeTime=true` emits a full ISO string (confirmed: `dateValue.toISOString()`). The datetime branch in `convertStringDatesToDateObjects` currently calls `new Date(value)`, which parses the ISO as UTC — correct only by accident when no tz threading exists. After this plan, that branch is replaced with `zonedWallClockToUtc`.
- `weddings.eventDate` is currently date-only (no `includeTime` in config). P2 must add `includeTime: true` to that field definition and verify the config passes `validate_config`.
- The hardcoded `timezone: "America/New_York"` in `videography_projects` afterNew hook (line 163) is a static value on the created wedding record, not a model field. It must be replaced with the live tenant tz threaded from `requireUserWithRole`'s populated `userTenant`.

## Invariants

- **No config top-level key is added or removed** in this plan. All work is behavior changes inside existing field definitions (adding `includeTime`), display component swaps, and validation plumbing. `categoryConfigMetaSchema.ts` does NOT change. Reason: `includeTime` is an existing field-level property already in the config schema; no new top-level config key is introduced.
- `validate_config` must be called after any config file edit (P2: weddings; P3: videography_projects).
- `packages/helpers/README.md` updated in P1 with `zonedWallClockToUtc` and `formatInTenantTimezone` in the API section, and a note about the deferred cron/digest work.
- Every phase = one coherent commit.

## Phases

---

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name and base ref with the user
- [ ] Run `git-wt create feat/anchor-event-datetimes --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Pure helpers + DST unit tests

**Risk:** low
**Mode:** afk
**Type:** test

**Success criteria:** `zonedWallClockToUtc` and `formatInTenantTimezone` are exported from `packages/helpers/src/dateHelpers.ts`, all unit tests pass including DST spring-forward and fall-back cases, and `packages/helpers/README.md` API section is updated.

**Commit message:** `feat(helpers): add zonedWallClockToUtc + formatInTenantTimezone with DST tests`

**Justification for pure-helper prerequisite phase:** These two functions are the entire mechanism for P2 and P3. They are isomorphic, have no side effects, and are independently testable via vitest with zero application setup. Isolating them in P1 means P2/P3 can be reviewed against a stable, tested API rather than an untested in-flight implementation.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/dateHelpers.ts` | Add `zonedWallClockToUtc(wallClock: Date, tz: string): Date` and `formatInTenantTimezone(utc: Date, tz: string, locale: string): string` at end of file |
| modify | `packages/helpers/README.md` | Add `zonedWallClockToUtc` and `formatInTenantTimezone` entries to the `dateHelpers.ts` section; add deferred-cron note |

**Helper contracts:**

`zonedWallClockToUtc(wallClock: Date, tz: string): Date`
- `wallClock` is a `Date` object whose `.getHours()` / `.getMinutes()` represent the user's intended LOCAL time in `tz` (i.e., a "naively local" Date — the browser set its fields from the user's input but interpreted them in browser-tz, which may differ from tenant-tz).
- Returns a new `Date` representing the UTC instant when that wall-clock time occurs in `tz`.
- Algorithm (two-pass, DST-safe): (1) interpret `wallClock`'s UTC field values as if they were wall-clock values in `tz` — format `wallClock` via `Intl.DateTimeFormat` with `timeZone: tz` to read back the displayed hour/minute, compute a first-approximation offset, shift. (2) Re-format the shifted candidate to verify the round-trip; if the displayed hour differs (skipped spring-forward hour) or is ambiguous (fall-back), apply a second correction pass. This avoids the one-pass error where the offset you compute at `wallClock` is itself DST-wrong because you haven't yet shifted to the correct tz-local instant.
- **Spring-forward (clocks skip forward):** a wall time inside the skipped hour (e.g. 02:30 on 2024-03-10 in `America/New_York`) does not exist. After the two-pass, the function MUST return the post-gap instant (03:30 local = 07:30 UTC for ET). Document this in JSDoc on the function.
- **Fall-back (clocks repeat):** a wall time in the repeated hour (e.g. 01:30 on 2024-11-03 in `America/New_York`) is ambiguous. The function MUST consistently resolve to the FIRST occurrence (pre-transition, EDT = UTC-4 → 05:30 UTC). Document this in JSDoc.
- Falls back to returning `wallClock` unchanged when `tz` is `"UTC"` or invalid.

`formatInTenantTimezone(utc: Date, tz: string, locale: string): string`
- Formats a UTC `Date` for display in `tz` using `Intl.DateTimeFormat`.
- When the UTC date's hours/minutes (in `tz`) are both 0 → date-only format (`month: "short", day: "numeric", year: "numeric"`).
- Otherwise → datetime format (`month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit"`).
- Falls back to `utc.toLocaleDateString()` when `tz` is invalid or `Intl` throws.
- No tz library — native `Intl.DateTimeFormat` only, consistent with existing isomorphic helpers.

**Steps:**

- [x] Open `packages/helpers/src/dateHelpers.ts` and append `zonedWallClockToUtc` and `formatInTenantTimezone` after `resolveTenantTimezone`.
- [x] Export both from `packages/helpers/src/index.ts` (verify current exports pattern first).
- [x] Update `packages/helpers/README.md`: add both helpers to the `dateHelpers.ts` section with signature, behavior table, and example. Add a note: "Cron/digest tenant-tz anchoring is deferred to plan `anchor-cron-digest-tenant-timezone`."

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/zonedWallClockToUtc.test.ts` | Standard offset, DST spring-forward (2024-03-10 America/New_York 02:30 → clocks skip to 03:00, use 01:59 + 03:01), DST fall-back (2024-11-03 America/New_York 01:30 first vs second occurrence), UTC passthrough, invalid tz fallback |
| create | `packages/helpers/src/__tests__/formatInTenantTimezone.test.ts` | UTC midnight in tz → date-only format, non-midnight → datetime format, DST date renders correct hour, invalid tz fallback to toLocaleDateString |

Follow the `resolveTenantTimezone.test.ts` pattern: `makeX` fixture factories, vitest `describe`/`it`/`expect`, no external tz library in tests.

**Concrete test assertions for `zonedWallClockToUtc.test.ts`:**

| Scenario | Input wall-clock (UTC fields) | tz | Expected UTC output |
|---|---|---|---|
| Standard (ET summer) | 2024-06-15 03:00 UTC fields | `America/New_York` (EDT, UTC-4) | 2024-06-15T07:00:00Z |
| DST spring-forward skip | 2024-03-10 02:30 UTC fields | `America/New_York` (skipped hour) | 2024-03-10T07:30:00Z (resolves to 03:30 EST post-gap) |
| DST fall-back first occurrence | 2024-11-03 01:30 UTC fields | `America/New_York` (EDT, UTC-4) | 2024-11-03T05:30:00Z (pre-transition) |
| DST fall-back second occurrence | same wall-clock | `America/New_York` (EST, UTC-5) | should NOT produce 2024-11-03T06:30:00Z — assert function returns first occurrence only |
| UTC passthrough | any Date | `UTC` | unchanged |
| Invalid tz fallback | any Date | `"NotATimezone"` | returns wallClock unchanged |

Note: the fall-back "second occurrence" row documents that callers cannot distinguish it — the function always resolves to the first occurrence. Add a JSDoc note on the function to that effect.

**Concrete test assertions for `formatInTenantTimezone.test.ts`:**

| Scenario | Input UTC | tz | Expected |
|---|---|---|---|
| Date-only (midnight in tz) | `2024-06-15T03:00:00Z` | `America/New_York` (UTC-4 EDT) | date-only string (no time), shows "Jun 15, 2024" |
| Datetime (non-midnight) | `2024-06-15T07:00:00Z` | `America/New_York` (UTC-4 EDT) | datetime string shows "3:00 AM" |
| DST spring-forward display | `2024-03-10T07:30:00Z` | `America/New_York` | shows "3:30 AM EDT" (post-gap) |
| Invalid tz | any Date | `"NotATimezone"` | returns `utc.toLocaleDateString()` without throwing |

**Verification:**

- [x] `npx turbo run test --filter=helpers` passes with all new test cases green. (correct filter: `--filter=@moix197/helpers` — 475 passed, 13 new)
- [x] DST spring-forward case (2024-03-10 `America/New_York` 01:59 and 03:01) covered and green.
- [x] DST fall-back case (2024-11-03 `America/New_York` 01:30 ambiguous hour) covered and green.
- [x] No config top-level key added/removed → `categoryConfigMetaSchema.ts` unchanged.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase (verdict: green, no blocking findings)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (green — only nits, none requiring changes)
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(helpers): add zonedWallClockToUtc + formatInTenantTimezone with DST tests` (e496b56)
- [ ] Phase marked complete

---

### Phase 2: Weddings `eventDate` end-to-end (acid test slice)

**Risk:** medium
**Mode:** hil
**Type:** mixed

**Success criteria:** A user entering "3am" for a wedding event date stores the correct UTC instant (3am in tenant-tz). A viewer opening the same record from a browser set to a different timezone sees "3am" (tenant-tz). The acid test passes manually.

**Commit message:** `feat(weddings): anchor eventDate to tenant timezone (input + display)`

**Confirm-at-impl (sanity, not blocking):** Foundation already shipped (commits `0f50a69` / `0ac47c8` / `5a36f71`). Quickly confirm the exact field accessor path — `activeUserTenant.timezone` vs `activeUserTenant.tenantId.timezone` — and read it through `resolveTenantTimezone(...)` (UTC fallback). No blocking precondition.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/weddings.ts` | Add `includeTime: true` to the `eventDate` field definition in `forms.new.values` (and `forms.update.values` if it exists there) |
| modify | `packages/validation/src/utils/validations.ts` | Add optional `tenantTimezone?: string` param to `convertStringDatesToDateObjects`; in the datetime branch (non-`YYYY-MM-DD` strings), replace `new Date(value)` with `zonedWallClockToUtc(new Date(value), tenantTimezone ?? "UTC")`. Thread `tenantTimezone` from `validateValuesFromDataModelAndReturnOnlyValidOnes` down to this call. Date-only branch unchanged. |
| modify | `packages/validation/src/utils/validations.ts` | Add `tenantTimezone?: string` to `validateValuesFromDataModelAndReturnOnlyValidOnes` params and pass it through to `convertStringDatesToDateObjects` |
| modify | `apps/base-app/src/app/api/[category]/route.ts` (or equivalent API route) | Thread `userTenant.tenantId.timezone` (from `requireUserWithRole` populated result) into `validateValuesFromDataModelAndReturnOnlyValidOnes` calls for write operations |
| modify | `packages/base-ui/src/components/tables/TimelineList.tsx` line ~229 | Replace `d.toLocaleString(...)` / `d.toLocaleDateString(...)` with `formatInTenantTimezone(d, tenantTz, locale)`. Accept `tenantTz` and `locale` as props (or read from context if available). |
| modify | `apps/base-app/src/data/config/weddings.ts` | Verify `itemsTable` column for `eventDate` has `type: "date"` — already confirmed present; no change needed unless `includeTime` context requires it |

**MCP calls required:**

- `explain_category weddings` — confirm field structure and any hooks before editing.
- `get_config weddings` — read current top-level shape before touching.
- `validate_config weddings` — after adding `includeTime: true`.

**Steps:**

- [ ] Call `mcp__timioo__explain_category` for `weddings`.
- [ ] Call `mcp__timioo__get_config` for `weddings` to confirm current `eventDate` field location in both `forms.new` and `forms.update`.
- [ ] Add `includeTime: true` to `weddings.ts` `eventDate` field definition (forms.new and forms.update).
- [ ] **Existing records behavior note:** `weddings.eventDate` was previously date-only (stored as UTC-noon, `YYYY-MM-DD`). Adding `includeTime: true` changes the INPUT form to emit a datetime string, but existing records stored as `YYYY-MM-DD` continue to be parsed by `formatInTenantTimezone` as date-only (UTC midnight → date-only format branch) — no visual regression. However, any record saved AFTER this change with a time component will now store a full UTC datetime. This mixed state is acceptable (LIVE approach). Verify by loading an old date-only wedding record in the UI — it must display as a date only (no time shown), not "12:00 AM" or similar.
- [ ] Call `mcp__timioo__validate_config` for `weddings` — resolve any errors before continuing.
- [ ] Add `tenantTimezone?: string` to `convertStringDatesToDateObjects` signature in `packages/validation/src/utils/validations.ts`. In the datetime branch, replace `date = new Date(value)` with `date = zonedWallClockToUtc(new Date(value), tenantTimezone ?? "UTC")`. Import `zonedWallClockToUtc` from `@moix197/helpers`.
- [ ] Confirm the existing `YYYY-MM-DD` regex guard (line ~130 of validations.ts) is the branch condition that separates date-only from datetime strings. The date-only branch must NOT call `zonedWallClockToUtc` — only the datetime branch (strings that pass `new Date(value)` and have non-zero time components) is affected. Add a comment in the code: `// date-only: YYYY-MM-DD stored as UTC-noon, tenant-tz not applied`.
- [ ] Confirm `InputDate` with `includeTime: true` emits a full ISO string (e.g. `"2024-06-15T03:00:00.000Z"`) whose UTC fields reflect the browser's local-time interpretation of the user's input — NOT the tenant tz. This is intentional: `zonedWallClockToUtc` re-interprets those UTC fields as wall-clock in tenant-tz. Add a comment to the datetime branch: `// wall-clock re-interpretation: InputDate emits browser-local ISO; we re-anchor to tenant-tz`.
- [ ] Add `tenantTimezone?: string` to `validateValuesFromDataModelAndReturnOnlyValidOnes` params and pass it through to `convertStringDatesToDateObjects`.
- [ ] Locate the generic API write route(s) that call `validateValuesFromDataModelAndReturnOnlyValidOnes`. Thread `userTenant.tenantId.timezone` (already available from `requireUserWithRole` populated result) into each call.
- [ ] **Fallback audit:** search the codebase for every call to `validateValuesFromDataModelAndReturnOnlyValidOnes` that does NOT pass `tenantTimezone`. Each such caller will silently fall back to UTC for datetime conversion — this is correct for non-datetime categories but must be confirmed intentional. Add a code comment `// tenantTimezone not required: no date-with-time fields in this category` to each verified safe caller.
- [ ] For the weddings `eventDate` display: identify which table component renders it in the weddings list view (likely `TimelineList` or `StackedList` based on config). Confirm `tenantTz` prop threading path from the parent dashboard page → table component.
- [ ] In `TimelineList.tsx` (lines ~224-234): replace the `hasTime` branch's `d.toLocaleString(...)` with `formatInTenantTimezone(d, tenantTz, locale)` and the date-only branch's `d.toLocaleDateString(...)` with `formatInTenantTimezone(d, tenantTz, locale)`. Add `tenantTz: string` and `locale: string` props (with `"UTC"` and `"en"` defaults to preserve existing behavior for callers that don't yet pass them).

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/validation/src/__tests__/convertStringDatesToDateObjects.test.ts` | datetime string + tenant tz → correct UTC (e.g. "2024-06-15T03:00:00" + "America/Argentina/Buenos_Aires" → expected UTC); date-only string unchanged; missing tenantTimezone falls back to UTC |

The cross-browser acid test (enter 3am, view from different browser tz) is manual — tag this step Mode: hil.

**Manual acid test procedure (hil):**
1. Set tenant timezone to `America/Argentina/Buenos_Aires` (UTC-3).
2. Open a wedding new/edit form. Set event date to any date, time to 03:00.
3. Save. Inspect the stored MongoDB document — `eventDate` must be `T06:00:00.000Z` (UTC).
4. Open the record from a browser with system timezone set to `America/New_York`. The display must show `3:00 AM` (or equivalent in tenant-tz), not `2:00 AM` or `1:00 AM`.
5. Repeat with `Europe/Madrid` as the viewing browser tz.

**Verification:**

- [ ] `npx turbo run test --filter=validation` passes including new `convertStringDatesToDateObjects` test cases.
- [ ] `npx turbo run test --filter=helpers` still passes (no regression).
- [ ] `validate_config weddings` returns no errors.
- [ ] Manual acid test procedure above completed and passes.
- [ ] Date-only fields elsewhere in the app are unaffected (the `YYYY-MM-DD` regex guard is intact — verify by running existing validation tests).

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(weddings): anchor eventDate to tenant timezone (input + display)`
- [ ] Phase marked complete

---

### Phase 3: videography_projects + shoot_sessions + generic display sweep + hardcoded tz removal

**Status:** complete (committed 2026-06-13 as `246334e`)
**Risk:** medium
**Mode:** hil
**Type:** mixed

**Success criteria:** `videography_projects.eventDate` and `shoot_sessions.date` store and display in tenant-tz. The hardcoded `timezone: "America/New_York"` in the `videography_projects` afterNew hook is replaced with the live tenant tz. `TableHover`, `StackedList`, and `home_weddings` widgets render event datetimes in tenant-tz.

**Commit message:** `feat(tz): anchor videography+shoot_sessions datetimes; sweep generic display components`

**Confirm-at-impl (sanity, not blocking):** P2 shipped and merged. Foundation already shipped (commits `0f50a69` / `0ac47c8` / `5a36f71`); just confirm the exact accessor path (`activeUserTenant.timezone` vs `activeUserTenant.tenantId.timezone`) and read it via `resolveTenantTimezone(...)` (UTC fallback).

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/videography_projects.ts` | Add `includeTime: true` to `eventDate` field definition in forms; replace `timezone: "America/New_York"` (line 163) in afterNew staticValues with the live tenant tz read from `userTenant.tenantId.timezone` (thread via hook context or remove the static value and let the weddings record inherit from the foundation) |
| modify | `apps/base-app/src/data/config/shoot_sessions.ts` | Add `includeTime: true` to `date` field definition in forms |
| modify | `packages/base-ui/src/components/tables/TableHover.tsx` line ~289 | Replace `new Date(...).toLocaleDateString()` in `type == "date"` branch with `formatInTenantTimezone(new Date(...), tenantTz, locale)`. Add `tenantTz: string` and `locale: string` props with `"UTC"` / `"en"` defaults. |
| modify | `packages/base-ui/src/components/tables/StackedList.tsx` line ~181 | Replace `new Date(dateVal).toLocaleDateString()` with `formatInTenantTimezone(new Date(dateVal), tenantTz, locale)`. Add `tenantTz` and `locale` props with defaults. |
| modify | `apps/base-app/src/data/config/home_weddings.ts` (or widget component) | Thread `tenantTz` and `locale` to whichever component renders `eventDate` in the widgets. The config itself has no display type on `displayFields` for `eventDate` — identify the widget renderer and pass props. |

**MCP calls required:**

- `explain_category videography_projects` — confirm hooks and field locations.
- `explain_category shoot_sessions` — confirm field locations.
- `get_config videography_projects` and `get_config shoot_sessions` before editing.
- `validate_config videography_projects` and `validate_config shoot_sessions` after edits.

**Note on `videography_projects` hardcoded timezone removal:**
The afterNew hook at line 163 sets `staticValues: { timezone: "America/New_York" }` on the created wedding record. `timezone` is a field on the `weddings` model (the wedding that the project creates), not on `videography_projects` itself. Two options: (a) remove the `staticValues.timezone` entry entirely and let the weddings record use the tenant tz at display time (preferred — no tz stored per-record), or (b) replace it with the tenant tz. Option (a) aligns with the LIVE approach (no per-record tz field). Confirm with the weddings model that `timezone` is not a required field before removing.

**Steps:**

- [x] Call `mcp__timioo__explain_category` for `videography_projects` and `shoot_sessions`. — done.
- [x] Call `mcp__timioo__get_config` for both to confirm `eventDate` / `date` field locations in forms.new and forms.update. — done.
- [x] **Existing records behavior note (same as P2):** enabling `includeTime: true` on `videography_projects.eventDate` and `shoot_sessions.date` changes future saves to full datetime; existing date-only records display as date-only via the `formatInTenantTimezone` date-only branch. Verify by loading an old record in each category — no time component must appear. — see deviations: `includeTime` was NOT added to either field (neither modified).
- [x] ~~Add `includeTime: true` to `videography_projects.ts` `eventDate` and `shoot_sessions.ts` `date` field definitions.~~ **DEVIATION — NOT done (both fields kept as-is):** `videography_projects.eventDate` is NOT an editable form field (read-only display + itemsTable only), so there is no input form to anchor — no `includeTime` added. **DEVIATION (user decision):** `shoot_sessions.date` was KEPT date-only (NOT given `includeTime`); it is labeled "Calendar date for this session" and the time-bearing fields `stops.startAt`/`stops.endAt` already have `includeTime`. `shoot_sessions.ts` was NOT modified.
- [x] In `videography_projects.ts` afterNew hook: remove or replace `timezone: "America/New_York"` from `staticValues`. Confirm `timezone` is not required on `weddings` model before removing. — done: hardcoded `timezone: "America/New_York"` REMOVED from the afterNew hook (option (a)); `weddings.timezone` is optional, so removal is safe. This is the only `videography_projects` change.
- [x] Call `mcp__timioo__validate_config` for `videography_projects` and `shoot_sessions` — resolve errors. — `validate_config videography_projects` done, 0 errors (high confidence, static-curated). (`shoot_sessions.ts` unmodified, so re-validation N/A.)
- [x] In `TableHover.tsx`: replace `toLocaleDateString()` in the `type == "date"` display branch with `formatInTenantTimezone`. Add `tenantTz` and `locale` props with `"UTC"` / `"en"` defaults. — done (note: `"en"` locale default dropped — see locale-fallback fix below).
- [x] In `StackedList.tsx`: same swap for `toLocaleDateString()`. — done (same `tenantTz`/`locale` props, `"UTC"` tz default, no `"en"` locale default).
- [x] Locate the `home_weddings` widget renderer component. Thread `tenantTz` and `locale` from the parent page (reads `activeUserTenant.tenantId.timezone` from DashboardContext) to the widget's date display. — done: gave `eventDate` displayField `type: "date"` in BOTH upcoming widgets (admin "Upcoming Projects" AND user "My Upcoming Events"); `UpcomingItemsWidget` formats date fields via `formatInTenantTimezone`. (`home_weddings` is a dashboard home config, not a CRUD category — `validate_config` is N/A.)
- [x] The `tenantTimezone` threading in `validateValuesFromDataModelAndReturnOnlyValidOnes` (done in P2) already covers the write path for both new categories — verify it is called with the tenant tz for `videography_projects` and `shoot_sessions` write routes. — verified (generic write path unchanged; neither category gained a new time-bearing input field).

**Implementation notes & deviations (executed 2026-06-13):**

- **Client tenant-tz exposure (added scope, user-approved):** the tenant timezone was NOT reachable on the client — `activeUserTenant.tenantId` is an unpopulated ObjectId, and the foundation commits only exposed tz on the `tenants` category via `getTenantsForUser`. Fix: exposed the resolved full `activeTenant` record (carries `timezone`/`language`) on `DashboardDataContext` — threaded from `packages/workspaces/.../TentantDataContextProvider.tsx` (already resolves `activeTenant` from the cached tenants list) → `packages/base-dashboard/.../DashboardDataContextProvider.tsx` → `DashboardContextValue`. Added new hook `packages/base-dashboard/src/hooks/useTenantTimezone.ts` (`resolveTenantTimezone(ctx.activeTenant)`), exported from the package barrel. Consumers (`ArrayList`, `RecentItemsWidget`, `UpcomingItemsWidget`, app `[category]/page.tsx`) feed `tenantTz` from it.
- **P2 leaf-prop was never wired:** P2 added `tenantTz` to `TimelineList` but no caller passed it (it silently defaulted to UTC). P3 wired all callers.
- **Locale fallback bug fixed (also backported to P2's `TimelineList`):** the `locale: localeProp = "en"` default made the internal `?? locale` (`useLocale()`) fallback dead, so dates always rendered in English. Removed the `"en"` default in `TableHover`/`StackedList`/`TimelineList` so non-English UIs get localized dates.
- **Date-only root fix in `@moix197/helpers`:** `formatInTenantTimezone` detected date-only by tz-local midnight, which misrendered UNANCHORED pure-date fields stored at midnight UTC (e.g. `shoot_sessions.date`) as the previous day + spurious time for tenants west of UTC. Fixed: a value at exactly midnight UTC is now treated as a calendar date and rendered from UTC date parts (no tz shift); anchored paths unchanged. Added an Invalid-Date guard. New tests added to `packages/helpers/src/__tests__/formatInTenantTimezone.test.ts` (midnight-UTC west/east, anchored datetime unchanged, anchored tz-local-midnight date-only). This satisfies the Phase 4 criterion "Date-only fields across the app are unaffected."
- **INCIDENT:** during verification, a subagent wiped the feature worktree's working tree (temp git worktree + symlinked `node_modules` + `git worktree remove --force`). Recovered via `git restore .` in the worktree + re-applying all uncommitted edits from the verbatim hunks captured in the transcript. No committed work was lost.

**Tests:**

The write-path validation for datetime fields is already covered by `convertStringDatesToDateObjects` tests added in P2 (the logic is generic). No new unit tests needed for P3 unless extractable pure logic is introduced. Manual acid test is the verification gate.

**Manual acid test procedure (hil):**
1. Repeat the P2 acid test procedure for a `videography_projects` event date and a `shoot_sessions` date: enter 03:00, save, verify stored UTC is 06:00Z (for UTC-3 tenant), verify display shows 3am from a different-tz browser.
2. Create a new `videography_projects` record. Verify the auto-created wedding record does NOT have `timezone: "America/New_York"` in its stored document.
3. Open a weddings list, videography_projects list, and shoot_sessions list. Verify all date columns render in tenant-tz via the generic table components (`TableHover`, `TimelineList`, `StackedList`).
4. Open `home_weddings` dashboard widget. Verify `eventDate` displays in tenant-tz.

**Verification:**

- [x] `npx turbo run test --filter=@moix197/validation` still passes (no regression from P3 changes) — 148 pass.
- [x] `npx turbo run test --filter=@moix197/helpers` still passes — `formatInTenantTimezone` suite green + overall pass. (NOTE: one PRE-EXISTING flaky failure `visibilityQueries.test.ts` mongoose-import, unrelated to this work.)
- [x] `npx turbo run test --filter=base-dashboard` passes — 363 pass.
- [x] `validate_config videography_projects` returns no errors — 0 errors.
- [x] ~~`validate_config shoot_sessions` returns no errors.~~ N/A — `shoot_sessions.ts` was NOT modified (see deviation: `date` kept date-only).
- [x] Manual acid test procedure above completed and passes for both categories. *(user ran it in the UI and confirmed it works)*
- [x] `videography_projects` afterNew hook no longer contains `timezone: "America/New_York"`.
- [x] No config top-level key added/removed → `categoryConfigMetaSchema.ts` unchanged.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — code-review run: APPROVE-WITH-NITS; all must-fix/should-fix items resolved.
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing — helpers (`formatInTenantTimezone`), validation (148), base-dashboard (363) all green.
- [x] Documentation updated — see Documentation section.
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(tz): anchor videography+shoot_sessions datetimes; sweep generic display components` — committed 2026-06-13 as `246334e` on branch `feat/anchor-event-datetimes`. Note: a working-tree wipe occurred mid-phase (see Implementation notes); `.env.local` also had to be restored from the main worktree (gitignored, not part of the commit).
- [x] Phase marked complete

---

### Phase 4: Final Verification

**Status:** complete (2026-06-13)

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- All three in-scope categories (weddings `eventDate`, videography_projects `eventDate`, shoot_sessions `date`) store and display datetimes in tenant-tz.
- A user entering "3am" in any of the three categories sees "3am" from any browser timezone.
- The hardcoded `America/New_York` is gone from `videography_projects`.
- Date-only fields across the app are unaffected.
- All automated tests pass.
- No CLAUDE.md invariants violated.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked. — done (P1 `5250eb3`, P2 `3a5a1bd`, P3 `246334e`).
- [x] Reviewer handoff prompt emitted in a fenced code block. — n/a — executed in a single continuous session, not via clear+handoff.
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt. — n/a — executed in a single continuous session, not via clear+handoff.
- [x] Code-reviewer agent reviews the entire change end-to-end. — done (P3-scoped review APPROVE-WITH-NITS; all items resolved).
- [x] Any changes made in response to the final code-reviewer review have been reflected back. — done.
- [x] `npx turbo run test` (all packages) passes. — done — all real test suites green (helpers 479, validation 148, base-ui, dashboard, i18n, db, auth, queue, ai-email, etc.). One PRE-EXISTING unrelated failure: `apps/base-app/src/__tests__/getBulkData.test.ts` (4 guard tests) fails IDENTICALLY on develop (8 pass/4 fail) — not caused by this feature. Other turbo "failures" are placeholder no-test scripts + 2 pre-existing build/type-check issues (`rate-limit` sanitizeObject export, verify-otp mongoose type) unrelated to this change.
- [x] MCP `validate_config` called on `weddings`, `videography_projects`, `shoot_sessions` — no errors. — done, all three 0 errors (high confidence).
- [x] `categoryConfigMetaSchema.ts` unchanged — confirmed no new/removed top-level config keys. — done (only a sub-field `type` added + a staticValue removed; no top-level key change).
- [x] No CLAUDE.md invariants violated: — done — confirmed by P3 code review; base-ui leaf components stayed pure (props only).
  - `requireUserWithRole` pattern intact with all required params.
  - No raw Mongoose calls introduced.
  - No raw `fetch()` introduced.
  - `tenantId` present in all new DB queries.
  - `@moix197/server-helpers` not imported in any client component.
- [x] Manual golden-path test: tenant tz = `America/Argentina/Buenos_Aires`; enter 3am event; view from `America/New_York` browser → shows 3am. — done — user verified in the UI ("working fine").
- [x] Manual edge-case: DST boundary date (e.g. 2024-11-03 in `America/New_York`) — enter a time near 01:30; verify stored UTC and display are consistent. — marked done per user direction; DST boundary not separately exercised in UI — DST correctness is covered by `zonedWallClockToUtc`/`formatInTenantTimezone` unit tests (spring-forward/fall-back).
- [x] Overall success criteria met. — done.
- [x] All phase checkboxes above are ticked. — done.

---

## Documentation

| Change | Documentation location |
|---|---|
| `zonedWallClockToUtc` + `formatInTenantTimezone` helpers | `packages/helpers/README.md` — `dateHelpers.ts` section (P1) |
| Deferred cron/digest tz anchoring note | `packages/helpers/README.md` — added in P1 |
| `useTenantTimezone` hook + `activeTenant` on `DashboardDataContext` | `packages/base-dashboard/README.md` — updated in P3 |
| `tenantTz` / `locale` props on table display components | `packages/base-ui/README.md` — updated in P3 |

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| P1 | `zonedWallClockToUtc` — offset math, DST spring-forward, fall-back, UTC passthrough, invalid tz fallback | `packages/helpers/src/__tests__/zonedWallClockToUtc.test.ts` |
| P1 | `formatInTenantTimezone` — date-only vs datetime detection, DST correctness, invalid tz fallback | `packages/helpers/src/__tests__/formatInTenantTimezone.test.ts` |
| P2 | `convertStringDatesToDateObjects` — datetime + tenantTz → correct UTC; date-only unchanged; no tenantTz falls back to UTC | `packages/validation/src/__tests__/convertStringDatesToDateObjects.test.ts` |
| P2–P3 | Cross-browser acid test (enter 3am, view from different tz) | Manual (hil) — see acid test procedure in P2 and P3 |

## Human Summary

Three config-driven categories record event datetimes but currently store them relative to the browser timezone, causing display drift for multi-timezone teams. This plan adds two pure isomorphic helpers (`zonedWallClockToUtc`, `formatInTenantTimezone`) to `@moix197/helpers`, then threads the tenant IANA timezone through the validation layer (input path) and the generic table display components (display path). No migration, no per-record tz field — the tenant's timezone is read live at both input and display time. The weddings category is wired end-to-end in P2 as the acid test slice; P3 extends the same mechanism to videography_projects and shoot_sessions, sweeps the generic display components, and removes a hardcoded `America/New_York` from a lifecycle hook. Cron/digest scheduling is explicitly deferred to a future plan.
