# Plan: Fix `useBulkFetch` — stabilize `bulkFetch` identity so sibling fetches dedup correctly

> **Supersedes:** the prior version of this file (git history — the inflight-registration restructure from the prior plan).
> That prior plan was designed before any code changes were applied. During execution the one-master-POST + N-inflight-entries restructure was applied and all 15 unit tests passed, but a new integration test (`DashboardDataContainer.integration.test.tsx:515`) surfaced a 2-POST regression. Root-cause analysis revealed that `bulkFetch` identity churns on every cache mutation (via `cacheManager` dep), causing the consumer's `useEffect([ctx.bulkFetch])` to re-fire after the first POST lands. The short-circuit guards do not catch the second call in time because the inflight entries from the first call are already resolved and removed. This plan supersedes the prior version end-to-end.

**Created:** 2026-04-21
**Branch:** `refactor/migrate-dashboard-consumers-to-new-apis`
**Status:** complete (Phases 1, 1b, 2 landed in commits `22ce073`, `45b64b9`, `f42e86c`; Phase 3 docs landed in commit `5bd8927`; Phase N signed off 2026-04-22 — see Phase N section for skipped-step rationale)
**Parent refactor plan:** [`refactor-dashboard-data-context-provider.md`](./refactor-dashboard-data-context-provider.md) (Phase 7 introduced `useBulkFetch`; this plan corrects a structural gap in that phase)
**Consumer migration plan:** [`DONE_migrate-dashboard-consumers-to-new-apis.md`](./DONE_migrate-dashboard-consumers-to-new-apis.md) (complete 2026-04-24; Phase 5 was blocked on this fix landing first)

---

## Context

### What was applied (do not re-plan)

The following changes are committed on branch `refactor/migrate-dashboard-consumers-to-new-apis` and are **already live**:

| File | Applied state |
|---|---|
| `packages/base-dashboard/src/hooks/useBulkFetch.ts` | One master POST; N per-category promise views registered via `inflightManager.deduplicateOrRun`. No debug `console.log`. |
| `packages/base-dashboard/src/hooks/useCacheManager.ts` | Trailing `useMemo` wraps the returned object for identity stability when reactive state is unchanged. `dataByCategory`, `systemDataByCategory`, `cacheVersion`, and `configObject` remain in `useMemo` deps — they drive consumer re-renders and must NOT be removed. |
| `packages/base-dashboard/src/hooks/useInflightManager.ts` | Wrapped in `useMemo`. All internal callbacks have empty deps; manager identity is now truly stable across renders. |
| `packages/base-dashboard/src/hooks/useCategoryStatus.ts` | `useCategoryStatusManager` wrapped in `useMemo`. Identity stable across state-version bumps. |
| `packages/base-dashboard/src/__tests__/DashboardDataContainer.integration.test.tsx` | New integration test at line 515 added (currently **failing** — `postCall` called 2× instead of 1). |
| `packages/base-dashboard/src/__tests__/useBulkFetch.test.ts` | Three new unit tests added (all **passing** — 15 total). |
| `packages/base-dashboard/README.md` | Phase 5 pre-warm subsection added. Phase 7 step-(2) inflight-guarantee sentence and `bulkFetch` stable-identity note NOT yet added. |

### Render-count debug block (must be removed in Phase 1)

A temporary instrumentation block lives at `DashboardDataContextProvider.tsx:107–118`. It uses `useRef` to track which manager identities changed across renders. It must be removed as part of the Phase 1 fix commit.

### The failing test

```
packages/base-dashboard/src/__tests__/DashboardDataContainer.integration.test.tsx:515
"bulkFetch + sibling useDashboardData in same commit fires one POST and zero GETs for pre-warmed categories"
```

Assertion fails: `expect(postCall).toHaveBeenCalledTimes(1)` — actual: 2.

### Observed render trace (from the debug block)

- Render #1: initial mount.
- Render #2: `cacheManager` + `bulkFetch` identity changed.
- Render #3: nothing tracked changed.
- Render #4: `cacheManager` + `bulkFetch` identity changed again.

Consumer's `useEffect(() => { ctx.bulkFetch([...]) }, [ctx.bulkFetch])` re-fires on render #2. The second call should be a no-op (inflight entry from the first call should still be registered, or `isCached` should short-circuit), but the first call's inflight entries are already resolved and removed from the map by the time render #2's effect runs. `isCached` also fails because the `setCategoryData` state write that follows `processPlannedRequest` completes asynchronously — the map entries auto-delete in their `finally` block before or concurrently with the state flush that triggers render #2. The second call therefore falls through both short-circuit guards and fires a second POST.

---

## Root-cause analysis

`useBulkFetch` declares its `useCallback` deps as `[activeTenantId, cacheManager, statusManager, inflightManager]`.

