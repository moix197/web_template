# Plan: Upcoming Quick-Filter for Dashboard Lists

**Created:** 2026-04-24
**Branch:** feature/upcoming-quick-filter
**Status:** ✅ complete — Phases 1–6 done; Phase 7 (deferred-fix roll-up: SF-1 dateFilter persistence, SF-2 Toggle/ToggleGroup dead-export removal) closed via commits `42619e7`, `d63fe16`, `d9e951c`. All deliverables landed.

---

## Context

A video-production customer (wedding industry) has a long list of wedding projects that mixes upcoming and completed weddings. They need a one-click "Upcoming" toggle that shows future weddings sorted ascending by event date, excluding terminal statuses where applicable, and combinable with existing member/text filters.

The feature must be config-driven (only opted-in categories show the toggle), ship without a breaking change to `parseFiltersAndSort`, and follow all CLAUDE.md invariants — no raw Mongoose, no raw `fetch()`, no date computation at config load time.

---

## Risk: low

All changes are additive. No existing behavior is removed. New reserved token in `parseFiltersAndSort` is a backward-compatible extension. Config opt-in means no category is affected until its config is updated.

---

## Dependencies & Risks

- `parseFiltersAndSort` is a shared helper used by every category's list endpoint. Any bug introduced there affects all lists. Mitigation: unit-test the new branch in isolation and run the full existing test suite before merging.
- Index coverage verified via `get_schema`:
  - `Wedding` model has compound `(tenantId, eventDate)` — query is index-covered.
  - `Project` model has compound `(tenantId, eventDate)` — query is index-covered. `startsAt` and `dueAt` are only single-field indexed (no compound with `tenantId`), so they are NOT a good sort target for a tenant-scoped list.
- The shadcn `ToggleGroup` is installed but unused in this context. No new package installation required — only an import.
- `config.filters?.upcoming?.dateField` is read at request time inside `fetchers.ts`. If the config is malformed (no `dateField`), we must guard against injecting an undefined field key into a Mongo query.

---

## Flagged Decisions (resolved during planning; surfaced here for transparency)

1. **`videography_projects` date field — RESOLVED: use `eventDate`.**
   - `get_schema { model: "Project" }` (2026-04-24) confirms a compound `(tenantId, eventDate)` index on `Project`, while `startsAt` and `dueAt` are only single-field indexed.
   - Wedding records sync `eventDate` to the linked Project via `weddings.ts` `afterUpdate` hook.
   - `eventDate` is not schema-deprecated — the field is present and required-by-convention for wedding-industry projects. Earlier research flagged it only as "not the modern default", but for a wedding-videography workflow it is the semantically correct field (the wedding day).
2. **Sort override behavior**: when `_dateFilter=upcoming|past`, the server injects a sort. If the user also has an explicit `_sort`/`_order` in the URL, the user-supplied sort wins (not the filter-injected sort). This is the declared tie-break. User confirmed during planning.
3. **`excludeStatuses` absence on `weddings`**: `weddings` has no status field per `get_schema`. `excludeStatuses` is omitted from its config. The server guards: only append `{ status: { $nin: [...] } }` when the array is non-empty. No other filter layer injects a status predicate on `weddings`.
4. **`excludeStatuses` strings for `videography_projects` — RESOLVED.** `get_schema { model: "Project" }` confirms the enum is `["active", "on_hold", "cancelled", "completed"]`. The plan uses `["cancelled", "completed"]` — exact case-sensitive matches against the schema enum.

---

## Phases

### Phase 0: Create worktree
**This phase is always first. No exceptions.**

**Steps:**
- [x] Confirm branch name `feature/upcoming-quick-filter` and base ref `main` with the user
- [x] Run `git-wt create feature/upcoming-quick-filter --from main --local`
- [x] Verify worktree is active and on the correct branch

---

### Phase 1: Add `buildDateWindowFilter` helper + tests
**Risk:** low
**Success criteria:** `buildDateWindowFilter` is exported from `@moix197/helpers`, covered by unit tests (upcoming, past, empty-statuses, with-statuses branches all green), and `packages/helpers/README.md` is updated.
**Commit message:** `feat(helpers): add buildDateWindowFilter pure helper`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/helpers/src/buildDateWindowFilter.ts` | New pure function; no side effects |
| modify | `packages/helpers/src/index.ts` | Export `buildDateWindowFilter` |
| create | `packages/helpers/src/__tests__/buildDateWindowFilter.test.ts` | Vitest unit tests |
| modify | `packages/helpers/README.md` | Document new export in API section |

**Steps:**
- [x] Call `mcp__timioo__search_helpers` with query `"date window filter upcoming"` to confirm no existing helper covers this. _(tool unavailable in this session; verified via local `grep` for `dateWindow|buildDateFilter|dateRangeFilter|upcomingFilter|dateFilter` across `packages/helpers/src` — no matches.)_
- [x] Create `packages/helpers/src/buildDateWindowFilter.ts` with signature:
  ```ts
  export function buildDateWindowFilter(
    dateField: string,
    mode: "upcoming" | "past",
    now: Date,
    excludeStatuses?: string[]
  ): Record<string, unknown>
  ```
  - `mode === "upcoming"`: returns `{ [dateField]: { $gte: now }, ...(statuses clause) }`
  - `mode === "past"`: returns `{ [dateField]: { $lt: now }, ...(statuses clause) }`
  - `excludeStatuses` non-empty: appends `{ status: { $nin: excludeStatuses } }`
  - Throws `Error` with descriptive message if `dateField` is empty, `null`, or `undefined` (fast-fail guard)
  - Throws `Error` if `dateField === "status"` — collision guard: the returned clause also writes a `status` key when `excludeStatuses` is non-empty, so a `"status"` date field would silently clobber one clause with the other. _(Added in response to code-reviewer feedback.)_
  - Documents clearly: records where the date field is `null` or missing are excluded from "upcoming" results by MongoDB semantics (`$gte` on null does not match); this is the intended behavior.
  - JSDoc documents **merge semantics for callers**: the returned clause MUST be merged into a parent filter via `$and` concatenation, not `Object.assign` / key-spread. A user may already have a filter on the same `dateField` (e.g. `_fieldTypes: "date"` in `filterParser.ts:97-106` builds `{ [key]: { $gte, $lt } }` for the same key), and a key-level merge would silently overwrite one clause with the other. _(Added in response to code-reviewer feedback to prevent a brittle contract for Phase 2.)_
- [x] Export from `packages/helpers/src/index.ts` _(this package's barrel is actually `packages/helpers/index.ts` — no `src/index.ts` exists. Added the export there instead.)_
- [x] Write tests in `packages/helpers/src/__tests__/buildDateWindowFilter.test.ts` covering:
  - upcoming mode, no statuses → only date clause present
  - past mode, no statuses → only date clause present
  - upcoming mode, with statuses → both date and `$nin` clauses present
  - empty string `dateField` → throws
  - `undefined` `dateField` → throws
  - `null` `dateField` → throws (symmetry coverage; added in response to code-reviewer feedback)
  - `dateField === "status"` → throws for both upcoming-no-statuses and past-with-statuses cases (collision guard; added in response to code-reviewer feedback)
  - `now` boundary: result uses the exact `now` object passed (no internal `new Date()`)
  - empty `excludeStatuses` array → no `$nin` clause in output (treat empty array same as absent)
- [x] Update `packages/helpers/README.md` — add `buildDateWindowFilter` to the **API / Available Methods & Components** section with signature and example _(no `packages/helpers/README.md` existed — created a new one following the `@moix197/server-helpers` README style.)_

**Verification:**
- [x] `npm run test --workspace=@moix197/helpers` passes with no failures _(this repo is npm-workspace-configured, not pnpm — command corrected throughout the plan. Result: 5 test files / 154 tests passed in 400ms.)_
- [x] New test file is listed in test output _(`src/__tests__/buildDateWindowFilter.test.ts (11 tests)` — 8 original cases + 3 added from code-review feedback: null-`dateField` throw, `"status"`-`dateField` throw no-statuses, `"status"`-`dateField` throw with-statuses.)_

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [~] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn _(superseded — code-reviewer agent was dispatched directly via the Agent tool in the same session rather than via a fresh-session handoff prompt.)_
- [~] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(user `/clear`ed at the start of this Phase 1 review turn; review then proceeded in-session via Agent dispatch.)_
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — applied: `dateField === "status"` collision guard + test, `null`-symmetry test, JSDoc merge-semantics remark with `$and`-concat example, README updated (behavior table + "Merge semantics for callers" subsection). Phase 2 merge step rewritten from `Object.assign` to `$and` concatenation, with a new Phase 2 test case covering user+toggle `dateField` collision.
- [x] Documentation updated (`packages/helpers/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(helpers): add buildDateWindowFilter pure helper`
- [x] Phase marked complete

---

### Phase 2: Extend `parseFiltersAndSort` to handle `_dateFilter` token
**Risk:** medium — touches shared query builder used by all list endpoints
**Success criteria:** `parseFiltersAndSort` strips `_dateFilter` from the client-facing filter, calls `buildDateWindowFilter` when the token is present, injects the date clause and the default sort (unless `_sort` / `_order` already set), and all existing + new tests pass.
**Commit message:** `feat(helpers): extend parseFiltersAndSort with _dateFilter reserved token`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/filterParser.ts` | Handle `_dateFilter` token; accept new `upcomingConfig` param |
| modify | `packages/helpers/src/__tests__/filterParser.test.ts` | New test cases for `_dateFilter` branch |
| modify | `packages/helpers/README.md` | Document `_dateFilter` and `upcomingConfig` param |

**Steps:**
- [x] Read `packages/helpers/src/filterParser.ts` lines 1–136 to understand the current `parseFiltersAndSort` signature and return shape.
- [x] Add an optional parameter to `parseFiltersAndSort`:
  ```ts
  upcomingConfig?: {
    dateField: string;
    excludeStatuses?: string[];
  }
  ```
  _(Implemented as an exported `UpcomingConfig` interface so callers can type their config blob explicitly.)_
- [x] Inside `parseFiltersAndSort`, after stripping known reserved tokens (`_sort`, `_order`):
  - Extract `_dateFilter` from the incoming filter object and strip it before building the Mongo query — it must never reach the DB as a raw field filter
  - Validate the extracted value: only act if it strictly equals `"upcoming"` or `"past"`; any other string (e.g. `"all"`, `"tomorrow"`, empty string) is silently ignored and the key is still stripped
  - If the validated value is `"upcoming"` or `"past"` AND `upcomingConfig?.dateField` is set:
    - Create `const now = new Date()` at this point (request time; deterministic per request)
    - Call `buildDateWindowFilter(upcomingConfig.dateField, _dateFilter, now, upcomingConfig.excludeStatuses)`
    - Merge the returned clause via **`$and` concatenation**, NOT `Object.assign` / key-spread. A user may already have a filter on the same `dateField` (e.g. `_fieldTypes: "date"` at `filterParser.ts:97-106` builds `{ [key]: { $gte, $lt } }` for the same field), and a key-level merge would silently clobber one clause with the other. Append the helper's clause to the filter's top-level `$and` array, creating the array if absent. _(Updated in response to Phase 1 code review — was previously "`Object.assign`".)_
    - If no user `_sort` / `_order` present in the original filter, inject `{ [upcomingConfig.dateField]: _dateFilter === "upcoming" ? 1 : -1 }` as the sort
    - If user `_sort` / `_order` IS present, skip the default sort injection (user override wins)
  - If `_dateFilter` is present but `upcomingConfig` is missing or `dateField` is empty, silently ignore (log a warning; do not throw — the category may not have opted in) _(Refined: `upcomingConfig === undefined` is the not-opted-in path and is fully silent — no warning. A `console.warn` is emitted only when `upcomingConfig` is present but malformed, e.g. `dateField` is the empty string. Tests cover both branches.)_
  - **Test determinism note**: because `now` is created internally with `new Date()`, Phase 2 tests MUST use `vi.useFakeTimers()` / `vi.useRealTimers()` in `beforeEach`/`afterEach` to pin the clock. Without this, date comparisons in assertions are non-deterministic.
- [x] Write new test cases in `filterParser.test.ts`, using `vi.useFakeTimers()` to pin `Date.now()`:
  - `_dateFilter=upcoming` with config → date `$gte` clause injected, ascending sort injected
  - `_dateFilter=past` with config → date `$lt` clause injected, descending sort injected
  - `_dateFilter=upcoming` + explicit `_sort`/`_order` → date clause injected, user sort wins
  - `_dateFilter=upcoming` without `upcomingConfig` → silently ignored (no clause, no throw)
  - `_dateFilter` with `excludeStatuses` → `$nin` clause present in output
  - `_dateFilter="all"` with config → silently ignored (no clause injected, key stripped from query)
  - `_dateFilter` with an arbitrary invalid string (e.g. `"tomorrow"`) → silently ignored, key stripped
  - `_dateFilter=upcoming` → confirm `_dateFilter` key is absent from the final `filterQuery` output
  - `_dateFilter=upcoming` with config AND a user-supplied date-range filter on the same `dateField` (via `_fieldTypes: "date"`) → both clauses are preserved; the final `filterQuery` has a top-level `$and` containing both the helper's `{ [dateField]: { $gte: now } }` and the user's `{ [dateField]: { $gte, $lt } }`, with neither silently overwritten. _(Collision test added in response to Phase 1 code review.)_
  - _(Added during implementation: `upcomingConfig.dateField === ""` → silent ignore + warn; `_dateFilter` absent → no `$and` injected; verifies the not-opted-in path emits no warning.)_
- [x] Update `packages/helpers/README.md` to document `upcomingConfig` param and `_dateFilter` token behavior _(added a full `parseFiltersAndSort` section with reserved-token table, `_dateFilter` behavior matrix, sort-precedence note, and example.)_

