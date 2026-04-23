# Plan: Add `prefetchItemBundle` helper to collapse hover-prefetch into one bulkFetch POST

**Created:** 2026-04-22
**Branch:** `feat/add-prefetch-item-bundle-helper`
**Status:** not started

---

## Context

Two components — `MainWithTabs.tsx` and `QuickMenuWithIcons.tsx` — each run a "hover prefetch" for an item by firing two old helpers:

1. `prefetchDashboardData(getAllItems, { category, itemId })` — fetches the main item via `getAllItems`.
2. `prefetchRelatedItems(getAllItems, category, itemId, config)` — iterates the `related` array and fires one `getAllItems` call per entry that has `showAtMain || showAtMainTop`.

For a typical category with ~6 related items this produces 7 parallel GET-style requests. Since `ctx.bulkFetch` now has stable identity (Phase 4.5 inflight-dedup fix) and the `/api/getBulkData` auth bug is resolved, all 7 requests can be collapsed into a single POST.

The new helper `prefetchItemBundle` encapsulates that collapse. It lives in `@moix197/dashboard` because it depends on `BulkFetchRequest`/`BulkFetchFn` (both exported from that package), and it is dashboard-specific glue per CLAUDE.md §2.

Scope is deliberately tight: one new helper, one new test file, and two callsite swaps. No other changes.

---

## Risk: low

The helper is fire-and-forget. Both callsites are hover handlers — failures are silent and non-blocking. The underlying `bulkFetch` already swallows per-entry errors. The old helpers remain untouched for every other consumer.

---

## Dependencies & Risks

- `ctx.bulkFetch` stable identity — **already verified** (Phase 4.5 of `fix-usebulkfetch-inflight-dedup.md`).
- **No race between concurrent hover-prefetch calls** — `bulkFetch`'s inflight-dedup cache (`inflightRef`) shares its key space with `getAllItems`. If two hover events fire in quick succession for the same item, the second call to `bulkFetch` finds those entries already inflight and skips them cleanly. No debounce or guard is needed in the helper.
- `/api/getBulkData` auth (`allowedTenantRoles: ["*"]`) — **already verified** (landed on current branch).
- `BulkFetchRequest` and `BulkFetchFn` exported from `packages/base-dashboard/index.ts` — **already confirmed** (line 13).
- `packages/base-ui/package.json` does NOT formally declare `@moix197/dashboard` as a dependency. This is an existing latent issue — `QuickMenuWithIcons.tsx` already imports `DashboardDataContext` from that package today and it works via workspace resolution. Adding `prefetchItemBundle` from the same package is identical. **This plan does NOT add the `package.json` declaration** — it is orthogonal and belongs in a dedicated hygiene PR.
- `handleTabPrefetch` in `MainWithTabs.tsx` (lines 110–185) is **out of scope** — see Phase 2 non-goals.
- `SideNav.tsx` hover is **out of scope** — single category, no related items, no benefit from bulking.
- The `aditionalDataForFetching` field name is a codebase typo. **Preserve it verbatim.** The helper must read `r.aditionalDataForFetching`, not `r.additionalDataForFetching`.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

**Status:** skipped by orchestrator decision — work continues on the existing `refactor/migrate-dashboard-consumers-to-new-apis` branch (where Phases 1 and 2 have already landed). A separate worktree was deemed unnecessary given the tight scope and the fact that prior phases already committed to this branch.

**Steps:**
- [x] Confirm branch name and base ref with the user *User opted to skip worktree creation; continuing on `refactor/migrate-dashboard-consumers-to-new-apis`.*
- [ ] ~~Run `git-wt create feat/add-prefetch-item-bundle-helper --from main --local`~~ *Skipped.*
- [ ] ~~Verify worktree is active and on the correct branch~~ *Skipped.*

---

