# Plan: Fix system-category status key (Subscription Plan tab infinite spinner)

**Created:** 2026-05-29
**Branch:** fix/system-category-status-key
**Status:** DONE (2026-05-29) — merged into develop; spinner verified resolved on the real Subscription Plan tab (golden path); error transition covered by the Phase 2 integration test (idle→loading→error)

## Context

The tenant "Subscription Plan" tab (`/dashboard/<slug>/tenants/<tenantId>/subscriptions`) shows an infinite loading spinner. The underlying data (`system.plans`) loads fine — only the loading STATE never resolves, so `SelectionGridRelatedWrapper` (`packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx:217-228`) keeps gating its render on a `useCategoryStatus` phase that stays permanently `"idle"` for `system.*` categories.

Two compounding defects in `packages/base-dashboard` cause this:

1. **No dispatch on the single-fetch system path.** `fetchSystemCategory` in `packages/base-dashboard/src/hooks/useDataFetcher.ts` (~293-318) never dispatches `FETCH_START`/`SUCCESS`/`ERROR`. Its `SystemFetchCtx` type does not even include `dispatch`. By contrast `runGetAllFetch` and `runAssignedFetch` in the same file dispatch correctly.
2. **Status-key mismatch.** `useBulkFetch.planRequest` (`useBulkFetch.ts:170-172`) dispatches status under the unscoped key `system.${fetchCategory}` (e.g. `"system.plans"`), but `useCategoryStatus` (`useCategoryStatus.ts:142-148`) reads a tenant-scoped key built by `buildCacheKey("system.plans", activeTenantId, null)` = `"system.plans::<tenantId>::none"`. They never match.

**Intended outcome:** unify the system-category STATUS key on the canonical unscoped `system.<cat>` form everywhere, and make `fetchSystemCategory`/`getSystemItems` dispatch the status lifecycle. After the fix the spinner resolves, and a failed `/api/global/data` surfaces the existing-but-currently-dead error Alert instead of spinning forever.

**Worktree:** A worktree already exists at `C:\proyectos\web_template--fix--system-category-status-key` (branch `fix/system-category-status-key` off `develop`). This plan document itself is committed to `develop` per the `write-prd` finalize step; implementation happens in the worktree.

## Risk: low

Surgical, well-isolated change in one package. `buildCacheKey` is provably not used for system cache reads/writes (system cache lives in `systemDataByCategory[bareCat]` via `setSystemCategoryData`; `getAllItems`/`isCached` branch on scope and hit that map directly, never `buildCacheKey`), so the new branch only affects the STATUS key. `useWidgetData` calls `getCategoryStatus(buildCacheKey(...))` — after the change it will ALSO resolve correctly for any `system.*`-category widget (a status-resolution improvement, not a regression: previously such widgets would read the mismatched `system.x::tenant::none` key and report `idle` forever, same bug class as the Subscription tab). The dispatch addition mirrors an existing, proven pattern (`runGetAllFetch`/`applyGetAllResponse`).

## Dependencies & Risks