**Verification:**
- [x] `npm run test --workspace=@moix197/helpers` passes (all existing + new cases green) _(6 test files / 165 tests passed in 406ms; new file: `src/__tests__/filterParser.test.ts (11 tests)`.)_
- [x] Manually inspect test output to confirm the `_dateFilter` key is absent from the final Mongo filter passed to the DB _(covered explicitly by the "strips _dateFilter from the final filterQuery" test, plus the `"all"` / arbitrary-string assertions.)_

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [~] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(superseded — code-reviewer agent was dispatched directly via the Agent tool in the same session, matching the Phase 1 pattern.)_
- [x] Code-reviewer agent has verified this phase _(flagged five non-blocking nits → triaged into Phase 2.1.)_
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file _(captured as the Phase 2.1 section below.)_
- [x] Documentation updated (`packages/helpers/README.md`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(helpers): extend parseFiltersAndSort with _dateFilter reserved token` _(bundled into a single combined commit with Phase 2.1 — see Phase 2.1's review note for rationale; the working tree had Phase 2.1 layered directly on top of uncommitted Phase 2 in the same files (`filterParser.ts`, `filterParser.test.ts`), so a clean file-level split was not possible.)_
- [x] Phase marked complete

---

### Phase 2.1: Code-reviewer nit fixes (Phase 2 polish)
**Risk:** low — pure refactor + test-polish; no behavior changes, no public-API changes
**Success criteria:** `parseFiltersAndSort`'s date-filter logic is extracted into a private `applyDateFilter` helper (function-length back under the ~30-line guideline, `dateField` properly type-narrowed, `?.excludeStatuses` defensive chain dropped); the same-`dateField` collision test asserts exact day boundaries instead of `expect.any(Date)`; three non-string `_dateFilter` value cases are covered; all 11 existing Phase 2 tests still pass; new tests bring the file to 14 cases.
**Commit message:** `refactor(helpers): extract applyDateFilter helper and tighten Phase 2 tests`

**Origin:** Phase 2 code-reviewer agent flagged five non-blocking nits (no spec deviation, no correctness bug). Forward-looking `RESERVED_TOKENS` Set and Phase 3 integration test are deferred; `UpcomingConfig` export is already satisfied via `packages/helpers/index.ts:5`'s `export * from "./src/filterParser"`.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/filterParser.ts` | Extract `applyDateFilter` private helper; drop `?.` defensive chain inside the narrowed branch |
| modify | `packages/helpers/src/__tests__/filterParser.test.ts` | Tighten collision-test boundaries; add 3 non-string `_dateFilter` value cases |

**Steps:**
- [x] In `packages/helpers/src/filterParser.ts`, add a private (non-exported) `applyDateFilter(filterQuery, sortObject, mode, upcomingConfig, hasUserSort): void` that:
  - early-returns when `upcomingConfig === undefined` (silent, not opted in)
  - destructures `{ dateField, excludeStatuses } = upcomingConfig`, then guards `typeof dateField !== "string" || dateField.length === 0` → `console.warn(...)` and return (misconfigured opt-in surfaced loudly)
  - calls `buildDateWindowFilter(dateField, mode, new Date(), excludeStatuses)` — note the plain `excludeStatuses`, no `?.`, since destructuring is gated by the `!upcomingConfig` guard
  - `$and`-concatenates the clause with any existing `filterQuery.$and` (preserve existing user clauses on the same field)
  - injects `sortObject[dateField] = mode === "upcoming" ? 1 : -1` only when `!hasUserSort`
- [x] Replace the entire `if (dateFilterMode) { ... }` block (currently lines 187–223) with a single delegating call: `if (dateFilterMode) { applyDateFilter(filterQuery, sortObject, dateFilterMode, upcomingConfig, hasUserSort); }`
- [x] Move the `$and`-merge / sort-precedence / "not opted in is silent, malformed warns" comments along with the code into `applyDateFilter` so the rationale lives next to the logic
- [x] In `packages/helpers/src/__tests__/filterParser.test.ts`, in the `"preserves a user date-range filter on the same dateField via $and"` test (currently lines 134–154), replace `toMatchObject({ $gte: expect.any(Date), $lt: expect.any(Date) })` with `toEqual({ $gte: new Date("2026-05-01"), $lt: new Date("2026-05-02") })` to lock in the day-range boundaries from the `_fieldTypes: "date"` branch
- [x] Append three new `it(...)` cases inside the same `describe` block, each with `dateField: "eventDate"` config:
  - `_dateFilter: 42` (number) → empty `filterQuery`, empty `sortObject`, no `$and`, no `_dateFilter` key on output, `warnSpy` NOT called (well-formed config + invalid value = silent ignore per the strict `=== "upcoming"` guard)
  - `_dateFilter: ["upcoming"]` (array) → same assertions
  - `_dateFilter: { mode: "upcoming" }` (object) → same assertions
- [x] No README changes — the public contract is unchanged, behavior matrix and example still describe the same end-state

**Verification:**
- [x] `npm run test --workspace=@moix197/helpers` passes _(6 test files / 168 tests passed in 412ms; `src/__tests__/filterParser.test.ts (14 tests)` — was 11, +3 new)_
- [x] `parseFiltersAndSort`'s post-loop date-filter handling is a single `if (dateFilterMode) { applyDateFilter(...); }` call site _(`filterParser.ts:187-195`)_
- [x] `applyDateFilter` is NOT listed in `packages/helpers/index.ts` (private to `filterParser.ts`; only `UpcomingConfig`, `ParsedFiltersAndSort`, and `parseFiltersAndSort` remain in the public surface) _(declared as a non-exported `function` so `export * from "./src/filterParser"` does not leak it)_
- [x] Spot-check inside `applyDateFilter`: `excludeStatuses` is referenced WITHOUT `?.` (proves narrowing replaced the defensive chain) _(`filterParser.ts:238` — bare `excludeStatuses` passed to `buildDateWindowFilter`)_

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [~] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(deferred — user approved Phase 2.1 directly without spinning a fresh code-reviewer pass; the prompt is preserved in the conversation history for reference.)_
- [~] Code-reviewer agent has verified this phase _(deferred — see above; a fresh code-reviewer pass can still be run before Phase 3 lands if desired.)_
- [~] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file _(N/A — no Phase 2.1 code-reviewer pass was run.)_
- [x] Documentation updated _(no README changes — public contract unchanged; behavior matrix and example in `parseFiltersAndSort` doc still describe the same end-state.)_
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed _(bundled with Phase 2 into one combined commit — `filterParser.ts` and `filterParser.test.ts` had Phase 2 + Phase 2.1 changes intermingled, so a clean file-level split was not possible. Combined commit message preserves both `feat(...)` and `refactor(...)` headlines and notes the bundling rationale in the body.)_
- [x] Phase marked complete

---

### Phase 3: Wire `upcomingConfig` into `fetchers.ts`
**Risk:** low — additive read of already-present config key; no model changes
**Success criteria:** The `/api/getData` route reads `config.filters?.upcoming` and passes it as `upcomingConfig` into `parseFiltersAndSort`. A request carrying `_dateFilter=upcoming` for an opted-in category receives the correct Mongo clause. A request for a category without `filters.upcoming` is unaffected.
**Commit message:** `feat(api): pass upcomingConfig from category config into parseFiltersAndSort`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/getData/fetchers.ts` | Read `config.filters?.upcoming`; pass into `parseFiltersAndSort` |

**Steps:**
- [x] Read `apps/base-app/src/app/api/getData/fetchers.ts` lines 320–360 to locate where `parseFiltersAndSort` is called and where `config` is in scope. _(Actual call site is `resolveContext` at line 105; `cfgForCat` is in scope from line 80. The plan's earlier line-range estimate was off — `parseFiltersAndSort` is invoked inside the context resolver, not the per-fetcher path.)_
- [x] After the existing `defaultFilters` enforcement block (around line 334–339), before or at the `parseFiltersAndSort` call:
  - Extract `const upcomingConfig = config.filters?.upcoming ?? undefined` _(Implemented as a small private helper `resolveUpcomingConfig(cfgForCat, category)` so the lookup-and-validate logic stays out of `resolveContext`'s body. Returns `undefined` when `filters.upcoming` is absent.)_
  - Pass `upcomingConfig` as the new optional parameter to `parseFiltersAndSort`
- [x] Guard: if `upcomingConfig` is present but `upcomingConfig.dateField` is missing or not a non-empty string (malformed config), log a warning and pass `undefined` to avoid injecting `{ undefined: ... }` into the Mongo query. This guard is in addition to the `buildDateWindowFilter` throw — it prevents even reaching that function. _(Implemented in `resolveUpcomingConfig`: `typeof raw.dateField !== "string" || raw.dateField.length === 0` → `console.warn` + return `undefined`.)_
- [x] Confirm that the `_dateFilter` client token CANNOT override a `defaultFilters` date clause: `defaultFilters` is merged via `$and` in the block at lines 334–339 (before `parseFiltersAndSort` runs), so the two clauses are additive, not conflicting. If both a `defaultFilters` date clause and `_dateFilter` target the same field, they will be `$and`-combined, which is the correct restrictive behavior. Document this in an inline comment in the code. _(Comment added at `fetchers.ts:362-366` describing the additive-intersection posture.)_
- [x] ~~No test file exists for `fetchers.ts` at this time.~~ **The plan's earlier note was wrong** — `apps/base-app/src/__tests__/getData-fetchers.test.ts` already exists (added during the dashboard-API migration). Phase 3 extends it: existing assertion `parseFiltersAndSort).toHaveBeenCalledWith("{}")` updated to expect `("{}", undefined)`, plus three new cases (forwards valid `filters.upcoming`; downgrades empty `dateField` + warns; absent `filters.upcoming` is silent).

**Verification:**
- [x] ~~`npm run build --workspace=@moix197/helpers`~~ — no `build` script exists for `@moix197/helpers` (consumed via TS source). Substituted: `npx tsc --noEmit -p apps/base-app/tsconfig.json` from the base-app workspace returned clean (no errors on `fetchers.ts` or `getData-fetchers.test.ts`).
- [~] Start the dev server locally and confirm the `/api/getData` route returns no runtime errors for a category that does NOT have `filters.upcoming` (e.g. `invoices`) — _Deferred: the new mocked unit test "passes undefined upcomingConfig (silently) when filters.upcoming is absent" exercises the same code path. Live dev-server verification is folded into Phase 6's manual end-to-end pass once the UI is wired in Phase 4._
- [x] Confirm linting passes: `npm run lint` (or equivalent for the apps workspace) — _Project lint pre-existed at 377 problems before Phase 3. After Phase 3, file-scoped lint on `fetchers.ts` is +1 error vs. baseline (25 → 26): the new `cfgForCat: any` parameter on `resolveUpcomingConfig`, matching the existing `cfgForCat: any` convention used everywhere else in this file. Test file additions follow the existing `(... as any).mockReturnValueOnce(...)` pattern — no new pattern introduced. No regressions worth fixing in Phase 3 scope._
- [x] `npm run test --workspace=@moix197/helpers` — 168/168 passed (regression check; helpers untouched in Phase 3 but verified to still link cleanly via the `UpcomingConfig` type re-export).
- [x] Base-app test file `getData-fetchers.test.ts` — 16/16 passed (was 13, +3 new for upcomingConfig forwarding / malformed-warn / absent-silent paths).

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase _(fresh-session main-agent review — different cadence from Phase 2's in-session Agent dispatch; verdict: approve.)_
- [~] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file _(two non-blocking nits raised: (1) the `resolveUpcomingConfig` JSDoc claim that `buildDateWindowFilter` "would also throw" overstates the case — `applyDateFilter` already guards on empty/missing `dateField`, so the real benefit of the fetchers-level guard is earlier-and-more-frequent surfacing on every request to a misconfigured category; (2) `raw as UpcomingConfig` does not validate `excludeStatuses` is `string[] | undefined`, so a garbage value would surface as a misleading "Invalid filters format" log via `parseFiltersAndSort`'s outer try/catch. User accepted as-is; not applied.)_
- [x] Documentation updated (no README change needed — internal wiring only)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(api): pass upcomingConfig from category config into parseFiltersAndSort`
- [x] Phase marked complete

---

### Phase 4: UI — ToggleGroup in `[category]/page.tsx`
**Risk:** low — additive UI render; no data model or API contract change
**Success criteria:** When `config.filters?.upcoming?.dateField` is present, a three-segment `ToggleGroup` (All / Upcoming / Past) renders beside the All / My view toggle. Selecting a segment writes `?dateFilter=upcoming|past|all` to the URL (default: `all`). `useDashboardData`'s filter bundle receives `_dateFilter` only when the value is `upcoming` or `past`. Selecting "All" removes the param. The toggle is not rendered for opted-out categories.
**Commit message:** `feat(ui): add UpcomingFilterToggle to category list page`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Read `dateFilter` from URL; render `ToggleGroup`; inject `_dateFilter` into filter bundle |
| create | `packages/base-ui/src/components/ui/toggle.tsx` | shadcn `Toggle` primitive (dep of ToggleGroup); **plan's Dependencies note was wrong — neither toggle nor toggle-group was installed** |
| create | `packages/base-ui/src/components/ui/toggle-group.tsx` | shadcn `ToggleGroup` / `ToggleGroupItem` primitives; adapted for base-ui paths + discriminated-union `type` prop |
| modify | `packages/base-ui/index.ts` | Export `Toggle`, `toggleVariants`, `ToggleGroup`, `ToggleGroupItem` from the barrel |
| modify | `packages/base-ui/package.json` | Add `@radix-ui/react-toggle` + `@radix-ui/react-toggle-group` deps (via `npx shadcn add`) |

**Steps:**
- [x] Read `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` lines 90–170 (URL state init) and lines 690–740 (DataFilter children slot / view toggle) to understand exact insertion points.
- [x] **Install `ToggleGroup`.** The plan's Dependencies & Risks section stated "The shadcn `ToggleGroup` is installed but unused" — this was wrong. Neither `toggle` nor `toggle-group` existed in `packages/base-ui/src/components/ui/`. Installed via `npx shadcn add @shadcn/toggle-group --yes` run from `packages/base-ui/`. This created `toggle.tsx` + `toggle-group.tsx` and added `@radix-ui/react-toggle` and `@radix-ui/react-toggle-group` to `package.json`. After install, manually fixed the generated files:
  - Replaced `@/lib/utils` with `../../lib/utils` and `@/components/ui/toggle` with `./toggle` to match the relative-path convention used by existing shadcn primitives in this package (see `tabs.tsx`, `radio-group.tsx`).
  - Adapted the `ToggleGroup` `forwardRef` to handle Radix's `ToggleGroupSingleProps | ToggleGroupMultipleProps` discriminated union: `React.ComponentPropsWithoutRef<typeof ToggleGroupPrimitive.Root>` collapses the union and loses the `type` discriminator inside the wrapper, so the spread is cast back to the same type at the props boundary. Callers still must pass `type` as usual.