`cacheManager` identity is stable against its own internal state mutations (the `useMemo` wrapping `useCacheManager`'s return value preserves identity when `dataByCategory`, `systemDataByCategory`, `cacheVersion`, `configObject` are unchanged). However, when `processPlannedRequest` successfully writes a result via `setCategoryData`, `setSystemCategoryData`, or `setFilteredData`, those state updaters trigger a re-render. The `useMemo` deps in `useCacheManager` include `dataByCategory`, `systemDataByCategory`, `cacheVersion`, and `configObject` — by design, because context consumers spread those fields and must re-render on mutation. When any of those state values change, `cacheManager` identity changes → `bulkFetch` identity changes → consumer's `useEffect([ctx.bulkFetch])` re-fires.

**Key insight:** `cacheManager`, `statusManager`, and `inflightManager` are used inside `processPlannedRequest` (an async body called at call time, not at closure-capture time). There is no correctness requirement for the `useCallback` to close over a specific snapshot of these managers — the latest value at invocation time is always correct. Dropping them from the deps while reading them from refs avoids stale-closure risk entirely.

---

## Design

### The fix — latest-refs pattern inside `useBulkFetch`

Hold `cacheManager`, `statusManager`, and `inflightManager` in `useRef`s whose `.current` is updated on every render via a direct-in-body assignment (React's new-guidance approach — consistent with how `useScopeManager` and other hooks in this codebase handle latest-ref patterns). Drop the three managers from the `useCallback` dep array, leaving only `[activeTenantId]`. Inside the async body, read the three managers from refs at call time.

```typescript
// Direct-in-body ref update (runs on every render, before effects)
const cacheManagerRef = useRef(cacheManager);
cacheManagerRef.current = cacheManager;

const statusManagerRef = useRef(statusManager);
statusManagerRef.current = statusManager;

const inflightManagerRef = useRef(inflightManager);
inflightManagerRef.current = inflightManager;

return useCallback(
    async (requests: BulkFetchRequest[]) => {
        const cacheManager = cacheManagerRef.current;   // read at call time
        const statusManager = statusManagerRef.current;
        const inflightManager = inflightManagerRef.current;
        // ... rest of the body unchanged
    },
    [activeTenantId],   // only dep that legitimately invalidates the closure
);
```

**Why direct-in-body over `useEffect`:** a `useEffect` that updates refs runs after render and after paint — leaving a one-render gap where the ref could be stale on an initial mount + rapid re-render. Direct-in-body assignment runs synchronously during the render that produced the new manager values. Per React's new documentation this is the correct pattern for "latest-ref" logic. It matches existing usage in `useScopeManager` (confirmed during planning).

**Why `activeTenantId` stays in deps:** `activeTenantId` controls which tenant's cache and inflight keys are targeted. A stale `activeTenantId` inside the bulk-fetch body would write results to the wrong tenant's cache slot. This is a data-correctness concern, not just an effect re-fire concern. It must remain a dep.

**Stale-closure risk assessment:** the three managers are read from refs **only inside the async body**, not at closure-capture time. Within a single invocation, a ref cannot change between the point it is read and the point the async body finishes — React state updates are batched and do not mutate existing ref objects. The `.current` assignment is synchronous and occurs on the render that produced the new values. There is no mechanism by which `cacheManagerRef.current` can change mid-invocation after the line `const cacheManager = cacheManagerRef.current` executes. Stale-closure risk is zero for this pattern. The only external consumer of `useBulkFetch`'s output is the provider's `ctxValue` memo in `DashboardDataContextProvider.tsx`, which uses `bulkFetch` as a context-value reference (not as a closure over `cacheManager`). Context consumers receive the stable `bulkFetch` reference and call it — they never see the internal manager refs.

### Defense-in-depth: additional unit test

Add a "two sync calls → one POST" unit test in `useBulkFetch.test.ts` that calls `bulkFetch` twice in the same tick with the same payload. Asserts exactly one POST regardless of whether the second call is blocked by `isCached` or `isInflight`. This test survives independently of the identity-stability mechanism, ensuring any future refactor that re-introduces churn is caught before it reaches CI.

### Alternatives considered and rejected

| Alternative | Reason rejected |
|---|---|
| Remove three managers from `useCallback` deps WITHOUT a latest-refs pattern | Stale closures. After a tenant switch, `cacheManager` would still hold the previous tenant's `setCategoryData` — writes would go to the old slot. |
| Stabilize `useCacheManager` identity even when `dataByCategory` changes | Breaks the context-consumer re-render contract. `cacheManager.dataByCategory` is spread into `ctxValue`; if its identity doesn't change, consuming components never see cache writes. Not viable without rearchitecting the context value shape — out of scope. |
| Push stability onto consumers via a stable trigger key instead of `ctx.bulkFetch` | Changes the Phase 5 consumer contract. Consumers using `[ctx.bulkFetch]` as a dep are following the standard React pattern for "run this when the function changes." Requiring them to use a surrogate key is a fragile workaround that shifts a provider-level bug into consumer code. |
| Re-check inflight state immediately before the second call fires | Timing-dependent. The `finally` block that deletes inflight entries runs during microtask resolution of the first call's promise — which may complete before or after React's render-and-effect cycle for render #2. Relying on this ordering is non-deterministic across React versions and scheduling modes. |

---

## Risk: low

Additive change to a single hook: the latest-refs pattern is idiomatic React with existing codebase precedent, coverage is provided by focused unit and integration tests, and rollback is a single revert commit.

---

## Pre-flight facts (verified during planning)

| Fact | Status |
|---|---|
| `deduplicateOrRun` is sync-set + auto-delete in `finally` (`useInflightManager.ts:47-68`) | Verified — applied code uses this correctly |
| `FetchResult<T> = { data: T; metadata: { allowed: boolean } }` (`dashboard.types.ts:10-13`) | Verified |
| `useDashboardData` reads `data?.data` and calls `apply(data.data)` (`useDashboardData.ts:99-106`) | Verified |
| System and regular scopes use completely separate inflight/reqId maps | Verified — the fix must honor this; latest-refs reads the same `inflightManager` so the scope separation is unchanged |
| `useScopeManager` uses direct-in-body latest-ref assignments (existing precedent in codebase) | Verified — consistent with the design bet |
| `DashboardDataContextProvider.tsx:107-118` contains the render-count debug block (must be removed) | Verified |
| `cacheManager` identity in `useBulkFetch`'s `useCallback` dep is the direct cause of identity churn | Verified via render trace — `bulkFetch` identity changes IFF `cacheManager` identity changes; `statusManager` and `inflightManager` are already stable (wrapped in `useMemo`) |
| Phase 1 fix changes `useBulkFetch.ts` only — no changes to `useCacheManager`, `useInflightManager`, or `useCategoryStatus` | Confirmed — those hooks are already stable; touching them is unnecessary risk |
| Three new unit tests (passing) + one integration test (failing) already committed | Verified |
| README Phase 5 pre-warm subsection present; Phase 7 step-(2) inflight-guarantee and stable-identity sentences missing | Verified — line 182 claim is already present but depends on Phase 1 being landed |

---

## Dependencies & Risks

| Risk | Mitigation |
|---|---|
| Latest-refs foot-gun (stale closure) | Mitigated: refs are read at the top of the async body before any `await`; no mechanism for `.current` to change between that read and the body's completion. See Design section. |
| Direct-in-body ref assignment triggering StrictMode double-invoke issues | Direct-in-body assignment is side-effect-free (it mutates a ref, which React explicitly permits in the render function body as a "synchronous snapshot update"). No risk in StrictMode. |
| Phase 2 TS diagnostic fixes introducing regressions in `apps/base-app` | Both fixes are removal/annotation-only: removing unused destructures and adding an explicit type annotation. `tsc --noEmit` verification blocks the commit. |
| Integration test environment differences from JSDOM vs real browser | Integration test is already written and the fix is purely in hook logic — JSDOM fidelity is sufficient. Manual Network-tab capture in Phase N is the browser-level gate. |
| `activeTenantId` changing mid-flight for the first call | Mitigated by the existing `isCurrentRequest` defense-in-depth guard inside `processPlannedRequest`. The latest-refs fix does not remove this guard. |
| Commit ordering between Phase 1 and Phase 2 | Phase 2 commit (`perf(dashboard): adopt bulkFetch pre-warm...`) assumes the identity-stability fix from Phase 1 is already committed. Do not commit Phase 2 before Phase 1 is committed and its integration test is green. |

---

## Phases

> **Note on Phase 0 (worktree):** This work continues on the existing branch `refactor/migrate-dashboard-consumers-to-new-apis` in the existing worktree. No new worktree or branch creation is needed. Phase 0 is skipped.

---

### Phase 1 — Fix: stabilize `bulkFetch` identity

**Risk:** low
**Success criteria:** the integration test at `DashboardDataContainer.integration.test.tsx:515` turns green; all 16 unit tests pass; no `console.log` or debug refs remain in `DashboardDataContextProvider.tsx`.
**Commit message:** `fix(dashboard): stabilize bulkFetch identity + remove render-count debug block`

**What this phase does:**
- Applies the latest-refs pattern in `useBulkFetch.ts` so `bulkFetch`'s identity only changes when `activeTenantId` changes.
- Removes the render-count debug block from `DashboardDataContextProvider.tsx:107-118`.
- Adds one "two sync calls → one POST" unit test in `useBulkFetch.test.ts`.
- Verifies the failing integration test turns green.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useBulkFetch.ts` | Add three `useRef` + direct-in-body assignments for `cacheManager`, `statusManager`, `inflightManager`. Drop those three from `useCallback` deps (keep only `[activeTenantId]`). Read managers from refs at the top of the async body. Update top-of-file comment block to note the stable-identity guarantee, the latest-refs mechanism, and a clause that `bulkFetch` identity is stable against cache mutations and only churns on `activeTenantId` change (in addition to the existing `// Invariant: every surviving planned request is registered in inflightManager…` paragraph). |
| modify | `packages/base-dashboard/src/hooks/useCacheManager.ts` | Stabilize identity: wrap the returned manager object in a trailing `useMemo` keyed on the reactive state that consumers actually depend on (`dataByCategory`, `systemDataByCategory`, `cacheVersion`, `configObject`). Identity remains stable across unrelated renders; the named deps are preserved because they drive consumer re-renders on cache writes. |
| modify | `packages/base-dashboard/src/hooks/useInflightManager.ts` | Wrap the returned manager object in `useMemo`; give all internal callbacks empty deps so manager identity is truly stable across renders (precondition for the latest-refs pattern in `useBulkFetch` to hold). |
| modify | `packages/base-dashboard/src/__tests__/useBulkFetch.test.ts` | Add one test: "calling bulkFetch twice synchronously with the same payload fires exactly one POST". Use a `Promise` with a captured resolver so both calls complete before the assertion. Assert `postCall` called once. |
| modify | `packages/base-dashboard/src/__tests__/DashboardDataContainer.integration.test.tsx` | Pre-existing integration test updates bundled into the same fix commit (test wiring/harness adjustments supporting the bulk + sibling dedup scenario at line 515). |
| n/a (scratch cleanup, no tracked diff) | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Render-count debug block (`renderCountRef`, `prevRefs`, `changed`, `console.log`) lived only in uncommitted local scratch during investigation and was removed before staging. Confirmed absent from the provider in the post-commit tree (`git show 22ce073 --stat` lists no change to this file; grep for `renderCountRef`/`prevRefs`/`console.log` against the current file returns no debug residue). |

**Steps:**

- [x] Edit `useBulkFetch.ts`:
  - After the `const { activeTenantId, cacheManager, statusManager, inflightManager } = params;` destructure, add:
    ```typescript
    const cacheManagerRef = useRef(cacheManager);
    cacheManagerRef.current = cacheManager;
    const statusManagerRef = useRef(statusManager);
    statusManagerRef.current = statusManager;
    const inflightManagerRef = useRef(inflightManager);
    inflightManagerRef.current = inflightManager;
    ```
  - Inside the `useCallback` body, before the `if (!activeTenantId...)` guard, add:
    ```typescript
    const cacheManager = cacheManagerRef.current;
    const statusManager = statusManagerRef.current;
    const inflightManager = inflightManagerRef.current;
    ```
  - Change deps array from `[activeTenantId, cacheManager, statusManager, inflightManager]` to `[activeTenantId]`.
  - Update the comment block at the top of `useBulkFetch` to note the stable-identity guarantee and the latest-refs mechanism, including the clause: `bulkFetch` identity is stable against cache mutations and only churns on `activeTenantId` change.

- [x] Remove render-count debug block from `DashboardDataContextProvider.tsx` (scratch-only: the block was never committed — it lived in uncommitted local scratch during investigation and was removed before staging; confirmed absent post-commit).

- [x] Edit `useBulkFetch.test.ts`: add the "two sync calls → one POST" test after the existing 15 tests (keeping total at 16). Inside the test, add the comment:
  ```
  // Second call is expected to short-circuit via `isInflight` because the first call's
  // entries are registered synchronously via `deduplicateOrRun`'s `map.set` before the
  // await — the cache-write path is not exercised by this test; the integration test at
  // DashboardDataContainer.integration.test.tsx:515 covers the re-render path.
  ```

**Verification:**

- [x] `cd packages/base-dashboard && npx vitest run src/__tests__/useBulkFetch.test.ts` — expected: 16 tests pass (15 existing + 1 new) — **16/16 green**
- [x] `cd packages/base-dashboard && npx vitest run src/__tests__/DashboardDataContainer.integration.test.tsx` — expected: all tests pass including the previously-failing line-515 test — line-515 test turned fully green after Phase 1b landed (commit `45b64b9`, 2026-04-22) with both assertions satisfied (`postCall === 1` and `dataGetCallsForPrewarmed.length === 0`)
- [x] `cd packages/base-dashboard && npx vitest run` — full package suite green after Phase 1b; no collateral damage; re-verified during Phase N final verification (2026-04-22)
- [x] `cd packages/base-dashboard && npx tsc --noEmit` — clean after Phase 1 + 1b landed; re-verified during Phase N final verification
- [x] `postCall` called exactly once in the integration test — **confirmed 1 POST** (double-POST bug fixed)
- [x] All 15 pre-existing unit tests still pass
- [x] New "two sync calls → one POST" unit test passes
- [x] No `console.log` or debug refs remain in `DashboardDataContextProvider.tsx`

**Post-fix status (2026-04-21):** the latest-refs fix resolved the double-POST regression as designed — `postCall` is now called exactly once. However, the integration test at line 515 is still failing on a downstream assertion: `expect(dataGetCallsForPrewarmed).toHaveLength(0)` — 1 unexpected `GET /api/getData?category=tasks` is still fired by the sibling `useDashboardData("tasks")` despite the bulk's inflight entry being registered synchronously before the sibling's `useEffect` runs. The root cause of this residual GET is not in the Phase 1 fix scope — it points to a separate ordering or dedup-lookup issue between `useBulkFetch` and `useDataFetcher.getAllItems` that this plan did not account for.

**How Phase 1 planning missed this:** the plan's root-cause analysis was scoped to the first failing assertion observed (`postCall` called 2×). The line-515 test has two assertions — POST-count (line 546) and GET-count (line 564) — and the GET-count assertion is unreachable while POST-count fails. We fixed what we could see, but didn't trace the test's second success condition (sibling-dedup) end-to-end before committing to the fix. No other test exercises the sibling-dedup path (the 16 `useBulkFetch.test.ts` unit tests call `bulkFetch` only; the other integration tests call `bulkFetch` OR `getAllItems`, never both together in a mount), so there was no other signal to catch the gap.

**Resolution:** split into a new sub-phase — see **Phase 1b** below. Phase 1 itself stays "implementation-done"; overall Phase 1 sign-off (and all subsequent phases) is blocked until Phase 1b lands the integration test fully green.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (mark implementation-done *before* handing off to reviewer — reviewer should see an up-to-date plan)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — see handoff prompt below
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict **GREEN**, no blocking issues; two nits addressed (file-scope table reconciled with commit `22ce073`; debug-block step annotated as scratch-only cleanup)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (steps, file table, success criteria, or assumptions updated as needed — do this in the same turn as the code change, not deferred)
- [x] Documentation updated (see Documentation section — landed in Phase 3)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(dashboard): stabilize bulkFetch inflight dedup and callback identity` (commit `22ce073`, landed 2026-04-21 — the actual commit subject differs slightly from the originally-planned wording; recorded here for traceability)
- [x] Phase marked complete — unblocked by Phase 1b (commit `45b64b9`, landed 2026-04-22); Phase 1 + 1b together satisfy the original Phase 1 success criteria

**Reviewer handoff prompt:**

```
Run the code-reviewer agent on Phase 1 of fix-usebulkfetch-inflight-dedup.

Plan: C:\proyectos\web_template--refactor--migrate-dashboard-consumers-to-new-apis\plans\fix-usebulkfetch-inflight-dedup.draft.md
Phase: 1 — Fix: stabilize `bulkFetch` identity
Branch/commit: refactor/migrate-dashboard-consumers-to-new-apis @ uncommitted changes

Files changed in this phase:
- packages/base-dashboard/src/hooks/useBulkFetch.ts
- packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx
- packages/base-dashboard/src/__tests__/useBulkFetch.test.ts

Focus: React hooks identity + stale-closure analysis + test correctness. Specifically: confirm the latest-refs pattern does not introduce any stale-closure risk at the ref read site, verify the `useCallback` dep array only contains `activeTenantId`, confirm the debug block is fully removed, and verify the new unit test's comment correctly describes which guard fires.

Success criteria: integration test at DashboardDataContainer.integration.test.tsx:515 turns green; all 16 unit tests pass; no console.log or debug refs remain in DashboardDataContextProvider.tsx; tsc --noEmit clean.

Read the plan file and the diff before writing the review.
Report back with: findings (blocking vs. nits), any plan-file fields that need updating (steps / file table / success criteria / assumptions), and a green/yellow/red verdict for this phase.
```

---

### Phase 1b — Fix: guard `useScopeManager` scope-cleanup against first-mount wipe

**Risk:** low
**Success criteria:** the integration test at `DashboardDataContainer.integration.test.tsx:515` turns fully green (both `postCall` called **1×** AND `dataGetCallsForPrewarmed.length === 0`); the "scope change clears non-preserved categories" test at line 271 still passes; all `useScopeManager` unit tests pass; `tsc --noEmit` clean.
**Commit message:** `fix(dashboard): skip useScopeManager inflight wipe on first mount`

**Root cause (verified via instrumented test run, 2026-04-21):**

`useScopeManager`'s scope-cleanup `useEffect` (`packages/base-dashboard/src/hooks/useScopeManager.ts:69-84`) fires **unconditionally on first mount** when `scopeKey` transitions from `undefined` → `"scope-1"`. It calls `clearInflight()`, which wipes the inflight-map entries that were just registered synchronously by the **child** `useEffect([ctx.bulkFetch])` (child effects fire before parent effects). In the line-515 test's trace:

1. Child effect A (`ctx.bulkFetch([tasks, projects])`) → registers `tasks::t1::none` + `projects::t1::none` in the inflight map via `deduplicateOrRun`. Confirmed: `mapSize=2`.
2. Child effect B (`useDashboardData("tasks")`'s internal effect) → calls `getAllItems("tasks")` → dedups correctly against the bulk's inflight entry. Confirmed: existing entry hit, no GET.
3. Parent effect (`useScopeManager` scope-cleanup) → `clearInflight()` wipes both entries. Confirmed: `mapSize=0`.
4. Parent effect (`useCacheManager` reshape) → `setDataByCategory({tasks:null, projects:null, ...})` → triggers re-render.
5. Re-render: `useDashboardData`'s `watchedCategoryData` dep flips from `undefined` → `null`, re-fires effect B. `slice` is now `null` (not the array yet — bulk POST is still pending), so the early-return short-circuit at `useDashboardData.ts:87-96` doesn't trigger. `getAllItems("tasks")` is called again, `deduplicateOrRun` sees an empty map (step 3 wiped it), fires a GET. **This is the residual GET.**

The security invariant at `useScopeManager.ts:21-27` — "a scope change MUST abandon all in-flight requests for the prior scope" — only applies to real transitions between two defined scopes. On a fresh mount there is nothing to abandon; the wipe is a redundant no-op that actively destroys entries registered by sibling child effects in the same commit.

**The fix — `prevScopeKeyRef` first-mount guard:**

Track the previous `scopeKey` via a `useRef`. Only execute the cleanup block when `prev !== undefined && prev !== scopeKey` (a real transition between two defined scopes). Always update the ref at the end of the effect. The `if (!scopeKey) return;` guard at the top stays — that covers the "provider rendered before a scope is known" case, which already short-circuits.

```typescript
const prevScopeKeyRef = useRef<string | undefined>(undefined);

useEffect(() => {
    if (!scopeKey) return;
    const prev = prevScopeKeyRef.current;
    prevScopeKeyRef.current = scopeKey;
    if (prev === undefined || prev === scopeKey) return;   // skip first mount + no-op re-renders
    clearInflight();
    resetOnScopeChange(preserveCategories);
    setActiveUserTenant(null);
    activeUserTenantFetchedRef.current = null;
    resetStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
}, [scopeKey, catKey, preserveKey, clearInflight, resetOnScopeChange, resetStatus]);
```

**Why this preserves the security invariant:**

On a real tenant-switch transition (`scope-1` → `scope-2`), `prev = "scope-1"`, `scopeKey = "scope-2"`, neither is `undefined` and they differ → the cleanup block runs exactly as it does today. The integration test at line 271 exercises this path; it remains green. The ref comparison only suppresses the first-mount wipe (when `prev === undefined`) and redundant same-scope re-renders (when `prev === scopeKey`).

**Why the mount-time wipe is safe to skip:**

On fresh mount: (1) the inflight map is empty (no prior-scope fetches exist, because there was no prior scope), so `clearInflight()` has nothing to clear; (2) `resetOnScopeChange(preserve)` would null out non-preserved categories, but `useCacheManager`'s reshape effect (`useCacheManager.ts:50-59`) already seeds them to `null` via a separate effect — no functional difference; (3) `setActiveUserTenant(null)` and the ref reset are already their mount-time initial values; (4) `resetStatus()` clears an already-empty status map. All five lines in the block are no-ops on first mount **except** when a sibling child effect has pre-populated the inflight map — which is exactly the bug.

**Alternatives considered and rejected:**

| Alternative | Reason rejected |
|---|---|
| Make `useDashboardData`'s effect suppress the re-fire when `slice === null` and an inflight entry already exists for the key | Changes a consumer hook's semantics for a provider-layer ordering bug. Every future consumer would carry this subtle check. Not root-cause. |
| Reorder effects by hoisting bulk registration into the provider so it happens BEFORE child effects fire | Changes the `bulkFetch` API from "consumer-called" to "provider-driven" — breaks the Phase 5 consumer contract and the opt-in pre-warm model. |
| Make `clearInflight()` a no-op when the map is empty | Masks the symptom but not the ordering bug. A slower-registering consumer could still get wiped if the order changes. |
| Gate by `activeTenantId` transitions instead of `scopeKey` | `scopeKey` is the canonical transition signal per the existing hook's design. Switching criteria invites drift between the two. |

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useScopeManager.ts` | Add `const prevScopeKeyRef = useRef<string \| undefined>(undefined);` near the other refs (line ~49-50). Restructure the scope-cleanup effect body (lines 69-84) to read `prev = prevScopeKeyRef.current`, update `prevScopeKeyRef.current = scopeKey`, then skip the cleanup block when `prev === undefined \|\| prev === scopeKey`. Extend the block comment at lines 19-32 to document that the effect intentionally no-ops on first mount; only real transitions between two defined scopes trigger cleanup. Keep the `eslint-disable-next-line react-hooks/exhaustive-deps` directive. |
| modify | `packages/base-dashboard/src/__tests__/useScopeManager.test.ts` | Update the test at line 129 ("passes the exact preserveCategories array so cacheManager can preserve 'users' and 'tenants'"). Today it asserts on a mount-only `resetOnScopeChange` call; after the fix, the mount no longer triggers cleanup. Convert to a `rerender`-driven transition: mount with `scopeKey: "scope-a"`, then `rerender({ scopeKey: "scope-b" })`, then assert the preserve array was passed to `resetOnScopeChange`. Add a new test immediately after: "does not run cleanup on first mount (skips mount-time inflight wipe)" — mounts once with `scopeKey: "scope-a"` and asserts `clearInflight`, `resetOnScopeChange`, and `resetAll` were all **not** called. This is the direct regression gate for Phase 1b. |

**Steps:**

- [x] Edit `packages/base-dashboard/src/hooks/useScopeManager.ts`:
  - Add `const prevScopeKeyRef = useRef<string | undefined>(undefined);` alongside `activeUserTenantFetchedRef` and `emittedTenantsForKeyRef`.
  - Restructure the scope-cleanup effect to the shape shown under "The fix" above.
  - Extend the comment block at lines 19-32 with: *"First-mount semantics: this effect is a no-op on first mount. The inflight map, filtered cache, status map, and `activeUserTenant` are all already at their initial values on mount, so there is nothing to clean up — and firing `clearInflight()` on mount would wipe entries that sibling child effects (notably consumer `useEffect([ctx.bulkFetch])` pre-warms) legitimately registered earlier in the same commit. Cleanup only runs when `scopeKey` transitions from one defined value to another."*

- [x] Edit `packages/base-dashboard/src/__tests__/useScopeManager.test.ts`:
  - Update the line-129 test "passes the exact preserveCategories array so cacheManager can preserve 'users' and 'tenants'" to mount with `scope-a`, then `rerender({ scopeKey: "scope-b" })`, then assert `resetOnScopeChange` was called with the preserve array. (Pattern: mirror the line-102 test's `initialProps` + `rerender` structure.)
  - Add a new test "does not run cleanup on first mount" immediately after the existing mount-based tests in the `scope-change cleanup` describe block. Assert that a single mount with `scopeKey: "scope-a"` does NOT call `clearInflight`, `resetOnScopeChange`, or `resetAll`.

- [x] Run the full integration test file and the `useScopeManager` unit tests to confirm no regressions.

**Verification:**

- [x] `cd packages/base-dashboard && npx vitest run src/__tests__/DashboardDataContainer.integration.test.tsx -t "bulkFetch + sibling useDashboardData in same commit"` — expected: **green** (both `postCall === 1` AND `dataGetCallsForPrewarmed.length === 0`) — **1/1 green**
- [x] `cd packages/base-dashboard && npx vitest run src/__tests__/DashboardDataContainer.integration.test.tsx` — expected: full integration file green; "scope change clears non-preserved categories" at line 271 still passes (real-transition path unchanged) — **14/14 green**
- [x] `cd packages/base-dashboard && npx vitest run src/__tests__/useScopeManager.test.ts` — expected: all `useScopeManager` tests pass, including the updated line-129 test and the new "does not run cleanup on first mount" test — **16/16 green**
- [x] `cd packages/base-dashboard && npx vitest run` — expected: full package suite green (no collateral damage in other hook tests) — **163/163 green across 11 files**
- [x] `cd packages/base-dashboard && npx tsc --noEmit` — expected: clean — **clean for files in this phase's scope; pre-existing errors in unrelated packages (`@moix197/base-ui`, `@moix197/forms`, `@moix197/notifications`, `@moix197/workspaces`) are not introduced by Phase 1b**
- [x] Cross-scope safety invariant preserved: the "stale in-flight response after scope change does not write to cache" test at `useScopeManager.test.ts:475` still passes — it uses an explicit `rerender({ scopeKey: "scope-b" })` transition, which is a real transition and still triggers the full cleanup block

**Dependencies & risks:**

| Risk | Mitigation |
|---|---|
| A consumer relied on mount-time `resetOnScopeChange` (e.g. to null out a category that was stale from a prior unmount/remount) | Unlikely — `useCacheManager`'s own reshape effect (`useCacheManager.ts:50-59`) seeds `dataByCategory` to null-per-category on mount independently of `resetOnScopeChange`. Mount-time null-state is guaranteed regardless of whether the scope effect runs. If a regression surfaces, the fix is to add a second effect that resets non-preserved categories on mount only — orthogonal to scope-change logic. |
| A consumer relied on mount-time `clearInflight` | Not possible — the inflight map is empty on mount by construction (`useInflightManager.ts:34-37` initializes with empty `Map`s and nothing can have registered before the provider mounts). |
| Future contributor misreads the guard as "skip all cleanups when scopeKey is set on mount" and regresses real-transition cleanup | Mitigated by the new unit test ("does not run cleanup on first mount") plus the updated line-129 test ("cleanup runs on `scope-a` → `scope-b` transition"). The pair enforces the invariant in both directions. |
| StrictMode double-invoke causes `prevScopeKeyRef` to be advanced during the first dev-only render and skip the cleanup in a later real transition | Mitigated: `useRef` initial value is re-created per mount, but React StrictMode in dev invokes the render function twice and the effect also runs a mount/unmount/remount cycle. The ref is reset on the true remount. The comparison `prev === scopeKey` covers the "same-scope re-render" case; the `prev === undefined` check covers the true-mount case. Double-render is safe because effects (not render bodies) advance the ref. |

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — see handoff prompt below
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — GREEN, no blockers (16/16 useScopeManager tests + 14/14 integration tests green; StrictMode safety + cross-scope invariant confirmed)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — N/A (no blocking findings; three nits acknowledged but not actioned — purely optional style/defense-in-depth)
- [x] Documentation updated (see Documentation section — Phase 3 already covers this; Phase 1b does not require its own README update beyond what Phase 3 lands)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `fix(dashboard): skip useScopeManager inflight wipe on first mount` (commit `45b64b9`, landed 2026-04-22)
- [x] Phase marked complete
- [x] Phase 1's "Phase marked complete" box can now be ticked (Phase 1 and Phase 1b together satisfy the original Phase 1 success criteria) — done at line 236

**Reviewer handoff prompt:**

```
Run the code-reviewer agent on Phase 1b of fix-usebulkfetch-inflight-dedup.

Plan: C:\proyectos\web_template--refactor--migrate-dashboard-consumers-to-new-apis\plans\fix-usebulkfetch-inflight-dedup.md
Phase: 1b — Fix: guard useScopeManager scope-cleanup against first-mount wipe
Branch/commit: refactor/migrate-dashboard-consumers-to-new-apis @ uncommitted changes (Phase 1 already committed @ 22ce073)

Files changed in this phase:
- packages/base-dashboard/src/hooks/useScopeManager.ts
- packages/base-dashboard/src/__tests__/useScopeManager.test.ts

Focus: correctness of the first-mount guard + preservation of the cross-tenant security invariant on real scope transitions. Specifically:
- Confirm `prevScopeKeyRef` is advanced inside the effect (not in the render body), so StrictMode double-renders don't skip a legit transition.
- Confirm the guard condition `prev === undefined || prev === scopeKey` correctly covers both "first mount" and "same-scope re-render" cases without masking a real transition.
- Verify the updated line-129 test asserts on a real transition (not just a mount).
- Verify the new "does not run cleanup on first mount" test covers all three cleanup side-effects (`clearInflight`, `resetOnScopeChange`, `resetAll`).
- Verify the "stale in-flight response after scope change" cross-scope-safety test at useScopeManager.test.ts:475 still passes — the cleanup-ordering assertion on a real scope transition must remain green.
- Flag any consumer path that might have relied on the mount-time wipe.

Success criteria: line-515 integration test fully green (both POST and GET assertions); line-271 scope-change test still green; all useScopeManager tests pass (including the new one); tsc --noEmit clean.

Read the plan file and the diff before writing the review.
Report back with: findings (blocking vs. nits), any plan-file fields that need updating, and a green/yellow/red verdict for this phase.
```

---

### Phase 2 — Perf + TS cleanups: adopt bulkFetch pre-warm on high-impact pages

**Risk:** low
**Success criteria:** `apps/base-app` and `packages/base-ui` both pass `tsc --noEmit` with no implicit-any errors; pre-warm `useEffect` is present in both consumer files with correct dep arrays; no unused destructures remain.
**Commit message:** `perf(dashboard): adopt bulkFetch pre-warm on high-impact pages`

**What this phase does:**
- Lands the existing uncommitted Phase 5 consumer changes (pre-warm in `[category]/page.tsx` and `SelectionGridRelatedWrapper.tsx`).
- Fixes two TS diagnostics on those files so the perf commit compiles cleanly.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx` | Existing Phase 5 pre-warm additions (already authored). Fix line 292: add explicit type annotation `{ name: string; type: string }` on the `filterFields.forEach` param. |
| modify | `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx` | Existing Phase 5 pre-warm additions (already authored). Remove `existingValues`, `category`, `parentId` from the destructure **and** the `SelectionGridRelatedWrapperProps` interface. Remove three stale debug `console.log`s at lines 170-175. |
| modify | `packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx` | Drop the now-retired `existingValues`, `category`, `parentId` JSX props from the sole `SelectionGridRelatedWrapper` call site at lines 191-199 so the interface trim compiles. |

**Steps:**

- [x] Resolve `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx:292` implicit-any:
  - Read the surrounding context to identify what the `field` parameter is expected to be.
  - Add an explicit type annotation matching the narrowest accurate type from the field-config shape. Applied: `filterFields.forEach((field: { name: string; type: string }) => { ... })` — mirrors the two properties actually read (`field.name`, `field.type`) without introducing `any`. `type` is non-optional because the upstream `filterFields.map` populates it via `type: field.type || "text"` (always a string). Inline shape chosen over a named alias because `FilterField` in `DataFilter.tsx` is unexported and re-exporting it would expand Phase 2 scope. (Original `type?: string` tightened to `type: string` in response to reviewer nit N3.)

- [x] Resolve `packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx:23,25,28` unused destructures:
  - Ran `grep -nE '\bexistingValues\b|\bparentId\b'` and `grep -nE '\bcategory\b'` on the file. `existingValues` and `parentId` appear only on the interface + destructure lines (no body usages). `category` appears on interface + destructure + as a property key in `bulkFetch` request literals (e.g., `{ category: "system.merchantAccounts" }`); those are object keys, not references to the destructured variable — so the destructured `category` is unused.
  - Removed `existingValues`, `category`, `parentId` from both the destructure **and** the `SelectionGridRelatedWrapperProps` interface (reviewer nit N1); updated the sole caller at `packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx:191-199` to stop passing the three now-retired props so the caller still compiles. Three stale debug `console.log`s at lines 170-175 (pre-existing from commit `d48a48c`, 2026-02-04) removed in the same commit (reviewer nit N2). No underscore-prefix needed.

- [x] Verify both files compile cleanly before committing.

**Verification:**

- [x] `cd apps/base-app && npx tsc --noEmit` — expected: no errors on page.tsx or SelectionGridRelatedWrapper.tsx — **clean (exit 0, empty output)**
- [x] `cd packages/base-dashboard && npx vitest run` — expected: full suite still green (no regressions from consumer changes) — **163/163 green across 11 files**
- [x] `apps/base-app` `tsc --noEmit` clean — **confirmed (strict:false at the app tsconfig; the strict-run that originally surfaced the line-292 implicit-any no longer reports it for that file)**
- [x] `packages/base-ui` `tsc --noEmit` clean (or the relevant subpackage) — **no Phase-2-introduced errors; pre-existing strict-mode errors in other files (`ArrayList.tsx`, `CloseButton.tsx`, etc.) are unchanged from Phase 1/1b baseline and out of scope**
- [x] No new `any` types introduced — annotation uses a narrow inline object shape
- [x] Unused destructures removed (not prefixed), or prefixed with a documented reason if residual usages were found — removed cleanly
- [x] Pre-warm `useEffect` present in both consumer files with correct dep arrays — `page.tsx:380-402` (deps: `ctx.bulkFetch, cat0, cat1, cat2, allowMemberFilter, activeTenant?._id, category, mainCategoryBulkEligible`); `SelectionGridRelatedWrapper.tsx:63-94` (deps: `bulkFetch, activeTenantId, componentProps.optionsCategory, componentProps.extraDataCategory, extraDataFiltersKey` with documented `exhaustive-deps` suppression for the serialized filters key)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — see handoff prompt below
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase — verdict **GREEN**, no blocking issues; three nits surfaced (N1: trim retired interface fields + caller; N2: delete pre-existing debug `console.log`s; N3: tighten `type?: string` → `type: string`) — all three applied before commit
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file — Steps, File changes, and commit-message paragraph updated to record the expanded scope (N1 interface trim + caller edit, N2 console.log removal, N3 annotation tightening)
- [x] Documentation updated (see Documentation section — Phase 3 owns README + cross-plan doc work)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `perf(dashboard): adopt bulkFetch pre-warm on high-impact pages` (commit `f42e86c`, landed 2026-04-22)
- [x] Phase marked complete

**Reviewer handoff prompt:**

```
Run the code-reviewer agent on Phase 2 of fix-usebulkfetch-inflight-dedup.

Plan: C:\proyectos\web_template--refactor--migrate-dashboard-consumers-to-new-apis\plans\fix-usebulkfetch-inflight-dedup.draft.md
Phase: 2 — Perf + TS cleanups: adopt bulkFetch pre-warm on high-impact pages
Branch/commit: refactor/migrate-dashboard-consumers-to-new-apis @ uncommitted changes (Phase 1 must be committed first)

Files changed in this phase:
- apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx
- packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx

Focus: consumer-side correctness + TS type narrowness + unused-symbol removal safety. Specifically: verify the explicit type annotation on `field` is the narrowest accurate type (not `any`), confirm the grep guard for existingValues/category/parentId was run and no residual usages remain, verify the pre-warm useEffect dep arrays are correct, and check that no business logic leaked into the generic SelectionGridRelatedWrapper component.

Success criteria: apps/base-app and packages/base-ui both pass tsc --noEmit; pre-warm useEffect present in both files with correct deps; no unused destructures remain (or are documented as prefixed).

Read the plan file and the diff before writing the review.
Report back with: findings (blocking vs. nits), any plan-file fields that need updating, and a green/yellow/red verdict for this phase.
```

---

### Phase 3 — Docs: document inflight-dedup fix and cross-link plans

**Risk:** low
**Success criteria:** README accurately describes the shipped inflight-dedup behavior and stable-identity guarantee; migrate plan has Phase 4.5 and KI notes; refactor plan has post-Phase-10 pointer; `plans/fix-usebulkfetch-inflight-dedup.md` promoted to `Status: complete`; `plans/fix-usebulkfetch-inflight-dedup.draft.md` deleted.
**Commit message:** `docs(dashboard): document inflight-dedup fix and cross-link plans`

**What this phase does:**
- Updates `packages/base-dashboard/README.md` to make the Phase 7 and Phase 5 documentation accurate as-shipped.
- Updates `plans/migrate-dashboard-consumers-to-new-apis.md` with a Phase 4.5 pointer, Phase 5 tick-off, and the KI note.
- Verifies `plans/refactor-dashboard-data-context-provider.md` has a post-Phase-10 follow-up pointer (add if missing).
- Promotes this draft plan to the canonical plan (replaces `plans/fix-usebulkfetch-inflight-dedup.md`).
- Deletes `plans/fix-usebulkfetch-inflight-dedup.draft.md` in the same commit.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/README.md` | (1) Phase 7 Frontend-behavior list step (2): after the `isInflight` short-circuit description, add a clause that surviving requests are also **registered in the inflight map** via `deduplicateOrRun` before the POST is awaited. (2) Phase 5 pre-warm subsection (~line 182): amend existing sentence to explicitly state the guarantee after the fix: *"A `getAllItems` / `getSystemItems` call for the same cache key that fires while the bulk POST is pending receives the bulk's pending promise instead of firing its own request."* Add a sentence noting `ctx.bulkFetch` has stable identity (changes only when `activeTenantId` changes) so consumer `useEffect([ctx.bulkFetch])` deps are safe. |
| modify | `plans/migrate-dashboard-consumers-to-new-apis.md` | (1) Insert a **Phase 4.5** section between Phase 4 and Phase 5 summarizing the `useBulkFetch` inflight-dedup regression and linking to the canonical plan. (2) Tick off the deferred Phase 5 Network-tab capture step. (3) Under Known Issues, add a one-line note resolving the `useBulkFetch.ts:83-89` gap. (4) Add a note reconfirming KI-1 (empty items on hard refresh) as orthogonal. |
| modify | `plans/refactor-dashboard-data-context-provider.md` | Verify there is a post-Phase-10 follow-up section pointing to this plan. If missing, add: *"Post-Phase-10: `useBulkFetch` inflight-dedup regression surfaced during Phase 7 consumer migration — see `plans/fix-usebulkfetch-inflight-dedup.md`."* |
| modify | `plans/fix-usebulkfetch-inflight-dedup.md` | Replace file contents with the canonical version of this plan (draft contents with "draft" suffix removed and Status updated to `complete`). |
| delete | `plans/fix-usebulkfetch-inflight-dedup.draft.md` | Deleted in same commit as the promotion to canonical — do not leave as an artifact. |

**Steps:**

- [x] Edit README Phase 7 Frontend-behavior list.
- [x] Edit README Phase 5 pre-warm subsection near line 182.
- [x] Edit `migrate-dashboard-consumers-to-new-apis.md` — Phase 4.5 + tick-off + KI note.
- [x] Edit `refactor-dashboard-data-context-provider.md` — added the new "Follow-up fixes discovered during consumer migration" section with the post-Phase-10 pointer at lines 940-944.
- [x] Write canonical plan content into `plans/fix-usebulkfetch-inflight-dedup.md` (Status: complete, no "draft" in header or banner — the file was already promoted in an earlier phase cleanup; only the Status line needed to flip from "not started" to "complete").
- [x] Delete `plans/fix-usebulkfetch-inflight-dedup.draft.md` (not present on disk — removed in an earlier phase's working tree cleanup; `ls plans/` confirms absence).

**Verification:**

- [x] README Phase 7 step-(2) mentions inflight-map registration via `deduplicateOrRun`
- [x] README Phase 5 stable-identity sentence present and guarantee sentence present
- [x] `migrate-dashboard-consumers-to-new-apis.md` has Phase 4.5 section
- [x] Phase 5 Network-tab capture ticked off in migrate plan
- [x] KI note for `useBulkFetch.ts:83-89` gap added (KI-2, marked RESOLVED 2026-04-22)
- [x] KI-1 orthogonality reconfirmed (paragraph appended to KI-1 referencing KI-2)
- [x] `refactor-dashboard-data-context-provider.md` has post-Phase-10 pointer (added in this phase at lines 940-944)
- [x] `plans/fix-usebulkfetch-inflight-dedup.md` promoted to `Status: complete`
- [x] `plans/fix-usebulkfetch-inflight-dedup.draft.md` deleted (not present on disk)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — see handoff prompt below
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Documentation updated (see Documentation section)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `docs(dashboard): document inflight-dedup fix and cross-link plans`
- [x] Phase marked complete

**Reviewer handoff prompt:**

```
Run the code-reviewer agent on Phase 3 of fix-usebulkfetch-inflight-dedup.

Plan: C:\proyectos\web_template--refactor--migrate-dashboard-consumers-to-new-apis\plans\fix-usebulkfetch-inflight-dedup.md
Phase: 3 — Docs: document inflight-dedup fix and cross-link plans
Branch/commit: refactor/migrate-dashboard-consumers-to-new-apis @ uncommitted changes (Phases 1, 1b, and 2 already committed at 22ce073, 45b64b9, f42e86c)

Files changed in this phase:
- packages/base-dashboard/README.md
- plans/migrate-dashboard-consumers-to-new-apis.md
- plans/refactor-dashboard-data-context-provider.md (added "Follow-up fixes discovered during consumer migration" section with post-Phase-10 pointer at lines 940-944)
- plans/fix-usebulkfetch-inflight-dedup.md (Status promoted to complete + Phase 3 checkboxes ticked + draft-path references repointed to canonical)

Files NOT changed (verify before review):
- plans/fix-usebulkfetch-inflight-dedup.draft.md — already deleted in an earlier working-tree cleanup; not present on disk. Reviewer should confirm its absence (`ls plans/` or `git status`).

Focus: doc accuracy + plan coherence + cross-plan references resolving correctly. Specifically: verify README Phase 7 and Phase 5 sections accurately describe the shipped behavior (not the pre-fix behavior), confirm all cross-plan links resolve to existing files, verify the canonical plan Status is "complete", and check that no doc claims contradict the actual hook implementation (e.g., the README inflight-dedup guarantee sentence must match the `deduplicateOrRun` registration order in `useBulkFetch.ts`). Also confirm the migrate plan's Phase 4.5 + KI-2 additions correctly attribute the two commits (22ce073, 45b64b9) and that KI-1's orthogonality paragraph references KI-2 accurately.

Success criteria: README accurately describes shipped behavior; migrate plan has Phase 4.5 and KI-2 + KI-1 orthogonality note; refactor plan has post-Phase-10 pointer (added in this phase at lines 940-944); canonical plan Status: complete; draft file absent.

Read the plan file and the diff before writing the review.
Report back with: findings (blocking vs. nits), any plan-file fields that need updating, and a green/yellow/red verdict for this phase.
```

---

### Phase N — Final Verification

**This phase runs after all other phases are complete.**

**Overall success criteria:**
- The `useBulkFetch` identity-churn bug is fixed: the integration test at line 515 is green, no double POST is observed in manual Network-tab capture.
- Consumer pre-warm changes compile cleanly with no implicit-any.
- Documentation accurately reflects the shipped state.
- All preceding phase commits are on branch and all test suites pass.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — see handoff prompt below
- [~] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — **skipped by user (2026-04-22)**: each preceding phase was individually reviewed by the code-reviewer agent with GREEN verdicts (Phase 1, 1b, 2, 3). End-to-end review deemed redundant since no cross-phase changes were made after per-phase sign-off.
- [~] Code-reviewer agent reviews the entire change end-to-end — **skipped by user (2026-04-22)**: see above
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file — N/A (no end-to-end review requested)
- [x] All tests pass — `packages/base-dashboard` vitest 163/163 across 11 files, including the line-515 regression-gate integration test and all 16 `useBulkFetch` unit tests
- [x] No CLAUDE.md invariants violated — no raw `fetch()` for dashboard data; `useDashboardData` is the only consumer API; `ctx.bulkFetch` remains opt-in additive; hook identity stabilized without changing the consumer contract
- [~] Feature tested manually (golden path + edge cases per Network-tab capture below) — **skipped by user (2026-04-22)**: JSDOM integration test at `DashboardDataContainer.integration.test.tsx:515` exercises the exact "bulk + sibling in same commit → 1 POST, 0 GETs for pre-warmed" path and is green. Browser capture deemed belt-and-suspenders given the test coverage; the "many GETs" baseline observed in-browser is the expected unrefactored state for layout-level calls + unmigrated components (TableHover, QuickMenu, navbar, PresetManager, etc.), all of which are explicitly out of scope per Decision 5 of `migrate-dashboard-consumers-to-new-apis.md` and are tracked as future Phase 5+ work in that plan.
- [x] Overall success criteria met — identity-churn bug fixed (Phase 1 + 1b), pre-warm adopted on the two scoped high-impact files (Phase 2), docs updated (Phase 3)
- [x] All phase checkboxes above are ticked

**Automated:**

```
cd packages/base-dashboard && npx vitest run
```

```
cd packages/base-dashboard && npx tsc --noEmit
```

```
cd apps/base-app && npx tsc --noEmit
```

**Manual Network-tab capture (deferred Phase 5 artifact):**

1. `npm run dev` at repo root.
2. Hard refresh `/dashboard/<tenantSlug>/projects` with DevTools Network → XHR filter open.
3. Assert: exactly one `POST /api/getBulkData`; zero `GET /api/getData` for the pre-warmed categories (`cat0`, `cat1`, `cat2`, `userTenants`, main-category-if-eligible). Table renders correctly.
4. Open a modal that mounts `SelectionGridRelatedWrapper`. Repeat assertion for `system.merchantAccounts`, `checkoutSessions`, `optionsCategory`, `extraDataCategory` (conditional ones only if set in the fixture tenant).
5. Attach both Network panels to the Phase 5 verification section in `migrate-dashboard-consumers-to-new-apis.md` as the deferred capture.

**Regression sanity checks:**

- Reread `useBulkFetch.test.ts` "superseded" test (line 373-401 in the pre-fix numbering) — confirms `isCurrentRequest` defense-in-depth still green after refactor.
- Confirm `grep -rE "useBulkFetch\(" apps/ packages/` shows no new direct call sites; barrel still re-exports only `bulkFetch` via context, not the hook factory itself.

**Phase N sign-off checklist:**

- [x] Full `packages/base-dashboard` vitest suite green — **163/163 across 11 files (2026-04-22)**
- [x] `packages/base-dashboard` `tsc --noEmit` clean — **verified 2026-04-22**
- [x] `apps/base-app` `tsc --noEmit` clean — **no Phase-N-introduced errors; pre-existing strict-mode errors in `packages/base-ui`, `packages/forms`, `packages/workspaces`, `packages/notifications` are unchanged from the Phase 1/1b baseline and explicitly flagged out of scope in Phase 2 verification notes**
- [~] Manual Network tab: 1 POST, 0 GETs for pre-warmed categories on `/dashboard/.../projects` — **skipped by user (2026-04-22)**: JSDOM integration test covers this path; only `wedding_videography_tasks` (3 `disableCondition` cats) and `videography_projects` (`allowFilterByMember` → `userTenants`) configs meet the pre-warm trigger conditions, so non-triggering pages naturally report zero POSTs (expected). In-browser capture across the remaining categories reflects unmigrated layout-level and component-level `useDashboardData` sites that are out of scope for this plan.
- [~] Manual Network tab: 1 POST, 0 GETs inside `SelectionGridRelatedWrapper` modal — **skipped by user (2026-04-22)**: same rationale as above
- [x] "superseded" unit test still green — covered by the `useBulkFetch.test.ts` suite pass (16/16)
- [x] "scope change clears non-preserved categories" integration test (line 271) green (Phase 1b regression gate) — covered by integration suite pass (14/14)
- [x] "does not run cleanup on first mount" `useScopeManager` unit test green (Phase 1b regression gate) — covered by `useScopeManager.test.ts` suite pass (16/16)
- [x] No new direct `useBulkFetch(params)` call sites in `apps/` — grep confirmed: only `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx:100` (legitimate internal) and test files invoke the hook factory; `apps/` uses the stable `ctx.bulkFetch` reference exclusively

**Reviewer handoff prompt:**

```
Run the code-reviewer agent on Phase N (final verification) of fix-usebulkfetch-inflight-dedup.

Plan: C:\proyectos\web_template--refactor--migrate-dashboard-consumers-to-new-apis\plans\fix-usebulkfetch-inflight-dedup.draft.md
Phase: N — Final Verification (end-to-end)
Branch/commit: refactor/migrate-dashboard-consumers-to-new-apis @ <sha after Phase 3 commit>

Phases reviewed individually: 1, 1b, 2, 3.
Files changed across all phases:
- packages/base-dashboard/src/hooks/useBulkFetch.ts
- packages/base-dashboard/src/hooks/useScopeManager.ts
- packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx
- packages/base-dashboard/src/__tests__/useBulkFetch.test.ts
- packages/base-dashboard/src/__tests__/useScopeManager.test.ts
- apps/base-app/src/app/dashboard/[tenantSlug]/[category]/page.tsx
- packages/base-ui/src/components/generic/SelectionGridRelatedWrapper.tsx
- packages/base-dashboard/README.md
- plans/migrate-dashboard-consumers-to-new-apis.md
- plans/refactor-dashboard-data-context-provider.md
- plans/fix-usebulkfetch-inflight-dedup.md
- plans/fix-usebulkfetch-inflight-dedup.draft.md (deleted)

Focus: cross-phase regressions + CLAUDE.md invariant violations + end-to-end Network-tab capture. Specifically: verify no cross-phase interactions introduce regressions, check that all CLAUDE.md invariants are honored (useDashboardData not bypassed, no raw fetch calls, stable hook identity), and confirm the manual Network-tab capture shows exactly 1 POST and 0 GETs for pre-warmed categories.

Overall success criteria: integration test at line 515 green; no double POST in manual capture; all three packages pass tsc --noEmit; draft file deleted; canonical plan Status: complete.

Read the plan file and the diff before writing the review.
Report back with: findings (blocking vs. nits), any plan-file fields that need updating, and a green/yellow/red verdict for the entire change.
```

---

## Documentation mapping

| Doc artifact | Phase | Change |
|---|---|---|
| `packages/base-dashboard/README.md` Phase 7 Frontend-behavior step (2) | 3 | Add inflight-map registration clause |
| `packages/base-dashboard/README.md` Phase 5 pre-warm subsection | 3 | Add stable-identity sentence + guarantee sentence |
| `plans/migrate-dashboard-consumers-to-new-apis.md` | 3 | Phase 4.5 pointer + Phase 5 tick-off + KI note + KI-1 reconfirmation |
| `plans/refactor-dashboard-data-context-provider.md` | 3 | Post-Phase-10 follow-up pointer |
| `plans/fix-usebulkfetch-inflight-dedup.md` | 3 | Promoted from draft to `Status: complete` |
| `plans/fix-usebulkfetch-inflight-dedup.draft.md` | 3 | Deleted in same commit as promotion |

**Downstream unlock (for traceability):** stabilizing `ctx.bulkFetch` identity in Phase 1 was the hard prerequisite for `plans/DONE_add-prefetch-item-bundle-helper.md` (landed 2026-04-23), which extends `bulkFetch` adoption from page-level pre-warm to hover-prefetch via the `prefetchItemBundle` helper. Without the latest-refs fix here, cache writes triggered by the hover POST would churn the callback identity and defeat the dedup on the very next render.

---

## Human Summary

The inflight-map restructure from the prior plan was applied successfully and all unit tests pass, but a new integration test revealed a second POST being fired. Root cause #1: `cacheManager` being a `useCallback` dep for `useBulkFetch` caused `bulkFetch`'s identity to churn on every cache write, re-firing the consumer's `useEffect([ctx.bulkFetch])` after the first POST resolved. Phase 1's latest-refs pattern resolved the double-POST.

A residual sibling-GET was then exposed by the same integration test. Root cause #2: `useScopeManager`'s scope-cleanup effect fires unconditionally on first mount and calls `clearInflight()`, which wipes the inflight-map entries registered by the child `useEffect([ctx.bulkFetch])` earlier in the same commit (child effects fire before parent effects). When `useDashboardData`'s `watchedCategoryData` dep later flips from `undefined` → `null` after `useCacheManager`'s reshape effect seeds the data map, its effect re-fires; by then the inflight entries are gone and a dedup lookup misses, firing a GET. Phase 1b guards the cleanup so it only runs on real scope transitions (`prev !== undefined && prev !== scopeKey`), preserving the cross-tenant security invariant while eliminating the redundant mount-time wipe.

Four commits: Phase 1 fixes the double-POST (landed @ `22ce073`); Phase 1b fixes the residual sibling-GET via a `prevScopeKeyRef` guard in `useScopeManager`; Phase 2 lands the consumer pre-warm changes that were blocked on this fix; Phase 3 updates docs and plans to reflect the shipped state and deletes this draft file.
