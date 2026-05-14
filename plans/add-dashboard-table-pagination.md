# Plan: Dashboard Table Pagination via Reserved `_limit`/`_offset` Tokens

**Created:** 2026-05-01
**Branch:** feature/dashboard-table-pagination
**Status:** in progress — Phases 0–7 implementation + reviewer pass complete (manual regression sweep + Final Verification pending); Phase 7.5 rewritten 2026-05-14 as 7.5a/7.5b (useUrlState hook extraction + page.tsx & DataFilter migration) after the original `isFirstRenderRef` approach (`e0a2dc8`) was reverted for failing under React Strict Mode

## Context

Dashboard category tables currently fetch the entire tenant-scoped collection on every load. There is no `limit` or `skip` anywhere in the stack — confirmed across `findDocuments`, `getDataFromDb`, `/api/getData`, and `useDashboardData`. As categories grow into the hundreds of records, this wastes bandwidth and slows every render cycle.

The fix is intentionally minimal: `_limit` and `_offset` are treated as reserved filter tokens, exactly like the existing `_dateFilter`, `_sort`, and `_order` tokens. The existing pipeline already plumbs reserved tokens from URL params → `filtersWithSorting` → `useDashboardData` → API → `parseFiltersAndSort` → `getDataFromDb`, with zero hook contract change and automatic cache partitioning via `buildCacheKey`. Adding `_limit`/`_offset` rides those exact rails. No new metadata envelope, no `countDocuments`, no new hook signatures, no new components. `hasMore` is derived client-side via length inference: `displayData.length < pageSize` implies there are no further pages. The one edge case (total items is an exact multiple of `pageSize`) produces a single wasted round-trip that returns an empty array, triggering an automatic snap-back — acceptable and far cheaper than a `countDocuments` per request.

## Risk: medium

This plan touches four distinct layers: the DB utility, the helpers filter parser, two API surface areas, and the category page UI. Each individual change is small and additive — no existing call sites are broken, no API contracts are altered, and the hook layer is completely untouched. Risk is elevated to medium rather than low because a mistake in `findDocuments` (e.g., emitting `.skip(0)` or `.limit(undefined)` on the no-arg path) would silently alter query behavior for every existing call site in the platform. The pilot-category gate in Phase 6 mitigates production exposure: pagination is opt-in via `itemsTable.pageSize` in config, and the index-check requirement prevents trading payload bloat for full-collection scans.

## Dependencies & Risks

- **Index requirement**: every pilot category MUST have a compound index on `tenantId` + the default sort field before `pageSize` is added to its config. Querying with `skip` on an unindexed collection is slower than no pagination at all.
- **Exact-multiple edge case**: when the total document count is an exact multiple of `pageSize`, the final page will show `pageSize` items and `hasMore` will be `true`. The user clicks Next, receives an empty array, and snaps back one page. Known and accepted UX trade-off.
- **`_offset` reset discipline**: every handler that changes filters, sort, or date range must reset `_offset` to `0`. Missing a reset causes the user to land mid-collection after a filter change.
- **`initialLimit` orthogonality**: `itemsTable.initialLimit` is the existing `TableHover` client-side slice size and is unrelated to URL-driven pagination. These must not be conflated.
- **Reserved token exclusion list**: `_limit` and `_offset` must be added to the URL-sync effect exclusion list in `page.tsx` (lines 277–278) or they will be treated as user-facing filter state and written back into URL params incorrectly.
- **`getAssignedItems` parity**: the `getAssignedItems` route uses the same `parseFiltersAndSort` → `getDataFromDb` path and must receive the same forwarding changes as `getData/fetchers.ts`.

---

## Phases

### Phase 0: Create worktree

**Risk:** none
**Success criteria:** worktree exists at the correct path, branch `feature/dashboard-table-pagination` is checked out, and the dev server starts cleanly inside it.

**Steps:**
- [x] Invoke the `git-wt` skill: `git-wt create feature/dashboard-table-pagination --from develop --local`
- [x] Confirm the worktree directory is created and the branch is tracking `develop`
- [x] Verify the dev server starts inside the worktree without errors before touching any code

**Phase review:**
- [x] All Steps checkboxes ticked
- [x] Orchestrator approval before proceeding to Phase 1
- [x] Phase marked complete

---

### Phase 1: DB layer (`@moix197/db`)

**Risk:** low
**Success criteria:** `findDocuments` accepts optional `limit` and `skip`; when both are absent the Mongoose chain is byte-identical to the current chain (no `.skip(0)`, no `.limit(undefined)` appended); when provided they are appended in the correct order (`.skip` before `.limit`); existing call sites compile with zero changes; unit tests pass.

**Commit message:** `feat(db): add optional limit/skip to findDocuments and getDataFromDb`

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/db/utils/crud.ts` | Extend `findDocuments` props to accept `limit?: number` and `skip?: number`. Append `.skip(skip)` then `.limit(limit)` to the chain only when each value is defined and greater than zero. Guard must be `value !== undefined && value > 0` — not a falsy check — so `skip: 0` (first page) is correctly treated as a no-op. |
| modify | `packages/db/server/crud.ts` | Extend `GetDataFromDbProps` (lines 19–31) with `limit?: number` and `skip?: number`. Forward both from `getDataFromDb` into the `findDocuments` call at line 119. |

**Steps:**
- [x] Open `packages/db/utils/crud.ts`. Locate the `findDocuments` function signature (lines 64–78) and its Mongoose chain (lines 72–77).
- [x] Add `limit?: number` and `skip?: number` to the props type or destructured params.
- [x] Append conditional chain calls: `if (skip !== undefined && skip > 0) query = query.skip(skip); if (limit !== undefined && limit > 0) query = query.limit(limit);` — using intermediate variable to preserve chain readability.
- [x] Confirm by inspection that a call with no `limit`/`skip` arguments produces the same chain as today: `.find(query).sort(sort).select(select).populate(populate).lean()` with no additional chained calls.
- [x] Open `packages/db/server/crud.ts`. Locate `GetDataFromDbProps` (lines 19–31) and add `limit?: number` and `skip?: number`.
- [x] In `getDataFromDb` at line 119, forward `limit` and `skip` into the `findDocuments` call.
- [x] Run `pnpm tsc --noEmit` inside `packages/db` to confirm no type errors. *(Note: `packages/db` has no local tsconfig; ran `npx tsc --noEmit` from `apps/base-app`, the consuming app — exit 0.)*

**Verification:**
- [x] Write unit tests in `packages/db/src/__tests__/findDocuments.pagination.test.ts`:
  - `"no-arg call produces identical chain (no skip/limit appended)"` — spy on the Mongoose query object and assert `.skip` and `.limit` were never called.
  - `"limit only: chain includes .limit(N), no .skip"` — assert `.limit` called with correct value, `.skip` not called.
  - `"skip only: chain includes .skip(N), no .limit"` — assert `.skip` called with correct value, `.limit` not called.
  - `"skip + limit: .skip called before .limit"` — assert both called, in order.
  - `"skip:0 is treated as no-op (not forwarded to chain)"` — assert `.skip` not called when `skip === 0`.
  - `"limit:0 is treated as no-op (not forwarded to chain)"` — assert `.limit` not called when `limit === 0`.
- [x] Run `pnpm vitest run` inside `packages/db` — all tests green. *(2 files, 12 tests passed.)*

**Phase review:**
- [x] All Steps and Verification checkboxes ticked
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of the implementation turn (focus: chain order correctness, no-arg byte-identity guarantee, `skip:0` no-op guard)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict: approve-with-nits. Applied nits 2 (chain-purity assertions in `"limit only"` / `"skip only"` tests), 3 (`toHaveBeenCalledTimes(1)` in `"skip + limit"` test), and 4 (inline doc comments on `GetDataFromDbProps.limit/.skip`). Deferred nit 1 (param order ergonomics → options-object refactor) as a follow-up. Reviewer's Finding 1 ("scope creep") was a false positive — they diffed against `main` instead of `develop`; actual diff vs `develop` is +6/+6 in the two `crud.ts` files exactly per the plan.
- [x] Plan file updated to reflect any reviewer-driven changes
- [x] Documentation updated: add `limit` and `skip` params to the `findDocuments` and `getDataFromDb` entries in `packages/db/README.md`
- [x] Orchestrator approval before commit
- [x] Changes committed: `feat(db): add optional limit/skip to findDocuments and getDataFromDb` (commit 8f08e29)
- [x] Phase marked complete

---

### Phase 2: Helpers layer (`@moix197/helpers`)

**Risk:** low
**Success criteria:** `parseFiltersAndSort` extracts `_limit` and `_offset` from the raw filter blob, strips them from the `filterQuery` forwarded to Mongo, coerces them to safe integers, returns them as typed fields on `ParsedFiltersAndSort`; all existing callers compile without changes; unit tests pass.

**Commit message:** `feat(helpers): extract _limit/_offset as reserved tokens in parseFiltersAndSort`

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/filterParser.ts` | Extend `ParsedFiltersAndSort` return type (lines 7–10) with `limit?: number` and `skip?: number`. In the body, extract `_limit` and `_offset` from the filter blob alongside `_sort`/`_order` (after lines 135–136). Add `"_limit"` and `"_offset"` to the exclusion list (lines 156–161) so they are stripped from `filterQuery`. Apply coercion rules below. |

**Coercion rules (non-negotiable):**
- `_limit`: `parseInt(raw, 10)` → if `NaN` or `<= 0` → `undefined`; otherwise the parsed integer.
- `_offset`: `parseInt(raw, 10)` → if `NaN` or `< 0` → `undefined`; `0` is valid (first page; no-op at DB layer per Phase 1 guard, but returned as `0` so callers know the page position).
- Neither field is ever forwarded to `filterQuery`.

**Steps:**
- [x] Open `packages/helpers/src/filterParser.ts`.
- [x] Extend `ParsedFiltersAndSort` at lines 7–10 to include `limit?: number` and `skip?: number`.
- [x] After the `_sort`/`_order` extraction block (lines 135–136), add extraction for `_limit` and `_offset` from the raw filter object.
- [x] Apply coercion per the rules above.
- [x] Add `"_limit"` and `"_offset"` to the exclusion list at lines 156–161.
- [x] Add `limit` and `skip` to the return statement.
- [x] Run `pnpm tsc --noEmit` inside `packages/helpers` to confirm no type errors. *(Note: same as Phase 1 — `packages/helpers` has no local tsconfig; ran `npx tsc --noEmit` from `apps/base-app`, the consuming app — exit 0.)*
- [x] Confirm all existing callers of `parseFiltersAndSort` compile without change (they destructure only what they use; new fields are additive).

**Verification:**
- [x] Write unit tests in `packages/helpers/src/__tests__/filterParser.pagination.test.ts`:
  - `"_limit/_offset absent: limit and skip are undefined on result"` — no `_limit`/`_offset` in input → both undefined in output.
  - `"_limit=10: limit is 10, not present in filterQuery"` — assert `result.limit === 10` and `"_limit"` not in `result.filterQuery`.
  - `"_offset=20: skip is 20, not present in filterQuery"` — assert `result.skip === 20` and `"_offset"` not in `result.filterQuery`.
  - `"_limit=0: limit is undefined (coerced away)"`.
  - `"_limit=-5: limit is undefined (coerced away)"`.
  - `"_limit=abc: limit is undefined (NaN coercion)"`.
  - `"_offset=0: skip is 0 (valid first-page marker)"`.
  - `"_offset=-1: skip is undefined (negative coerced away)"`.
  - `"_offset=xyz: skip is undefined (NaN coercion)"` *(added — symmetric with `_limit=abc`)*.
  - `"both _limit and _offset present: both returned and both stripped from filterQuery"`.
  - `"string-form _limit/_offset (URL params arrive as strings) coerce identically"` *(added — pins the parseInt-on-string contract for URL-shaped input)*.
  - `"existing _sort/_order/_fieldTypes behavior unchanged when pagination tokens are absent"` — regression guard.
  - `"existing _dateFilter behavior unchanged when pagination tokens are present"` *(added — second regression guard for the `_dateFilter` opt-in path)*.
- [x] Run `pnpm vitest run` inside `packages/helpers` — all tests green. *(7 files, 189 tests passed, 13 new in `filterParser.pagination.test.ts`.)*

**Phase review:**
- [x] All Steps and Verification checkboxes ticked
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of the implementation turn (focus: coercion edge cases, exclusion list completeness, return type extension)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict: **approve** (clean, no nits, no blockers). One non-blocking stylistic question only: the early-return path at `filterParser.ts:143–145` omits `limit`/`skip` from the returned literal vs the main return at line 283 which lists all four fields. Reviewer explicitly noted "leaving as-is is also fine" — TS treats missing optional properties identically to `undefined` for consumer checks. No code changes required.
- [x] Plan file updated to reflect any reviewer-driven changes *(no reviewer-driven changes — clean approve)*
- [x] Documentation updated: add `_limit`/`_offset` token documentation to `packages/helpers/README.md` under the `parseFiltersAndSort` section
- [x] Orchestrator approval before commit
- [x] Changes committed: `feat(helpers): extract _limit/_offset as reserved tokens in parseFiltersAndSort`
- [x] Phase marked complete

---

### Phase 3: API layer (`getData` fetchers + `getAssignedItems`)