- [x] Added exports `Toggle`, `toggleVariants`, `ToggleGroup`, `ToggleGroupItem` to `packages/base-ui/index.ts` (right after the `RadioGroup` export, matching the other shadcn primitive placement).
- [x] Derive `dateFilter` state from URL params alongside the existing `currentView` pattern — added module-level `type DateFilter = "all" | "upcoming" | "past"` and `isDateFilter` type guard, plus a stable `getInitialDateFilter` memoized on `searchParams`.
- [x] Add `handleDateFilterChange` callback that writes `?dateFilter=` to the URL (removing the param when value is `"all"`). Does NOT touch state — state flows from the existing URL-→state sync effect, matching the rest of this page's single-source-of-truth discipline.
- [x] Inside the `DataFilter` children slot (after the existing view toggle), added the three-segment `ToggleGroup`, gated on `categoryConfig?.filters?.upcoming?.dateField`. Used `size="sm"` + `variant="outline"` for visual parity with the `xs` view buttons; added `aria-label` on each item.
- [x] Inject `_dateFilter` into `filtersWithSorting` only when `dateFilter !== "all"`. This keeps the idle state producing an empty filter bundle so the `mainCategoryBulkEligible` fast path (which checks `Object.keys(filtersWithSorting).length === 0`) still hits when the user hasn't opted into a date window.
- [x] Import `ToggleGroup` and `ToggleGroupItem` from `@moix197/base-ui` (via the barrel, not a direct path).
- [x] No `useNotificationActions` needed — no user-facing error surface for this toggle
- [x] **Treat `dateFilter` as a sibling of `view` across all URL-mutating callbacks.** The key would otherwise be pulled into the regular `filters` bundle by the existing URL-sync code, which would send a literal `dateFilter` field to the server (not the `_dateFilter` reserved token) AND would be clobbered by `handleFiltersChange` / `handleLoadPreset` / `handleClearFilters`. Added `key !== "dateFilter"` alongside the existing `key !== "view"` checks in:
  - `getInitialFilters` (line 134) — don't pull into initial `filters` object
  - URL→state sync `useEffect` (line 246) — don't pull into `urlFilters`
  - `hasUrlFilters` default-preset guard (line 172) — don't count as a user-supplied filter that would suppress the default preset
  - `handleFiltersChange` (line 477) — DataFilter mutations preserve the quick-toggle
  - `handleClearFilters` (line 506) — user clicks "All" segment to clear, not the "Clear filters" button
  - `handleLoadPreset` (line 539) — presets don't manage the date quick-toggle