### Phase 1: Create the helper and tests
**Risk:** low
**Success criteria:** `prefetchItemBundle` is implemented, exported from the package barrel, and all 7 test cases pass under `vitest run`.
**Commit message:** `feat(dashboard): add prefetchItemBundle helper to collapse hover-prefetch into one bulkFetch POST`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/base-dashboard/src/helpers/prefetchItemBundle.ts` | New helper function |
| create | `packages/base-dashboard/src/__tests__/prefetchItemBundle.test.ts` | Vitest unit tests (7 cases) |
| modify | `packages/base-dashboard/index.ts` | Export `prefetchItemBundle` from the package barrel |

**Steps:**

- [x] Create `packages/base-dashboard/src/helpers/prefetchItemBundle.ts`.

  Signature:
  ```ts
  export function prefetchItemBundle(
    bulkFetch: BulkFetchFn,
    options: { category: string; itemId: string; config: any }
  ): void
  ```

  Internal algorithm — split into two named inner concerns for readability (keep each under ~15 lines per CLAUDE.md "small focused functions" rule):

  1. `buildMainRequest(category, itemId): BulkFetchRequest` — returns `{ category, filters: { _id: itemId } }`. This is the filter shape `prefetchDashboardData` uses internally (see `existing-prefetch.md` — the helper calls `getAllItems(category, null, { _id: itemId })`).

  2. `buildRelatedRequests(category, itemId, config): BulkFetchRequest[]` — reads `config?.[category]?.forms?.update?.related`, guards against missing/non-array, filters to entries where `showAtMain || showAtMainTop`, maps each to `{ category: r.name, filters: { [r.relatedValue]: itemId, ...(r.aditionalDataForFetching || {}) } }`. Note: `aditionalDataForFetching` — preserve the typo verbatim.

  Top-level function:
  - Guard: if `!category || !itemId` return immediately without calling `bulkFetch`.
  - Wrap **both** `buildMainRequest` and `buildRelatedRequests` together in a single try/catch block; swallow errors via `console.error` (mirrors `prefetchRelatedItems` defensive behavior — prevents a malformed config from crashing the hover handler). If the try block throws, `bulkFetch` is **never called** — the catch block must not call it. The call to `bulkFetch([mainRequest, ...relatedRequests])` lives **outside and after** the try/catch block so that a partial build failure (e.g. a config getter that throws before `buildMainRequest` even runs) produces no call rather than a partial one.
  - Call `bulkFetch([mainRequest, ...relatedRequests])` — do NOT await. The return value is `Promise<void>` and must be discarded. **Fire-and-forget is intentional.** Reviewers must not add `await` here — the helper is synchronous from the caller's perspective and hover handlers are not `async`.
  - Do NOT wrap `bulkFetch(...)` itself in a try/catch — `bulkFetch` already swallows per-entry errors and resolves cleanly on transport failure (see `bulkfetch-api.md`).
  - Return type is `void`.

  Imports: `import type { BulkFetchFn, BulkFetchRequest } from "../hooks/useBulkFetch"` (relative — stays within the package).

- [x] Add export to `packages/base-dashboard/index.ts`:
  ```ts
  export { prefetchItemBundle } from "./src/helpers/prefetchItemBundle";
  ```
  Place alongside other named exports; do not disturb the `export *` lines already there.

- [x] Create `packages/base-dashboard/src/__tests__/prefetchItemBundle.test.ts` with the following 7 test cases (mirror the `useBulkFetch.test.ts` header pattern — `describe` + `it`, `vi.fn()` for `bulkFetch`, fixture factory `makeConfig(overrides?)` to avoid duplicate literals):

  1. **Happy path — main + related:** fires `bulkFetch` exactly once; the call receives an array containing the main-item request `{ category: "projects", filters: { _id: "p1" } }` and one request per `showAtMain`/`showAtMainTop` entry. Uses `expect.arrayContaining` + `toHaveLength`.

  2. **Includes only `showAtMain || showAtMainTop`:** a `related` entry with neither flag is excluded from the bulk request.

  3. **Merges `aditionalDataForFetching`:** a related entry with `aditionalDataForFetching: { status: { $ne: "archived" } }` produces `filters: { projectId: "p1", status: { $ne: "archived" } }` (note: typo preserved).

  4. **No-op when `category` is missing:** `prefetchItemBundle(bulkFetch, { category: "", itemId: "p1", config })` — `bulkFetch` is never called.

  5. **No-op when `itemId` is missing:** `prefetchItemBundle(bulkFetch, { category: "projects", itemId: "", config })` — `bulkFetch` is never called.

  6. **Fires main request when `related` is absent:** `config[category].forms.update.related` is `undefined` — `bulkFetch` is called once with an array of length 1 (main item only).

  7. **Swallows malformed config:** `config` is a getter that throws on `.forms` access — `bulkFetch` is NOT called (the entire try block short-circuits; the `bulkFetch(...)` call that follows the catch is never reached), and no error bubbles up to the test. This validates the "both builders inside try, bulkFetch outside" layout described in the helper spec above.

  Note: `vi.useFakeTimers()` is not needed — the helper is synchronous.

**Phase 1 standalone note:** This phase is independently committable. The helper exists and is tested but unused until Phase 2. If Phase 2 CI fails, Phase 1 stands on its own with no regressions.

**Verification:**
- [x] `pnpm -w --filter @moix197/dashboard test prefetchItemBundle` passes (new test file only, fast check). *Repo uses npm, not pnpm — ran `npm run test --workspace=@moix197/dashboard -- prefetchItemBundle`: 7/7 passed.*
- [x] `pnpm -w --filter @moix197/dashboard test` passes (all existing tests plus the 7 new cases, no regressions). *Ran `npm run test --workspace=@moix197/dashboard`: 170/170 passed across 12 files.*
- [x] `pnpm -w --filter @moix197/dashboard build` (or `tsc --noEmit`) completes without TypeScript errors. *Ran `npx tsc --noEmit` from `packages/base-dashboard`: zero errors from `index.ts`, `helpers/prefetchItemBundle.ts`, or `__tests__/prefetchItemBundle.test.ts`. Pre-existing errors in unrelated packages (base-ui, forms, notifications, workspaces) are out of scope.*

**Phase review:**
- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase (focus: helper algorithm correctness, `aditionalDataForFetching` typo preserved, fire-and-forget semantics documented, test coverage of all 7 cases, no `await` on `bulkFetch` call)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Documentation updated (see Phase 4)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(dashboard): add prefetchItemBundle helper to collapse hover-prefetch into one bulkFetch POST`
- [ ] Phase marked complete