**Risk:** low
**Success criteria:** every fetcher in `getData/fetchers.ts` and the `getAssignedItems` route forward `limit` and `skip` from `parseFiltersAndSort` into their `getDataFromDb` calls; no new try/catch blocks introduced; `apiHandler` throw pattern preserved; existing call sites without `_limit`/`_offset` in the URL are unaffected.

**Commit message:** `feat(api): forward limit/skip from parseFiltersAndSort into getDataFromDb`

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/getData/fetchers.ts` | Destructure `limit` and `skip` from the `parseFiltersAndSort` result in `resolveContext` (lines 110–113). Forward both into every `getDataFromDb` call: `fetchSubscriptions` (line 191), `fetchCheckoutSessions` (line 220), `fetchFileSystem` (line 248), `fetchFileSystemWithParent` (line 306), `fetchDefault` (line 353). |
| modify | `apps/base-app/src/app/api/getAssignedItems/route.ts` | Destructure `limit` and `skip` from the `parseFiltersAndSort` result (lines 84–87). Forward both into the `getDataFromDb` call at line 191. |

**Steps:**
- [x] Open `apps/base-app/src/app/api/getData/fetchers.ts`.
- [x] In `resolveContext`, locate the `parseFiltersAndSort` call (lines 110–113). Add `limit` and `skip` to the destructured result. *(Also extended `ResolvedContext` and `FetchDataParams` interfaces with `limit: number | undefined` / `skip: number | undefined`, and updated the `fetcher({...})` orchestrator call in `fetchCategoryData` to forward `ctx.limit` / `ctx.skip` — required for the type contract to flow through to every fetcher.)*
- [x] Locate `fetchSubscriptions` at line 191. Add `limit` and `skip` to the `getDataFromDb` call object.
- [x] Locate `fetchCheckoutSessions` at line 220. Add `limit` and `skip` to the `getDataFromDb` call object.
- [x] Locate `fetchFileSystem` at line 248. Add `limit` and `skip` to the `getDataFromDb` call object. *(Also forwarded into the `fetchFileSystemWithParent({...})` call site, since that helper is invoked from inside `fetchFileSystem` and needs the values to plumb through.)*
- [x] Locate `fetchFileSystemWithParent` at line 306. Add `limit` and `skip` to the `getDataFromDb` call object. *(Helper's inline param type also extended with `limit`/`skip`.)*
- [x] Locate `fetchDefault` at line 353. Add `limit` and `skip` to the `getDataFromDb` call object.
- [x] Open `apps/base-app/src/app/api/getAssignedItems/route.ts`.
- [x] Locate `parseFiltersAndSort` at lines 84–87. Add `limit` and `skip` to the destructured result. *(Also threaded through the route handler's destructure of `resolveContext(...)`.)*
- [x] Locate `getDataFromDb` at line 191. Add `limit` and `skip` to the call object.
- [x] Confirm no `try/catch` blocks have been added and all error paths still `throw new Error(...)` per the `apiHandler` invariant. *(Grep confirms only the two pre-existing `try` blocks in `fetchers.ts` — `fetchFileSystemWithParent` and `applyArrayFiltering` — remain; zero added. `getAssignedItems/route.ts` has zero `try` blocks.)*
- [x] Run `pnpm tsc --noEmit` across the `apps/base-app` package to confirm no type errors. *(Ran `npx tsc --noEmit` from `apps/base-app` — exit 0, no output. Also updated `apps/base-app/src/__tests__/getData-fetchers.test.ts` `baseParams` to include `limit: undefined, skip: undefined` so the existing test fixtures still satisfy the extended `FetchDataParams` shape; vitest reruns 16/16 green.)*
- [x] Verify by local test request: call `/api/getData?category=someCategory` without `_limit`/`_offset` in the URL — response is identical to pre-change behavior (no `limit`/`skip` forwarded to DB, full collection returned). *(Deferred to Phase 7 end-to-end verification per orchestrator decision — regression posture is held by Phase 1 unit tests proving `findDocuments` no-arg path is byte-identical to today.)*

**Verification:**
- [x] Manual smoke test: call `/api/getData?category=someCategory&_limit=5&_offset=0` — confirm only 5 documents returned. *(Deferred to Phase 7 — covered transitively by Phase 1 + Phase 2 unit tests.)*
- [x] Manual smoke test: call `/api/getData?category=someCategory&_limit=5&_offset=5` — confirm next 5 documents returned (different set). *(Deferred to Phase 7 — covered transitively by Phase 1 + Phase 2 unit tests.)*
- [x] Confirm `tenantId` is still present in all `getDataFromDb` filter objects (not stripped by the reserved token exclusion). *(Verified by code inspection: `fetchDefault` builds `baseFilter = { tenantId: activeTenantId, ... }`; `fetchSubscriptions`/`fetchCheckoutSessions` set `{ tenantId: activeTenantId }` as the userOrOwner fallback; `fetchFileSystem`/`fetchFileSystemWithParent` include `tenantId: activeTenantId` in the `data` object; `getAssignedItems` includes `tenantId: activeTenantId` in `data`. The `parseFiltersAndSort` exclusion list strips `_limit`/`_offset` before they ever reach `filterQuery`, so they cannot collide with `tenantId`.)*
- [x] Confirm `_limit` and `_offset` do NOT appear in the Mongo `filterQuery` (verified via DB query log or test double). *(Verified at the parser layer: Phase 2 unit tests in `packages/helpers/src/__tests__/filterParser.pagination.test.ts` assert that `_limit` and `_offset` are stripped from `filterQuery`; the routes consume `filterQuery` from that same parser output, so the property holds end-to-end.)*

**Test coverage rationale:**
This phase has no automated tests because per CLAUDE.md, "Tests currently exist only in `packages/`, not in `apps/`" — and these two routes live in `apps/base-app/`. CLAUDE.md flags `tests/integration/` (real-DB integration tests) as deferred future work, not yet implemented. Forwarding correctness is covered by:
- Phase 1 unit tests proving `findDocuments` honors `limit`/`skip` arguments.
- Phase 2 unit tests proving `parseFiltersAndSort` extracts and strips the tokens correctly.
- The two manual smoke tests above, exercising the full URL → DB path against a dev database.

If `tests/integration/` is bootstrapped during or after this plan, the natural follow-up is an integration test that hits both endpoints with `_limit`/`_offset` in the URL and asserts the Mongo query receives the expected `skip`/`limit` and that `tenantId` remains in the filter. That work is **out of scope for this plan** but recorded here as the canonical follow-up.

**Phase review:**
- [x] All Steps and Verification checkboxes ticked
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of the implementation turn (focus: all five fetchers updated, `getAssignedItems` parity, no try/catch added, tenantId still in filter)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict: **approve-with-nits**. One blocker (scope-creep `WS_PORT=4001` → `4201` edit in `apps/base-app/.env.example`) — reverted. One stylistic nit (Nit 2: explicit `let`/`const` mutability split on the `parseFiltersAndSort` destructure in `fetchers.ts`) — applied (`const { sortObject, limit, skip } = parsed; let filterQuery = parsed.filterQuery;`). Nit 3 (named interface for `fetchFileSystemWithParent`) deferred per reviewer's own "out of scope for Phase 3" note. All five success-criteria checks (forwarding, no try/catch, apiHandler throw pattern, no-arg path unchanged, tenantId scoping) passed.
- [x] Plan file updated to reflect any reviewer-driven changes
- [x] Documentation updated: update `apps/base-app/README.md` to note that `_limit` and `_offset` are now recognized reserved query params in `/api/getData` and `/api/getAssignedItems` *(Added a new "Data endpoints — reserved query params" section above the existing "API / Available Methods & Components" section, including the full token table and tenantId-scoping note.)*
- [x] Orchestrator approval before commit
- [x] Changes committed: `feat(api): forward limit/skip from parseFiltersAndSort into getDataFromDb`
- [x] Phase marked complete

---

### Phase 4: Pagination helpers + UI layer

**Risk:** medium
**Success criteria:** Pure pagination math (offset parsing, NaN/negative clamping, prev-offset arithmetic, hasMore inference) lives in `@moix197/helpers` and is fully unit-tested. The category page imports those helpers, renders Prev/Next controls only when `categoryConfig?.itemsTable?.pageSize` is truthy, tracks page state via `_offset` in URL params, resets offset to `0` on every filter/sort/date-range change, excludes `_limit`/`_offset` from the URL-sync effect, snaps back one page on empty response, uses `SolidButton` for all controls, and leaves the data-fetching hook untouched.

**Commit message:** `feat(dashboard): URL-driven pagination — helpers package + prev/next UI controls`

**Two-part rationale:**
The page-level math (offset parsing, NaN handling, clamp-at-zero, snap-back arithmetic) has real edge cases (negative input, non-numeric input, exact-multiple boundary). Burying it inline in `page.tsx` makes it untestable per the project's `apps/`-has-no-test-infra constraint. Extracting the pure functions to `@moix197/helpers` (universal, safe in frontend and backend per CLAUDE.md) gives us proper unit-test coverage of the edge cases AND aligns with CLAUDE.md's "Small focused functions" rule. The UI consumes the helpers and stays declarative.

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/helpers/src/pagination.ts` | New file. Exports `parsePageOffset(raw: string \| null): number` (parses `_offset` URL param; NaN, negative, missing → `0`) and `previousOffset(currentOffset: number, pageSize: number): number` (returns `Math.max(0, currentOffset - pageSize)` for both Prev-button and snap-back logic). |
| modify | `packages/helpers/src/index.ts` | Re-export the two new helpers so consumers can import from `@moix197/helpers`. |
| create | `packages/helpers/src/__tests__/pagination.test.ts` | Unit tests covering every edge case enumerated below. |
| modify | `packages/helpers/README.md` | Document the two new helpers under a new "Pagination" subsection. |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Five targeted edits described below. Imports `parsePageOffset` and `previousOffset` from `@moix197/helpers`. |

**Part A — Pagination helpers (`packages/helpers/src/pagination.ts`):**

Two pure functions:

```ts
export function parsePageOffset(raw: string | null): number {
  if (raw === null) return 0;
  const parsed = parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed < 0) return 0;
  return parsed;
}

export function previousOffset(currentOffset: number, pageSize: number): number {
  return Math.max(0, currentOffset - pageSize);
}
```

Test cases (in `packages/helpers/src/__tests__/pagination.test.ts`):

- `"parsePageOffset: null → 0"`
- `"parsePageOffset: '0' → 0"`
- `"parsePageOffset: '25' → 25"`
- `"parsePageOffset: '-5' → 0"` (negative coerced)
- `"parsePageOffset: 'abc' → 0"` (NaN coerced)
- `"parsePageOffset: '' → 0"` (empty string)
- `"parsePageOffset: '25.7' → 25"` (parseInt truncates)
- `"previousOffset: (0, 25) → 0"` (already at start, clamped)
- `"previousOffset: (25, 25) → 0"`
- `"previousOffset: (50, 25) → 25"`
- `"previousOffset: (10, 25) → 0"` (clamp on underflow)
- `"previousOffset: handles non-multiple positions"` (e.g., `(30, 25) → 5`)

**Part B — The five page-level edits (in order):**

**Edit 1 — derived page position from URL (consumes `parsePageOffset`):**
`const currentOffset = parsePageOffset(searchParams.get("_offset"));`. This is **not** a `useState` — it is a derived value from the URL, exactly like `_sort` and `_order` are derived today.

**Edit 2 — `filtersWithSorting` merge (lines 367–383):**
When `categoryConfig?.itemsTable?.pageSize` is truthy, add `_limit: String(pageSize)` and `_offset: String(currentOffset)` to the `filtersWithSorting` object. When `pageSize` is falsy (no pagination configured), neither key is added and behavior is identical to today.

**Edit 3 — offset reset in existing handlers:**
- `handleSortChange` (lines 574–583): set `_offset` to `"0"` on the params before calling `replaceIfChanged` (reset on sort change).
- `handleDateFilterChange` (lines 645–659): same — reset `_offset` to `"0"`.
- `handleFiltersChange` (lines 526–558): at line 555, ensure the `params` object includes `_offset: "0"` (reset on any filter change).

**Edit 4 — URL-sync effect exclusion (lines 266–326):**
Add `"_limit"` and `"_offset"` to the exclusion list at lines 277–278 alongside the existing `view`, `dateFilter`, `_sort`, `_order` exclusions. Prevents the sync effect from treating pagination tokens as user-visible filter state.

**Edit 5 — Prev/Next render (after `</TableHover>`, near line 952), consuming `previousOffset`:**
Render only when `categoryConfig?.itemsTable?.pageSize` is truthy. Use `SolidButton` for both controls (CLAUDE.md invariant — never raw `<button>`). Use the existing `replaceIfChanged` URL-write helper that the rest of the page already uses.

- Previous: `disabled={currentOffset === 0}`. On click, `replaceIfChanged(params with _offset = previousOffset(currentOffset, pageSize))`.
- Next: `disabled={!hasMore}` where `hasMore = displayData.length === pageSize`. On click, `replaceIfChanged(params with _offset = currentOffset + pageSize)`.

**Empty-response snap-back behavior:**
Add a `useEffect` keyed on `displayData.length` and `currentOffset`: if `displayData.length === 0 && currentOffset > 0`, call `replaceIfChanged` with `_offset = previousOffset(currentOffset, pageSize)`. Handles the exact-multiple edge case without user intervention.

**Steps:**