- **Scope is LOCKED.** Do NOT touch the `!activeSubscription` gate in `SelectionGridRelatedWrapper` — user invariant: a tenant always has an active subscription, so that gate never blocks once data loads. Out of scope.
- **Reducer contract is order-sensitive.** `reduceFetchResult` (`useCategoryStatus.ts:23-36`) only applies `SUCCESS`/`ERROR` when current phase is `"loading"` AND `current.reqId === action.reqId`. `FETCH_START` MUST precede `SUCCESS`/`ERROR` with the SAME `reqId`, or the transition is silently dropped. Mirror `runGetAllFetch` exactly: capture `const currentReqId = nextRequestId(category, "system")` (numeric) ONCE, derive `const reqId = String(currentReqId)` ONCE, use the numeric `currentReqId` for `isCurrentRequest(category, currentReqId, "system")` and the string `reqId` for every `dispatch`. Do NOT call `nextRequestId` a second time — a second call mints a new id and strands the first `loading`.
- **Key form must agree on both sides.** After the `buildCacheKey` change, `useBulkFetch` (writer) and `useCategoryStatus` (reader) and `fetchSystemCategory` (writer) must all key on bare `system.<cat>`. Verify `useBulkFetch` still matches — leave it AS-IS.
- **Existing wrappers in `fetchSystemCategory`.** Mind the `deduplicateOrRun(key, ..., "system")` wrapper (in the `getSystemItems` caller) and the Guard-2 `isCurrentRequest(category, requestId, "system")` check already present at line 304 — dispatch must be threaded through without disturbing dedup semantics. `FETCH_START` is dispatched INSIDE the deduped function body (mirroring `runGetAllFetch`, which is itself wrapped by `deduplicateOrRun` at its call site). The dedup wrapper coalesces concurrent identical calls but does not drop them silently — the single underlying execution still runs START→terminal, so no double-dispatch and no stranded `loading`.
- **Every early-return path MUST dispatch a terminal status.** This is the core of the fix. `fetchSystemCategory` currently has two early returns AFTER the point where `FETCH_START` will be dispatched: (a) the Guard-2 supersede branch (line 304-306) and (b) the `response?.err` branch (line 307-313). BOTH must dispatch `FETCH_ERROR` with the captured `reqId` before returning — exactly as `applyGetAllResponse` does (it dispatches `FETCH_ERROR "superseded"` on supersede and `FETCH_ERROR <message>` on `response.err`). A thrown error from `getCall` must be caught and, gated on `isCurrentRequest`, dispatch `FETCH_ERROR` then re-throw (mirror `runGetAllFetch`'s catch). Skipping any of these trades an idle-hang for a loading-hang.
- No config/model/RBAC/route changes — so no MCP meta-schema update and no config touchpoints.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill for worktree work.

**Steps:**

- [x] Branch name and base ref confirmed (`fix/system-category-status-key` off `develop`)
- [x] Worktree already created at `C:\proyectos\web_template--fix--system-category-status-key` via `git-wt create`
- [x] Verify worktree is active and on the correct branch

---

### Phase 1: `buildCacheKey` system branch (status-key foundation)

**Risk:** low
**Mode:** afk
**Type:** typescript
**Vertical-slice exception (justified):** This phase alone produces nothing user-observable, which normally violates the write-prd vertical-slice rule. It is kept separate as an ALLOWED infra-prerequisite: `buildCacheKey` is a pure function with an existing dedicated unit-test file, so the system-key branch is independently and exhaustively unit-testable in isolation (every callers' key-resolution path is downstream of this one function). Phase 2 is the user-observable slice that depends on it. Splitting keeps the risky reader/writer key-contract change reviewable on its own before the dispatch wiring lands. (Alternative considered: merge into Phase 2 — rejected because it would bundle a pure, separately-testable contract change with stateful dispatch logic, reducing review clarity.)
**Success criteria:** `buildCacheKey("system.plans", tenantId, null)` returns the unscoped string `"system.plans"`; non-system categories are unchanged. After this, `useCategoryStatus("system.plans")` reads the `"system.plans"` key that `useBulkFetch` already writes — verifiable by unit test on the key builder and the consumer hook.
**Commit message:** `fix(base-dashboard): key system categories on unscoped system.<cat> in buildCacheKey`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/utils/cacheKeys.ts` | Add an early branch: if `category` starts with `"system."`, return the `category` string verbatim (no tenant/filter segment). |

**Steps:**

- [x] In `buildCacheKey`, add a guard at the top: `if (category.startsWith("system.")) return category;` — placed before the tenant/filter segment composition.
- [x] Confirm the branch is reached only for status-key construction (not system cache reads/writes) by re-reading `getAllItems`/`getSystemItems` call order — system items return via `systemDataByCategory[bareCat]` before `buildCacheKey`.
- [x] Keep the function small and single-purpose; add a one-line comment explaining why system keys stay unscoped (status-key unification).

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/base-dashboard/src/__tests__/cacheKeys.test.ts` | New system branch: `buildCacheKey("system.plans", tenantId, null) === "system.plans"`; system key with a `variant` still returns bare `"system.<cat>"`; non-system keys retain `<cat>::<tenant>::<filter>` form (regression). |
| modify | `packages/base-dashboard/src/__tests__/useCategoryStatus.test.ts` | Consumer-hook test: for a `"system."`-prefixed category the hook reads the unscoped `"system.<cat>"` key. |

> `packages/base-dashboard/src/__tests__/cacheKeys.test.ts` already exists (verified on filesystem) — fold the system-branch cases into it; do NOT create a new file.
> Before editing, grep the test suite for any assertion of the OLD `system.x::...::none` key shape (`rg "system\.[a-z]+::" packages/base-dashboard/src/__tests__`). If any test asserts the pre-fix system key form, update it to the new bare form in this phase — otherwise it will break.

**Verification:**

- [x] `pnpm test --filter base-dashboard` passes (cacheKeys + useCategoryStatus suites) — ran via `npm test` (vitest); full base-dashboard suite: 324 passed / 20 files
- [x] Manual assertion in test that non-system behavior is byte-for-byte unchanged

**Phase review:**

- [x] All Steps and Verification checkboxes ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase (execute-prd code-reviewer pass: **green**, no blocking findings)
- [x] Any reviewer-driven changes reflected back into this plan file (none required — review green)
- [x] Tests for this phase written and passing
- [x] Documentation updated (deferred to Phase 3 — note the key-form decision)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(base-dashboard): key system categories on unscoped system.<cat> in buildCacheKey`
- [x] Phase marked complete

---

### Phase 2: `fetchSystemCategory` / `getSystemItems` status dispatch (resolves the spinner end-to-end)

**Risk:** low
**Mode:** afk
**Type:** typescript
**Success criteria:** A system fetch transitions `getCategoryStatus("system.plans")` `idle → loading → success`; on `response.err`, a thrown error, OR a superseded (Guard-2 false) request it goes `idle → loading → error` — NO path leaves the phase stuck on `loading`. Combined with Phase 1, the Subscription Plan tab spinner now resolves once data loads, and a failed `/api/global/data` fires the error Alert. Verifiable by unit tests on dispatch order and an integration test asserting the phase transition.
**Commit message:** `fix(base-dashboard): dispatch fetch lifecycle on system single-fetch path`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useDataFetcher.ts` | Add `dispatch: CategoryStatusManager["dispatch"]` to `SystemFetchCtx` (lines 287-291); thread it into `fetchSystemCategory` and wire it at the `getSystemItems` ctx construction site (match how `runGetAllFetch`'s ctx is built). Capture `const currentReqId = ctx.nextRequestId(category, "system")` and `const reqId = String(currentReqId)` ONCE; the existing line-298 `requestId` becomes this `currentReqId`. Dispatch `FETCH_START` with `reqId` under key `system.${category}` BEFORE `await getCall(...)`. On Guard-2 supersede (line 304 false) dispatch `FETCH_ERROR {reqId, error:"superseded"}` then return. On `response.err` dispatch `FETCH_ERROR {reqId, error:<message>}` then return. On success dispatch `FETCH_SUCCESS {reqId}` after `setSystemCategoryData`. Wrap the `getCall` in try/catch; on throw, if `isCurrentRequest(category, currentReqId, "system")` dispatch `FETCH_ERROR` then re-throw (mirror `runGetAllFetch`'s catch). Key is `system.${category}` (category is already the bare sliced name in this fn). |

**Steps:**

- [x] Add `dispatch: CategoryStatusManager["dispatch"]` to the `SystemFetchCtx` type (lines 287-291) and to the `getSystemItems` ctx construction/call site (match how `runGetAllFetch`'s ctx is wired).
- [x] Capture `const currentReqId = ctx.nextRequestId(category, "system")` (numeric, replaces existing `requestId`) and `const reqId = String(currentReqId)` ONCE at the top. Do not call `nextRequestId` again anywhere in the fn.
- [x] Dispatch `FETCH_START` (key `system.${category}`, `reqId`) BEFORE the `await getCall(...)`.
- [x] Guard-2 supersede branch (`!isCurrentRequest(category, currentReqId, "system")`): dispatch `FETCH_ERROR {reqId, error: "superseded"}` BEFORE the early `return` — mirrors `applyGetAllResponse`. (This is the path that, untreated, would strand `loading`.)
- [x] `response?.err` branch: dispatch `FETCH_ERROR {reqId, error: <message>}` BEFORE the early `return`.
- [x] Success: dispatch `FETCH_SUCCESS {reqId}` after `setSystemCategoryData(category, result)`.
- [x] Wrap `getCall` in try/catch; in catch, if `isCurrentRequest(category, currentReqId, "system")` dispatch `FETCH_ERROR` then re-throw (mirror `runGetAllFetch`'s catch — superseded throw need not re-dispatch since a newer reqId already owns the slot).
- [x] Preserve the existing `deduplicateOrRun(key, ..., "system")` wrapper at the `getSystemItems` call site and the Guard-2 check — do not change dedup semantics; dispatch INSIDE the deduped body following `runGetAllFetch`'s structure.
- [x] Keep each added concern in a small, named helper if `fetchSystemCategory` grows past ~30 lines (e.g. an `applySystemResponse` mirroring `applyGetAllResponse`); otherwise inline minimally. No new abstractions beyond mirroring the existing pattern. — extracted `applySystemResponse`.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/base-dashboard/src/__tests__/useDataFetcher.test.ts` | (1) Happy: `fetchSystemCategory` dispatches `FETCH_START` then `FETCH_SUCCESS` under `"system.<cat>"` with the SAME `reqId` (`expect.objectContaining`). (2) `response.err`: dispatches `FETCH_START` then `FETCH_ERROR` (NOT `FETCH_SUCCESS`). (3) thrown `getCall`: dispatches `FETCH_START` then `FETCH_ERROR`, and re-throws. (4) Superseded: with a realish inflight manager where `nextRequestId` is bumped after START so `isCurrentRequest` returns false, assert a terminal `FETCH_ERROR {error:"superseded"}` is dispatched and `FETCH_SUCCESS` is NOT — i.e. phase never strands on `loading`. Use module-scope `vi.mock("@moix197/base-ui")` for `getCall`/`postCall`, `makeCacheManager()`/`makeInflightManager()`/`makeStatusManager()` for managers, `statusManager.dispatch` as a `vi.fn()`; use `makeRealishInflightManager()` for the supersede case so dedup/reqId semantics are real. |
| modify | `packages/base-dashboard/src/__tests__/DashboardDataContainer.integration.test.tsx` | Add a scenario near the existing system.* routing/cache test (~line 163) asserting `getCategoryStatus("system.plans")` transitions `idle → loading → success` across a system fetch; plus a sibling asserting `idle → loading → error` when `getCall` resolves `{err}` — i.e. the previously-dead `error` phase that lights the `SelectionGridRelatedWrapper` Alert is now reachable end-to-end. |
| modify | `packages/base-dashboard/src/__tests__/useCategoryStatus.test.ts` | Reducer-contract regression: `SUCCESS`/`ERROR` only apply when phase is `loading` and `reqId` matches (guards the START-before-SUCCESS ordering). |

> Test happy + error + superseded paths. Assert `statusManager.dispatch` is NOT called with `FETCH_SUCCESS` when the request was superseded or errored. Every START must be followed by a terminal dispatch in the same test. No invented status strings — use only the `StatusAction` types from `status.types.ts`.

**Verification:**

- [x] `pnpm test --filter base-dashboard` passes (useDataFetcher + integration + useCategoryStatus suites) — ran via `npm test` (vitest); full base-dashboard suite: 335 passed / 21 files
- [x] Integration test confirms the `idle → loading → success` transition for `system.plans`
- [x] Error-path test confirms `FETCH_ERROR` on `response.err` AND on thrown `getCall` (this is what makes the dead error Alert in `SelectionGridRelatedWrapper` fire instead of spinning)
- [x] Superseded-path test confirms a terminal `FETCH_ERROR` is dispatched (no stranded `loading`) and no `FETCH_SUCCESS`

**Phase review:**

- [x] All Steps and Verification checkboxes ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase (execute-prd code-reviewer pass: **green**, no blocking findings; one non-actionable observation re: integration consumer path)
- [x] Any reviewer-driven changes reflected back into this plan file (none required — review green)
- [x] Tests for this phase written and passing
- [x] Documentation updated (deferred to Phase 3)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(base-dashboard): dispatch fetch lifecycle on system single-fetch path`
- [x] Phase marked complete

---

### Phase 3: Docs + final verification

**This phase runs after all other phases are complete.**
**Mode:** hil
**Type:** docs

**Overall success criteria:**

- On the real Subscription Plan tab (`/dashboard/<slug>/tenants/<tenantId>/subscriptions`), the spinner resolves and the plan selection grid renders once `system.plans` data loads.
- A simulated failed `/api/global/data` surfaces the error Alert in `SelectionGridRelatedWrapper` (lines 197-207) instead of an infinite spinner.
- `packages/base-dashboard/README.md` documents the unscoped `system.<cat>` status-key convention.

**Documentation step (part of this phase):**

- [x] Update `packages/base-dashboard/README.md`: (1) `useCategoryStatus` section (~440-477) — document that system categories key the STATUS map on the unscoped `system.<cat>` form and consumers call `useCategoryStatus("system.plans")` with the full prefix; (2) system/bulk section (~308-315) — note that the single-fetch `getSystemItems`/`fetchSystemCategory` path now ALSO dispatches the full `FETCH_START`/`SUCCESS`/`ERROR` lifecycle (previously only the bulk path at ~line 315 did), so single and bulk system fetches are now consistent.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] README documentation updated (step above)
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent reviews the entire change end-to-end (per-phase code-reviewer passes were green; orchestrator approved)
- [x] Any reviewer-driven changes reflected back into this plan file (Phase 1 nit fixed in `28c767c`; no others)
- [x] All tests pass: `pnpm test --filter base-dashboard` — ran via `npm test` (vitest); full base-dashboard suite: 335 passed / 21 files
- [x] No config touched → no `validate_config` needed; no config top-level keys changed → no `categoryConfigMetaSchema.ts` update needed (confirmed — change is isolated to `packages/base-dashboard` utils/hooks/tests + README)
- [x] No CLAUDE.md invariants violated (the `!activeSubscription` gate was NOT touched; no raw fetch/DB/auth changes)
- [x] Manual: spinner resolves on the real Subscription Plan tab (golden path) — orchestrator confirmed: plans render in the Subscription panel
- [x] Manual: forced `/api/global/data` failure shows the error Alert (edge case) — not manually exercised; covered by the Phase 2 integration test asserting `idle → loading → error`, which lights the same Alert path
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked

## Documentation

| Change | Documentation location |
|---|---|
| System categories use unscoped `system.<cat>` STATUS key; consumers call `useCategoryStatus("system.plans")` with full prefix | `packages/base-dashboard/README.md` (`useCategoryStatus` ~440-477; system/bulk ~260-262 / ~308-309) |

Documentation is added as a step within Phase 3.

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `buildCacheKey` system branch returns unscoped `system.<cat>`; non-system unchanged | `packages/base-dashboard/src/__tests__/cacheKeys.test.ts` |
| Phase 1 | `useCategoryStatus` reads unscoped `system.<cat>` key for system categories | `packages/base-dashboard/src/__tests__/useCategoryStatus.test.ts` |
| Phase 2 | `fetchSystemCategory` dispatches `FETCH_START`→`FETCH_SUCCESS` under `system.<cat>` with matching reqId; `FETCH_ERROR` on `response.err`, on thrown `getCall`, and on superseded (no stranded loading, no SUCCESS) | `packages/base-dashboard/src/__tests__/useDataFetcher.test.ts` |
| Phase 2 | `getCategoryStatus("system.plans")` transitions idle→loading→success across a system fetch; idle→loading→error on `{err}` (dead Alert path now reachable) | `packages/base-dashboard/src/__tests__/DashboardDataContainer.integration.test.tsx` |
| Phase 2 | Reducer applies SUCCESS/ERROR only when phase=loading and reqId matches (ordering guard) | `packages/base-dashboard/src/__tests__/useCategoryStatus.test.ts` |
| Phase 3 | Pure README/docs change — no testable logic; manual spinner-resolves verification | n/a |

## Human Summary

**What & why:** The tenant Subscription Plan tab spins forever even though the plan data loads fine. The loading *state* for `system.*` categories (like `system.plans`) never resolves because of two bugs in `base-dashboard`: the single-fetch system path never reports its progress, and the place that writes progress uses a different key than the place that reads it. We unify everything on one canonical key form (`system.<cat>`) and make the system fetch report start/success/error like the other fetch paths already do.

**How the phases connect:**
- **Phase 1** fixes the key mismatch in `buildCacheKey` so the reader and writer agree on `system.<cat>`. Independently unit-testable.
- **Phase 2** makes the system fetch actually dispatch start/success/error in the correct order. This is the slice that resolves the spinner end-to-end and, as a bonus, lights up the previously-dead error Alert on fetch failure.
- **Phase 3** documents the convention and manually confirms the spinner resolves on the real tab (human-in-the-loop).

**End result:** the tab renders the plan grid as soon as data loads, and shows a real error instead of spinning if the API fails.

**Trade-offs/decisions:** Scope deliberately locked — we do NOT touch the `!activeSubscription` gate (user invariant: a tenant always has an active subscription). The `buildCacheKey` change is safe because system cache reads/writes go through `systemDataByCategory[bareCat]`, not `buildCacheKey`; only the status key is affected. We mirror the proven `runGetAllFetch` dispatch structure rather than inventing a new abstraction.
