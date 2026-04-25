# Plan: Upcoming Quick-Filter for Dashboard Lists

**Created:** 2026-04-24
**Branch:** feature/upcoming-quick-filter
**Status:** Phases 1, 2, 2.1, and 3 complete; Phase 4 next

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

**Steps:**
- [ ] Read `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` lines 90–170 (URL state init) and lines 690–740 (DataFilter children slot / view toggle) to understand exact insertion points.
- [ ] Derive `dateFilter` state from URL params alongside the existing `currentView` pattern:
  ```ts
  const dateFilterParam = searchParams.get("dateFilter") ?? "all";
  const [dateFilter, setDateFilter] = useState<"all" | "upcoming" | "past">(
    dateFilterParam === "upcoming" || dateFilterParam === "past" ? dateFilterParam : "all"
  );
  ```
- [ ] Add `handleDateFilterChange` callback that:
  - Updates local state
  - Calls `router.replace` with updated `?dateFilter=` param (removes param entirely when value is `"all"` to keep URL clean)
- [ ] Inside the `DataFilter` children slot (around line 703–736), after the existing view toggle, add:
  ```tsx
  {config.filters?.upcoming?.dateField && (
    <ToggleGroup
      type="single"
      variant="outline"
      value={dateFilter}
      onValueChange={(val) => handleDateFilterChange((val || "all") as "all" | "upcoming" | "past")}
    >
      <ToggleGroupItem value="all">All</ToggleGroupItem>
      <ToggleGroupItem value="upcoming">Upcoming</ToggleGroupItem>
      <ToggleGroupItem value="past">Past</ToggleGroupItem>
    </ToggleGroup>
  )}
  ```
- [ ] Inject `_dateFilter` into the filter object passed to `useDashboardData`:
  - Only inject when `dateFilter !== "all"` (omit the key entirely for "all" to avoid sending a no-op token)
  - Merge alongside existing `individualFilter` / `allowFilterByMember` bundle
- [ ] Import `ToggleGroup` and `ToggleGroupItem` from the shadcn registry path (already installed; confirm path with `mcp__shadcn__view_items_in_registries` if unsure)
- [ ] No `useNotificationActions` needed — no user-facing error surface for this toggle

**Verification:**
- [ ] Navigate to a category list page for a category that does NOT have `filters.upcoming` — toggle is absent
- [ ] Navigate to the `weddings` category (after Phase 5 opts it in) — toggle is present
- [ ] Click "Upcoming" → URL shows `?dateFilter=upcoming`; list reloads with ascending eventDate sort
- [ ] Click "Past" → URL shows `?dateFilter=past`; list reloads with descending eventDate sort
- [ ] Click "All" → `dateFilter` param removed from URL; list reloads with no date restriction
- [ ] Refresh page with `?dateFilter=upcoming` in URL → toggle initializes to "Upcoming" segment

**Phase review:**
- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Documentation updated (no README change needed — page-level UI, not a shared component)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(ui): add UpcomingFilterToggle to category list page`
- [ ] Phase marked complete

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
- [ ] Call `mcp__timioo__get_config_api` to confirm the contract for the `filters` key before editing.
- [ ] Edit `apps/base-app/src/data/config/weddings.ts` — add or extend the `filters` key:
  ```ts
  filters: {
    upcoming: {
      dateField: "eventDate",
      // excludeStatuses intentionally absent — Wedding model has no status field
    },
  },
  ```
- [ ] Edit `apps/base-app/src/data/config/videography_projects.ts` — preserve `allowFilterByMember`, add `upcoming`:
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
  > **Status string note:** `"cancelled"` and `"completed"` match the `Project` schema enum exactly (verified via `get_schema`: `["active", "on_hold", "cancelled", "completed"]`).
- [ ] Call `mcp__timioo__validate_config` with `{ category: "weddings" }` and resolve any errors.
- [ ] Call `mcp__timioo__validate_config` with `{ category: "videography_projects" }` and resolve any errors.

**Verification:**
- [ ] Both `validate_config` calls return no errors
- [ ] Dev server starts without config import errors
- [ ] Weddings list page renders the Upcoming toggle
- [ ] Videography Projects list page renders the Upcoming toggle sorted ascending by `eventDate`
- [ ] In MongoDB / Compass (or via a quick `getDataFromDb` log), confirm that at least one videography_projects record stored in the DB has `status` equal to one of `"cancelled"` or `"completed"` before trusting the `$nin` filter — avoids silent-noop bugs from schema vs. legacy-data drift.

**Phase review:**
- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Documentation updated (no README change needed — config is self-documenting; see Human Summary for follow-up candidates)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(config): opt in weddings and videography_projects to upcoming quick-filter`
- [ ] Phase marked complete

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
- [ ] Every preceding phase's Steps / Verification / Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — see "Reviewer Handoff Prompt" section
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end (all phases combined)
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] `npm run test --workspace=@moix197/helpers` — all green
- [ ] `mcp__timioo__validate_config` called on `weddings` and `videography_projects` — no errors
- [ ] Manual golden path: weddings Upcoming → correct records, ascending sort
- [ ] Manual golden path: videography_projects Upcoming → correct records, no terminal-status records
- [ ] Manual edge case: hard refresh with `?dateFilter=upcoming` → toggle initializes to "Upcoming"
- [ ] Manual edge case: navigate to `invoices` → no toggle rendered
- [ ] Manual edge case: set `?dateFilter=upcoming&_sort=title&_order=asc` → date clause applied, user sort wins
- [ ] No CLAUDE.md invariants violated (checklist: `useDashboardData` only, `tenantId` in every query, no raw Mongoose, `requireUserWithRole` unchanged, `validate_config` passed)
- [ ] Security confirmation: `_dateFilter` token is stripped before reaching Mongo; it cannot override or bypass `defaultFilters` date clauses (which are merged via `$and`). Verify by inspecting the final `filterQuery` in a debug log for at least one request.
- [ ] Confirm all Flagged Decisions (#1–#4) have been resolved or explicitly deferred with justification
- [ ] All phase checkboxes above are ticked

---

## Follow-up candidates (out of v1 scope)

These were explicitly deferred to avoid scope creep:

| Category | Date field | Reason deferred |
|---|---|---|
| `shoot_sessions` | `date` | Not requested; add when customer asks. `(tenantId, date)` index present per research. |
| `wedding_videography_tasks` | `dueAt` | Not requested; add when customer asks. `(tenantId, dueAt)` index present on `Task` model per research. |
| `fetchers.ts` integration test | — | Integration test infrastructure not yet built (see CLAUDE.md "Future direction"). |
| Nullable date field behavior UI | — | Mongo `$gte` excludes `null`/missing dates silently; could add a UI note for users if customer raises confusion. |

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