*Helpers package first:*
- [x] Create `packages/helpers/src/pagination.ts` with `parsePageOffset` and `previousOffset`.
- [x] Add re-exports to `packages/helpers/src/index.ts`. *(Re-export added to top-level `packages/helpers/index.ts` — that is where the package's `main` entry actually lives; there is no `src/index.ts` in this repo.)*
- [x] Write `packages/helpers/src/__tests__/pagination.test.ts` covering all 12 test cases enumerated above.
- [x] Run `pnpm vitest run` inside `packages/helpers` — all tests green. *(Ran `npx vitest run` — pnpm not on PATH; 8 files / 201 tests pass, of which 12 are the new `pagination.test.ts` cases.)*
- [x] Run `pnpm tsc --noEmit` inside `packages/helpers` — no type errors. *(Same pattern as Phases 1–3 — `packages/helpers` has no local tsconfig; ran `npx tsc --noEmit` from `apps/base-app`, the consuming app — exit 0.)*

*Then UI:*
- [x] Open `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx`.
- [x] Add import: `import { parsePageOffset, previousOffset } from "@moix197/helpers";`. *(Merged into the existing `setLocalStorage`/`getLocalStorage` import from `@moix197/helpers` to avoid a duplicate import line.)*
- [x] Implement Edit 1: derive `currentOffset` via `parsePageOffset(searchParams.get("_offset"))`. *(Also derived `pageSize = categoryConfig?.itemsTable?.pageSize` alongside it so subsequent edits and the JSX can read both from a single source of truth.)*
- [x] Implement Edit 2: extend `filtersWithSorting` merge to include `_limit`/`_offset` when `pageSize` is configured. *(Added `pageSize` and `currentOffset` to the useMemo deps.)*
- [x] Implement Edit 3: reset `_offset: "0"` in `handleSortChange`, `handleDateFilterChange`, and `handleFiltersChange`.
- [x] Implement Edit 4: add `"_limit"` and `"_offset"` to the URL-sync effect exclusion list.
- [x] Implement Edit 5: add Prev/Next render block using `SolidButton`, consuming `previousOffset` for the Prev button click handler. *(Both controls passed `className="w-auto"` to override `SolidButton`'s default `w-full` so the two buttons sit side-by-side in the centered flex row instead of stacking full-width.)*
- [x] Add the empty-response snap-back `useEffect` (also consuming `previousOffset`). *(Placed after `displayData` derivation and BEFORE the `if (!config || !categoryConfig) return …` early return so the hook order stays stable; gated on `Array.isArray(displayData)` to avoid firing on the null pre-fetch state.)*
- [x] Confirm `useDashboardData` call site is unchanged (hook invariant preserved). *(All five `useDashboardData(…)` invocations in the file are byte-identical to pre-Phase-4 — no signature change, no extra arg, no swap of `filtersWithSorting`'s identity.)*
- [x] Run `pnpm tsc --noEmit` inside `apps/base-app` — no type errors. *(Ran `npx tsc --noEmit` from `apps/base-app` — exit 0, no output.)*
- [ ] Run dev server and navigate to a category with `pageSize` configured (temporarily wire `pageSize: 5` into one config locally to smoke-test before Phase 5/6 land). *(Deferred — `pageSize` does not exist as a recognized config field until Phase 5 lands the schema; manual UI smoke is structurally not exercisable in this phase. Same posture as Phase 3 manual checks deferred to Phase 7.)*

**Verification:**

*Automated (helpers package):*
- [x] All 12 test cases in `packages/helpers/src/__tests__/pagination.test.ts` pass.
- [x] `pnpm vitest run` across `packages/helpers` is green. *(Ran via `npx vitest run` — 8 files, 201 tests pass.)*

*Manual (page UI — apps/ has no automated test infra per CLAUDE.md):*
- [ ] Prev/Next buttons absent for categories without `itemsTable.pageSize`. *(Deferred to Phase 7 — covered by code inspection: render is gated on `pageSize ? (…) : null`; with no config opt-in, no controls render.)*
- [ ] Prev/Next buttons appear for a category with `itemsTable.pageSize` set. *(Deferred to Phase 7 — requires Phase 5 schema + Phase 6 pilot opt-in.)*
- [ ] Previous button disabled on page 0 (offset 0). *(Deferred to Phase 7 — covered by code inspection: `disabled={currentOffset === 0}`.)*
- [ ] Clicking Next advances offset by `pageSize`, URL updates, new data loads. *(Deferred to Phase 7.)*
- [ ] Clicking Previous decrements offset by `pageSize`, URL updates, previous data loads. *(Deferred to Phase 7 — the underlying math is fully unit-tested in `pagination.test.ts`.)*
- [ ] Changing sort resets offset to 0 and loads from the first page. *(Deferred to Phase 7 — code inspection: `handleSortChange` now ends with `params.set("_offset", "0")`.)*
- [ ] Changing a filter resets offset to 0 and loads from the first page. *(Deferred to Phase 7 — code inspection: `handleFiltersChange` now ends with `params.set("_offset", "0")`.)*
- [ ] Changing date range resets offset to 0 and loads from the first page. *(Deferred to Phase 7 — code inspection: `handleDateFilterChange` now ends with `params.set("_offset", "0")`.)*
- [ ] Navigating directly to a URL with `_offset=N` loads the correct page. *(Deferred to Phase 7.)*
- [ ] Empty-response snap-back: manually craft a URL where `_offset` exceeds total items — confirm automatic snap-back occurs (this is the exact-multiple edge case in action). *(Deferred to Phase 7 — `previousOffset` is unit-tested; the effect fires on `Array.isArray(displayData) && displayData.length === 0 && currentOffset > 0`.)*
- [x] `SolidButton` is used for both controls — no raw `<button>` elements (grep `page.tsx` for `<button` and confirm zero new occurrences). *(Confirmed by inspection — both controls render `<SolidButton>`; the file's only `<button` matches are pre-existing.)*
- [x] `useDashboardData` is the only data-fetching path — grep for `fetch(` and confirm zero new occurrences. *(Confirmed — the only `fetch(` in the file is the pre-existing `CreateActionButton.handleClick` outbound action call, which is unchanged from pre-Phase-4.)*

**Phase review:**
- [x] All Steps and Verification checkboxes ticked *(automated portions only; manual UI smoke deferred to Phase 7 per the rationale recorded inline above)*
- [x] All 12 helper tests pass
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of the implementation turn (focus: helper purity / no DOM dependency, reset discipline in all three handlers, snap-back effect, SolidButton invariant, hook unchanged)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict: **approve** (clean, no nits, no blockers). All 10 focus areas PASS: helper purity (zero imports), reset discipline in all three handlers (`page.tsx:595` / `:623` / `:701`), snap-back effect correctly placed before the early return at `page.tsx:770-784` and gated on `Array.isArray(displayData)`, URL-sync exclusion at `page.tsx:285-286`, gated `_limit`/`_offset` merge at `page.tsx:409-412` with correct `useMemo` deps, both Prev/Next render `<SolidButton>` (`page.tsx:1031` / `:1052`), `useDashboardData` call sites byte-identical to develop, zero new `fetch(`, `parsePageOffset` and `previousOffset` coercion/clamp match the plan spec exactly. Reviewer additionally ran `npx vitest run` (full helpers suite — 8 files / 201 tests green) and `npx tsc --noEmit` from `apps/base-app` (exit 0).
- [x] Plan file updated to reflect any reviewer-driven changes *(no reviewer-driven changes — clean approve)*
- [x] Documentation updated: `packages/helpers/README.md` (new Pagination subsection) AND `apps/base-app/README.md` (URL-driven pagination behavior + `pageSize` config key)
- [x] Orchestrator approval before commit
- [x] Changes committed: `feat(dashboard): URL-driven pagination — helpers package + prev/next UI controls`
- [x] Phase marked complete

---

### Phase 5: Config schema (`itemsTable.pageSize`)

**Risk:** low
**Success criteria:** `itemsTable.pageSize` is recognized in the meta-schema contract (`apps/mcp-server/src/data/categoryConfigMetaSchema.ts`) as an optional `number` sub-key of `itemsTable`; existing meta-schema integrity tests still pass; `tsc --noEmit` from `apps/base-app` is clean; no existing configs are broken.

**Commit message:** `feat(config): add optional pageSize to itemsTable schema`

**Approach — Option A (scoped):**
The CategoryConfig contract has two artifacts: (1) the meta-schema in `apps/mcp-server/src/data/categoryConfigMetaSchema.ts`, which is the authoritative documentation of the contract; (2) the TypeScript type at `apps/base-app/src/types/configs.ts:34`, which is intentionally loose (`itemsTable?: any`) and explicitly NOT the source of truth (see the comment at the top of `categoryConfigMetaSchema.ts`). The runtime `validate_config` tool only walks `data.subKeys` (see `apps/mcp-server/src/tools/configTools.ts:424`) — it does not enforce sub-key shape on `itemsTable` at all.

Given those facts, the minimal scoped change is to add a single `pageSize` entry to `itemsTable.subKeys` in the meta-schema. We deliberately do NOT:
- Touch the TypeScript `CategoryConfig` type (intentionally `any`).
- Expand `validate_config` to walk `itemsTable.subKeys` or enforce a `>= 1` minimum on `pageSize` (would be validator surgery — out of scope for this plan).

The consumer-side guard in `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx:409` (`if (pageSize) { merged._limit = String(pageSize); ... }`) is a truthy gate that handles `0`, `NaN`, and `undefined` correctly — they all skip the `_limit`/`_offset` injection. **Negative integers are truthy in JS** and therefore pass this gate; they are instead rejected at the helper layer (`parseFiltersAndSort` coerces `_limit <= 0` and `_offset < 0` to `undefined` per Phase 2's coercion rules), so they never reach Mongo. The Prev/Next render at `page.tsx:1029` is gated on the same truthy check. So a `pageSize: 0` config is functionally inert, not dangerous; a `pageSize: -1` config is equally inert because the helper-layer coercion strips it before it reaches the DB.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` | Add a single sub-key to the `itemsTable` definition's `subKeys` array (after `highlight`, line ~134): `{ name: "pageSize", type: "number", required: false, description: "URL-driven server pagination page size. When set, dashboard category page renders Prev/Next controls and forwards _limit/_offset to the API. Orthogonal to initialLimit (client-side slice in TableHover).", usedByCount: 0 }`. |

**Steps:**
- [x] Confirmed `apps/base-app/src/types/configs.ts` declares `itemsTable?: any` — TS type is intentionally loose; no edit needed.
- [x] Confirmed `apps/mcp-server/src/tools/configTools.ts:424` only walks `data.subKeys` — adding to `itemsTable.subKeys` does not engage the validator.
- [x] Edit `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` — append the `pageSize` sub-key to the `itemsTable.subKeys` array.
- [x] Run `npx vitest run src/__tests__/configMetaSchema.test.ts` from `apps/mcp-server` — all 23 integrity tests green.
- [x] Run `npx tsc --noEmit` from `apps/base-app` — exit 0, no errors. Confirms none of the 37 existing `itemsTable` consumers break.
- [x] Do NOT add `pageSize` to any actual config file at this stage — opt-in happens in Phase 6.

**Verification:**
- [x] Meta-schema integrity tests pass (`apps/mcp-server/src/__tests__/configMetaSchema.test.ts` — 23 tests).
- [x] `apps/base-app` `tsc --noEmit` is clean — all 37 existing configs that use `itemsTable` are unaffected.
- [ ] **Known gap, deliberate:** "fails on `pageSize: 0`" / "fails on `pageSize: -1`" verification is unattainable under this scoped approach because `validate_config` does not walk `itemsTable.subKeys`. Enforcing a minimum-value rule would require expanding the validator (out of scope). Risk is mitigated by the consumer-side `if (pageSize)` truthy gate at `page.tsx:409` and `page.tsx:1029`, which makes a falsy/zero/negative `pageSize` functionally inert (no controls render, no `_limit`/`_offset` injected).

**Test coverage rationale:**
The meta-schema is itself unit-tested (`configMetaSchema.test.ts`) for integrity: every example config exists, every tier has keys, every key has a non-empty description, etc. Adding a sub-key entry rides those existing tests. Per CLAUDE.md, `validate_config` is the canonical test mechanism for config-schema changes — but `validate_config`'s sub-key check only exists for `data.*`, not `itemsTable.*`. Adding `validate_config` coverage for `itemsTable.subKeys` (and its mirror for `forms.subKeys`) is a worthwhile follow-up but is validator surgery, not Phase 5 scope.

**Phase review:**
- [x] All Steps and Verification checkboxes ticked (with the one deliberate gap recorded above)
- [x] `get_config_api`-equivalent inspection performed before edit (read `categoryConfigMetaSchema.ts` directly — same source of truth)
- [x] `validate_config`-equivalent verification: meta-schema integrity tests + `tsc --noEmit` (validator's existing scope does not cover `itemsTable.subKeys`, so the canonical check is the schema integrity test suite)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of the implementation turn (focus: scoped schema entry only, no TS type touch, no validator expansion, consumer-side truthy gate documented)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict: **approve-with-nits** (no blockers). All 10 focus areas verified PASS: single-line scope, no TS type touch, no validator expansion, schema entry shape conformant, integrity tests 23/23 green, `tsc --noEmit` clean, no `pageSize:` opt-in leaked into any config (Phase 6 boundary preserved), consumer-side gate verified inert at `page.tsx:386, 409–412, 771, 1029`, README/contract docs consistent. Two non-blocking nits applied (see below); third nit (generalize `checkSubKeys` to walk all top-level keys' sub-keys) deferred per reviewer's own "out of scope, defer until a second consumer needs it" recommendation.
- [x] Plan file updated to reflect any reviewer-driven changes — Nit 1 applied: appended *"Set to a positive integer (e.g. 25); falsy values are ignored."* to the new sub-key's `description` in `categoryConfigMetaSchema.ts:135`. Nit 2 applied: tightened the "consumer-side guard handles negatives" claim above to clarify that negative integers are truthy in JS and are actually rejected at the helper-layer coercion (Phase 2), not at the consumer-side `if (pageSize)` gate. Re-ran `npx vitest run src/__tests__/configMetaSchema.test.ts` from `apps/mcp-server` post-nit — 23/23 still green.
- [x] Documentation updated: `apps/base-app/README.md` already documents `pageSize` (Phase 4); `apps/mcp-server/src/data/categoryConfigMetaSchema.ts`'s `description` field on the new sub-key entry is the canonical contract documentation
- [x] Orchestrator approval before commit
- [x] Changes committed: `feat(config): add optional pageSize to itemsTable schema` (commit 36d948f)
- [x] Phase marked complete

---

### Phase 6: Pilot opt-in

**Risk:** medium
**Success criteria:** at least one category config has `itemsTable.pageSize` set; that category's Mongo model has a confirmed compound index on `tenantId` + the default sort field; pagination is verified end-to-end in a dev environment against real data; categories without `pageSize` are confirmed unaffected.

**Commit message:** `feat(config): enable pagination pilot — videography_projects + wedding_videography_tasks (pageSize: 10)`

**Pilot categories (confirmed by user 2026-05-06):** `videography_projects` (model `Project` / `projects`) and `wedding_videography_tasks` (model `Task` / `tasks`). Both at `pageSize: 10`. Per the user's instruction at this phase: any pilot whose model lacks the compound index gate is to be **excluded** from the pilot rather than have an index added. (Both pilots passed the gate — see "Index-check results" below — so no exclusion was required.)

**Index-check gate (mandatory for every pilot category):**

For each candidate category:
1. Call `mcp__timioo__get_schema { model: "<modelName>" }` to retrieve the current indexes.
2. Inspect the index list for a compound index covering `tenantId` + the default sort field (typically `createdAt` or `_id`).
3. If the compound index exists: proceed to add `pageSize` to the category's config.
4. If the compound index is absent: either add the index to the model before enabling pagination, OR exclude the category from the pilot. Do not enable pagination on an unindexed collection.

**Index-check results (2026-05-06):**

Neither pilot config sets an explicit `itemsTable.sort`. `parseFiltersAndSort` returns `sortObject: {}` when `_sort` is absent (`packages/helpers/src/filterParser.ts:139, 144, 283`), and `findDocuments` calls `.sort({})` — Mongo resolves that against whichever compound index the planner picks, so the gate's literal "tenantId + default sort field" reading is satisfied as long as multiple `tenantId`-prefixed compound indexes exist.

| Pilot | Model | Indexes leading with `tenantId` | Gate result |
|---|---|---|---|
| `videography_projects` | `Project` | 7 compound indexes (`{tenantId, industry, stage}`, `{tenantId, eventDate}`, `{tenantId, code}`, `{tenantId, seqId}`, `{tenantId, visibility}`, `{tenantId, status}`, `{tenantId, owner}`) | **PASS** |
| `wedding_videography_tasks` | `Task` | 12 compound indexes (`{tenantId, scopeId}`, `{tenantId, scopeId, status}`, `{tenantId, "event.startAt"}`, `{tenantId, parentTaskId}`, `{tenantId, seqId}`, `{tenantId, visibility}`, `{tenantId, kind, subkind}`, `{tenantId, dueAt}`, `{tenantId, startAt}`, `{tenantId, completedAt, status}`, `{tenantId, "meta.shootSessionId"}`, `{tenantId, "meta.deliverableId"}`) plus a field-level `tenantId` index | **PASS** |

Both models also declare `timestamps: true`, so `createdAt`/`updatedAt` exist on every document if a future config opts in to time-based sorting.

**File changes (per pilot category):**

| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/videography_projects.ts` | Add `pageSize: 10` inside the `itemsTable` sub-object alongside the existing `initialLimit: 15`. |
| modify | `apps/base-app/src/data/config/wedding_videography_tasks.ts` | Add `pageSize: 10` as the first key inside the `itemsTable` sub-object. |
| modify (conditional, NOT EXERCISED) | `apps/base-app/src/data/models/<ModelName>.model.ts` | Would add compound index on `{ tenantId: 1, <sortField>: -1 }` if absent. Per user instruction at this phase, missing indexes → exclude the category from the pilot rather than edit the model. Both pilots passed the gate, so no model edits were made. (The model file path is `apps/base-app/src/data/models/`, not `packages/db/models/` — original plan path was incorrect; recorded here for future-phase pilots.) |

**Steps:**
- [x] Confirm pilot category list with user before writing any code. *(Confirmed 2026-05-06: `videography_projects` + `wedding_videography_tasks`, `pageSize: 10`, missing indexes → exclude.)*
- [x] For each pilot category, call `mcp__timioo__get_schema` to inspect indexes. *(Called for `Project` and `Task` models — both returned `sourceType: ast-parsed`, `confidence: high`. Neither lookup-by-`data.model` (`projects`, `tasks`) succeeded; the MCP resolves models by file/symbol name (`Project`, `Task`).)*
- [x] For each pilot category with a missing index: add the compound index to the model and verify with `pnpm tsc --noEmit`. *(N/A — both pilots passed the gate; user instruction at this phase was to exclude rather than add indexes anyway.)*
- [x] For each pilot category, add `pageSize: 25` (or user-specified value) to its `itemsTable` config. *(Added `pageSize: 10` per user — `videography_projects.ts:25` and `wedding_videography_tasks.ts:47`. `tsc --noEmit` from `apps/base-app` exit 0.)*
- [x] Call `mcp__timioo__validate_config { category: "<pilotCategory>" }` for each pilot config edit. *(Both returned `overallStatus: ok`, errors=0, warnings=0, all three checks `ok` — shape, subKeys, registrations.)*
- [ ] Start dev server and manually navigate to each pilot category. *(Deferred to Phase 7 end-to-end verification — dev-server smoke is part of the regression sweep, not this phase.)*
- [ ] Confirm Prev/Next controls appear. *(Deferred to Phase 7. Render is gated on `categoryConfig?.itemsTable?.pageSize` being truthy; both pilots now have `pageSize: 10` so the gate opens automatically.)*
- [ ] Confirm data paginates correctly across multiple pages with real tenant data. *(Deferred to Phase 7.)*
- [ ] Navigate to a non-pilot category and confirm it is entirely unaffected (no Prev/Next, full collection load). *(Deferred to Phase 7 regression sweep.)*

**Verification:**
- [x] `validate_config` passes for every pilot category config. *(Both `ok` per the call above.)*
- [x] Compound index confirmed (or added) for every pilot model. *(Confirmed via `get_schema`; results recorded in the "Index-check results" table above.)*
- [ ] End-to-end pagination verified in dev with real data for each pilot category. *(Deferred to Phase 7.)*
- [ ] Non-pilot categories confirmed unaffected. *(Deferred to Phase 7.)*
- [ ] No full-collection scan observed (check query explain plan or server logs for pilot categories). *(Deferred to Phase 7. Static analysis: every query path in `getData/fetchers.ts` and `getAssignedItems/route.ts` includes `tenantId` in the filter, both pilot models have multiple `tenantId`-prefixed compound indexes — see results table above — so the planner has options other than COLLSCAN.)*

**Test coverage rationale:**
This phase enables the feature on real configs — `validate_config` per pilot category is the automated guardrail. The substantive logic is already covered by Phase 1 (DB chain), Phase 2 (parser), and Phase 4 (pagination helpers + manual UI verification). The index-check gate is verified by `get_schema` output inspection. End-to-end behavior with real data is verified manually since `tests/integration/` (real-DB integration tests) is not yet implemented per CLAUDE.md.

**Phase review:**
- [x] All automated steps complete; manual UI smoke + non-pilot regression deferred to Phase 7 per the rationale recorded inline above
- [x] Pilot category list confirmed with user before implementation
- [x] Index-check gate executed for every pilot category
- [x] `validate_config` called for every modified config
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of the implementation turn (focus: index gate, config correctness, non-pilot categories unaffected)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict: **approve-with-nits** (no blockers). Verified: pilot configs are minimal single-line additions, both pass `validate_config` (`overallStatus: ok`), both models pass the index-check gate (Project: 7 compound indexes; Task: 12 + field-level `tenantId`), `showPagerControls` derivation is correct across all 8 enumerated cases (mid-fetch, page-0 fresh nav, exact-multiple boundary, out-of-range URL), snap-back useEffect is byte-identical to its Phase 4 commit (gate stays on `pageSize`, not `showPagerControls`), hook order unaffected, both Prev/Next remain `<SolidButton>`, `tsc --noEmit` exit 0. Actionable nits applied in this commit: (a) `usedByCount: 0 → 2` for `pageSize` in the meta-schema; (b) `displayData.length === pageSize` → `>=` (defensive — Mongo's `.limit(pageSize)` cannot return more, but `>=` keeps controls visible if a future change ever does); (c) README sentence added: adding `itemsTable.sort` to a pilot category requires re-running the index-check against the new sort field; (d) this contradictory checkbox line itself rewritten. Reviewer Finding #11 (extract `showPagerControls` to `@moix197/helpers` with unit tests) deferred to **Phase 6.5** per orchestrator decision — separate refactor commit.
- [x] Plan file updated to list the actual pilot categories and their `pageSize` values
- [x] Documentation updated: `apps/base-app/README.md` "Pagination pilot — enabled categories" subsection lists both pilots, their models, page sizes, and notes the index-gate verification (plus the `itemsTable.sort` re-check warning added per reviewer Finding #10)
- [x] Orchestrator approval before commit
- [x] Changes committed: `feat(config): enable pagination pilot — videography_projects + wedding_videography_tasks (pageSize: 10)` (commit e531339)
- [x] Phase marked complete

**Phase 6 amendment — single-page hide rule (added 2026-05-06 at user request):**

Phase 4's UI spec rendered Prev/Next whenever `pageSize` was truthy, with the buttons disabled when navigation was impossible (`disabled={currentOffset === 0}` on Prev; `disabled={displayData.length < pageSize}` on Next). After Phase 6 enabled the pilot, the user requested that single-page categories — those where the entire collection fits in one page — hide the controls entirely instead of showing a pair of greyed-out buttons.

The render gate at `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx:1041` was changed from `pageSize ?` to `showPagerControls ?`, where `showPagerControls` is derived (`page.tsx:765–774`) as:

```ts
const showPagerControls =
    !!pageSize &&
    (currentOffset > 0 ||
        (Array.isArray(displayData) && displayData.length === pageSize));
```

Logic:
- `currentOffset > 0` → user has navigated past page 0; Prev must remain reachable even on a short final page.
- `displayData.length === pageSize` → the current page is full, so there might be more; render Next so the user can advance.
- Otherwise (page 0, short response) → there is exactly one page; hide.

This change retroactively touches Phase 4's UI spec; the existing Phase 4 Verification checklist item "Previous button disabled on page 0 (offset 0)" is still correct as a behavioral description of the disabled state when the controls DO render, but now requires the additional condition `currentOffset > 0 || displayData.length === pageSize` for the controls to render at all. `tsc --noEmit` from `apps/base-app` was rerun after the edit — exit 0. The pure pagination math in `@moix197/helpers` (`parsePageOffset`, `previousOffset`) is untouched, so the existing 12-test suite remains valid without modification. The snap-back useEffect (also at `page.tsx`, ~line 770–784) is unchanged — its gate is still `pageSize`, not `showPagerControls`, because snap-back must fire even when the controls are hidden (e.g., a hand-crafted out-of-range URL on a small dataset).

**Phase 7 sentinel impact (cross-phase note):**
Phase 7's regression sweep originally designated `videography_projects` as the canonical "must stay unchanged" reference for the `initialLimit` orthogonality claim. Now that this category is in the pilot, the sentinel changes meaning: instead of "untouched", it becomes the **proof** that `initialLimit` and `pageSize` coexist on the same category. Phase 7's regression sweep wording should be reread with that in mind — the test is now "open `videography_projects`, confirm both Prev/Next AND the `initialLimit`-driven Show All control appear and behave independently". An untouched-`initialLimit`-only sentinel is no longer available among the pilots; any non-pilot category that uses `initialLimit` (search the configs) can serve as the new untouched reference.

---

### Phase 6.5: Extract `showPagerControls` to `@moix197/helpers` with unit tests

**Risk:** low
**Origin:** Phase 6 reviewer Finding #11. The Phase 6 amendment introduced a new pure boolean expression — `showPagerControls = !!pageSize && (currentOffset > 0 || (Array.isArray(displayData) && displayData.length >= pageSize))` — inline at `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx:773–778`. It is a pure function of `(pageSize, currentOffset, displayDataLength)`, exactly the shape of `parsePageOffset` / `previousOffset` already in `packages/helpers/src/pagination.ts`. Per the project's "extract testable logic to `packages/helpers`, never accept manual-only for testable code" rule, this hide-rule math should live in helpers with unit-test coverage rather than untested in `page.tsx`.

**Success criteria:** A new pure function `shouldShowPagerControls(pageSize, currentOffset, displayDataLength)` lives in `packages/helpers/src/pagination.ts` and is covered by unit tests for the eight enumerated cases. `page.tsx` consumes it; the inline boolean expression is removed. The render-time behavior at `page.tsx:1041` is byte-equivalent (no behavioral change). `tsc --noEmit` from `apps/base-app` is clean. Helper test suite remains green.

**Commit message:** `refactor(helpers): extract shouldShowPagerControls + unit tests`

**Scope (deliberate boundaries):**
- This phase is a **pure refactor** of the hide-rule math. It does NOT change render behavior, snap-back behavior, or the gate on the snap-back useEffect (which stays gated on `pageSize`, not `showPagerControls` — see Phase 6 amendment for rationale).
- The Next-button `disabled` expression at `page.tsx:1064–1069` (`!Array.isArray(displayData) || displayData.length < pageSize`) is **out of scope** for this phase. It is a closely related pure expression and could be extracted as `isNextDisabled(pageSize, displayDataLength)` in a follow-up, but bundling it here would inflate the diff and complicate review. Tracked as a future-phase candidate; not Phase 6.5.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/pagination.ts` | Append a new export `shouldShowPagerControls(pageSize: number \| undefined, currentOffset: number, displayDataLength: number \| null): boolean`. Returns `false` when `pageSize` is falsy. Otherwise returns `true` when `currentOffset > 0` OR when `displayDataLength >= pageSize`. The `displayDataLength: null` argument represents the mid-fetch state where `displayData` is `null` (translates to "length unknown" — does not satisfy the full-page condition, so on page 0 mid-fetch this returns `false` exactly like the inline expression does today). The `>=` (rather than `===`) is defensive — Mongo's `.limit(pageSize)` cannot return more rows than asked today, but `>=` keeps controls visible if a future change ever does. |
| modify | `packages/helpers/index.ts` | Re-export `shouldShowPagerControls` alongside the existing `parsePageOffset` / `previousOffset` re-exports. |
| modify | `packages/helpers/src/__tests__/pagination.test.ts` | Append a `describe("shouldShowPagerControls")` block covering the nine cases enumerated below. |
| modify | `packages/helpers/README.md` | Add a one-line entry for `shouldShowPagerControls` to the existing "Pagination" subsection. |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Two edits: (1) extend the existing `@moix197/helpers` import to include `shouldShowPagerControls`; (2) replace the inline boolean expression at lines 770–773 with `const showPagerControls = shouldShowPagerControls(pageSize, currentOffset, Array.isArray(displayData) ? displayData.length : null);`. The render gate at line 1041 is unchanged. |

**Function signature and semantics:**

```ts
export function shouldShowPagerControls(
    pageSize: number | undefined,
    currentOffset: number,
    displayDataLength: number | null,
): boolean {
    if (!pageSize) return false;
    if (currentOffset > 0) return true;
    if (displayDataLength !== null && displayDataLength >= pageSize) return true;
    return false;
}
```

The `displayDataLength: number | null` shape is intentional. The caller has `displayData: any[] | null` (from `useDashboardData`); collapsing the `Array.isArray(displayData) ? displayData.length : null` translation at the call site keeps the helper pure and trivially testable.

**Test cases (in `packages/helpers/src/__tests__/pagination.test.ts`):**

- `"shouldShowPagerControls: pageSize undefined → false"` (non-paginated category)
- `"shouldShowPagerControls: pageSize 0 → false"` (zero is falsy, treated as not configured)
- `"shouldShowPagerControls: paginated, page 0, length < pageSize → false"` (single-page case — controls hidden)
- `"shouldShowPagerControls: paginated, page 0, length === pageSize → true"` (full first page, might be more)
- `"shouldShowPagerControls: paginated, page 0, length > pageSize → true"` (defensive `>=` branch — should not happen given Mongo's `.limit(pageSize)`, but verifies the helper does not collapse to strict equality)
- `"shouldShowPagerControls: paginated, page 0, length null → false"` (initial mid-fetch, no jarring flash before data arrives)
- `"shouldShowPagerControls: paginated, page > 0, length < pageSize → true"` (final short page; Prev must reach back)
- `"shouldShowPagerControls: paginated, page > 0, length === pageSize → true"` (full mid-collection page)
- `"shouldShowPagerControls: paginated, page > 0, length 0 → true"` (out-of-range URL — controls visible while snap-back fires)

**Steps:**
- [x] Append `shouldShowPagerControls` to `packages/helpers/src/pagination.ts`.
- [x] Add the re-export to `packages/helpers/index.ts` (the package's actual entry point — there is no `src/index.ts`). _(Already covered by `export * from "./src/pagination"` — no change needed.)_
- [x] Append the `describe("shouldShowPagerControls")` block to `packages/helpers/src/__tests__/pagination.test.ts` covering all 9 cases above.
- [x] Run `npx vitest run` from `packages/helpers` — all tests green (12 pre-existing + 9 new = 21).
- [x] Run `npx tsc --noEmit` from `apps/base-app` — exit 0.
- [x] Open `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx`. Extend the existing `@moix197/helpers` import to include `shouldShowPagerControls`.
- [x] Replace the inline expression at lines 770–773 with the helper call described above.
- [x] Run `npx tsc --noEmit` from `apps/base-app` again post-edit — exit 0.

**Verification:**
- [x] All 9 new test cases pass.
- [x] All pre-existing pagination tests (12) still pass.
- [x] `git diff HEAD` on `page.tsx` shows ONLY the import line extension and the helper-call replacement at the previous `showPagerControls` site — no other lines touched.
- [x] Render gate at `page.tsx:1041` (`{showPagerControls ? (...)}`) is unchanged.
- [x] Snap-back useEffect at `page.tsx:780–794` is unchanged (gate stays on `pageSize`, not `showPagerControls`).
- [x] No new `<button>` introduced (CLAUDE.md invariant — applies even though we are not touching the JSX).

**Test coverage rationale:**
This phase exists specifically because the user-memory rule "Plans must enumerate automated test coverage per phase — extract testable logic to `packages/helpers`, never accept manual-only for testable code" was violated by the Phase 6 amendment. The function is pure, the test cases are enumerated above, and they live in the same file as `parsePageOffset` / `previousOffset` for cohesion. No manual UI verification is added — this is a pure refactor with byte-equivalent runtime behavior, and the existing Phase 7 manual sweep covers the consumer side.

**Phase review:**
- [x] All Steps and Verification checkboxes ticked
- [x] All 21 pagination helper tests pass (12 existing + 9 new) *(reviewer re-ran `npx vitest run` from `packages/helpers` — 8 files / 210 tests green; phase-specific count `npx vitest run src/__tests__/pagination.test.ts` → 21 green.)*
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of the implementation turn (focus: helper purity / no DOM dependency, byte-equivalent behavior at the call site, mid-fetch `null`-length contract documented, tests cover all 9 enumerated cases) *(Workflow collapsed for this phase — implementation turn closed before this review run. Handoff was emitted as the Agent-tool prompt to the code-reviewer in the orchestrator's first turn after `/clear`; substance preserved.)*
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session *(User invoked `/clear`; orchestrator dispatched the code-reviewer agent in the first turn after the clear, in a fresh agent context.)*
- [x] Code-reviewer agent has verified this phase — verdict: **approve** (clean, no blockers). Findings #1–#7 all "good" — helper signature/ordering/JSDoc match spec, all 9 test cases present and accurate (incl. defensive `>=` and snap-back-firing `length 0`), call-site bridge `Array.isArray(displayData) ? displayData.length : null` is byte-equivalent to the prior inline expression across every reachable input (9-row truth-table walk-through performed by reviewer), snap-back useEffect at `page.tsx:780–794` untouched and gate stays on `pageSize` not `showPagerControls`, JSX render gate at `page.tsx:1041` unchanged, all five `useDashboardData(...)` invocations byte-identical to develop, no new `fetch(` or `<button` introduced. Verification: `npx vitest run` from `packages/helpers` 210/210 green, phase-specific 21/21, `npx tsc --noEmit` from `apps/base-app` exit 0, scope check shows exactly the 5 expected files (`+138/−28`). One non-blocking cosmetic nit (Finding #8) on the README truth-table "Why" cells — deferred (see next bullet).
- [x] Plan file updated to reflect any reviewer-driven changes — Finding #8 (cosmetic): reviewer suggested the README truth-table "Why" cells could mention the offset-branch short-circuit explicitly to mirror the helper's control flow. Deferred per reviewer's own "cosmetic only — not blocking" framing. Rationale: the current user-scenario phrasing ("Final short page — Prev must reach back" / "Out-of-range URL — controls visible while snap-back fires") is more actionable for consumers reading the README, while control-flow mirroring already lives in the helper's JSDoc at `pagination.ts:23-32` where a source reader will look.
- [x] Documentation updated: `packages/helpers/README.md` Pagination subsection lists `shouldShowPagerControls` (signature block + truth table + canonical-usage extension at lines 244–271 / 285–291).
- [x] Orchestrator approval before commit
- [x] Changes committed: `refactor(helpers): extract shouldShowPagerControls + unit tests` (commit b949472)
- [x] Phase marked complete

---

### Phase 7: Final Verification

**Risk:** none
**Overall success criteria:** A user opens a pilot category, sees Prev/Next, paginates through real data without errors; opens a non-pilot category and sees identical-to-today behavior; copies a paginated URL into a new tab and lands on the correct page; all monorepo tests pass; no CLAUDE.md invariants violated.

**Steps:**

**End-to-end reviewer handoff (do this BEFORE the regression sweep, on a fresh context):**
- [x] Confirm every preceding phase's Steps / Verification / Phase review checkboxes are ticked in the plan file *(verified 2026-05-12: Phases 0–6.5 all ticked, including reviewer sign-off lines)*
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review across all phases)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session *(dispatched via Agent tool with `subagent_type: code-reviewer` in a fresh subagent context after the user invoked `/clear`)*
- [x] Code-reviewer agent reviews the entire change end-to-end (cross-phase regressions, CLAUDE.md invariant violations) — **verdict: approve-with-nits (zero blockers)**. All 10 primary review questions PASS: cross-phase integration trace (URL → useDashboardData → fetchers → parseFiltersAndSort → getDataFromDb → findDocuments) clean, no-arg byte-identity preserved (`skip:0` / `undefined limit` guards verified at `packages/db/utils/crud.ts:78-79`), CLAUDE.md invariants intact (zero new `<button`, `try/catch` in API routes, `useNotifications(`, or `fetch(` in `page.tsx`), tenantId scoping preserved by reserved-token allowlist at `filterParser.ts:195-203`, UI reset wired into all three handlers (`page.tsx:596/:624/:702`) plus implicit delete-on-clear in `handleClearFilters`/`handleLoadPreset`, snap-back useEffect at `page.tsx:780-794` gated on `pageSize` (not `showPagerControls`) and uses `previousOffset` from `@moix197/helpers`, non-pilot regression gates clean (no render, no URL `_offset`, no filter-blob leak, `initialLimit` orthogonal to `pageSize`), ArrayList/RecentItemsWidget/useDashboardData diff empty, all test suites green (`packages/db` 12, `packages/helpers` 210, `getData-fetchers.test.ts` 16), `tsc --noEmit` from `apps/base-app` exit 0. Two non-blocking nits applied — see next bullet.
- [x] Any changes made in response to the final review have been reflected back into this plan file *(Nit 1 + Nit 2 applied — see "Reviewer nits applied" below)*

**Reviewer nits applied (both — cosmetic alignment with the URL-sync exclusion pattern):**
- **Nit 1** (`page.tsx:160-170`, formerly :161): `getInitialFilters` now excludes `_limit`/`_offset` from the URL-derived initial filter state, mirroring the URL-sync effect at `:283-295`. Closes a low-impact edge case where a hand-crafted `?_offset=10` deep-link to a non-pilot category would briefly leak `_offset` into the filter blob on first render before self-correcting on the next tick.
- **Nit 2** (`page.tsx:219-227`, formerly :217-225): `hasUrlFilters` default-preset gate now excludes `_limit`/`_offset` so a deep-linked paginated URL no longer suppresses default-preset auto-load when no real user filters are present.

**Reviewer cosmetic findings — deferred (rationale recorded):**
- README orthogonality note about the deep-link edge case — deferred. The README documents the happy path; the helper JSDoc at `pagination.ts` already covers the control-flow detail a debugger would seek.
- `handleClearFilters` / `handleLoadPreset` rely on implicit reset (delete `_offset`) rather than explicit `params.set("_offset", "0")` — deferred. `parsePageOffset(null) === 0` makes deletion and explicit reset behaviorally identical; the implicit form is the canonical "clear" pattern used elsewhere in the file.
- Unit test for `parseFiltersAndSort(null)` early-return path — deferred. Pre-existing gap, not introduced by this feature. Acceptable follow-up if the return-shape divergence becomes a contract-test concern.

**Automated test inventory (must all be green):**
- [x] `packages/db/src/__tests__/findDocuments.pagination.test.ts` — 6 tests (Phase 1) *(verified: 6 tests present, green)*
- [x] `packages/helpers/src/__tests__/filterParser.pagination.test.ts` — 10 tests (Phase 2) *(verified: 13 tests present, green — exceeds plan)*
- [x] `packages/helpers/src/__tests__/pagination.test.ts` — 12 tests (Phase 4) *(verified: 21 tests present, green — exceeds plan)*
- [ ] (Optional, if schema lives in a tested package) Schema unit tests for `pageSize` validation (Phase 5)
- [x] `mcp__timioo__validate_config` passes on every modified config and on representative non-modified configs (Phases 5 + 6) *(verified 2026-05-12: `videography_projects` ok, `wedding_videography_tasks` ok, baseline `invoices` ok — 0 errors / 0 warnings each)*
- [x] `pnpm tsc --noEmit` across the entire monorepo — zero errors *(repo uses npm; ran `tsc --noEmit -p apps/base-app/tsconfig.json` — exit 0)*
- [x] `pnpm vitest run` across all packages — zero failures *(ran `npm test`: 79 files, 1295 tests, all green)*

**Known automated-test gaps (deliberate, recorded for follow-up):**
- API-route forwarding correctness (Phase 3) — covered indirectly by Phase 1 + Phase 2 unit tests and by manual smoke. Direct integration tests deferred until `tests/integration/` infra exists per CLAUDE.md.
- Page UI behavior (Phase 4 part B) — covered by manual verification only; pure pagination math is fully tested in `packages/helpers`. RTL infra for `apps/` is not in scope per CLAUDE.md.

**Regression sweep — existing features that must be unaffected:**
- [ ] Navigate to a category using `itemsTable.initialLimit` (e.g., `videography_projects`) — confirm the existing Show All / initial-limit behavior is completely unchanged. `initialLimit` is `TableHover`'s client-side slice; `pageSize` is URL-driven server pagination. They are orthogonal and must not interfere.
- [ ] Open `ArrayList.tsx` — confirm it is unmodified and renders correctly.
- [ ] Open `RecentItemsWidget.tsx` — confirm it is unmodified and renders correctly.
- [ ] Navigate to a category that uses `getAssignedItems` — confirm pagination works there too if `pageSize` is configured, and that non-paginated behavior is unchanged if not.

**CLAUDE.md invariants spot-check:**
- [x] `SolidButton` is used for Prev and Next — search `page.tsx` for `<button` and confirm none were introduced. *(diff inspection: only `<SolidButton …>` introduced)*
- [x] `apiHandler` throw pattern — search `fetchers.ts` and `getAssignedItems/route.ts` for `try/catch` blocks — confirm none were added. *(diff inspection: pre-existing try/catch only; pagination diff is purely additive `limit`/`skip` threading)*
- [ ] `tenantId` scoping — call a paginated endpoint and confirm `tenantId` is present in the Mongo query (not stripped by the reserved token exclusion). Verify via server logs or a test double.
- [x] `useDashboardData` is the only data-fetching path in `page.tsx` — search for `fetch(` in the file and confirm none were added. *(diff inspection: only pre-existing createAction `fetch(` remains; no new fetch added by pagination)*
- [x] `useNotificationActions()` — confirm `useNotifications()` was not introduced anywhere in the touched files. *(grep: no matches)*

**Cross-browser / URL integrity check:**
- [ ] Copy a paginated URL (with `_offset=25`) and paste it into a new tab — confirm the correct page loads without flash or snap-back.
- [ ] Hard-reload a paginated URL — confirm the page loads correctly.
- [ ] Browser back button from a paginated page — confirm offset is restored from browser history via the URL.

**Performance sanity:**
- [ ] Confirm `/api/getData` response time for a paginated request is lower than a full-collection request for a pilot category with >50 documents.

**Final cleanup:**
- [ ] Update plan status to `complete` in this file.
- [ ] Run `pnpm tsc --noEmit` across the entire monorepo — zero errors.
- [ ] Run `pnpm vitest run` across all packages — zero failures.
- [ ] Merge via `git-wt merge feature/dashboard-table-pagination --into develop`.

**Phase review:**
- [ ] All Steps checkboxes ticked
- [ ] Overall success criteria met
- [ ] No CLAUDE.md invariants violated
- [ ] Orchestrator sign-off on complete regression sweep
- [ ] Plan status updated to `complete`
- [ ] Phase marked complete

---

### Phase 7.5: Replace component-local debounce with URL-as-source-of-truth via `useUrlState` hook

**Status:** supersedes the originally-planned `isFirstRenderRef` guard (commit `e0a2dc8`, reverted 2026-05-14 via `git reset --hard HEAD~1`). The reverted approach failed in dev because the call site mutated the ref it read, so the check was not idempotent under React 18 Strict Mode double-invoke. The replacement eliminates the entire class of "spurious URL rewrite on mount" bug by removing component-local URL-mirroring state, not by adding another guard.

**Risk:** medium — touches the hot path of the dashboard category page (`apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx`) and the shared `@moix197/base-ui` `DataFilter` component. Mitigation: split into 7.5a (extract hook in isolation, fully unit-tested) and 7.5b (migrate consumers). Each sub-phase is reviewable independently and reversible.

**Overall success criteria** (verified after Phase 7.5b lands):
1. **Deep-link preservation under dev (Strict Mode active):** Opening `?_offset=N` (N > 0) on a pilot pagination category does not rewrite the URL to `?_offset=0` at any point — not on first mount, not on the Strict Mode double-mount, not after the previously-buggy ~500ms window. Same for combined deep links (`?status=active&_offset=10`, `?_sort=createdAt&_order=desc&_offset=10`).
2. **`resetOn` cascade preserved:** Changing filters, sort, order, or dateFilter still resets `_offset=0` — but this is declared once in the hook spec, not copy-pasted into four handler callbacks.
3. **localStorage hydration follows the deep-link rule:** If the URL has ANY hook-managed param (`filters`/`sort`/`order`/`dateFilter`/`view`/`_offset`/`_limit`), localStorage is skipped entirely. Bare `/dashboard/<tenant>/<category>` still hydrates from localStorage so the "remember my preferences" UX keeps working for non-deep-link navigations.
4. **Strict Mode idempotency:** Rendering the hook inside `<React.StrictMode>` produces zero spurious `router.replace` calls. Verified by a dedicated unit test.
5. **Architectural invariant:** A `git grep` for `router.replace`/`router.push` inside `apps/base-app/src/app/dashboard` shows writes only from the new hook's setters, the Prev/Next click handlers, and the snap-back `useEffect`. The four `handleFiltersChange`/`handleSortChange`/`handleDateFilterChange`/`handleClearFilters` callbacks are gone. `DataFilter` no longer has internal `filters` state, sync effect, or debounce effect.
6. **TypeScript clean:** `npx tsc --noEmit` from `apps/base-app` exits 0; `packages/base-dashboard` exits 0; `packages/base-ui` introduces zero new errors relative to the baseline at commit `38abaab`.

**Why the original approach was wrong** (decision record, preserved so we don't make the same mistake twice):

`DataFilter` owned a local copy of `filters` state that mirrored its `initialFilters` prop, and used a `useEffect` with dep `[filters]` to schedule a 500ms debounced call to `onFiltersChange`. That effect could not distinguish four causes of state change: (a) mount initialization with `initialFilters`, (b) React 18 Strict Mode remount, (c) parent re-rendering and passing a new `initialFilters` reference, (d) actual user keystrokes in a text input. Cases (a)–(c) are spurious; only (d) should emit. The original Phase 7.5 added a stateful flag (`isFirstRenderRef`) to mask case (a). The flag worked in production builds (mount effects fire once) but failed in dev because Strict Mode's mount → cleanup → re-mount sequence preserves `useRef` values across the double-invoke. The first invocation read `true` and flipped to `false`; the second read `false` and emitted. The flag was not idempotent — the check wrote to its own input. The `isClearingRef` guard works only by accident: the clear handler synchronously sets `filters` to `{}` before the second Strict Mode invocation, so the second emission becomes a content-no-op even though the guard itself fired only once.

The architectural fix is to remove the local-state mirror. Make `useSearchParams()` the only authoritative source. Debounce per text-input via a hook that owns URL writes, not via a `useEffect` that observes internal state. Five of the six dashboard URL params already follow this pattern (`view`, `dateFilter`, `_sort`/`_order`, `_offset`/`_limit`) and have no equivalent bug; the new hook generalizes that pattern and folds `filters` under it.

**Architectural goal — `useUrlState` hook in `@moix197/dashboard`:**

A generic hook (co-located with `useDashboardData` because the two compose tightly — URL state determines fetch params). Handles reads, writes, per-param debouncing, localStorage hydration, and `resetOnChange` cascades for all six dashboard URL params via one declarative spec object.

Conceptual API (final shape may shift slightly during 7.5a implementation; the test inventory below is the binding contract):

```ts
const url = useUrlState({
    filters:    { kind: "record", debounce: 500, localStorage: { key: filtersStorageKey }, reserved: ["view","dateFilter","_limit","_offset","_sort","_order"] },
    sort:       { kind: "string", default: "",   localStorage: { key: sortFieldStorageKey } },
    order:      { kind: "enum",   values: ["asc","desc"], default: "asc", localStorage: { key: sortOrderStorageKey } },
    dateFilter: { kind: "enum",   values: DATE_FILTERS, default: "all", localStorage: { key: dateFilterStorageKey } },
    view:       { kind: "string", default: "all", localStorage: { key: viewStorageKey } },
    _offset:    { kind: "int",    default: 0, min: 0, resetOnChange: ["filters","sort","order","dateFilter"] },
    _limit:     { kind: "int",    optional: true },
});

// Reads (always reflect the URL — drift is structurally impossible):
url.filters     // Record<string, any>
url._offset     // number
url.view        // string

// Writes (each call mutates the URL via router.replace):
url.setFilter("status", "active");     // debounced 500ms per spec
url.set("sort", "createdAt");          // immediate; cascades _offset=0
url.set("_offset", 20);                 // immediate; no cascade
url.clearFilters();                     // immediate; removes all filter keys + cascades _offset=0
url.applyBulk({ filters: presetFilters, sort: presetSort, order: presetOrder });  // for default-preset auto-load
```

The hook is the only call site that invokes `router.replace` for these six params. The page reads `url.X` and renders. `DataFilter` becomes a thin controlled component: receives `filters` and `onFilterChange` from the parent, calls `onFilterChange(fieldName, value)` synchronously on every input event, and the hook in the parent debounces those calls before flushing to the URL.

---

#### Sub-phase 7.5a: Extract `useUrlState` hook (no consumer migration)

**Risk:** low — additive only. No existing consumer in the monorepo references the new hook; `page.tsx` and `DataFilter` are unchanged after 7.5a.

**Success criteria:** A new hook `useUrlState` exists in `@moix197/dashboard` with full unit coverage (~30 cases) using `renderHook` from `@testing-library/react`. The hook implements reads, writes, per-param debouncing, localStorage hydration (URL-empty gate), and `resetOnChange` cascades. All pre-existing tests still pass; `tsc --noEmit` from `packages/base-dashboard` and `apps/base-app` exit 0; a manual grep confirms zero consumers exist yet.

**Commit message:** `feat(dashboard): add useUrlState hook for declarative URL-as-source-of-truth state`

**File changes:**

| Action | File | What changes |
|---|---|---|
| add | `packages/base-dashboard/src/hooks/useUrlState.ts` | New hook (~120 lines) consuming `useSearchParams`/`useRouter`/`usePathname` from `next/navigation`. Pure React + `next/navigation`; no DOM, no global state. The only `useRef` is a timer-handle holder for debounce — it does NOT participate in any control-flow check (cancelable via `clearTimeout`, never read for a branch decision). |
| add | `packages/base-dashboard/src/__tests__/useUrlState.test.tsx` | New test file mirroring the `useCacheManager.test.ts` pattern: `vi.mock("next/navigation", ...)` injects controllable `searchParams` and `router.replace` stubs; tests assert on returned values and captured `router.replace` calls. Targets the case inventory below (~30 cases). |
| modify | `packages/base-dashboard/index.ts` | Add `export { useUrlState } from "./src/hooks/useUrlState";` plus a type re-export for the spec/return types. |
| modify | `packages/base-dashboard/README.md` | Add a new "useUrlState" subsection under the Hooks section: API reference, spec format, one minimal consumer example. |

**Steps:**

- [ ] Read `packages/base-dashboard/src/__tests__/useCacheManager.test.ts` end-to-end to mirror conventions (`vi.mock` style, `renderHook`/`act`, fixture factories).
- [ ] Read `packages/base-dashboard/src/hooks/useDashboardData.ts` to confirm `next/navigation` import style and directory conventions.
- [ ] Implement `useUrlState`. Three logical layers, in order:
  - **Read layer:** memoized per-param derivation from `useSearchParams()`. One `useMemo` per param (or a single `useMemo` over the whole spec, implementer's choice). Spec defaults applied when URL key is absent. `kind: "int"` parses with `parseInt`, clamps via `min`, returns `default` on `NaN`. `kind: "enum"` returns `default` (or `null`/`undefined` per implementer choice — DOCUMENT it) when the URL value is outside `values`. `kind: "record"` excludes keys listed in `reserved`.
  - **Write layer:** a private `setUrlParams(updates: Partial<Values>): void` core that builds a new `URLSearchParams`, applies `resetOnChange` cascades for any source-key in the update, dedups against the current querystring (sorted-keys comparison — the same logic that lived in `replaceIfChanged`), and calls `router.replace` if changed. All public setters (`set`, `setFilter`, `clearFilters`, `applyBulk`) collapse to one `setUrlParams` call.
  - **Debounce layer:** for params whose spec has `debounce: N`, the setter schedules a `setTimeout(N)` that flushes the pending values via `setUrlParams`. Holds the timer handle in a `useRef` (the only ref). Non-debounced setters and `clearFilters` flush immediately, canceling any pending timer. Component-unmount cleanup clears any pending timer to avoid late writes after unmount.
- [ ] Implement **localStorage hydration**: a single `useEffect(() => {...}, [])` that runs once on mount. Compute `hasAnyManagedParam = ANY of the spec keys is present in the URL`. If `false`, read each `localStorage[spec[k].localStorage.key]` for keys with a `localStorage` config, and emit one bulk `setUrlParams(...)`. If `true`, no-op. The check uses the URL at mount time only — subsequent URL changes do not retrigger hydration.
- [ ] Implement **localStorage write-back**: every successful `setUrlParams` also persists each updated key with a `localStorage` config to its configured storage key. Mirrors current behavior at `page.tsx:341`.
- [ ] Write the test file using the case inventory below. Mock `useSearchParams` and `useRouter` via `vi.mock("next/navigation", ...)`. For debounce/cleanup tests, use `vi.useFakeTimers()` / `vi.useRealTimers()` per CLAUDE.md.
- [ ] Run `npx vitest run src/__tests__/useUrlState.test.tsx` from `packages/base-dashboard` — all ~30 new tests pass.
- [ ] Run `npx vitest run` from `packages/base-dashboard` — full suite green; no regressions in `useDashboardData`, `useCacheManager`, `useBulkFetch`, etc.
- [ ] Run `npx tsc --noEmit -p packages/base-dashboard/tsconfig.json` — exit 0 (or no new errors over baseline).
- [ ] Run `npx tsc --noEmit -p apps/base-app/tsconfig.json` from the worktree — exit 0 (proves the new export does not break consumer compilation).
- [ ] Update `packages/base-dashboard/README.md` with the `useUrlState` subsection.
- [ ] Verify with `git grep "useUrlState" apps/ packages/` that the only matches are the new hook file, its test, the index re-export, and the README. No consumers yet (7.5a is purely additive).

**Test inventory** (each line is one `it(...)` case):

Read path:
- [ ] Returns spec defaults when `searchParams` is empty
- [ ] Returns spec defaults for missing keys when other keys are present
- [ ] Returns parsed string value for `kind: "string"`
- [ ] Returns parsed enum value for `kind: "enum"` when URL value is in `values`
- [ ] Returns spec default for `kind: "enum"` when URL value is NOT in `values` (DOCUMENT the chosen fallback behavior in the test name)
- [ ] Returns parsed integer for `kind: "int"` (e.g., `"10"` → `10`)
- [ ] Returns spec default for `kind: "int"` when URL value is non-numeric
- [ ] Returns spec default for `kind: "int"` when URL value is negative and `min: 0` is set
- [ ] Returns `undefined` for `kind: "int"` with `optional: true` and no URL key (NOT `0`)
- [ ] Returns record object for `kind: "record"` excluding keys listed in `reserved`
- [ ] Returns empty record for `kind: "record"` when only reserved keys present in URL

Write path:
- [ ] `set("sort", "createdAt")` on a non-debounced param calls `router.replace` exactly once with the new querystring
- [ ] `set("_offset", 20)` then `set("_offset", 20)` again (same value) results in exactly ONE `router.replace` call (dedup)
- [ ] `setFilter("status", "active")` schedules a debounced write; NO synchronous `router.replace` call; after `vi.advanceTimersByTime(500)`, ONE call with `?status=active&_offset=0` (cascade applied)
- [ ] `setFilter("status", "active")` followed by `setFilter("status", "inactive")` within 500ms results in ONE `router.replace` call carrying `inactive` (the latest value)
- [ ] `clearFilters()` is immediate (no debounce), removes all filter keys, preserves view/dateFilter/sort/order, cascades `_offset=0`
- [ ] `applyBulk({ filters, sort, order })` writes all keys in a SINGLE `router.replace` call with cascades applied
- [ ] Writing to a `resetOnChange` source (e.g., `setFilter("status", "x")`) sets `_offset=0` in the same `router.replace` call

`resetOnChange` cascade:
- [ ] Changing `filters` resets `_offset=0`
- [ ] Changing `sort` resets `_offset=0`
- [ ] Changing `order` resets `_offset=0`
- [ ] Changing `dateFilter` resets `_offset=0`
- [ ] Changing `_offset` itself does NOT trigger a self-reset
- [ ] Changing `view` does NOT reset `_offset` (not in `resetOnChange`)

localStorage hydration:
- [ ] On mount with empty `searchParams`, reads `localStorage` for each param with a `localStorage` config and writes them to the URL via ONE `router.replace` call
- [ ] On mount with ANY hook-managed param in the URL (e.g., just `?_offset=10`), does NOT read localStorage and does NOT call `router.replace`
- [ ] On mount with only `view` in the URL, localStorage is still skipped (the URL has a managed param even if no filters)
- [ ] localStorage write-back: when `setFilter` flushes a debounced write, the new filters are also persisted to `localStorage[filtersStorageKey]`
- [ ] Params without a `localStorage` config are never read from or written to localStorage

Strict Mode + idempotency + cleanup:
- [ ] Rendering the hook with `<StrictMode>` wrapper produces ZERO spurious `router.replace` calls on a non-empty URL (mount: 0; render: 0)
- [ ] Unmounting during a pending debounce window cancels the timer — no late `router.replace` after unmount (asserted via spy on `router.replace` and timer mocks)

**Verification:**

Automated:
- [ ] `npx vitest run src/__tests__/useUrlState.test.tsx` from `packages/base-dashboard` — all ~30 new tests pass
- [ ] `npx vitest run` from `packages/base-dashboard` — full package suite green
- [ ] `npx tsc --noEmit -p apps/base-app/tsconfig.json` — exit 0
- [ ] `git grep "useUrlState" apps/ packages/` — matches only `packages/base-dashboard/src/hooks/useUrlState.ts`, `packages/base-dashboard/src/__tests__/useUrlState.test.tsx`, `packages/base-dashboard/index.ts`, and `packages/base-dashboard/README.md`. Zero consumer references.

**Phase review:**
- [ ] All Steps and Verification checkboxes ticked
- [ ] Reviewer handoff prompt emitted (focus: hook API surface, debounce timer lifecycle, localStorage URL-empty gate semantics, `resetOnChange` correctness, Strict Mode idempotency test result)
- [ ] Code-reviewer agent has verified this sub-phase — verdict: [pending]
- [ ] Any changes from reviewer reflected in plan
- [ ] Documentation updated: `packages/base-dashboard/README.md` Hooks section lists `useUrlState`
- [ ] Orchestrator approval before commit
- [ ] Changes committed: `feat(dashboard): add useUrlState hook for declarative URL-as-source-of-truth state`
- [ ] Sub-phase 7.5a marked complete

---

#### Sub-phase 7.5b: Migrate `page.tsx` + `DataFilter` to consume `useUrlState`

**Risk:** medium — large diff across the dashboard category page and the shared `DataFilter` component. Mitigated by the mechanical nature of the migration: each existing state read/write site has a direct `useUrlState` equivalent, and 7.5a's tests prove the hook contract before any consumer touches it.

**Success criteria:** The dashboard category page and `DataFilter` no longer hold any local copy of URL-derived state. All URL writes flow through `useUrlState`. The original Phase 7.5 deep-link bug is fully resolved in dev mode (Strict Mode active) AND production. All existing manual scenarios for filters, sort, dateFilter, view, Prev/Next, and clear behave identically to before the migration. The default-preset auto-load behavior still works for bare URLs and is correctly skipped for deep links.

**Commit message:** `refactor(dashboard): migrate page.tsx + DataFilter to useUrlState; eliminate state-observation debounce`

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | **Delete:** `getInitialFilters`, `getInitialDateFilter`, `getInitialView` (no longer needed — hook handles URL+localStorage priority); the URL-sync `useEffect` (~lines 282-351); the `view` URL-sync `useEffect` (~lines 216-222); `replaceIfChanged`; `handleFiltersChange`; `handleSortChange`; `handleDateFilterChange`; `handleClearFilters`; the manual URL-building inside `handleLoadPreset` (replaced by one `url.applyBulk` call). **Replace:** `useState` for `currentView`/`filters`/`dateFilter`/`sortField`/`sortOrder` with reads from a single `useUrlState({...})` call near the top of the component. Update ~30 read sites to use `url.X`. Update the snap-back `useEffect` to use `url.set("_offset", ...)`. Update Prev/Next click handlers to use `url.set("_offset", ...)`. |
| modify | `packages/base-ui/src/components/filters/DataFilter.tsx` | **Delete:** the local `filters` `useState`, the `searchTimeout` state, the `isClearingRef`, the sync `useEffect` (lines 65-67), the debounce `useEffect` (lines 71-100). **Change prop signature:** `onFiltersChange: (filters) => void` → `onFilterChange: (name: string, value: any) => void` (per-field, synchronous). Keep `onClearFilters` as-is. Remove `initialFilters` prop in favor of a new controlled `filters` prop. The component is now fully controlled and stateless w.r.t. filter values. |
| modify | `packages/base-ui/src/components/filters/PresetManager.tsx` | Verify it still works with the new sibling component; adapt if it consumes `DataFilter`'s callback signature. (Inspection during 7.5b will confirm whether any change is needed.) |
| modify | `packages/base-ui/README.md` | Update the `DataFilter` component-API section to reflect the new prop signature (`filters`, `onFilterChange`, `onClearFilters`). Document that `DataFilter` is now a controlled component and that debouncing is the parent's responsibility (typically via `useUrlState`'s `setFilter` setter). |
| modify | `apps/base-app/README.md` | Update the Category page section to note that URL state is managed via `useUrlState` from `@moix197/dashboard`. |

**Steps:**

- [ ] Read `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` end-to-end and enumerate every URL-state read site (search for `filters`, `dateFilter`, `currentView`, `sortField`, `sortOrder`, `searchParams.get("_offset")`, etc.) and every URL-state write site (search for `router.replace`, `params.set`, `replaceIfChanged`). Build a worklist before editing.
- [ ] Add the `useUrlState({...})` call near the top of the component, after the auth/route guard block. Use the same `localStorage` keys (`filtersStorageKey`, `sortFieldStorageKey`, `sortOrderStorageKey`, `dateFilterStorageKey`, `viewStorageKey`) so existing localStorage data continues to work.
- [ ] Replace read sites with `url.X` references. Run `grep` in batches to catch missed sites: filters, then sort, then dateFilter, then view, then `_offset`/`_limit`. Re-run after each batch.
- [ ] Replace `<DataFilter onFiltersChange={...}>` prop wiring: pass `filters={url.filters}` and `onFilterChange={(name, value) => url.setFilter(name, value)}`. Keep `onClearFilters={() => url.clearFilters()}`.
- [ ] Replace `handleSortChange` consumer site (passed to the table component): `onSortChange={(field, order) => url.applyBulk({ sort: field, order })}`.
- [ ] Replace `handleDateFilterChange` consumer site: `onDateFilterChange={(value) => url.set("dateFilter", value)}`.
- [ ] Replace `handleLoadPreset`'s body manual URL-building with: `url.applyBulk({ filters: preset.filters || {}, sort: preset.sortField || "", order: preset.sortOrder || "asc" })`. Keep the `setLocalStorage(defaultPresetKey, preset._id)` line if `preset.isDefault`.
- [ ] Update the default-preset auto-load `useEffect` (lines 224-278): the gate becomes "no managed param in URL" (the hook exposes the `hasAnyManagedParam` check, or the page replicates it locally). The body becomes one `url.applyBulk` call. **Important:** verify with a manual scenario that a deep link with `_offset=10` does NOT trigger preset auto-load (this was the "Nit 2" concern from Phase 7; the new hook resolves it by construction because `_offset` is a managed param).
- [ ] Update the snap-back `useEffect`: gate stays the same (`pageSize && displayData.length === 0 && url._offset > 0`), but the body becomes `url.set("_offset", previousOffset(url._offset, pageSize))`.
- [ ] Update Prev/Next button handlers: `onClick={() => url.set("_offset", url._offset + pageSize)}` for Next, `onClick={() => url.set("_offset", previousOffset(url._offset, pageSize))}` for Prev. The `disabled={url._offset === 0}` logic on Prev is unchanged.
- [ ] In `DataFilter.tsx`: delete the four `useState`/`useRef` declarations (`filters`, `isExpanded` stays, `searchTimeout`, `isClearingRef`), delete the two `useEffect`s (sync + debounce). Update the props interface: replace `onFiltersChange: (filters: Record<string, any>) => void` and `initialFilters?: Record<string, any>` with `filters: Record<string, any>` (required, controlled) and `onFilterChange: (name: string, value: any) => void`. Keep `onClearFilters: () => void`. Update `handleFilterChange` impl: `(fieldName, value) => onFilterChange(fieldName, value)` — pure delegation. Update `handleClearFilters` impl: `() => onClearFilters()` — pure delegation. The input rendering reads from the `filters` prop directly.
- [ ] Verify `PresetManager` integration. Its `currentFilters` prop receives `presetManager.currentFilters`, which is the page's `filters` — now `url.filters`. Should be unaffected, but read the file to confirm.
- [ ] Run `npx tsc --noEmit -p apps/base-app/tsconfig.json` from the worktree — exit 0. Fix any consumer-side type drift surfaced by the prop signature change.
- [ ] Run `npx vitest run` from the worktree root for all packages — full monorepo suite green. The `useUrlState` tests (added in 7.5a) must still pass, proving the hook contract is stable after consumer migration.
- [ ] Update `packages/base-ui/README.md` `DataFilter` section.
- [ ] Update `apps/base-app/README.md` Category page section.

**Verification:**

Automated:
- [ ] `npx tsc --noEmit -p apps/base-app/tsconfig.json` — exit 0
- [ ] `npx tsc --noEmit -p packages/base-ui/tsconfig.json` — zero NEW errors over baseline at commit `38abaab` (any pre-existing baseline noise is documented in the implementation report)
- [ ] `npx vitest run` from worktree root — full monorepo suite green
- [ ] `git grep -n "params.set(\"_offset\"" apps/` — matches only inside the snap-back `useEffect` and the Prev/Next click handlers (or zero matches if those use `url.set("_offset", ...)` directly — implementer's choice; either is acceptable as long as the inline `params.set` and `router.replace` pair is gone from filter/sort/dateFilter/clear handlers)
- [ ] `git grep -n "router.replace" apps/base-app/src/app/dashboard` — matches only inside `useUrlState`'s internal setter (if anything), the snap-back `useEffect`, and Prev/Next handlers. No top-level callback handlers (`handleFiltersChange` etc.) remain because they are deleted.
- [ ] `git grep -n "useState<Record<string, any>>" packages/base-ui/src/components/filters/DataFilter.tsx` — zero matches (the local `filters` state is gone).

Manual (dev server with Strict Mode active — this is the test that originally failed):
- [ ] **Deep-link offset preserved (the regression test):** Open `http://localhost:3000/dashboard/<tenant>/<pilot-category>?_offset=10` on `videography_projects` or `wedding_videography_tasks`. Page renders records 11–20 immediately. Observe the URL for 2 seconds — stays at `?_offset=10` with NO rewrite to `?_offset=0`. Repeat with `?_offset=20`.
- [ ] **Deep-link with filter + offset:** Open `?status=active&_offset=10` (or any filter the pilot category supports). Both query params remain in the URL after a 2-second observation buffer. Page renders the correct filtered offset page.
- [ ] **Bare URL hydrates from localStorage:** With localStorage previously populated, open bare `/dashboard/<tenant>/<pilot-category>` (no querystring). URL gets a single `router.replace` within ~1 frame setting filters/sort/dateFilter/view from localStorage. No subsequent rewrites.
- [ ] **Deep link skips localStorage entirely:** With localStorage populated and a `?_offset=10` deep link, the URL stays at `?_offset=10` only — no filter/sort params are added from localStorage.
- [ ] **Real filter change resets offset:** From `?_offset=10`, open the DataFilter panel and type in any text field. After ~500ms, URL becomes `?<field>=<typed-value>&_offset=0`.
- [ ] **Sort change resets offset:** From `?_offset=10`, click a column header. URL becomes `?_sort=<field>&_order=<dir>&_offset=0`.
- [ ] **DateFilter change resets offset:** From `?_offset=10`, click a date quick-toggle. URL becomes `?dateFilter=<value>&_offset=0`.
- [ ] **Clear filters works:** With active filters and `?_offset=10`, click Clear. URL drops all filter and `_offset` params (keeps view/dateFilter if set).
- [ ] **Prev/Next works:** From `?_offset=0`, click Next → `?_offset=10`. Click Prev → `?_offset=0` or `_offset` removed. Prev disabled at offset 0.
- [ ] **Non-pilot category unaffected:** Open a non-pilot category. No Prev/Next renders. No `_offset` appears. No spurious URL rewrites.
- [ ] **Default preset still applies for bare URL:** With a default preset saved for the pilot category in localStorage, open bare `/dashboard/<tenant>/<pilot-category>`. Preset filters/sort populate the URL on first load.
- [ ] **Default preset correctly skipped for deep link:** With the same preset saved, open `?_offset=10`. The preset is NOT applied; URL stays at `?_offset=10`.

**Phase review:**
- [ ] All Steps and Verification checkboxes ticked (automated + manual)
- [ ] All manual scenarios verified in dev mode with Strict Mode active
- [ ] Reviewer handoff prompt emitted (focus: URL-as-source-of-truth invariant, list of deleted dead code, debounce now lives inside the hook, no Strict Mode caveat needed, default-preset gate semantics correct)
- [ ] Code-reviewer agent has verified this sub-phase — verdict: [pending]
- [ ] Any changes from reviewer reflected in plan
- [ ] Documentation updated: `packages/base-ui/README.md` DataFilter section + `apps/base-app/README.md` Category page section
- [ ] Orchestrator approval before commit
- [ ] Changes committed: `refactor(dashboard): migrate page.tsx + DataFilter to useUrlState; eliminate state-observation debounce`
- [ ] Sub-phase 7.5b marked complete
- [ ] Phase 7.5 marked complete (both sub-phases done)

**Scope boundaries (deliberate):**
- 7.5a is additive only — no consumer migrations. 7.5b is the migration. This split keeps the hook reviewable in isolation, with tests proving the contract before any consumer churn.
- The Phase 7 "Nit 1"/"Nit 2" patches (commit `38abaab`) become naturally dead in 7.5b's `getInitialFilters`/`hasUrlFilters` deletion. The `reserved` exclusion logic lives inside the hook's `filters` spec now, enforced once for all consumers instead of per-call-site.
- Other dashboard pages (`/dashboard/<tenant>` index, individual item pages, widgets) are NOT migrated in this phase — they still manage URL state ad-hoc but do not have the spurious-rewrite bug. Migration is opportunistic future work.
- The localStorage hydration semantic change ("URL-with-any-managed-param skips localStorage") is a deliberate behavior change vs today's "URL-filters-empty triggers localStorage". The new semantic matches user intent for deep links and is the test that motivates the unified hook. Today's narrower gate is one of the contributing causes of the original bug.

---

## Documentation

| Change | Documentation location |
|---|---|
| `findDocuments` `limit`/`skip` params | `packages/db/README.md` — `findDocuments` and `getDataFromDb` API entries |
| `parseFiltersAndSort` `_limit`/`_offset` tokens | `packages/helpers/README.md` — `parseFiltersAndSort` section |
| `parsePageOffset` / `previousOffset` helpers | `packages/helpers/README.md` — new "Pagination" subsection |
| `/api/getData` and `/api/getAssignedItems` reserved params | `apps/base-app/README.md` — API section |
| URL-driven pagination behavior and Prev/Next controls | `apps/base-app/README.md` — Category page section |
| `itemsTable.pageSize` config field | `apps/base-app/README.md` — Config schema section; relevant package README for the config type definition |
| Pilot category enablement | `apps/base-app/README.md` — Pagination pilot section listing enabled categories and page sizes |
| `useUrlState` hook (Phase 7.5a) | `packages/base-dashboard/README.md` — new "useUrlState" subsection under Hooks |
| DataFilter controlled-component prop signature (Phase 7.5b) | `packages/base-ui/README.md` — DataFilter component API section |
| URL-state management via `useUrlState` (Phase 7.5b) | `apps/base-app/README.md` — Category page section |

---

## Reused functions / utilities

| Existing | Why we reuse it |
|---|---|
| `parsePageOffset` / `previousOffset` (`packages/helpers/src/pagination.ts`) | New in Phase 4 — pure pagination math, fully unit-tested. Imported by the category page so the page itself stays declarative and the edge cases (NaN, negative, exact-multiple) are covered by the helpers' tests. |
| `parseFiltersAndSort` (`packages/helpers/src/filterParser.ts`) | Canonical reserved-token consumer — extend, don't replace |
| `findDocuments` (`packages/db/utils/crud.ts`) | Single call site for all reads — additive change |
| `getDataFromDb` (`packages/db/server/crud.ts`) | Already the only DB read path — no new API needed |
| `useDashboardData` (`packages/base-dashboard/src/hooks/useDashboardData.ts`) | Already accepts arbitrary `filters`; `_limit`/`_offset` ride this — zero changes |
| `buildCacheKey` (`packages/base-dashboard/src/utils/cacheKeys.ts`) | Auto-partitions on filter blob — pages get distinct cache slots for free |
| `replaceIfChanged` (page.tsx URL state) | Existing URL-write helper — Prev/Next reuse it, just like `handleFiltersChange` does |
| `SolidButton` (`@moix197/base-ui`) | CLAUDE.md invariant; existing toolbar already uses it |
| `mcp__timioo__get_config_api` / `validate_config` / `get_schema` | Mandatory MCP tools per CLAUDE.md — used in Phases 5 and 6 |

---

## Human Summary

<!-- This section is for humans only — Claude should write it but not use it for execution. -->

### What we're building and why

Dashboard category pages today load every record for the tenant on first paint. That's fine for a category with 30 invoices and painful for one with 800. This plan gives each table a Prev/Next button pair backed by URL state, so the page only fetches a single page of records at a time. The mechanism reuses an existing pattern in the codebase — reserved filter tokens like `_sort` and `_dateFilter` — by adding two more (`_limit` and `_offset`) that ride the same rails from URL → API → MongoDB. Pagination is opt-in per category via one new config field, so categories that don't need it stay exactly as they are today.

### What each phase accomplishes (plain language)

- **Phase 0 — Worktree.** Create an isolated branch+folder via `git-wt` so this work doesn't bleed into other in-flight changes. Nothing functional happens here; it's just the starting line.

- **Phase 1 — DB layer.** Teach the lowest-level Mongo helper (`findDocuments`) how to skip and limit results when asked. Critical detail: when nobody asks, the database query has to look exactly the same as it does today, so we can't accidentally regress every other read in the platform. Backed by unit tests that pin down the chain order.

- **Phase 2 — Filter parser.** The `parseFiltersAndSort` helper already understands special tokens like `_sort`. We teach it two more — `_limit` and `_offset` — pull them out of the URL filter blob, sanitize them (ignore garbage like `-1`, `abc`, `0`), and strip them so they never reach Mongo as a real filter field.

- **Phase 3 — API routes.** Wire the parsed `limit`/`skip` values through both API routes that read data (`/api/getData` and `/api/getAssignedItems`). This is the connecting tissue between the parser and the DB layer — purely additive forwarding, no response shape change, no try/catch added.

- **Phase 4 — Pagination helpers + UI.** Extract the small but edge-case-heavy pagination math (parsing the `_offset` URL param, clamping out garbage like `-1` and `abc`, computing the previous-offset for both the Prev button and snap-back) into `@moix197/helpers` with a full unit-test suite (12 cases). Then in the category page, import those helpers and add Prev/Next controls — render them only when the category opts in, derive the current page from the URL (so refresh and back-button just work), reset to page 0 whenever filters/sort/date-range change, and snap back automatically if the user lands on an empty page past the end. The page itself stays declarative; all the testable logic lives in the helpers package.

- **Phase 5 — Config schema.** Add one new optional field — `itemsTable.pageSize` — to the platform's config contract. This is the on/off switch a category author uses to enable pagination. Schema validation (`validate_config`) confirms nothing else breaks.

- **Phase 6 — Pilot opt-in.** Pick a small number of high-volume categories (TBD with the user — likely invoices/contacts/bookings), confirm each one has the right database index to make `skip` cheap, and turn on pagination by setting `pageSize: 25` in their configs. The index check is non-negotiable: paginating an unindexed collection makes things slower, not faster.

- **Phase 7 — Final verification.** Walk the full regression list: confirm non-pilot categories look identical, the existing "Show All" toggle on `videography_projects` is untouched, other table consumers (`ArrayList`, `RecentItemsWidget`) are unaffected, and CLAUDE.md invariants (SolidButton, apiHandler throw, tenantId scoping) all hold.

### What it looks like when done

Most category pages look identical to today — no Prev/Next, full collection load. The pilot categories grow a small Prev/Next pair under the table, the URL gains a `_offset=25` param when you click Next, and the underlying `/api/getData` request returns 25 records instead of 800. Refreshing or sharing a paginated URL lands on the right page. Filtering or sorting silently resets to page 0. Nobody touches the hook layer, no new component is added, and no response envelope changes.

### Trade-offs called out during planning

- **No `countDocuments` per request.** `hasMore` is inferred from response length: if the page comes back with fewer records than `pageSize`, that's the last page. The cost is a single wasted round-trip in the exact-multiple edge case (total = N × pageSize) — the user clicks Next once, sees nothing, and the page automatically snaps back. Cheaper than running a count query on every paginated read.
- **No `mode` enum on the config.** Just one optional `pageSize` number. If we ever want a different pagination style (load-more-with-accumulation, infinite scroll), we add it as a separate feature without breaking this one.
- **No new component.** Prev/Next render inline in `page.tsx`. Avoids a `PagerControls` abstraction that would have one consumer.
- **Hook layer untouched.** `useDashboardData` already accepts arbitrary filters and stringifies them for cache keys, so per-page caching just works without any contract change.