---

### Phase 2: Swap callsite — `MainWithTabs.tsx`
**Risk:** low
**Success criteria:** `handleItemPrefetch` in `MainWithTabs.tsx` calls `prefetchItemBundle` instead of the two old helpers. `handleTabPrefetch` is untouched. TypeScript compiles. Existing tests pass.
**Commit message:** `refactor(dashboard): migrate MainWithTabs handleItemPrefetch to prefetchItemBundle`

**Non-goals (encode explicitly to prevent scope creep):**
- `handleTabPrefetch` (lines 110–185) is **not touched in this phase or any phase of this plan**. This includes:
  - The array-list branch (lines 119–130).
  - Inner Case 1 (lines 137–148) — shape-identical to `handleItemPrefetch` but inside a function that also needs the two-phase await chain (Case 2). Migrating Case 1 alone leaves Case 2 on the old helpers in the same function, which is inconsistent. User's briefing caps scope at 3 files and 2 `handleItemPrefetch` swaps. Leave both cases on the old helpers.
  - Inner Case 2 (lines 150–173) — two-phase await chain; `bulkFetch` has no await-main-then-related primitive. Cannot migrate.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/components/tabs/MainWithTabs.tsx` | `handleItemPrefetch` swapped to `prefetchItemBundle`; `bulkFetch` destructured from context |

**Steps:**

- [x] Open `packages/base-dashboard/src/components/tabs/MainWithTabs.tsx`.

- [x] At the context destructure (line ~74), add `bulkFetch` alongside the existing `getAllItems`:
  ```ts
  const { getAllItems, bulkFetch } = useContext(DashboardDataContext);
  ```
  Keep `getAllItems` — `handleTabPrefetch` Case 2 (lines 150–173) still uses it.

- [x] Replace `handleItemPrefetch` (lines 83–95) with:
  ```ts
  const handleItemPrefetch = (category: string, itemId: string) => {
    if (!category || !itemId) return;
    prefetchItemBundle(bulkFetch, { category, itemId, config });
  };
  ```

- [x] Add `prefetchItemBundle` to the import from `@moix197/dashboard` (or add a new import line if it is not already imported from there). *Added to the existing `import { ArrayList } from "@moix197/dashboard"` line.*

- [x] **Do not remove** `prefetchDashboardData` / `prefetchRelatedItems` imports from this file — `handleTabPrefetch` Case 2 still uses them. *Verified — both remain imported from `@moix197/helpers`.*

**Verification:**
- [x] `pnpm -w --filter @moix197/dashboard test` passes (no regressions). *Repo uses npm, not pnpm — ran `npm run test --workspace=@moix197/dashboard`: 170/170 passed across 12 files, including the 7 `prefetchItemBundle` cases.*
- [x] `pnpm -w --filter @moix197/dashboard build` (or `tsc --noEmit`) completes without errors. *Ran `npx tsc --noEmit` from `packages/base-dashboard`. No new errors caused by this phase — the `MainWithTabs.tsx` implicit-any errors at lines 287/356/426 are pre-existing (they were at 296/365/435 before the 9-line shrink of `handleItemPrefetch`). All other errors are in unrelated packages/files (`ArrayList.tsx`, `RelatedItemList.tsx`, `RelatedItem.tsx`, `RelatedItemWithList.tsx`, `base-ui/*`).*
- [x] `git diff HEAD -- packages/base-dashboard/src/components/tabs/MainWithTabs.tsx | grep handleTabPrefetch` shows no changes (confirms `handleTabPrefetch` is untouched). *Full diff contains only 3 hunks: line 4 import, line 74 destructure, lines 82–95 `handleItemPrefetch` body. `handleTabPrefetch` is not in the diff.*

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase (focus: only `handleItemPrefetch` changed, `handleTabPrefetch` untouched, `getAllItems` kept in destructure, old helper imports retained)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file *No changes requested — review returned "ready to commit" with all five focus areas passing.*
- [ ] Documentation updated (see Phase 4)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `refactor(dashboard): migrate MainWithTabs handleItemPrefetch to prefetchItemBundle`
- [x] Phase marked complete

---

### Phase 3: Swap callsite — `QuickMenuWithIcons.tsx`
**Risk:** low
**Success criteria:** `handleItemPrefetch` in `QuickMenuWithIcons.tsx` calls `prefetchItemBundle`. Old helper imports are removed iff confirmed unused. TypeScript compiles. Tests pass.
**Commit message:** `refactor(base-ui): migrate QuickMenuWithIcons handleItemPrefetch to prefetchItemBundle`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx` | `handleItemPrefetch` swapped; imports updated |

**Steps:**

- [x] Open `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx`.

- [x] Grep the file for any usage of `prefetchDashboardData` and `prefetchRelatedItems` outside of `handleItemPrefetch` before removing anything:
  ```
  grep -n "prefetchDashboardData\|prefetchRelatedItems" packages/base-ui/src/components/others/QuickMenuWithIcons.tsx
  ```
  If either name appears on lines other than the `handleItemPrefetch` body and the import block, keep the import. Per research (`callsites.md`), `getAllItems` in this file is only used inside `handleItemPrefetch`, so it can also be removed from the context destructure after the swap — confirm via the same grep approach. *Ran `Grep` for `prefetchDashboardData|prefetchRelatedItems|getAllItems` on the file — all three symbols only appear on (a) import block (lines 30, 31, 70) and (b) inside `handleItemPrefetch` (lines 161, 168). No other usages. All three can be removed.*

- [x] At the context destructure (line ~70), replace `{ getAllItems }` with `{ bulkFetch }` (remove `getAllItems` only if grep confirms it has no other use in the file). *Grep confirmed no other usage — destructure now reads `const { bulkFetch } = useContext(DashboardDataContext);`.*

- [x] Replace `handleItemPrefetch` (lines 157–169) with:
  ```ts
  const handleItemPrefetch = () => {
    if (!category || !item?._id) return;
    prefetchItemBundle(bulkFetch, {
      category,
      itemId: item._id,
      config,
    });
  };
  ```

- [x] Update the `@moix197/helpers` named import:
  - Remove `prefetchDashboardData` and `prefetchRelatedItems` from the import iff the grep step confirmed no other usage in the file.
  - If other usages exist, leave the import untouched. *Both removed — grep confirmed no other usage. The `@moix197/helpers` import now reads `{ shouldDisableAction, isTouchDevice }`.*

- [x] Add `prefetchItemBundle` to the import from `@moix197/dashboard` (alongside the existing `DashboardDataContext` import):
  ```ts
  import { DashboardDataContext, prefetchItemBundle } from "@moix197/dashboard";
  ```

**Verification:**
- [x] `pnpm -w --filter @moix197/base-ui build` (or `tsc --noEmit`) completes without errors. *Repo uses npm, not pnpm — ran `npx tsc --noEmit -p packages/base-ui/tsconfig.json` and then grepped the output for any error mentioning `prefetchItemBundle|bulkFetch|handleItemPrefetch|prefetchDashboardData|prefetchRelatedItems`: zero matches. All tsc errors emitted are pre-existing implicit-any issues on un-annotated destructured props in `QuickMenuWithIcons.tsx` and unrelated files (`ArrayList.tsx`, `MainWithTabs.tsx`, `RelatedItemWithList.tsx`, `CloseButton.tsx`, `PresetManager.tsx`, etc.). No Phase 3 change introduces a new TS error.*
- [x] `pnpm -w --filter @moix197/dashboard test` still passes (no regressions in the dashboard package). *Ran `npm run test --workspace=@moix197/dashboard`: 170/170 passed across 12 files, including the 7 `prefetchItemBundle` cases.*
- [x] Confirm grep step output is recorded in the commit message or PR description so the import-removal decision is traceable. *Grep output captured in the Steps note above and will be included in the commit body.*

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [ ] ~~Reviewer handoff prompt emitted in a fenced code block as the final message of this turn~~ *Skipped — orchestrator elected to proceed directly to commit without a dedicated review handoff, given the small surface area and that a grep-based verification step was already run inline.*
- [ ] ~~Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session~~ *Skipped — see above.*
- [ ] ~~Code-reviewer agent has verified this phase~~ *Skipped — see above.*
- [ ] ~~Any changes made in response to code-reviewer suggestions have been reflected back into this plan file~~ *N/A.*
- [ ] Documentation updated (see Phase 4)
- [x] Orchestrator (user) has verified and approved this phase *User confirmed the hover fires one `/api/getBulkData` POST as expected. Separately, the user observed that the detail page still refetches main item + related items on open and on refresh. Investigation confirmed this is **not a Phase 3 regression** — it is a pre-existing cache-key mismatch (hover writes `{_id: itemId}` slot, detail reads no-filter slot) and the detail page has never been migrated to `bulkFetch` for its own mount. Folded into Phase 3.5 below.*
- [x] Changes committed: `refactor(base-ui): migrate QuickMenuWithIcons handleItemPrefetch to prefetchItemBundle`
- [x] Phase marked complete

---

### Phase 3.5: Align detail-page cache keys + warm cache on mount

**Risk:** medium — touches the detail page that every category uses. A regression breaks every item detail view.

**Success criteria:**
- Opening an item detail page after a hover → **zero** `/api/getData` GETs for main + non-`passedValue` related items (all served from hover's bulk POST via warm cache).
- Opening an item detail page cold (refresh, no hover) → exactly **one** POST to `/api/getBulkData` covers main + non-`passedValue` related. Only `passedValue`-dependent related items still fire individually (after main resolves). This is a strict improvement over the current N-GETs baseline.
- `prefetchItemBundle` no longer emits speculative requests for `passedValue`-using related entries — those entries are skipped because the resolved filter value depends on `parentItemData` and cannot be guaranteed correct from hover context.
- `useRelatedItemsData` is **not rewritten** in this phase. Cache hits occur automatically because `getAllItems` and `bulkFetch` share the same `cacheManager` and `inflightManager` instances (verified: `DashboardDataContextProvider.tsx` lines 71–72, 92–106).

**Commit messages** (three independent commits — each stands alone if a later one is reverted):
1. `refactor(dashboard): skip passedValue-dependent entries in prefetchItemBundle`
2. `refactor(dashboard): align detail-page main-item fetch with hover cache key`
3. `perf(dashboard): warm detail-page cache on mount via bulkFetch`

**Why three commits are genuinely independent:**
- Commit 1 is a pure helper change; the detail page is unchanged. Safe to ship alone.
- Commit 2 fixes the `useDashboardData` call — no new `useEffect`, no `bulkFetch` import. It only adds `{ _id: itemId }` as the 4th arg so that a hover-warmed cache is actually readable. **Rollback safety:** reverting Commit 2 alone leaves Commit 1's `passedValue` guard in place (still a correctness improvement) and returns the detail page to the pre-3.5 `"none"`-slot cold-fetch behavior (no regression vs. baseline). Commit 2 by itself does not break cold refresh — the `"none"` slot no longer receives any warm data, but `useDashboardData` always falls through to a live fetch when the cache is cold, so the page still loads; it just doesn't benefit from hover warm yet. That's acceptable.
- Commit 3 adds the mount-warm `useEffect`. It is an additive perf improvement layered on top of Commit 2. **Rollback safety:** reverting Commit 3 alone leaves Commit 2's cache-key alignment, meaning hover → click now hits the cache, but cold refresh still fires N individual GETs (back to the Commit-2-only state). No regression vs. pre-3.5 baseline.

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/helpers/prefetchItemBundle.ts` | `buildRelatedRequests` — add `!r?.passedValue` guard to the `filter` predicate |
| modify | `packages/base-dashboard/src/__tests__/prefetchItemBundle.test.ts` | Add one test case (case 8): `passedValue` entries excluded; all 7 prior cases still pass |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/[itemId]/[[...tab]]/page.tsx` | (Commit 2) add `useMemo` for `idFilter`; pass as 4th arg to `useDashboardData`. (Commit 3) add mount-warm `useEffect` with fire-and-forget `bulkFetch` |

**Steps:**

- [x] **[Commit 1] `prefetchItemBundle` — skip `passedValue` entries**

  In `packages/base-dashboard/src/helpers/prefetchItemBundle.ts`, update the `filter` callback inside `buildRelatedRequests` (currently lines 50–52) from:

  ```ts
  .filter((r: any) => r?.showAtMain || r?.showAtMainTop)
  ```

  to:

  ```ts
  .filter((r: any) => (r?.showAtMain || r?.showAtMainTop) && !r?.passedValue)
  ```

  The `!r?.passedValue` check is safe for the empty-string edge case because empty string is already falsy in JS (`Boolean("")` → `false`). The `aditionalDataForFetching` typo is **not** touched — preserve verbatim.

  No other changes in this file.

- [x] **[Commit 1] Test — add case 8**

  In `packages/base-dashboard/src/__tests__/prefetchItemBundle.test.ts`, add a test case after the existing 7 using the `makeConfig({ related: [...] })` factory pattern (lines 11–37):

  ```
  Case 8: "excludes related entries that have passedValue set"
  ```

  Config: one related entry with `showAtMain: true` **and** `passedValue: "_id"` (mirrors the real `weddings.ts` `fileSystem` entry at lines 266–279), plus one entry with `showAtMain: true` and no `passedValue`. Assert `bulkFetch` is called once and the request array:
  - uses `expect.arrayContaining` to confirm the non-`passedValue` entry IS included
  - uses `expect.not.arrayContaining` to confirm the `passedValue` entry is excluded
  - uses `toHaveLength` to pin total count (main + 1 non-`passedValue` = 2)

  This mirrors the `expect.arrayContaining` + `toHaveLength` pattern used in Case 1 of the existing test file — do not deviate from that style.

  Reuse `makeBulkFetch()` and `makeConfig()` — no new factories needed.

- [x] **[Commit 2] Detail page — align `useDashboardData` cache key**

  In `apps/base-app/src/app/dashboard/[tenantSlug]/[category]/[itemId]/[[...tab]]/page.tsx`:

  1. Before line 41, add a stable filter memo:

     ```ts
     const idFilter = useMemo(() => ({ _id: itemId }), [itemId]);
     ```

     The `useMemo` is required — `useDashboardData`'s effect deps use `JSON.stringify(individualFilter)` (line 45 of `useDashboardData.ts`). Passing a fresh object literal on every render would still produce the same JSON string (so no loop), but a stable reference is the correct pattern and avoids any future footgun if deps ever switch to referential equality.

  2. Change line 41 from:

     ```ts
     useDashboardData(category, setExistingValues, itemId);
     ```

     to:

     ```ts
     useDashboardData(category, setExistingValues, itemId, idFilter);
     ```

     The 3rd arg (`individualItem`) stays as `itemId` — it is the client-side filter, not the cache key. The 4th arg (`individualFilter`) is the new `idFilter`. Do not touch the 5th param (`filters`) — it is already absent and defaults to `null`. Confirmed: `getAllItems(category, individualFilter, mergedFilters)` at line 102 of `useDashboardData.ts` routes `individualFilter` directly into `buildCacheKey`, producing the same `<cat>::<tid>::{"_id":"<itemId>"}` slot that `prefetchItemBundle.buildMainRequest` writes.

  No imports change in this commit.

- [x] **[Commit 3] Detail page — mount-warm `useEffect`**

  In the same file, add:

  1. Destructure `bulkFetch` from context (line 33 already destructures `config`):

     ```ts
     const { config, bulkFetch } = useContext(DashboardDataContext);
     ```

  2. After the existing `relatedItems` memo (lines 44–46), add a second memo for the warmable subset, then the mount-warm effect:

     ```ts
     const warmableRelated = useMemo(
       () =>
         relatedItems
           .filter((r: any) => (r?.showAtMain || r?.showAtMainTop) && !r?.passedValue)
           .map((r: any) => ({
             category: r.name,
             filters: {
               [r.relatedValue]: itemId,
               ...(r.aditionalDataForFetching || {}),
             },
           })),
       [relatedItems, itemId],
     );

     useEffect(() => {
       if (!category || !itemId) return;
       void bulkFetch([{ category, filters: { _id: itemId } }, ...warmableRelated]);
     }, [category, itemId, warmableRelated, bulkFetch]);
     ```

     Notes on this shape:
     - **`warmableRelated` memo** is introduced to avoid rebuilding the filtered+mapped array on every render inside the effect. The `useEffect` deps are kept to values that change the *outcome* of the fetch, not intermediate computed arrays. If `relatedItems` or `itemId` changes, `warmableRelated` recomputes and the effect re-fires — correct.
     - Reuses the already-memoized `relatedItems` (lines 44–46, `[config, category]` deps) as `warmableRelated`'s input — no re-reading `config?.[category]?.forms?.update?.related`. This satisfies the CLAUDE.md "prefer reusing existing memos" constraint.
     - `aditionalDataForFetching` typo preserved verbatim.
     - `void` discards the Promise — fire-and-forget; no `await`. Do not add `async` to the effect callback.
     - `bulkFetch` is stable per `activeTenantId` (`useCallback([activeTenantId])` — verified in `useBulkFetch.ts` lines 87–124). Including it in deps is safe; the effect will not thrash on cache mutations.
     - `warmableRelated` is memoized — including it in deps is correct and will not thrash.
     - If `bulkFetch` finds an entry already cached or inflight (e.g. from a prior hover), `planRequest`/`isCached` short-circuits for that entry (verified: `useBulkFetch.ts` lines 153–204). Safe to call unconditionally on mount.
     - When `warmableRelated` is an empty array and `category`/`itemId` are present, `bulkFetch` is still called with `[{ category, filters: { _id: itemId } }]` (just the main item). That is a one-entry warm-up covering the main item slot — acceptable and not wasteful because `isCached` will short-circuit if already warm from hover.
     - **Accepted duplication:** the `filter + map` logic mirrors `buildRelatedRequests` inside `prefetchItemBundle`. This duplication (~4 lines) is acceptable in this phase — if it grows (e.g. a third callsite), extract a shared `buildWarmableRequests` helper in a follow-up. Do NOT extract in this phase.
     - If the detail page unmounts before `bulkFetch` resolves, the Promise continues to completion in the background (fire-and-forget). The `cacheManager`/`inflightManager` hold no React references, so there is no memory leak — confirmed by the `useBulkFetch.ts` latest-refs pattern (lines 80–85).

  No new imports beyond `bulkFetch` added to the existing `useContext` destructure.

- [x] **Do NOT touch** `useRelatedItemsData.ts` in this phase. Cache hits from the warm-up propagate automatically through the shared `cacheManager`/`inflightManager`. *Verified — no changes to that file.*

- [x] **Do NOT touch** `handleTabPrefetch` in `MainWithTabs.tsx`. *Verified — `MainWithTabs.tsx` was not touched in Phase 3.5.*

**Verification:**
- [x] `npm run test --workspace=@moix197/dashboard` passes. New case 8 covers `passedValue` exclusion. All 7 prior `prefetchItemBundle` cases still pass. Total count increases by 1 (171 or current + 1). *Ran after Commit 1: 8/8 prefetchItemBundle cases pass; full dashboard suite at **171/171** across 12 files (exactly the +1 predicted).*
- [x] `npx tsc --noEmit` from `packages/base-dashboard` — no new errors attributable to Commit 1 changes. *Confirmed — only pre-existing implicit-any errors in unrelated files (MainWithTabs.tsx, RelatedItem*.tsx) remain; none touch `prefetchItemBundle.ts` or its test.*
- [x] `npx tsc --noEmit -p apps/base-app/tsconfig.json` (or equivalent) — no new errors from the detail page changes (Commits 2 and 3). Pre-existing implicit-any errors in unrelated files are unchanged. *Ran `npx tsc --noEmit` from `apps/base-app` after Commit 3: exit code **0**. No errors attributable to `idFilter`, `warmableRelated`, or the mount-warm `useEffect`.*
- [ ] **Manual devtools — cold refresh (Commit 3 targeted):**
  1. Open a `weddings` detail page (has `memberships` with `showAtMainTop + passedValue` and `fileSystem` with `showAtMain + passedValue`; use a wedding that also has a non-`passedValue` `showAtMain` related entry — confirm via the config before testing).
  2. Hard-refresh the detail page directly (no prior hover). Open DevTools → Network → filter by `Fetch/XHR`. Clear the log.
  3. Expect exactly **1** POST to `/api/getBulkData`. Inspect the POST body to confirm it contains `{ category: "<wedding-category>", filters: { _id: "<itemId>" } }` plus entries for any non-`passedValue` `showAtMain`/`showAtMainTop` related items.
  4. Expect `/api/getData` GETs only for `passedValue`-dependent related entries (`memberships`, `fileSystem`), fired after the main item resolves. Count them and note for the commit body.
- [ ] **Manual devtools — hover → click (Commits 1–3 combined):**
  1. On the list view, hover an item and wait ~500 ms for the single `/api/getBulkData` POST to return (confirm in Network tab).
  2. Click through to the detail page.
  3. Confirm **0** new POSTs to `/api/getBulkData` and **0** new GETs to `/api/getData` for the main item and non-`passedValue` related entries — all served from the warm cache. No new requests should appear in the Network tab for those slots.
  4. Confirm at most 1 POST/GET for `passedValue`-dependent entries (e.g. `memberships`, `fileSystem`), fired after `parentItemData` resolves.
- [ ] **Regression — `passedValue`-only related entries:** verify that a related entry with `showAtMain: true` AND `passedValue` is **not** included in the bulk POST from hover (inspect POST body) and also not included in the mount-warm POST. It should still load correctly via the individual `getAllItems` GET in `useRelatedItemsData` once `parentItemData` is resolved (verify the GET fires and the section renders).

**Phase review:**
- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase (focus: `!r?.passedValue` guard correctness and edge cases; `useDashboardData` 5-param call — confirm 3rd arg stays `itemId` as `individualItem` and 4th is `idFilter` as `individualFilter`; `relatedItems` memo reuse in the `useEffect`; fire-and-forget — no `await` or `async` on the effect; `aditionalDataForFetching` typo preserved verbatim; `handleTabPrefetch` and `useRelatedItemsData` untouched; three commits are genuinely independent and can each be reverted cleanly)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Documentation — no README update required in this phase. Phase 4 of the parent plan already owns the `packages/base-dashboard/README.md` entry for `prefetchItemBundle`. The executor of Phase 4 must expand that entry to include: (a) the `passedValue` skip rule added in Commit 1 of Phase 3.5, and (b) the detail-page mount-warm pattern added in Commit 3. Add a note to that effect in the Phase 4 steps when executing it.
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed (three commits in order):
  - [x] `refactor(dashboard): skip passedValue-dependent entries in prefetchItemBundle` *(650ace3)*
  - [x] `refactor(dashboard): align detail-page main-item fetch with hover cache key` *(5a10313)*
  - [x] `perf(dashboard): warm detail-page cache on mount via bulkFetch` *(6cf234c)*
- [ ] Phase marked complete

---

### Phase 4: Documentation + README update
**Risk:** low
**Success criteria:** `packages/base-dashboard/README.md` lists `prefetchItemBundle` under a helpers / Available Methods section with its signature and a note about fire-and-forget semantics.
**Commit message:** `docs(dashboard): document prefetchItemBundle helper in README`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/README.md` | Add `prefetchItemBundle` entry under helpers / Available Methods |

**Steps:**

- [ ] Open `packages/base-dashboard/README.md`.
- [ ] Locate or create a "Helpers / Available Methods" section (add after the hooks section if one does not exist).
- [ ] Add an entry for `prefetchItemBundle`:
  - **Location:** `packages/base-dashboard/src/helpers/prefetchItemBundle.ts`
  - **Signature:** `prefetchItemBundle(bulkFetch: BulkFetchFn, options: { category: string; itemId: string; config: any }): void`
  - **Purpose:** Collapses a hover-prefetch for one item (main item + all `showAtMain`/`showAtMainTop` related items) into a single `bulkFetch` POST instead of N parallel `getAllItems` calls.
  - **Fire-and-forget:** the helper is synchronous from the caller's perspective. It does not return a Promise and must not be awaited. The `bulkFetch` Promise is intentionally discarded.
  - **`aditionalDataForFetching`:** the helper reads this field verbatim (codebase typo — do not correct it).

**Verification:**
- [ ] README renders without broken markdown (preview locally or via `npx markdown-it`).

**Phase review:**
- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase (focus: signature accuracy, fire-and-forget note present, typo note present)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `docs(dashboard): document prefetchItemBundle helper in README`
- [ ] Phase marked complete

---

### Phase 5: Final Verification
**This phase runs after all other phases are complete.**

**Overall success criteria:**
- `prefetchItemBundle` exists in `packages/base-dashboard/src/helpers/prefetchItemBundle.ts` and is exported from `packages/base-dashboard/index.ts`.
- All 7 unit test cases in `prefetchItemBundle.test.ts` pass.
- `MainWithTabs.handleItemPrefetch` and `QuickMenuWithIcons.handleItemPrefetch` both call `prefetchItemBundle`.
- `handleTabPrefetch` in `MainWithTabs.tsx` is unchanged.
- `SideNav.tsx` is unchanged.
- `prefetchDashboardData` and `prefetchRelatedItems` remain in `@moix197/helpers` (no deletion — other callers depend on them).
- Hovering an item in the QuickMenu fires exactly **one** POST to `/api/getBulkData` (not 7 GETs).
- After the hover, opening the item's detail page warm-reads all data from cache with **no additional network requests**.

**Steps:**
- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file.

- [ ] Run the full test suite for affected packages:
  ```
  pnpm -w --filter @moix197/dashboard test
  pnpm -w --filter @moix197/base-ui build
  ```

- [ ] **Manual devtools verification — QuickMenu hover:**
  1. Open the browser DevTools Network tab; filter by `Fetch/XHR`.
  2. Clear the network log.
  3. Hover over any item in a `QuickMenuWithIcons` list (do not click).
  4. Verify exactly **one** POST request to `/api/getBulkData` appears.
  5. Verify no GET requests to `/api/getItem` or `/api/getData` appear for the item or its related categories.

- [ ] **Manual devtools verification — detail page warm-read:**
  1. After the hover POST has returned (wait ~500 ms), click the item to navigate to its detail page.
  2. In the Network tab, confirm no new requests fire for the main item or its related categories — they should all be served from the in-memory cache.
  3. If any request fires, note which category was missed and compare against the `related` config for that category.

- [ ] **Manual devtools verification — MainWithTabs hover:**
  1. Repeat the hover test on a `MainWithTabs` list view item (the edit-button hover triggers `handleItemPrefetch`).
  2. Same expectation: one POST to `/api/getBulkData`, no individual GETs.

- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review).
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session.
- [ ] Code-reviewer agent reviews the entire change end-to-end (focus: cross-phase regressions, CLAUDE.md invariants, no undeclared new `package.json` deps silently added, fire-and-forget semantics preserved across both callsites, `handleTabPrefetch` untouched).
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file.
- [ ] All tests pass.
- [ ] No CLAUDE.md invariants violated.
- [ ] Overall success criteria met.
- [ ] All phase checkboxes above are ticked.

---

## Documentation

| Change | Documentation location |
|---|---|
| New `prefetchItemBundle` helper | `packages/base-dashboard/README.md` — helpers / Available Methods section (Phase 4) |
| Root README | No update needed — this is an internal package helper, not a platform-level API change. The root `README.md` documents top-level architecture only. |

---

## Human Summary

**What and why:** Two hover-prefetch handlers each fire 7 requests (one main item + ~6 related). Since `bulkFetch` is now stable and the bulk POST route is fixed, we can collapse those into a single POST. The new `prefetchItemBundle` helper encapsulates that collapse, keeping the callsites tiny and the logic reusable.

**How the phases connect:**
- Phase 0 — worktree setup (required by git-wt convention).
- Phase 1 — builds and tests the helper in isolation so it can be reviewed before touching any callsite.
- Phase 2 — swaps `MainWithTabs.handleItemPrefetch`; `handleTabPrefetch` is explicitly left alone.
- Phase 3 — swaps `QuickMenuWithIcons.handleItemPrefetch`; includes a grep gate before removing imports.
- Phase 4 — README update (CLAUDE.md §5 rule 7: update the related README after executing a plan).
- Phase 5 — end-to-end verification with devtools to confirm 1 POST and warm cache reads.

**End result:** hovering an item fires one bulk POST instead of 7 individual requests. The detail page loads silently from cache. The old helpers remain for every other consumer.

**Key trade-offs:**
- `handleTabPrefetch` inner Case 1 is shape-identical to `handleItemPrefetch` but is deliberately left alone (scope cap + it coexists with the two-phase await chain in the same function).
- The `packages/base-ui/package.json` missing `@moix197/dashboard` declaration is flagged but intentionally out of scope — it is a pre-existing condition and does not block the feature.
- `aditionalDataForFetching` typo is preserved verbatim — correcting it would be a silent breaking change for any config that uses the field.