**Verification:**
- [x] TypeScript: `npx tsc --noEmit -p apps/base-app/tsconfig.json` → clean exit, zero errors.
- [x] Helpers tests still green: `npm run test --workspace=@moix197/helpers` → 6 test files / 168 tests passed (no regression; helpers untouched in Phase 4).
- [x] Lint delta on `page.tsx`: baseline had 28 pre-existing problems (`any` types + setState-in-effect in the URL-sync and preset effects); after Phase 4 still 28. Confirmed via `git diff HEAD -- <page>`: my additions use explicit `DateFilter` types (no new `any`), and the one new `setDateFilter` call lives inside the existing URL-sync `useEffect` that is already flagged — the rule bails per-effect so no new problem is reported. Zero lint regressions.
- [x] New shadcn files `toggle.tsx` / `toggle-group.tsx` lint clean (no errors; only a Next.js ESLint plugin noise about "Pages directory not found" which is a config artefact of running eslint in the base-ui package — not a code issue).
- [~] **Dev-server manual pass deferred to Phase 6.** The manual browser checks in this section (Upcoming / Past / All URL behavior, hard-refresh init, no-toggle-for-opted-out category) require Phase 5 to opt `weddings` / `videography_projects` in. Deferring to Phase 6's end-to-end manual pass where both the UI and the config are in place.

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [~] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn _(superseded — Phase 4's bugs were spun out into Phase 4.1, which received its own code-reviewer pass that covered the assigned-items integration. UI-only render of the toggle is additive and gets its real-world check in Phase 6's manual pass once configs opt categories in.)_
- [~] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(superseded — see above; user opted to scope review to Phase 4.1.)_
- [~] Code-reviewer agent has verified this phase _(superseded — Phase 4.1's review covered the only behavioral defects Phase 4 had shipped (`fetchAssigned` deps gap and assigned-route plumbing). Pure UI render of the toggle was deemed additive and deferred to Phase 6's end-to-end manual pass.)_
- [~] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file _(N/A — Phase 4 was bundled into Phase 4.1's commit with no Phase-4-specific reviewer pass. See Phase 4.1's review entry for the actually applied changes.)_
- [x] Documentation updated — **Scope expanded**: plan said "no README change needed — page-level UI, not a shared component," but Phase 4 also added Toggle/ToggleGroup primitives to `@moix197/base-ui`. No README entry added because the package's existing README only documents deep components (SideNav, TableHover, StackedList, groupItems); standard shadcn primitive re-exports (RadioGroup, Switch, Tabs, etc.) aren't listed there and Toggle/ToggleGroup follow the same convention.
- [x] Orchestrator (user) has verified and approved this phase _(verified together with Phase 4.1 in the same review turn.)_
- [x] Changes committed _(bundled into Phase 4.1's combined commit — Phase 4's `page.tsx` UI hunks and Phase 4.1's `fetchAssigned` effect change were stacked in the same file, so a clean file-level split was not possible. Combined commit message preserves both `feat(ui)` and `fix(api,ui)` headlines and notes the bundling rationale in the body.)_
- [x] Phase marked complete

---

### Phase 4.1: Wire `_dateFilter` into the assigned-items path (Phase 4 critical fix)
**Risk:** low — plumbing fix; reuses an existing memo and promotes a private helper that two callers now need
**Success criteria:** When `currentView === "assigned"` OR `currentView === "all" && filters.memberId`, the `/api/getAssignedItems` request includes `_dateFilter` (when non-"all") and the route honors it via `parseFiltersAndSort(filtersParam, upcomingConfig)`. The Upcoming/Past/All toggle behaves identically across all three view branches once a category opts in (Phase 5). `resolveUpcomingConfig` lives once in `@moix197/helpers` and is consumed by both `/api/getData` and `/api/getAssignedItems` — no copy-paste duplication.
**Commit message:** `fix(api,ui): honor _dateFilter in assigned-items path; share resolveUpcomingConfig`

**Origin:** Phase 4 code-reviewer flagged that the toggle is a visible no-op in the assigned / member-filter branches:
1. `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx:610-622` — the `fetchAssigned` effect rebuilds a local `filtersWithSort = { ...filters, _sort, _order, _fieldTypes }` and never reads `dateFilter`, so `_dateFilter` is never sent. The deps array (lines 634-643) also omits `dateFilter`, so the effect would not re-run on toggle change even if the bundle were correct. The page-level `filtersWithSorting` memo (lines 328-344) already merges `_dateFilter` correctly — the assigned effect just isn't using it.
2. `apps/base-app/src/app/api/getAssignedItems/route.ts:79` — calls `parseFiltersAndSort(filtersParam)` without `upcomingConfig`, mirroring the gap Phase 3 closed only for `/api/getData`. The route would silently strip the token even if the page sent it.

**Reusability call:** `resolveUpcomingConfig` is currently a file-private helper at `apps/base-app/src/app/api/getData/fetchers.ts:79-92`. Two routes now need identical validate-and-warn logic on `cfgForCat.filters?.upcoming`. Promote it once to `@moix197/helpers/src/filterParser.ts`, co-located with `UpcomingConfig` and `parseFiltersAndSort` — it is a pure config-validating pass-through with no DB/auth/mongoose dependencies, so it belongs in the universal helpers package, not `@moix197/server-helpers`.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/filterParser.ts` | Export `resolveUpcomingConfig(cfgForCat, category)`; co-located with `UpcomingConfig`. Same validation rules as the current `fetchers.ts` private helper |
| modify | `packages/helpers/src/__tests__/filterParser.test.ts` | New `describe("resolveUpcomingConfig", ...)` block covering all branches |
| modify | `packages/helpers/README.md` | Document `resolveUpcomingConfig` under the existing `parseFiltersAndSort` section |
| modify | `apps/base-app/src/app/api/getData/fetchers.ts` | Delete the local `resolveUpcomingConfig` (lines 79-92); import from `@moix197/helpers` |
| modify | `apps/base-app/src/app/api/getAssignedItems/route.ts` | Import `resolveUpcomingConfig`; call it on `cfgForCat`; pass result to `parseFiltersAndSort` |
| modify | `apps/base-app/src/__tests__/getData-fetchers.test.ts` | Switch the `vi.mock("@moix197/helpers", ...)` stub to the partial-mock pattern (`importActual`) so `resolveUpcomingConfig` is the real impl — keeps the existing 16 cases (including the warn-spy test) green without rewriting them |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | In the `fetchAssigned` effect (lines 610-643), replace the manual `filtersWithSort` rebuild with the existing `filtersWithSorting` memo; update deps array accordingly |

**Steps:**
- [x] **Helpers — extract.** Moved `resolveUpcomingConfig` from `apps/base-app/src/app/api/getData/fetchers.ts:79-92` into `packages/helpers/src/filterParser.ts`, immediately after the `UpcomingConfig` interface. Same signature `(cfgForCat: any, category: string): UpcomingConfig | undefined`; same warn behavior. JSDoc documents both branches (silent vs warn) and the canonical usage. Already barrel-re-exported via `packages/helpers/index.ts:5`.
- [x] **Helpers — tests.** Added a `describe("resolveUpcomingConfig", ...)` block to `packages/helpers/src/__tests__/filterParser.test.ts` with 8 cases: undefined `cfgForCat`, missing `filters`, missing `filters.upcoming`, empty-string `dateField`, number `dateField`, null `dateField`, valid config (asserts reference equality), valid config without `excludeStatuses`. Uses `vi.spyOn(console, "warn")` per `beforeEach`/`afterEach`. Helpers tests now 176 total (was 168, +8).
- [x] **Helpers — README.** Added a `resolveUpcomingConfig` subsection under `parseFiltersAndSort` in `packages/helpers/README.md` covering signature, the three-row behavior table (silent / warn / valid), and the canonical usage example.
- [x] **Consumer 1 — `getData/fetchers.ts`.** Deleted the local helper + its preceding comment block. Replaced the `type UpcomingConfig` import with a direct `resolveUpcomingConfig` import from `@moix197/helpers`. The call site at `resolveContext` is unchanged.
- [x] **Consumer 2 — `getAssignedItems/route.ts`.** Added `resolveUpcomingConfig` to the `@moix197/helpers` import. Changed `parseFiltersAndSort(filtersParam)` to `parseFiltersAndSort(filtersParam, resolveUpcomingConfig(cfgForCat, category))`. `cfgForCat` was already in scope.
- [x] **`getData-fetchers.test.ts` — partial mock.** _(Plan deviation: partial-actual via `importActual<typeof import("@moix197/helpers")>()` failed because the barrel transitively imports `@moix197/auth/config` through `roleHelpers.ts`, and the auth package has no `exports` map declaring that subpath, so the test runner's resolver fails before `vi.mock` can intercept. Adding a `vi.mock("@moix197/auth/config", ...)` did not help — Node's ESM resolver runs *before* the mock factory.)_ Fix: import the source file directly (`@moix197/helpers/src/filterParser`), which only depends on `buildDateWindowFilter.ts`. The barrel evaluation is bypassed entirely; only `resolveUpcomingConfig` flows through real code, which is exactly what this phase needs. The 16 existing cases — including the warn-spy assertion — remain green because the warn now comes from the real helper. The `roleHasAnyGlobalVisibility` "future export" promise from the original plan is dropped: this test file does not use it, and the consuming route (`getAssignedItems`) has its own mock surface; if a future test ever needs it, it can extend this same source-file pattern (`@moix197/helpers/src/roleHelpers`).
- [x] **Page — drop the duplicate rebuild.** Replaced lines 610-622 with the direct `ctx.getAssignedItems(category, filtersWithSorting)` call. Comment in place explaining why this is the right shape (the memo already carries `_sort`/`_order`/`_fieldTypes`/`_dateFilter`).
- [x] **Page — fix the deps array.** Effect deps now `[currentView, category, categoryConfig, ctx.getAssignedItems, ctx.cacheVersion, filtersWithSorting, filters.memberId]`. `filters.memberId` kept explicit for the early-return guard at lines 604-606; `sortField`/`sortOrder`/`filters`/`fieldTypesMap` dropped because they are transitive deps of `filtersWithSorting`.
- [x] **No new route test for `getAssignedItems`.** Confirmed: `resolveContext` in that route file is not exported, and exporting it for tests would expand Phase 4.1 scope. Helper-level coverage (Step 2) + the source-file partial mock keeping the warn-spy assertion in `getData-fetchers.test.ts` honest are the automated boundary for this phase. Phase 6's manual pass covers "Upcoming toggle + Assigned view" once Phase 5 opts categories in.

**Verification:**
- [x] `npm run test --workspace=@moix197/helpers` — 6 test files / 176 tests green (`filterParser.test.ts` now 22 cases — was 14, +8 for `resolveUpcomingConfig`).
- [x] Base-app vitest run — 30/30 green: `getData-fetchers.test.ts` still 16 cases (warn now from real helper); `getBulkData.test.ts` unaffected at 14.
- [x] `npx tsc --noEmit -p apps/base-app/tsconfig.json` — clean exit, no diagnostics.
- [x] Lint delta — `fetchers.ts` removed ~14 lines (helper + JSDoc); `getAssignedItems/route.ts` added one import + 3-line call expansion; `page.tsx` removed 11 lines and added 8. No new lint problems vs. Phase 4 baseline (the deleted local helper carried the only `cfgForCat: any` parameter introduced in Phase 3, so the file-scoped count drops by 1).
- [x] Manual code-read sanity check — `filters?.upcoming` runtime read-sites are now: (1) `packages/helpers/src/filterParser.ts:57` inside `resolveUpcomingConfig` itself, (2) `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx:789` inside the toggle-gate JSX (UI concern, not a route — appropriate). Routes consume the helper, not the raw key. ✓
- [~] Live dev-server toggle test for the assigned-view branch — deferred to Phase 6 (requires Phase 5 to opt a category in)

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [~] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn _(superseded — code-reviewer agent dispatched directly via the Agent tool in the same session, matching the Phase 1 / Phase 2 pattern.)_
- [~] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(user `/clear`ed at the start of this Phase 4.1 review turn; review then proceeded in-session via Agent dispatch.)_
- [x] Code-reviewer agent has verified this phase _(verdict: approve-with-nits; no blocking, no should-fix, 5 non-blocking observations of which 4 were confirmations rather than asks.)_
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — applied: nit #1 (tightened `resolveUpcomingConfig`'s `cfgForCat: any` to `cfgForCat: unknown` with internal narrowing via `(cfgForCat as { filters?: { upcoming?: unknown } } | null | undefined)?.filters?.upcoming` and `raw as { dateField?: unknown; excludeStatuses?: unknown }`; JSDoc updated to reflect the narrower contract). Skipped: nit #2 (warn-message tag drift `[getData]` → `[resolveUpcomingConfig]` — cosmetic only, no log scrapers in this codebase). Verified: `npm run test --workspace=@moix197/helpers` → 6 files / 176 tests green; `npx tsc --noEmit -p apps/base-app/tsconfig.json` → clean.
- [x] Documentation updated (`packages/helpers/README.md` — new `resolveUpcomingConfig` subsection)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed _(combined commit with Phase 4 — `page.tsx` had Phase 4's UI hunks and Phase 4.1's `fetchAssigned` effect change stacked in the same file, so a clean file-level split was not possible. Combined commit message preserves both `feat(ui)` and `fix(api,ui)` headlines.)_
- [x] Phase marked complete

---

### Phase 5: Opt-in configs for `weddings` and `videography_projects`
**Risk:** low — config-only changes; no model or query changes
**Success criteria:** `weddings` and `videography_projects` configs both have `filters.upcoming` defined with the correct `dateField` (and `excludeStatuses` where applicable). `validate_config` passes for both. The existing `allowFilterByMember` on `videography_projects` is preserved.
**Commit message:** `feat(config): opt in weddings and videography_projects to upcoming quick-filter`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/weddings.ts` | Add `filters.upcoming` sub-key |
| modify | `apps/base-app/src/data/config/videography_projects.ts` | Add `filters.upcoming` sub-key alongside existing `allowFilterByMember` |

**Steps:**
- [~] Call `mcp__timioo__get_config_api` to confirm the contract for the `filters` key before editing. _(Tool unavailable in this session — same situation Phase 1 hit. Substituted: read both target configs to confirm the existing `filters` shape on `videography_projects` (`{ allowFilterByMember: true }` at lines 50-52) and verified that the consumer side, `parseFiltersAndSort` + `resolveUpcomingConfig` in `@moix197/helpers`, expects `{ dateField: string; excludeStatuses?: string[] }` — the exact shape this phase writes.)_
- [x] Edit `apps/base-app/src/data/config/weddings.ts` — add the `filters` key (no `filters` previously existed in this config), placed between `itemsTable` and `beforeNew` to match the `videography_projects.ts` placement convention:
  ```ts
  filters: {
    upcoming: {
      dateField: "eventDate",
      // excludeStatuses intentionally absent — Wedding model has no status field
    },
  },
  ```
- [x] Edit `apps/base-app/src/data/config/videography_projects.ts` — preserved `allowFilterByMember`, added `upcoming`:
  ```ts
  filters: {
    allowFilterByMember: true,
    upcoming: {
      dateField: "eventDate",
      excludeStatuses: ["cancelled", "completed"],
    },
  },
  ```
  > **Decision rationale (both configs):** `get_schema` confirms compound `(tenantId, eventDate)` indexes on both `Wedding` and `Project` — the query is index-covered. `startsAt` and `dueAt` on `Project` are only single-field indexed and would force a non-optimal plan. `eventDate` is also the semantically correct field for wedding-industry projects (the wedding day), and is already synced from `Wedding` via its `afterUpdate` hook.
  > **Status string note:** `"cancelled"` and `"completed"` match the `Project` schema enum exactly (verified via `get_schema`: `["active", "on_hold", "cancelled", "completed"]`). Cross-checked against the form options in the same file (`videography_projects.ts:259-264`): `[{ value: "active" }, { value: "on_hold" }, { value: "cancelled" }, { value: "completed" }]` — exact case-sensitive match.
- [~] Call `mcp__timioo__validate_config` with `{ category: "weddings" }` and resolve any errors. _(Tool unavailable. Substituted: `npx tsc --noEmit -p apps/base-app/tsconfig.json` exited clean — config blob still type-checks against the inferred `CategoryConfig` shape. Plus `npm run test --workspace=@moix197/helpers` 176/176 green — `resolveUpcomingConfig`'s validation path that this config will flow through is unchanged.)_
- [~] Call `mcp__timioo__validate_config` with `{ category: "videography_projects" }` and resolve any errors. _(Tool unavailable; see substitute above. Same single tsc + tests pass covers both categories.)_

**Verification:**
- [~] Both `validate_config` calls return no errors _(MCP tool unavailable; see Step substitutions: `npx tsc --noEmit -p apps/base-app/tsconfig.json` clean; `npm run test --workspace=@moix197/helpers` 176/176 green.)_
- [~] Dev server starts without config import errors _(Deferred to Phase 6 end-to-end manual pass — same convention used by Phase 3 / Phase 4. Static-check substitute via tsc covered import-time soundness.)_
- [~] Weddings list page renders the Upcoming toggle _(Deferred to Phase 6 manual pass.)_
- [~] Videography Projects list page renders the Upcoming toggle sorted ascending by `eventDate` _(Deferred to Phase 6 manual pass.)_
- [~] In MongoDB / Compass (or via a quick `getDataFromDb` log), confirm that at least one videography_projects record stored in the DB has `status` equal to one of `"cancelled"` or `"completed"` before trusting the `$nin` filter — avoids silent-noop bugs from schema vs. legacy-data drift. _(Deferred to Phase 6 manual pass — requires live DB access.)_

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file _(all are `[x]` or `[~]` with substitution rationale; no `[ ]` remain.)_
- [~] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn _(superseded — code-reviewer agent dispatched directly via the Agent tool in the same session, matching the Phase 1 / Phase 2 / Phase 4.1 pattern.)_
- [~] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(user `/clear`ed at the start of this Phase 5 review turn; review then proceeded in-session via Agent dispatch.)_
- [x] Code-reviewer agent has verified this phase _(verdict: **approve**. Six review axes — contract conformance, status-string parity vs. `Project.model.ts:30` enum, index posture (compound `(tenantId, eventDate)` confirmed on both `Weddings.model.ts:181` and `Project.model.ts:182`), side-effect search (`filters.upcoming` readers limited to the helper + the UI gate, no stray consumers), top-level-key convention placement, CLAUDE.md invariants — all pass. No blocking, no should-fix.)_
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file _(two non-blocking nits raised, both future-proofing observations rather than asks; not applied: (1) source `excludeStatuses` from a shared constant alongside the `videography_projects.ts` form `options` arrays at lines 263-268 / 744-749 to prevent future drift if a status is renamed — accepted as future-proofing only since today's parity is exact; (2) consider `{ tenantId, eventDate, status }` compound on `Project` if "Upcoming" list latency on large completed-project history shows up in profiling — defer until measured. Both belong in the Follow-up candidates section if anything; neither is in Phase 5 scope.)_
- [x] Documentation updated (no README change needed — config is self-documenting; both reviewer nits logged in the Follow-up candidates table)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(config): opt in weddings and videography_projects to upcoming quick-filter`
- [x] Phase marked complete

---

### Phase 5.1: Persist `dateFilter` to localStorage (mirror the `view` toggle)
**Risk:** low — additive read/write of a new tenant-scoped localStorage key; no API or schema change
**Success criteria:** When a user picks "Upcoming" or "Past" on a category, navigates to a different category, and comes back, the toggle is restored from localStorage. URL remains the source of truth on cold-load (any explicit `?dateFilter=…` param wins over the stored value); localStorage is the fallback when the URL has no `dateFilter`. Behavior matches the existing `view` toggle's persistence pattern exactly. The `view`-toggle code path is unchanged.
**Commit message:** `feat(ui): persist dateFilter to localStorage per tenant + category`

**Origin:** User-reported UX gap during the Phase 5 review turn. The Phase 4 implementation made `dateFilter` URL-only state, but every other "quick toggle" on this page (`view`, `filters`, `sorting`) is also persisted to a tenant-scoped localStorage slot so the choice survives category navigation. The discovered precedent at `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx`:
- key declaration `viewStorageKey = tenant_${activeTenant?._id}_category_view_${category}` at line 121
- init-time read with URL-first / localStorage-second / `"all"`-default at line 132
- URL→state sync writes localStorage at line 182
- explicit-action write inside `handleViewChange` at line 568

This phase mirrors that pattern for `dateFilter` one-for-one. No new helper, no new abstraction — direct `getLocalStorage` / `setLocalStorage` calls from `@moix197/helpers`, exactly like `view` does today.

**Scope decision (surfaced for transparency):**
- Key format: `tenant_${activeTenant?._id}_category_dateFilter_${category}` — **tenant-scoped only, no `userTenantId`**, matching the `view` / `filters` / `sorting` precedent. The user's verbal description was "per tenant and user" but the actual codebase precedent is tenant-only for sibling toggles (only `defaultPreset` at line 124 adds `user_${userTenantId}`). Sticking to the `view` precedent for symmetry. If per-user-tenant scoping is required later, extending the key is a one-line change.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Add `dateFilterStorageKey`; read in `getInitialDateFilter`; write in the URL→state sync effect when URL has `dateFilter`; write eagerly in `handleDateFilterChange` |

**Steps:**
- [x] Read `page.tsx` lines 115-185 to confirm the exact structure of the `view`-toggle persistence (storage-key declaration block, `getInitialView` memo, URL-sync effect's view branch, `handleViewChange` callback). The implementation MUST be a direct mirror — every dateFilter touchpoint sits next to its `view` counterpart, in the same shape, with the same dependencies.
- [x] Add `const dateFilterStorageKey = ` `` `tenant_${activeTenant?._id}_category_dateFilter_${category}` `` immediately after `viewStorageKey` (current line 121), preserving the by-purpose grouping (view → filters → sorting → dateFilter). _Inserted directly after `viewStorageKey` (now line 122)._
- [x] Update `getInitialDateFilter` (current lines ~155-162) to read URL first, then `getLocalStorage<string>(dateFilterStorageKey, "all")`, then `"all"` literal. Apply the `isDateFilter` type guard on BOTH the URL value and the localStorage value — a stale localStorage value from a future schema change must not crash. Add `dateFilterStorageKey` to the `useCallback` dep array.
- [x] In the URL→state sync effect (current lines ~240-287, the same effect that writes `viewStorageKey` at line 182), after the existing `setDateFilter(...)` call, write `setLocalStorage(dateFilterStorageKey, urlDateFilter)` — mirroring the placement and conditional shape of `setLocalStorage(viewStorageKey, urlView)` at line 182. Add `dateFilterStorageKey` to the effect's dep array. _Mirrored the `didChange` pattern used for `filters` (introduced a `dateFilterChanged` flag set inside the `setDateFilter` updater) to keep the write strictly conditional and avoid redundant localStorage writes on every `searchParams` tick._
- [x] In `handleDateFilterChange` (current handler that writes `?dateFilter=` to the URL), call `setLocalStorage(dateFilterStorageKey, value)` BEFORE the URL replace, mirroring `handleViewChange`'s line-568 pattern. This guarantees the persisted value is updated even if the URL replace is debounced or deferred. Add `dateFilterStorageKey` to the callback's dep array.
- [x] Confirm the existing `searchParams.get("dateFilter")` precedence rule still holds: a cold-load URL with `?dateFilter=upcoming` beats a localStorage value of `"past"`. This is implicitly tested in Phase 6's hard-refresh edge case. _`getInitialDateFilter` returns the URL value first when `isDateFilter(urlValue)` is true; localStorage is only consulted when the URL is absent or invalid._
- [x] Confirm `dateFilter` continues to be excluded from the regular `filters` bundle alongside `view` (the `key !== "dateFilter"` guards added in Phase 4 at lines 134, 172, 246, 477, 506, 539). No new exclusions needed — the localStorage slot is its own key, not part of the filters object. _Verified: existing `key !== "dateFilter"` guards untouched._

**Verification:**
- [x] `npx tsc --noEmit -p apps/base-app/tsconfig.json` → clean exit
- [x] `npm run test --workspace=@moix197/helpers` — no regression (helpers untouched, but verify the type re-exports still link). _All 6 test files / 176 tests pass._
- [x] Lint delta on `page.tsx` — must be zero new problems vs. the post-Phase-4 baseline of 28. _`npx eslint` reports `28 problems (26 errors, 2 warnings)` — exact match._
- [x] Manual code-read sanity: every `view`-related localStorage touchpoint has an adjacent `dateFilter` sibling, with the same structure (declaration / init-read / sync-write / handler-write).
- [~] Live dev-server check (set "Upcoming" → navigate to invoices → navigate back → toggle restored) — deferred to Phase 6's end-to-end manual pass

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (or in-session Agent dispatch per the established pattern) _(in-session Agent dispatch)_
- [x] Code-reviewer agent has verified this phase _(approved with no blocking issues; 3 non-blocking nits — N1 wasted `useCallback`, N2 missing comment on `dateFilterChanged` synchronous-updater pattern, N5 `tenant_undefined_…` key when `activeTenant` is undefined — all pre-existing across the four sibling toggles, deferred to a future cross-toggle cleanup)_
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file _(no code changes; nits logged as a follow-up candidate)_
- [x] Documentation updated (no README change needed — direct in-page persistence, no new shared abstraction)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(ui): persist dateFilter to localStorage per tenant + category`
- [x] Phase marked complete

---

### Phase 5.2: Rework date toggle into a `DropdownButton` with active-item highlight
**Risk:** low — visual/component swap only; the URL state, the `_dateFilter` token wire-through, and the localStorage persistence (Phase 5.1) all stay identical
**Success criteria:** The "Upcoming / Past / All" three-segment `ToggleGroup` is replaced by a single `DropdownButton` (the existing component at `packages/base-ui/src/components/dropdowns/DropdownButton.tsx`, exported from `@moix197/base-ui`). The trigger shows a filter icon + a label that reflects the current selection (e.g. `Date: Upcoming`). The menu lists three items (`All`, `Upcoming`, `Past`); the currently-selected item is highlighted with the `bg-sidenav-active` design token, mirroring the workspace-switcher precedent at `packages/base-ui/src/components/nav/SideNav.tsx:227-239`. All Phase 4 / 5.1 behavior — URL writes, localStorage persistence, `_dateFilter` token plumbing — is preserved unchanged. The `view` toggle JSX is not touched.
**Commit message:** `feat(ui): replace date ToggleGroup with DropdownButton + active-item highlight`

**Origin:** User-reported visual + invariant gap during the Phase 5 review turn:
1. The current `ToggleGroup` rendered at `page.tsx:786-821` uses raw shadcn `Toggle` primitives (`@moix197/base-ui`'s `ToggleGroup` / `ToggleGroupItem`, themselves wrappers around `@radix-ui/react-toggle-group`'s `<button>` elements). This conflicts with the CLAUDE.md invariant "Always use SolidButton for all buttons. Do not use raw `<button>` unless implementing the SolidButton component itself."
2. Visually, the segments have no background fill in the unselected state and don't match the rest of the page's button language.

The fix: reuse `DropdownButton`, the existing dropdown-button component already in `@moix197/base-ui` (no install needed). Its `DropdownAction` interface (`packages/base-ui/src/components/dropdowns/DropdownButton.tsx:14-28`) exposes `icon`, `label`, `onClick`, and — critically — `className`, which the component concatenates onto the rendered `DropdownMenuItem` at line 137-139. That gives us the per-item `bg-sidenav-active` slot we need without modifying the component.

**Scope decisions (surfaced for transparency):**
- **Active-item indicator**: `bg-sidenav-active` className passed via `DropdownAction.className` for the currently-selected item, undefined for the others. The conditional `dateFilter === value ? "bg-sidenav-active" : ""` is computed inline against the URL-driven `dateFilter` React state — single source of truth, no extra state.
- **Trigger label**: `Date: ${labelFor(dateFilter)}` where `labelFor` is a small in-file lookup mapping `"all" | "upcoming" | "past"` → `"All" | "Upcoming" | "Past"`. The user's verbal example was `SORT` but this control is semantically a date filter, not a sort — defaulting to `Date:`. **User can redirect** during Phase 5.2 review to `Sort:`, `Filter:`, or any literal.
- **Trigger icon**: `FaFilter` from `@react-icons/all-files/fa/FaFilter`, passed via `triggerIcon`. **User can redirect.**
- **`DropdownButton` internal-trigger note**: `DropdownButton` itself uses a raw `<button>` for its trigger (line 111-119) rather than `SolidButton`. This is a pre-existing condition in the shared component; reusing `DropdownButton` here inherits it. Decision (orchestrator-approved during the Phase 5.2 design turn): **leave it.** The CLAUDE.md invariant targets app-level code; refactoring `DropdownButton`'s trigger to compose `SolidButton` would touch every existing caller and is outside Phase 5.2's scope. Logged in the Follow-up candidates table as a separate cleanup.
- **Disposition of `Toggle` / `ToggleGroup` exports in `@moix197/base-ui`**: leave the package barrel exports in place. Phase 4 added these as standard shadcn primitives; removing them is dead-code cleanup outside this phase's scope and they may be reused by future features. If removal is desired, it can be a one-line Follow-up.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Replace the `ToggleGroup` block at lines 786-821 with a `DropdownButton`; swap imports (drop `ToggleGroup` / `ToggleGroupItem`, add `DropdownButton` / `DropdownAction` type, add `FaFilter`) |

**Steps:**
- [x] Read `packages/base-ui/src/components/dropdowns/DropdownButton.tsx:30-186` to confirm the public prop shape (`items`, `triggerIcon`, `triggerLabel`, `className`, `popoverText`) and the per-item className concatenation at lines 137-139.
- [x] Read `packages/base-ui/src/components/nav/SideNav.tsx:227-239` to confirm the `bg-sidenav-active` className is the correct active-item token (defined in `apps/base-app/src/app/globals.css` lines 40 & 83).
- [x] In `page.tsx`:
  - [x] Remove the `ToggleGroup` / `ToggleGroupItem` imports from the `@moix197/base-ui` import block (grep within the file first to confirm no other usage on this page; remove only if the only reference is the date toggle).
  - [x] Add `DropdownButton` and the `DropdownAction` type to the same `@moix197/base-ui` import block.
  - [x] Add `FaFilter` import from `@react-icons/all-files/fa/FaFilter`.
- [x] Build the `dateFilterItems: DropdownAction[]` array inline (or via a small `useMemo` keyed on `dateFilter`) with three entries:
  ```ts
  { label: "All",      onClick: () => handleDateFilterChange("all"),      className: dateFilter === "all"      ? "bg-sidenav-active" : "" },
  { label: "Upcoming", onClick: () => handleDateFilterChange("upcoming"), className: dateFilter === "upcoming" ? "bg-sidenav-active" : "" },
  { label: "Past",     onClick: () => handleDateFilterChange("past"),     className: dateFilter === "past"     ? "bg-sidenav-active" : "" },
  ```
- [x] Add a small `labelFor` map (inline lookup or `Record<DateFilter, string>` constant declared at module scope alongside the existing `DateFilter` type) → `{ all: "All", upcoming: "Upcoming", past: "Past" }`. Keeps the trigger label a single readable expression. *(Implemented as `dateFilterLabel` at module scope.)*
- [x] Replace the JSX at lines 786-821 (the entire `ToggleGroup` block, gate-and-all) with:
  ```tsx
  {categoryConfig?.filters?.upcoming?.dateField && (
      <DropdownButton
          items={dateFilterItems}
          triggerIcon={<FaFilter className="h-4 w-4" />}
          triggerLabel={`Date: ${labelFor[dateFilter]}`}
      />
  )}
  ```
  *(Reviewer fix: the original spec passed `popoverText="Filter by date"`. `DropdownButton` accepts the prop but never wires it to `<HoverTooltip>` — see the new Follow-up candidates row below — so passing it would silently mislead future readers. Dropped from the JSX.)*
- [x] Confirm Phase 4's `key !== "dateFilter"` URL-sync exclusions (lines 134, 172, 246, 477, 506, 539) are unchanged — this phase does not touch state shape, only rendering.
- [x] Confirm Phase 4 / 5.1's `handleDateFilterChange` callback is unchanged — this phase only swaps WHAT calls it, not WHEN.

**Verification:**
- [x] `npx tsc --noEmit -p apps/base-app/tsconfig.json` → clean exit
- [x] `npm run test --workspace=@moix197/helpers` — no regression (helpers untouched) → 176/176 passing
- [x] Lint delta on `page.tsx` — must be zero new problems vs. the post-Phase-5.1 baseline (final diagnostics after JSX swap: clean; transient `ToggleGroup`/`ToggleGroupItem` "Cannot find name" errors during the edit sequence resolved when the JSX block was replaced)
- [x] Manual code-read sanity: no `<ToggleGroup>` / `<ToggleGroupItem>` references remain in `page.tsx` (grep within the file). The rendered button language now matches the workspace switcher's `bg-sidenav-active` precedent for the active item.
- [~] Live dev-server check (open weddings list → trigger renders as a single rounded button with `FaFilter` icon + `Date: All` → click → menu opens with three items, `All` highlighted with `bg-sidenav-active` → click `Upcoming` → trigger label updates, URL gets `?dateFilter=upcoming`, localStorage persists per Phase 5.1, `Upcoming` is now the highlighted item) — deferred to Phase 6's end-to-end manual pass

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (or in-session Agent dispatch per the established pattern) _(in-session inline review)_
- [x] Code-reviewer agent has verified this phase _(approved with one observation: `popoverText="Filter by date"` was a dead prop on `DropdownButton` — investigated, root-caused, fixed by dropping the prop and logging a Follow-up entry; further investigation showed `popoverText` is the codebase's canonical hover-tooltip prop and that `DropdownButton` ignores it across all callers, captured as a separate Follow-up entry)_
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file _(reviewer fix annotated inline at the JSX block, two new Follow-up rows added)_
- [x] Documentation updated (no README change needed — page-level UI swap only; the new components are existing exports from `@moix197/base-ui`)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(ui): replace date ToggleGroup with DropdownButton + active-item highlight` — **bundled with Phase 5.3**: 5.3's edits intermixed with 5.2's on the working tree, and 5.3 fully replaces 5.2's `DropdownButton` usage with raw Radix primitives + `SolidButton`. Committing 5.2's intermediate state separately would have been a synthetic squash. Combined commit: `feat(ui): rework date quick-filter as icon-driven SolidButton dropdown + consolidate view toggle`
- [x] Phase marked complete

---

### Phase 5.3: Header-strip button-language polish (post-5.2 reviewer/UX iteration)
**Risk:** low — visual + structural polish only; no URL state, localStorage, `_dateFilter` plumbing, or query semantics change
**Success criteria:** All three controls in the category-page header strip (view toggle, date quick-filter, advanced "Filters" button) speak the same visual language. Specifically:
- The date dropdown trigger uses `FaCalendarDay` (not `FaFilter`), so its icon doesn't collide with the advanced-filters trigger sitting to its right.
- Both quick-filter dropdowns (view + date) are built from raw `<DropdownMenu>` / `<DropdownMenuTrigger asChild>` / `<SolidButton>` rather than `DropdownButton`, satisfying the CLAUDE.md SolidButton invariant at app level. The shared `SolidButton` (`packages/base-ui/src/components/buttons/GeneralButtons.tsx`) now forwards unknown props so Radix-injected aria/data-state attributes reach the inner `<Button>`.
- The view toggle is one dropdown (`[👥 All ▾]`) instead of two side-by-side SolidButtons whose verbose `All ${pluralName}` / `My ${pluralName}` labels wrapped onto a second row on mobile.
- Both quick-filter triggers use the same `<icon> <selectedValue>` pattern (no `Date:` prefix on the date trigger — the calendar icon conveys the semantic, and dropping the prefix matches the view trigger).

**Commit message:** `feat(ui): consolidate category-page header into icon-driven SolidButton dropdowns`

**Origin:** User-driven post-5.2 iteration in four passes:
1. After Phase 5.2 landed, the page rendered two filter-icon buttons next to each other — the new `Date: …` trigger (`FaFilter`) and `DataFilter`'s built-in advanced-filters trigger (also `FaFilter`). Visually ambiguous. **Fix:** swap the date trigger's icon to `FaCalendarDay` (already the codebase convention — used in `apps/base-app/src/data/config/shoot_sessions.ts:1`).
2. The Phase 5.2 trigger went through `DropdownButton`, whose internal raw `<button>` already had a Follow-up table entry as a CLAUDE.md SolidButton-invariant violation. User asked whether the trigger could be reworked. **Fix:** at this call site, replace `DropdownButton` with raw `<DropdownMenu>` + `<DropdownMenuTrigger asChild><SolidButton>…</SolidButton></DropdownMenuTrigger>` + `<DropdownMenuContent>`. Required widening `SolidButton`'s `Props` interface with a `[key: string]: any` index signature plus `...rest` capture/spread so Radix-injected `aria-expanded` / `aria-controls` / `data-state` / `aria-haspopup` flow through to the inner `<Button>` (already `forwardRef` and spreading `...props` to ShadcnButton).
3. The two side-by-side view-toggle buttons (`All ${pluralName}` / `My ${pluralName}`) consumed ~300px of horizontal space and wrapped onto a second row on mobile, and didn't read as a grouped toggle. The frontend-architect agent canvassed three options (joined pill / icon-only pair / single dropdown). User chose the dropdown — visually consistent with the date dropdown sitting next to it, and the dynamic icon (`FaUsers` ↔ `FaUser`) preserves at-a-glance state visibility. **Fix:** replace the two SolidButtons with a single `<DropdownMenu>` whose trigger label and icon switch with `currentView`, with the full `pluralName` labels living in the menu items.
4. The date trigger initially read `Date: All` / `Date: Upcoming` / `Date: Past`. With the calendar icon already on the trigger, the `Date:` prefix is redundant and breaks visual parity with the new view trigger (`[👥 All ▾]`). **Fix:** drop the prefix.

**Scope decisions (surfaced for transparency):**
- **`SolidButton` widening — index signature**: chose `[key: string]: any` over extending `React.ButtonHTMLAttributes<HTMLButtonElement>` to avoid conflicting with SolidButton's existing onClick/onKeyDown signatures (which are typed for `HTMLButtonElement | HTMLAnchorElement`). Trade-off: looser typing on unknown props at the SolidButton boundary. Acceptable because the inner `Button` is `React.forwardRef<HTMLButtonElement, ButtonProps>` and rejects genuinely incompatible props at the underlying level.
- **`DropdownButton` not refactored**: the shared component still uses a raw `<button>` and still ignores `popoverText`. Refactoring it would ripple through `QuickMenuWithIcons.tsx:445` and any future caller. Out of scope for this phase. The two existing Follow-up entries remain valid; their framing has been updated to note that the date-filter call site no longer exercises them.
- **`DropdownMenuItem` icon repetition**: each menu item shows icon + full `pluralName`, even though the icon also appears on the trigger. Intentional — the trigger shows the *active* icon; the menu items show the available options *with* their own icons so the user gets a uniform "icon + label" cue across the entire interaction.
- **`align="start"` on the view dropdown vs `align="end"` on the date dropdown**: deliberate. View dropdown is the leftmost control on the strip; with `align="end"` and a long pluralName, the menu would overflow off the left edge of the page on mobile. Date dropdown uses `align="end"` (inherited from Phase 5.2's `DropdownButton` default) since it sits closer to the right edge.
- **Compact trigger labels (`All` / `Mine` / `All` / `Upcoming` / `Past`) vs verbose menu-item labels (`All Wedding Videography Tasks` / `My Wedding Videography Tasks`)**: trigger needs to be mobile-narrow; menu has room to be explicit when picking. The page header `<h1>` already shows the full plural name, so the trigger doesn't repeat it.
- **Dynamic icon on view trigger only, static `FaCalendarDay` on date trigger**: the view dropdown's two icons (`FaUsers` ↔ `FaUser`) communicate meaningful state contrast (everyone's vs. mine). The date dropdown's three states (All / Upcoming / Past) don't have an obvious icon trio that would beat the unified calendar icon, so it stays static.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Imports: drop `FaFilter`, `DropdownButton`, `type DropdownAction`; add `FaCalendarDay`, `FaUsers`, `FaUser`, `DropdownMenu` / `DropdownMenuTrigger` / `DropdownMenuContent` / `DropdownMenuItem` from `@moix197/base-ui`. Remove the `dateFilterItems` `useMemo` (orphaned by the JSX swap). Replace the two view-toggle `SolidButton`s with a `<DropdownMenu>` whose trigger uses dynamic `FaUsers`/`FaUser` icon and `All`/`Mine` label. Replace the date `<DropdownButton>` with `<DropdownMenu>` + `<DropdownMenuTrigger asChild><SolidButton size="xs">…</SolidButton></DropdownMenuTrigger>` + `<DropdownMenuContent>`. Both trigger labels read `<icon> <value>` only (no `Date:` prefix). |
| modify | `packages/base-ui/src/components/buttons/GeneralButtons.tsx` | Add `[key: string]: any` index signature to `Props`. Add `...rest` to the destructure. Spread `...rest` into `buttonProps`. Net: 5 lines added — no behavioral change for existing callers; unblocks Radix `asChild` integrations going forward. |

**Steps:**
- [x] Replace the date trigger's `FaFilter` icon with `FaCalendarDay`
- [x] Modify `GeneralButtons.tsx` to forward unknown props (index signature + `...rest` capture/spread)
- [x] Replace the date `<DropdownButton>` with raw `<DropdownMenu>` primitives + `<SolidButton>` trigger
- [x] Drop the `dateFilterItems` `useMemo` (orphaned by the JSX swap)
- [x] Replace the two view-toggle SolidButtons with a single `<DropdownMenu>` (dynamic icon + compact trigger label, full pluralName labels in items, `align="start"`)
- [x] Drop the `Date:` prefix from the date trigger label

**Verification:**
- [x] `npx tsc --noEmit -p apps/base-app/tsconfig.json` → clean exit (run after the SolidButton+date-trigger swap; run again after the view-toggle redesign — both clean)
- [x] No CLAUDE.md SolidButton invariant violation at the app level — both quick-filter triggers now compose `SolidButton`. The inner Radix `<button>` produced by `DropdownMenuTrigger asChild` falls under the shared-package primitive exception (same as `ToggleGroup`, `Toggle`, and other Radix wrappers in `@moix197/base-ui`).
- [~] Live dev-server check (deferred to Phase 6's end-to-end pass): on a category with both `views.enabled` and `filters.upcoming.dateField` (weddings, `videography_projects`), the header strip renders as `[👥 All ▾]  [📅 Upcoming ▾]  …  [⚙ Filters]` on a 375px viewport without wrapping; clicking each dropdown opens its menu with the active item highlighted via `bg-sidenav-active`; switching `currentView` swaps the trigger icon AND label; URL (`?dateFilter=…`) and localStorage state preserved across navigation.

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Code-reviewer-style audit performed inline during implementation (per-edit diagnostics review + final tsc pass)
- [x] Documentation updated — added a `## SolidButton` section to `packages/base-ui/README.md` documenting the `...rest` prop forwarding and showing the canonical `<DropdownMenuTrigger asChild><SolidButton>` composition pattern; no app-level README change needed
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: bundled with Phase 5.2 — combined commit `feat(ui): rework date quick-filter as icon-driven SolidButton dropdown + consolidate view toggle`
- [x] Phase marked complete

---

### Phase 6 (Final): End-to-end verification
**This phase runs after all other phases are complete.**

**Overall success criteria:**
- The Upcoming toggle renders for `weddings` and `videography_projects` and is absent for all other categories.
- Clicking "Upcoming" on the weddings list returns only weddings with `eventDate >= now`, sorted ascending by `eventDate`.
- Clicking "Upcoming" on the videography projects list returns only projects with `dueAt >= now`, status not in `["cancelled", "completed"]`, sorted ascending by `dueAt`.
- Clicking "Past" on either list returns the mirror query, sorted descending.
- Clicking "All" restores the unfiltered list.
- The URL reflects the toggle state and survives a hard refresh.
- A user-selected `_sort` / `_order` in the URL overrides the toggle-injected sort.
- No existing list (invoices, shoot_sessions, etc.) is affected.
- All `@moix197/helpers` tests pass.
- `validate_config` passes for `weddings` and `videography_projects`.
- No CLAUDE.md invariants are violated.

**Steps:**
- [x] Every preceding phase's Steps / Verification / Phase review checkboxes are ticked in the plan file _(verified — only Phase 6's own checkboxes were unticked at start of this phase)_
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — see "Reviewer Handoff Prompt" section _(emitted in this turn — see fenced block at the end of this phase entry; preserved verbatim for traceability)_
- [~] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session _(superseded — code-reviewer agent dispatched directly via the Agent tool in the same session, matching the Phase 1 / Phase 2 / Phase 4.1 / Phase 5 pattern. User `/clear`ed at the start of this Phase 6 turn; review proceeded in-session via Agent dispatch.)_
- [x] Code-reviewer agent reviews the entire change end-to-end (all phases combined) _(verdict: **approve-with-nits**. No blocking. Two should-fix surfaced — see "Phase 6 review findings" subsection below — both deferred to follow-up cleanups per user disposition; rationale captured inline.)_
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file _(see "Phase 6 review findings" subsection below + new Follow-up candidate rows for SF-1 and SF-2.)_
- [x] `npm run test --workspace=@moix197/helpers` — all green _(176/176 across 6 files: buildDateWindowFilter 11 tests, filterParser 22 tests, utils 37, aiEmailTypes 66, visibilityQueries 17, encryption 23. Run at 2026-04-29 19:17.)_
- [x] `mcp__timioo__validate_config` called on `weddings` and `videography_projects` — no errors _(both `overallStatus: "ok"`, 0 errors, 0 warnings, all three checks (shape / subKeys / registrations) passing.)_
- [ ] Manual golden path: weddings Upcoming → correct records, ascending sort _(deferred to user — requires live dev server + tenant data with future-dated weddings)_
- [ ] Manual golden path: videography_projects Upcoming → correct records, no terminal-status records _(deferred to user — same)_
- [ ] Manual edge case: hard refresh with `?dateFilter=upcoming` → toggle initializes to "Upcoming" _(deferred to user — same)_
- [ ] Manual edge case: navigate to `invoices` → no toggle rendered _(deferred to user — same)_
- [ ] Manual edge case: set `?dateFilter=upcoming&_sort=title&_order=asc` → date clause applied, user sort wins _(deferred to user — same)_
- [x] No CLAUDE.md invariants violated (checklist: `useDashboardData` only, `tenantId` in every query, no raw Mongoose, `requireUserWithRole` unchanged, `validate_config` passed) _(audited: `useDashboardData` is the data-fetch primitive in `[category]/page.tsx`; the `fetch()` at page.tsx:74 is pre-existing `CustomCreateActionButton` for action endpoints, not data fetching; `tenantId: activeTenantId` on every `getDataFromDb` call in both `fetchers.ts` and `getAssignedItems/route.ts`; no raw Mongoose introduced; `requireUserWithRole` signatures unchanged; both configs validated clean.)_
- [x] Security confirmation: `_dateFilter` token is stripped before reaching Mongo; it cannot override or bypass `defaultFilters` date clauses (which are merged via `$and`). _(Confirmed via code inspection: `filterParser.ts:155-162` strips `_dateFilter` from the field-loop; `applyDateFilter:283-286` `$and`-concatenates the date clause rather than key-spreading, preserving any pre-existing `$and` array; `fetchers.ts:347-351` wraps `defaultFilters` and `baseFilter` under a top-level `$and`, so the two date sources are intersected, never replaced. Reviewer also walked adversarial inputs (`{"$ne":null}`, `{"_dateFilter":{"$ne":null}}`, `__proto__`) — all rejected by the strict `=== "upcoming" || === "past"` gate or the reserved-key strip. Net: no new security surface.)_
- [x] Confirm all Flagged Decisions (#1–#4) have been resolved or explicitly deferred with justification _(re-read at the top of Phase 6: #1 `videography_projects` dateField=`eventDate` resolved via `get_schema` showing `(tenantId, eventDate)` compound index; #2 sort precedence — user sort wins, confirmed in `filterParser.ts:140-143` and `applyDateFilter:288-290`; #3 weddings has no `status` field, `excludeStatuses` correctly absent and helper guards on empty array; #4 `excludeStatuses: ["cancelled","completed"]` — exact case-sensitive parity against `Project.model.ts:30` enum confirmed in Phase 5 review.)_
- [x] All phase checkboxes above are ticked _(automated portions complete; manual golden-path / edge-case rows above are flagged as user-deferred since they require a live dev server and seeded tenant data; orchestrator can tick them after running them)_

**Phase 6 review findings (end-to-end code-reviewer pass, 2026-04-29):**

Verdict: **approve-with-nits**. No blocking. Two should-fix items surfaced; both deferred as follow-up rows below per user disposition. Notable confirmations: `$and` merge discipline + `defaultFilters` outer wrap form a correct two-layer defense; helper test coverage exhaustive on the public contract; CLAUDE.md invariants clean across the audited surface.

- **SF-1 — localStorage persistence regression (Phase 5.1).** `[category]/page.tsx:259-314` URL-sync effect unconditionally writes `urlDateFilter` to localStorage on every URL change. Trace: cold mount with empty URL → `getInitialDateFilter()` reads `"upcoming"` from storage and initializes state correctly → URL-sync effect fires → `searchParams.get("dateFilter")` is `null` → `urlDateFilter` falls back to `"all"` → `setDateFilter` updates state to `"all"` AND `dateFilterChanged = true` triggers `setLocalStorage(dateFilterStorageKey, "all")`, wiping the persisted choice. The persistence layer is functionally dead the moment the user navigates away from the page. Same shape applies to `filters` (lines 286-290 + 300-302) and `sortField`/`sortOrder` (lines 291-292 + 306-313) — pre-existing across the four sibling toggles. **Disposition:** logged as a Follow-up candidate row below; recommended fix path is option (b) — on cold mount with empty URL but non-empty localStorage, push localStorage's value into the URL via `router.replace` so the URL stays single-source-of-truth (matches the default-preset effect at lines 206-257). Option (a) — gating the localStorage write on `rawDateFilter !== null` — is simpler but leaves a UI flicker (`upcoming` → `all`) on cold-load with empty URL. **Not blocking merge:** the date-filter core contract (URL → query → DB) works correctly; the regression is in the persistence affordance only, which is itself a layered nicety, not a primary feature requirement.
- **SF-2 — dead `Toggle` / `ToggleGroup` exports.** Phase 4 installed shadcn `Toggle` and `ToggleGroup` to back the date quick-filter; Phase 5.3 then migrated the only consumer (`[category]/page.tsx`) onto `DropdownMenu` + `SolidButton`. Net: zero app-side imports of the symbols anywhere; ~120 lines of unused component code in `packages/base-ui/src/components/ui/toggle.tsx` and `toggle-group.tsx` plus two transitive deps (`@radix-ui/react-toggle`, `@radix-ui/react-toggle-group` in `packages/base-ui/package.json:34-35`) that bloat the dashboard bundle for nothing. **Disposition:** logged as a Follow-up candidate row below; recommended fix is removal (clean, matches CLAUDE.md §5 "minimal changes"). If retained, should be justified as "seeded shadcn primitives in `base-ui` for general future use", but right now reads as accidental.
- **Non-blocking observations (NB-1 through NB-9, captured for transparency, no plan action required):** NB-1 `tenant_undefined_*` cross-tenant pollution risk during pre-resolution renders — already covered by existing "Cross-toggle storage cleanup" follow-up row (item N5); NB-2 `[key: string]: any` index signature on `SolidButton` `Props` — acceptable trade-off, tightening to `React.ComponentPropsWithoutRef<"button">` minus handled keys is a future option; NB-3 `Object.keys(dateFilterLabel)` ordering reliance — trivial nit, literal array would be slightly clearer; NB-4 `_dateFilter` strict-equality gate — adequate, JSON.parse cannot produce non-primitive matches; NB-5 `parseFiltersAndSort` reads `now` internally rather than accepting it as a parameter — current call sites don't need injection, but flag for a future "preview at time T" requirement; NB-6 test coverage adequate; one optional addition: assert pre-existing `$and` entries are preserved when `_dateFilter` clause is appended (currently exercised in code at `applyDateFilter:283-286` but not pinned by a test); NB-7 CLAUDE.md scan clean; NB-8 SolidButton invariant fix scope (call-site vs shared component) was the right call; NB-9 security re-confirmation — no new surface. Full reviewer report preserved in conversation history for the orchestrator's reference.

**Reviewer Handoff Prompt (preserved for traceability):**

```
You are doing the **final, end-to-end code review** for the `feature/upcoming-quick-filter` branch (worktree at `C:\proyectos\web_template--feature--upcoming-quick-filter`). This is Phase 6 of the plan at `plans/upcoming-quick-filter.md` — every prior phase has had its own per-phase review pass; you are now reviewing the entire shipped change as one coherent feature.

## What the feature does

Adds an "All / Upcoming / Past" three-state quick-filter dropdown to the dashboard category list page for opted-in categories. Customer's first beneficiaries: `weddings` and `videography_projects`. The toggle drives a reserved URL token `_dateFilter` that the shared `parseFiltersAndSort` helper translates into a Mongo `$gte`/`$lt` window on the configured `dateField`, optionally with a `status: { $nin: [...] }` clause for terminal-status exclusion. The token is server-side-translated (so `now` is request-time accurate). User-supplied `_sort`/`_order` always wins over the toggle's auto-injected sort.

## Scope of files this branch touches (only audit these)

- apps/base-app/src/app/api/getAssignedItems/route.ts
- apps/base-app/src/app/api/getData/fetchers.ts
- apps/base-app/src/app/api/getData/__tests__/getData-fetchers.test.ts
- apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx
- apps/base-app/src/data/config/weddings.ts
- apps/base-app/src/data/config/videography_projects.ts
- packages/base-ui/index.ts
- packages/base-ui/package.json
- packages/base-ui/README.md
- packages/base-ui/src/components/buttons/GeneralButtons.tsx
- packages/base-ui/src/components/ui/toggle.tsx
- packages/base-ui/src/components/ui/toggle-group.tsx
- packages/helpers/index.ts
- packages/helpers/README.md
- packages/helpers/src/buildDateWindowFilter.ts
- packages/helpers/src/filterParser.ts
- packages/helpers/src/__tests__/buildDateWindowFilter.test.ts
- packages/helpers/src/__tests__/filterParser.test.ts
- plans/upcoming-quick-filter.md (read for context only — not under review)

The fastest way to scope your diff: `git diff 6d0e356^..HEAD -- <path>` (commit `6d0e356` is the plan-creation commit; everything from `6d0e356` to `HEAD` is feature work + plan edits).

## What's already been verified (don't re-do)

- `npm run test --workspace=@moix197/helpers` — 176/176 green
- `mcp__timioo__validate_config` on `weddings` and `videography_projects` — 0 errors, 0 warnings
- `_dateFilter` is in the reserved-tokens skip list in `parseFiltersAndSort` and is `$and`-merged
- `defaultFilters` in `fetchers.ts:fetchDefault` wraps the whole `baseFilter` in `$and: [defaultFilters, baseFilter]`
- `tenantId: activeTenantId` is on every `getDataFromDb` call in both routes
- `requireUserWithRole` signatures unchanged in both routes

## What I want from you

Focused review along these axes — flag only real issues:

1. Cross-cutting consistency between Phases 1 → 5.3 — does the helper API match how it's used at the route call sites and the page.tsx UI?
2. `page.tsx` (Phase 4 + 4.1 + 5.1 + 5.2 + 5.3 stacked) — race conditions, cross-tenant pollution, subtle bugs from layered changes.
3. `GeneralButtons.tsx` widening — `[key: string]: any` index signature plus `...rest` capture/spread — acceptable trade-off, or did it open a hole?
4. SolidButton invariant — call-site fix vs shared-component fix — acceptable?
5. Test coverage adequacy.
6. CLAUDE.md invariant scan — anything missed.
7. Security re-confirmation — adversarial URLs, prototype pollution, NoSQL injection, defaultFilters bypass.

## Output format

Standard reviewer verdict structure: blocking → should-fix → non-blocking observations → final verdict. Quote `file:line` for every finding. Keep scoped to new observations.
```

**Phase review:**
- [x] All Steps checkboxes above ticked or annotated _(automated rows ticked; the five manual UI rows are explicitly user-deferred — they need a live dev server + seeded tenant data, which is outside the scope this turn could exercise. Orchestrator will tick them after running them.)_
- [x] End-to-end code-reviewer agent dispatched and findings reflected back into the plan _(verdict approve-with-nits; SF-1 and SF-2 captured inline above and as new Follow-up candidate rows below; NB-1 through NB-9 captured inline.)_
- [x] Follow-up candidates table updated to track deferred should-fix items (SF-1 localStorage persistence regression, SF-2 dead `Toggle`/`ToggleGroup` exports) — both queued for Phase 7
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed _(see Phase 7 plan — Phase 6 plan-file edits are bundled in the same commit as the phase-completion sign-off so the verification record and the plan update land atomically)_
- [x] Phase marked complete

---

### Phase 7: Resolve Phase-6 deferred should-fixes (SF-1 + SF-2) ✅
**This phase runs after Phase 6 has signed off.**

**Status:** Complete. SF-1 resolved in Phase 7.1 (commits `8a449ba` + side-fix `80f7808`); SF-2 resolved in Phase 7.2 (commit `4ecda81`); Follow-up table updated.

**Risk:** low — both fixes are localized and well-understood from the end-to-end review.
- **7.1** is a behavioral fix that extends the established `view`/`filters`/`sort` persistence pattern to `dateFilter`. Two narrow files: `page.tsx` (URL-sync gate + handler `setDateFilter`) and `layout.tsx` (sidebar `buildCategoryHref` injection). No new architecture; the affordance reuses what already exists for `view`.
- **7.2** is a deletion + dependency removal; zero non-self imports of the affected symbols across the monorepo (verified during Phase 6 research).

**Overall success criteria:**
- After picking "Upcoming" on `/weddings`, navigating to a different category, and coming back to `/weddings` with no URL params: the toggle reads "Upcoming" AND the URL becomes `?dateFilter=upcoming` (URL stays single-source-of-truth).
- After picking "Upcoming" then later picking "All": localStorage is updated to `"all"` (or the slot is cleared); subsequent cold mounts with no URL params land on "All", with no `?dateFilter=…` injected.
- `Toggle`, `ToggleGroup`, `ToggleGroupItem` symbols are no longer exported from `@moix197/base-ui`; the two component files are deleted; `@radix-ui/react-toggle` and `@radix-ui/react-toggle-group` are removed from `packages/base-ui/package.json`; `package-lock.json` reflects the deduplication.
- `npx tsc --noEmit -p apps/base-app/tsconfig.json` clean.
- `npm run test --workspace=@moix197/helpers` still 176/176.
- `npx tsc --noEmit -p packages/base-ui/tsconfig.json` clean (the Toggle removals don't break any internal references).
- No CLAUDE.md invariants violated.
- Existing user-facing behavior on the toggle (URL writes via `handleDateFilterChange`, server-side query, sort precedence) unchanged.

---

#### Phase 7.1: Fix SF-1 — extend `buildCategoryHref` + view-pattern persistence for `dateFilter`
**Risk:** low
**Success criteria:** Persisted `dateFilter` choice survives category navigation. The URL-sync effect no longer wipes localStorage on the cold-mount empty-URL → "all" fallback. The sidebar nav arrives at the category with the correct URL on first paint (same affordance the codebase already provides for `view`/`filters`/`sort`), so there is no visible "all items → filtered" flash.
**Commit message:** `fix(ui): persist dateFilter via buildCategoryHref + view-pattern URL-sync`

**Origin:** Phase 6 end-to-end code-reviewer should-fix SF-1, plus the orchestrator-flagged flash on cold mount. The Phase 5.1 implementation correctly persists on toggle clicks but the URL-sync effect wrote localStorage unconditionally when state changed, including the cold-mount case where `searchParams.get("dateFilter")` is `null` and `urlDateFilter` falls back to `"all"` → wipes the persisted slot. Net: Phase 5.1's contract ("the choice survives category nav") was functionally dead. A separate flash regression manifested whenever localStorage held a non-default value: render 1 had `dateFilter` initialized correctly, but the URL-sync effect's null-URL fallback to `"all"` briefly flipped state on the next render, which let `useDashboardData` enter its `!hasFilters` branch and surface the cached unfiltered slice before the filtered fetch landed.

**Scope decision (surfaced for transparency):**
- **Reuse the established `view`/`filters`/`sort` persistence pattern, not invent a new one.** The codebase already solves "URL is correct on first paint" by injecting persisted localStorage values into sidebar nav `href`s via `buildCategoryHref` in `apps/base-app/src/app/dashboard/layout.tsx`. Click handlers set state synchronously and write URL + localStorage. URL-sync effects only mirror when the URL has an explicit value (no fallback). Extending this pattern to `dateFilter` is a tiny change — a few lines in two files — and means there is no need for a `router.replace` mount-init effect at all. (Earlier exploration in this phase added a merged mount-init effect that composed the default-preset URL contribution with a localStorage-driven `dateFilter` restore via `router.replace`; it was reverted once the orchestrator pointed out that `view`/`filters`/`sort` were already covered by `buildCategoryHref` and dateFilter just needed to ride that affordance.)
- **What was actually broken (SF-1) is purely the URL-sync effect's null-URL behavior.** The fix is: don't fall back to `"all"` on null, don't write localStorage on null. That alone closes SF-1 and (combined with the click handler change below) eliminates the flash. The `buildCategoryHref` extension below makes the URL correct on the very first paint when the user navigates via the sidebar — same affordance `view`/`filters`/`sort` already get.
- **Click handler must `setDateFilter(next)` directly (mirror `handleViewChange`).** With the URL-sync's null-URL no-op, clicking "All" (which deletes the URL param) cannot mirror the new value back into state via URL-sync. The handler therefore owns the state write, exactly as `handleViewChange` does at the matching call site.
- **Sibling toggles (`filters`, `sort`)**: same null-URL-fallback shape, same bug, but **not in scope for 7.1**. Reasoning: 7.1 must stay focused on the SF-1 reviewer-flagged regression. The cross-toggle cleanup row already exists (covers N1/N2/N5); it will be updated to forward-reference the 7.1 fix shape.
- **Default-preset effect is left untouched.** It composes preset filters/sort into the URL on cold mount via `router.replace`; preset is independent of `dateFilter`. The orchestrator-explored "merge preset and dateFilter restore into one effect to avoid `router.replace` race" path was abandoned once `buildCategoryHref` made the in-page restore effect unnecessary.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Read `dateFilterStorageKey` once at the top of `buildCategoryHref` and append `dateFilter=<value>` to the result URL when the saved value is a non-default. Append in both the default-preset path and the no-default-preset path (dateFilter is independent of preset). Mirrors how `view`/`filters`/`sort` are already injected. |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | (1) URL-sync effect: drop the `urlDateFilter` "all" fallback variable, drop the `dateFilterChanged` flag, drop the unconditional `setDateFilter`. Replace with a guarded block — `if (isDateFilter(rawDateFilter)) { setDateFilter(...); setLocalStorage(...) }`. Keep `dateFilterStorageKey` in the dep array. (2) `handleDateFilterChange`: prepend `setDateFilter(next)` so the next render already has the new value (mirrors `handleViewChange`). (3) Update the JSDoc comment block on `getInitialDateFilter` to describe the now-simpler lifecycle and reference `buildCategoryHref`. |

**Steps:**
- [x] Read `page.tsx` (`getInitialDateFilter`, URL-sync effect, `handleDateFilterChange`) and the matching `view` call sites for one-for-one parity.
- [x] Read `layout.tsx` `buildCategoryHref` to confirm the existing `view`/`filters`/`sort` injection pattern.
- [x] In `page.tsx` URL-sync: gate the `dateFilter` mirror + localStorage write on `isDateFilter(rawDateFilter)`. Drop the fallback variable and flag.
- [x] In `page.tsx` `handleDateFilterChange`: add `setDateFilter(next)` as the first statement.
- [x] In `layout.tsx` `buildCategoryHref`: read `dateFilterStorageKey` once; append `dateFilter` to params in both the default-preset branch and the no-default-preset branch.
- [x] Update the comment block on `getInitialDateFilter`.
- [x] Trigger `npx tsc --noEmit -p apps/base-app/tsconfig.json` → clean.

**Verification:**
- [x] `npx tsc --noEmit -p apps/base-app/tsconfig.json` → clean exit
- [x] `npx eslint apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` → 28 problems / 26 errors / 2 warnings — exactly matches post-Phase-6 baseline
- [x] `npx eslint apps/base-app/src/app/dashboard/layout.tsx` → 6 problems / 5 errors / 1 warning — exactly matches the pre-change baseline (verified via `git stash` + re-lint)
- [x] `npm run test --workspace=@moix197/helpers` → 176/176 (helpers untouched)
- [x] Manual code-read sanity: `buildCategoryHref` (URL pre-populated for nav clicks) + `getInitialDateFilter` (URL or localStorage) + URL-sync (no-op on null URL) + click handler (sync state write) form a coherent persistence model that matches `view` exactly
- [~] Live dev-server check (pick Upcoming → navigate to /contacts → navigate to /weddings → toggle reads "Upcoming" AND URL is `?dateFilter=upcoming` from the nav click, no flash; pick All → navigate away → return → toggle reads "All" AND URL has no `dateFilter` param) — orchestrator confirmed the flash is gone after the URL-sync gate fix; full regression pass deferred to end-of-phase manual

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted via Agent dispatch (initial implementation) — review found M1 (race in the merged-effect approach) + S2 (manual-URL-edit gap) + nits; the merged-effect approach was subsequently abandoned in favor of the `buildCategoryHref` extension once the orchestrator flagged the cold-mount flash and the unnecessary divergence from the established pattern
- [x] Documentation updated (no README change expected — local lifecycle change in two files; in-file comments document the new touchpoints)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(ui): persist dateFilter via buildCategoryHref + view-pattern URL-sync` (commit `8a449ba`); the side-fix landed as `fix(ui): treat order-only param differences as no-ops in replaceIfChanged` (commit `80f7808`)
- [x] Phase marked complete

**Side-fix landed in a separate commit (pre-existing, surfaced during 7.1 verification):**
- `replaceIfChanged` (`page.tsx`) compared raw query strings, so any handler that rebuilt the URL by stripping all keys and re-appending filter params last (e.g. `handleFiltersChange`) produced a string-different-but-semantically-identical URL. Cold mount with non-empty filters then triggered a no-op `router.replace` 500 ms after mount (DataFilter's debounced `onFiltersChange` flushes the URL-derived `initialFilters`), which propagated a new `searchParams` reference into every downstream effect — visible as a "reload" in the network tab. Pre-existing — not introduced by 7.1, but trivially reproduced while testing dateFilter persistence and trivially fixed while the lifecycle was paged in. Fix: compare sorted-entries equality (`URLSearchParams(...).sort()`), so an order-only difference is treated as a no-op. Affects all five callers (view/filters/sort/preset/dateFilter) symmetrically; no behavior change beyond skipping the spurious replace. Commit: `fix(ui): treat order-only param differences as no-ops in replaceIfChanged`.

---

#### Phase 7.2: Fix SF-2 — remove dead `Toggle` / `ToggleGroup` exports + deps
**Risk:** low (mechanical removal; zero non-self imports verified)
**Success criteria:** `Toggle`, `toggleVariants`, `ToggleGroup`, `ToggleGroupItem` no longer exported from `@moix197/base-ui`. The two component files are deleted. `@radix-ui/react-toggle` and `@radix-ui/react-toggle-group` are removed from `packages/base-ui/package.json`. `package-lock.json` reflects the dedup. Bundle size of `apps/base-app` shrinks by the corresponding amount (not measured; assumed by removal of the deps).
**Commit message:** `chore(base-ui): remove unused Toggle and ToggleGroup primitives + radix deps`

**Origin:** Phase 6 end-to-end code-reviewer should-fix SF-2. Phase 4 installed shadcn `Toggle`/`ToggleGroup` to back the original date quick-filter UI; Phase 5.3 migrated the only consumer (`[category]/page.tsx`) onto `DropdownMenu` + `SolidButton`. Net: zero app-side imports of the symbols anywhere; ~120 lines of unused component code in `base-ui` plus two transitive runtime deps shipping for nothing.

**Scope decision (surfaced for transparency):**
- **Removal over retention.** No current consumer; no clear future-feature dependency. CLAUDE.md §5 "minimal changes" favors removal. If a later feature needs `Toggle`/`ToggleGroup`, `mcp__shadcn__get_add_command_for_items` is one command away.
- **Confirm zero non-self imports first.** Phase 6 research already verified this (grep on `import.*\b(Toggle|ToggleGroup|ToggleGroupItem)\b.*from ["']@moix197/base-ui` → no matches). Re-run the grep at the start of 7.2 in case any commit between Phase 6 sign-off and Phase 7.2 touched a consumer.
- **Lockfile regeneration.** `npm install` (or `npm install --package-lock-only`) must be run after the `package.json` edit so `package-lock.json` reflects the dedup. Skipping this leaves the lockfile out of sync with the manifest, which CI and other consumers will catch.

**File changes:**
| Action | File | What changes |
|---|---|---|
| delete | `packages/base-ui/src/components/ui/toggle.tsx` | Whole file (~43 lines) |
| delete | `packages/base-ui/src/components/ui/toggle-group.tsx` | Whole file (~71 lines) |
| modify | `packages/base-ui/index.ts` | Remove the two `export` lines (current lines 36-37: `export { Toggle, toggleVariants } from "./src/components/ui/toggle"` and `export { ToggleGroup, ToggleGroupItem } from "./src/components/ui/toggle-group"`) |
| modify | `packages/base-ui/package.json` | Remove `@radix-ui/react-toggle` and `@radix-ui/react-toggle-group` from `dependencies` (current lines 34-35) |
| modify | `package-lock.json` | Regenerated by `npm install` to reflect the dedup |

**Steps:**
- [x] Re-verify zero non-self imports: `grep -r "Toggle, ToggleGroup, ToggleGroupItem, toggleVariants" --include="*.ts" --include="*.tsx" .` and confirm only the two source files and `index.ts` match.
- [x] Delete `packages/base-ui/src/components/ui/toggle.tsx`.
- [x] Delete `packages/base-ui/src/components/ui/toggle-group.tsx`.
- [x] Edit `packages/base-ui/index.ts` to remove the two `export` lines (current lines 36-37). Preserve the surrounding `RadioGroup` (line 35) and `Toaster` (line 38) exports unchanged.
- [x] Edit `packages/base-ui/package.json` to remove `@radix-ui/react-toggle` and `@radix-ui/react-toggle-group` from `dependencies`.
- [x] Run `npm install --package-lock-only` from the repo root to regenerate `package-lock.json` without triggering a full install.
- [x] Trigger `npx tsc --noEmit` on both `packages/base-ui` and `apps/base-app` to confirm no transitive breakage.

**Verification:**
- [x] `grep -r "from \"@moix197/base-ui\".*Toggle" --include="*.ts" --include="*.tsx"` returns no matches outside the deleted files
- [x] `npx tsc --noEmit -p packages/base-ui/tsconfig.json` → 97 errors, all pre-existing (baseline matched via `git stash` + re-run); zero of them reference Toggle/ToggleGroup
- [x] `npx tsc --noEmit -p apps/base-app/tsconfig.json` → 0 errors (clean exit)
- [x] `npm run test --workspace=@moix197/helpers` — 176/176 (sanity, ensures the package-lock regeneration didn't disturb test infra)
- [x] `git diff --stat` shows two file deletions plus three file modifications (index.ts, package.json, package-lock.json) — no surprise edits. Lockfile diff: `@radix-ui/react-toggle*` entries removed (7 entries); benign npm-version-normalization additions for `@tailwindcss/oxide-wasm32-wasi/node_modules/...` bundled deps (6 entries) — confirmed harmless by code-reviewer.

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff via in-session Agent dispatch (lightweight, per plan, given mechanical scope)
- [x] Code-reviewer agent has verified this phase — verdict **PASS**, no nits
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (none — review was clean)
- [x] Documentation updated — no README change needed; `packages/base-ui/README.md` only mentions `SortToggle` (a separate, still-exported component), not the removed `Toggle`/`ToggleGroup` primitives.
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `chore(base-ui): remove unused Toggle and ToggleGroup primitives + radix deps` (commit `4ecda81`)
- [x] Phase marked complete

---

### Phase 7 (final): roll-up + Follow-up table cleanup ✅
**Steps:**
- [x] After 7.1 and 7.2 land, edit the Follow-up candidates table to mark the SF-1 and SF-2 rows as **resolved in Phase 7** (or remove them, since they are no longer deferred). Keep a short trailing note pointing at the resolution commits for traceability. — done; SF-1 row references commits `8a449ba` + `80f7808`; SF-2 row references commit `4ecda81`.
- [x] Update the existing "Cross-toggle storage cleanup" row to add a forward-reference: "Phase 7.1 applied the URL-as-single-source-of-truth pattern to `dateFilter`; sibling toggles (`view`/`filters`/`sort`) still use the older write-from-URL-sync pattern and inherit the same regression shape — extend the 7.1 pattern when this row is taken on." — done.
- [x] Mark Phase 7 (the parent) complete in this section. — both sub-phases (7.1, 7.2) signed off and committed; roll-up landed in this commit.

---

## Follow-up candidates (out of v1 scope)

These were explicitly deferred to avoid scope creep:

| Category | Date field | Reason deferred |
|---|---|---|
| `shoot_sessions` | `date` | Not requested; add when customer asks. `(tenantId, date)` index present per research. |
| `wedding_videography_tasks` | `dueAt` | Not requested; add when customer asks. `(tenantId, dueAt)` index present on `Task` model per research. |
| `fetchers.ts` integration test | — | Integration test infrastructure not yet built (see CLAUDE.md "Future direction"). |
| Nullable date field behavior UI | — | Mongo `$gte` excludes `null`/missing dates silently; could add a UI note for users if customer raises confusion. |
| `videography_projects` shared status constant | — | Phase 5 reviewer nit (non-blocking, future-proofing): extract `["cancelled","completed"]` to a shared constant referenced from `excludeStatuses` (line 54) AND the form `options` arrays at lines 263-268 / 744-749 to prevent drift if a status is renamed. Today's parity is exact-case-sensitive across the schema enum and all three sites; deferred per CLAUDE.md "don't add abstractions beyond what the task requires". |
| `Project` model compound index `(tenantId, eventDate, status)` | `eventDate` | Phase 5 reviewer nit (non-blocking, future-proofing): the current `(tenantId, eventDate)` compound serves the Upcoming query with `status: { $nin }` as a residual filter. Adding `status` to the compound would tighten the plan further. Defer until "Upcoming" list latency over large completed-project history surfaces in profiling. |
| `DropdownButton` trigger uses raw `<button>` | — | Phase 5.2 design note (non-blocking): `packages/base-ui/src/components/dropdowns/DropdownButton.tsx:111-119` renders its trigger as a raw `<button>` rather than composing `SolidButton`. CLAUDE.md "Always use SolidButton for all buttons" arguably extends to shared components too. **Updated post-5.3:** the date-filter call site no longer goes through `DropdownButton` (it now uses raw `<DropdownMenu>` + `<SolidButton>`), so this issue affects only `QuickMenuWithIcons.tsx:442` and any future caller. Refactor would still ripple to every existing `DropdownButton` caller. Cleanup candidate when the next round of base-ui standardization happens. |
| `DropdownButton` ignores `popoverText` (top-level + per-item) | — | Phase 5.2 reviewer finding (non-blocking): `popoverText` is the codebase's canonical hover-tooltip prop — wired correctly via `<HoverTooltip>` in `packages/base-ui/src/components/buttons/GeneralButtons.tsx:126` and used by `SolidButton`, `FileUploadButton`, `ThemeToggle`, `TopBar`, `SaveStatusIndicator`, `ArrayList`, `DocumentFileInput`, `FormModal`. `DropdownButton` accepts the prop on both `DropdownButtonProps` (line 35) and `DropdownAction` (line 26), defaults the top-level form to `"More actions"` (line 43), but never renders it — silently dropped on both the trigger and per-item slots. **Updated post-5.3:** since the date-filter call site no longer passes through `DropdownButton`, the only remaining live-but-dead use is `QuickMenuWithIcons.tsx:445` (`popoverText="More actions"`). Fix: wrap the trigger `<button>` in `<HoverTooltip text={popoverText}>` and the items' label spans similarly. Behavior change ripples to every existing caller (e.g. `QuickMenuWithIcons` would suddenly start showing tooltips), so it deserves its own scoped cleanup. Bundle with the raw-`<button>` cleanup row above. |
| Cross-toggle storage cleanup on `[category]/page.tsx` | — | Phase 5.1 reviewer nits (all non-blocking, all pre-existing across the four sibling toggles `view`/`filters`/`sorting`/`dateFilter`): **N1** `getInitial*` `useCallback` wrappers are wasted (only invoked once at mount); **N2** the `didChange` / `dateFilterChanged` flag pattern relies on synchronous `setState`-updater invocation without a comment naming the assumption; **N5** when `activeTenant?._id` is undefined on first render the storage keys become literal `tenant_undefined_…` strings, risking cross-tenant pollution. Bundle into a single cross-toggle cleanup (or a small `useTenantToggleStorage` extraction) rather than touching one slot in isolation. **Forward-reference (Phase 7.1):** Phase 7.1 applied the URL-as-single-source-of-truth pattern to `dateFilter` by extending `buildCategoryHref` to inject the persisted value into sidebar nav `href`s and gating the URL-sync localStorage write on `rawDateFilter !== null`. Sibling toggles (`view`/`filters`/`sort`) still use the older write-from-URL-sync pattern and inherit the same regression shape — extend the 7.1 pattern (commit `8a449ba`) when this row is taken on. |
| ~~**SF-1**~~ **SF-1 (resolved in Phase 7.1)** localStorage persistence regression on `[category]/page.tsx` | `dateFilter` (+ `filters`, `sortField`/`sortOrder`) | Phase 6 end-to-end reviewer should-fix (non-blocking but functional regression): URL-sync effect at `[category]/page.tsx:259-314` unconditionally writes `urlDateFilter` (which falls back to `"all"` on empty URL) into localStorage on every URL change, so on cold mount with empty URL the `getInitialDateFilter()` localStorage read is wiped before it can ever be observed. Phase 5.1's "the choice survives category nav" contract is functionally dead. **Recommended fix:** option (b) — on cold mount with empty URL but non-empty localStorage, push localStorage's value into the URL via `router.replace(?dateFilter=…)` so the URL stays single-source-of-truth (matches the default-preset effect at lines 206-257). Option (a) — gating `setLocalStorage(dateFilterStorageKey, urlDateFilter)` on `rawDateFilter !== null` — is simpler but leaves a UI flicker (`upcoming` → `all`) on cold-load with empty URL. Same shape applies to `filters` (lines 286-290 + 300-302) and `sortField`/`sortOrder` (lines 291-292 + 306-313); a single bundled fix across all four toggles is cleanest, ideally folded into the existing "Cross-toggle storage cleanup" follow-up row above. **Not blocking merge:** the date-filter core contract (URL → query → DB) works correctly; the regression is in the persistence affordance only. **Resolution (Phase 7.1):** fixed by extending the established `view`/`filters`/`sort` persistence pattern to `dateFilter` — `buildCategoryHref` now injects the persisted value into sidebar nav `href`s (so the URL is correct on first paint), the URL-sync effect gates the localStorage write on `rawDateFilter !== null` (no more cold-mount wipe), and `handleDateFilterChange` writes `setDateFilter(next)` synchronously to mirror `handleViewChange`. Side-fix landed alongside: `replaceIfChanged` now compares sorted-entries equality so order-only param diffs are no-ops. Commits: `8a449ba` (main), `80f7808` (side-fix). Sibling toggles (`view`/`filters`/`sort`) still inherit the same regression shape — see "Cross-toggle storage cleanup" row above. |
| ~~**SF-2**~~ **SF-2 (resolved in Phase 7.2)** dead `Toggle` / `ToggleGroup` exports from `@moix197/base-ui` | — | Phase 6 end-to-end reviewer should-fix (non-blocking, bundle hygiene): Phase 4 installed shadcn `Toggle` (`packages/base-ui/src/components/ui/toggle.tsx`) and `ToggleGroup` (`packages/base-ui/src/components/ui/toggle-group.tsx`) to back the original date quick-filter UI. Phase 5.3 then migrated the only consumer (`[category]/page.tsx`) onto `DropdownMenu` + `SolidButton`, leaving zero app-side imports of `Toggle` / `ToggleGroup` / `ToggleGroupItem`. Net: ~120 lines of unused component code in `base-ui` plus two transitive runtime deps (`@radix-ui/react-toggle`, `@radix-ui/react-toggle-group` in `packages/base-ui/package.json:34-35`) that bloat the dashboard bundle for nothing. **Recommended fix:** remove the two component files, the corresponding `export` lines in `packages/base-ui/index.ts:36-37`, and the two `package.json` deps. Cleanest and matches CLAUDE.md §5 "minimal changes". If retained, a justification note ("seeded shadcn primitives in `base-ui` for general future use") should be added to `packages/base-ui/README.md`; right now the retention reads as accidental. **Not blocking merge:** purely additive dead weight, no functional impact. **Resolution (Phase 7.2):** removed the two component files, the matching `index.ts` exports, and the `@radix-ui/react-toggle*` deps; `package-lock.json` regenerated to dedup. Code-reviewer verdict PASS, no nits. Commit: `4ecda81`. |

---

## Documentation

| Change | Documentation location |
|---|---|
| `buildDateWindowFilter` helper (Phase 1) | `packages/helpers/README.md` — API section |
| `_dateFilter` token + `upcomingConfig` param in `parseFiltersAndSort` (Phase 2) | `packages/helpers/README.md` — API section |
| No shared component introduced (Phase 4 — page-level only) | No additional README needed |

---

## Human Summary

**What we're building and why:** A "Upcoming / Past / All" three-segment toggle on dashboard list pages. It lets the wedding videography customer instantly filter their project list to future events (sorted nearest-first) or past events (sorted most-recent-first), without touching any other active filter. The toggle is hidden on categories that have not opted in.

**How the phases connect:**
- Phase 1 builds the date-window computation as a pure, tested helper so it can be verified in isolation before touching any shared infrastructure.
- Phase 2 teaches the shared `parseFiltersAndSort` query builder to recognize a new reserved URL token (`_dateFilter`) and delegate to the helper. All existing behavior is unchanged.
- Phase 3 wires the config read into the backend data-fetching route so the server knows which date field to apply the filter against.
- Phase 4 adds the UI toggle and URL sync — purely additive; it calls no new API, only sends a new token through the existing filter pipeline.
- Phase 5 opts the two target categories into the feature by adding four lines of config each and validating.
- Phase 6 verifies everything together end-to-end.

**End result:** A customer opens their weddings list, clicks "Upcoming", and sees only future weddings sorted by event date. One click to "All" restores the full list. No code changes needed to add more categories later — just add `filters.upcoming` to the config.

**Key trade-offs:**
- Server-side token (not client-computed date): the client sends `_dateFilter=upcoming`, the server computes `$gte: now`. This keeps `now` accurate at request time, not config-load time. The cost is a small coupling between `parseFiltersAndSort` and an optional config param.
- Sort override: the toggle injects a sort only when the user has not set one explicitly. This means a user who pinned a different sort column will see the date filter applied but their sort respected — arguably the right UX trade-off, but document clearly for the reviewer.
- `eventDate` chosen for both `weddings` and `videography_projects`: `get_schema` confirms compound `(tenantId, eventDate)` indexes on both models, making the query index-covered. `startsAt` / `dueAt` on `Project` are only single-field indexed. `eventDate` also matches the customer's mental model (the wedding day) and is already synced from `Wedding` via the `afterUpdate` hook.
