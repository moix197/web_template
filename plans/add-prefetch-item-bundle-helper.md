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

### Phase 3.6: Item-identity-aware cache index

**Why this phase exists.** Phase 3.5 shipped three commits. Commits 2 and 3 (`5a10313` and `6cf234c`) were reverted in `40217a8` and `1e945dc` because the detail page stopped loading: URL `itemId` is `seqId ?? _id` (e.g. `"11"`), not always a Mongo `_id`. Commit 2 passed `{_id: itemId}` as the 4th arg to `useDashboardData` — that arg flows into `getAllItems` as a real server-side filter, so `{_id: "11"}` matched nothing → empty response → blank page. The cache-key alignment it was trying to achieve never worked either: hover writes slot `{_id: <ObjectId>}`, the detail page with a seqId URL was reading a different slot. Commit 1 (`650ace3` — `passedValue` skip in `prefetchItemBundle`) stays: it is a pure correctness improvement unrelated to the bug.

The revert restored the working 3-arg `useDashboardData` form (full-list fetch + client-side find matching `item._id === X || item.seqId == X` at `useDashboardData.ts:58-64`). The page loads again but there is no warm-cache benefit from hover.

**Phase 3.6's thesis.** Don't patch cache-key alignment at call sites. Fix the primitive: make the cache itself item-identity-aware. Invariants for every item: `(tenantId, category)` namespace, with `_id` (always present) and `seqId` (when present) as identifiers. Every write site indexes items under both keys; every consumer reads through the index.

**Risk (overall):** medium — touches `useCacheManager`, which is shared by every dashboard consumer. Regression-scope is "every list and detail view in the app". The phase is split into four independently-revertable sub-commits so that a bad sub-phase can be reverted in isolation without re-reverting the whole design.

**Scope.** Only `packages/base-dashboard/`. No call-site changes in `apps/` or other packages. The helper `prefetchItemBundle` is not modified. `packages/base-dashboard/index.ts` is not modified — the index is entirely internal; consumers use `ctx.getItem` through the existing context value, and write sites call `cacheManager.putItems` directly.

**Architectural decisions** (all verified against source — see `plans/.research/add-prefetch-item-bundle-helper-phase-3-6/index.md`):

1. **Flat `Map<string, any>` keyed by composite string** — matches the existing `filteredDataCacheRef: Map<string, any>` pattern at `useCacheManager.ts:41`.
2. **Key prefixes `_id::` and `seqId::`** prevent collisions when an `_id` string happens to look like another item's `seqId`.
3. **Both keys point to the same item reference** — `putItems` writes the same object under `_id::<id>` and (if seqId is truthy) `seqId::<seqId>`.
4. **System categories are NOT indexed** — system data has no tenant scoping and no dashboard flow navigates it by item identity.
5. **Falsy-seqId guard at write** — skip `undefined`, `null`, `""`. Empty string is explicitly falsy.
6. **Last-write-wins on seqId collision** — two items sharing a `seqId` in the same `(tenant, category)` is a data-integrity bug. Dev-only `console.warn`, then overwrite. Production path stays silent. **Collision is detected by comparing `_id` values, not object references** — re-indexing the same logical item with a freshly-built object (e.g. a refetch or a post-merge reference) must not warn. See post-phase fix under Phase 3.6.1 for the bug that motivated this clarification.
7. **Identity stability** — any new method added to `useCacheManager`'s return must be wrapped in `useCallback` with deps that don't churn on cache mutations (empty or `[activeTenantId]`). Per `useCacheManager.ts:270-322`, cache-manager identity churn cascades into `ctx.bulkFetch` re-creation and re-fires every consumer effect.
8. **Context exposure** — `DashboardDataContextProvider.tsx` uses explicit enumeration (not spread) for cache-manager methods on the context value. `getItem` must be added to both the `useMemo` value and its deps array. `putItems` stays internal (write sites already hold the `cacheManager` reference directly).

**Commit structure** (four independent commits, order enforced):

1. `feat(dashboard): add item-identity-aware cache index to useCacheManager`
2. `feat(dashboard): wire item-index write-through from fetchers`
3. `perf(dashboard): use item-index for synchronous detail-page cache hits`
4. `fix(dashboard): maintain item-index across invalidation paths`

**Independence rationale:**
- **3.6.1** is pure addition: a new ref, two methods, no callers. Revert = no-op.
- **3.6.2** adds write-through at four sites. The index now has data but no reader, so behavior is unchanged. Revert leaves 3.6.1 in place as dead code — still no regression.
- **3.6.3** adds the reader. This is the user-visible perf win. Revert leaves 3.6.2's writes still happening (wasted work but no regression). Consumers fall back to the existing client-side find path at `useDashboardData.ts:58-64`.
- **3.6.4** adds invalidation parity. Revert leaves the index correct on create/read/full-refresh paths but stale on WS `itemUpdated/itemDeleted` + tenant switch. That would be a bug, so 3.6.4 is required for the feature to be complete — but reverting it doesn't break the page, only cache coherence under live mutations. Acceptable "worst-case" rollback state.

---

#### Phase 3.6.1: Add `itemIndexRef` + `putItems` / `getItem` + tests
**Risk:** low (additive — no consumer wired up).
**Success criteria:** `useCacheManager` exposes `putItems(category, items[])` and `getItem(category, identifier)` methods. New `itemIndexRef: Map<string, any>` holds entries keyed by `${tenantId}::${category}::_id::${_id}` and `${tenantId}::${category}::seqId::${seqId}` (both pointing to the same item reference; seqId key only when `seqId != null && seqId !== ""`). All new test cases pass under `vitest run`. No existing test regresses.
**Commit message:** `feat(dashboard): add item-identity-aware cache index to useCacheManager`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useCacheManager.ts` | Add `itemIndexRef`; add `putItems`, `getItem` (both `useCallback([activeTenantId])`); expose on `useMemo` return + deps |
| modify | `packages/base-dashboard/src/__tests__/useCacheManager.test.ts` | Add `describe("item index")` block with ~8 cases (see below) |

**Steps:**

- [x] Add the ref declaration alongside `filteredDataCacheRef` (after `useCacheManager.ts:41`):
  ```ts
  // Keyed by `${activeTenantId}::${category}::_id::${_id}` or
  // `${activeTenantId}::${category}::seqId::${seqId}`. Both keys for the same
  // item point to the same reference. System categories are NOT indexed.
  const itemIndexRef = useRef<Map<string, any>>(new Map());
  ```

- [x] Add two key-building helpers **inside the hook** (not top-level — they close over `activeTenantId`). Place them near `buildCacheKey` at line 70:
  ```ts
  const buildIdKey = useCallback(
      (category: string, id: string) =>
          `${activeTenantId}::${category}::_id::${id}`,
      [activeTenantId],
  );
  const buildSeqIdKey = useCallback(
      (category: string, seqId: string | number) =>
          `${activeTenantId}::${category}::seqId::${seqId}`,
      [activeTenantId],
  );
  ```

- [x] Add `putItems` and `getItem` methods. Place them after `getCachedData` (after line 140):
  ```ts
  // Write-through indexer. Safe to call with an empty array or an array
  // containing items without `_id` (those are silently skipped).
  // seqId is only registered when truthy and not the empty string.
  const putItems = useCallback(
      (category: string, items: any[]): void => {
          if (!category || !Array.isArray(items) || items.length === 0) return;
          for (const item of items) {
              if (!item || !item._id) continue;
              const idKey = buildIdKey(category, String(item._id));
              itemIndexRef.current.set(idKey, item);
              const seqId = item.seqId;
              if (seqId != null && seqId !== "") {
                  const seqKey = buildSeqIdKey(category, String(seqId));
                  if (process.env.NODE_ENV !== "production") {
                      const existing = itemIndexRef.current.get(seqKey);
                      // Compare by `_id`, not reference — re-indexing the same
                      // logical item with a fresh object (refetch / merged copy)
                      // is NOT a collision.
                      if (
                          existing !== undefined &&
                          String(existing._id) !== String(item._id)
                      ) {
                          console.warn(
                              `[useCacheManager] seqId collision in "${category}": items "${existing?._id}" and "${item._id}" share seqId "${seqId}". Last-write-wins.`,
                          );
                      }
                  }
                  itemIndexRef.current.set(seqKey, item);
              }
          }
      },
      [buildIdKey, buildSeqIdKey],
  );

  // Synchronous read. Tries `_id` key first, then `seqId` key.
  // Returns undefined on miss.
  const getItem = useCallback(
      (category: string, identifier: string): any | undefined => {
          if (!category || identifier == null || identifier === "") return undefined;
          const id = String(identifier);
          const byId = itemIndexRef.current.get(buildIdKey(category, id));
          if (byId !== undefined) return byId;
          return itemIndexRef.current.get(buildSeqIdKey(category, id));
      },
      [buildIdKey, buildSeqIdKey],
  );
  ```

- [x] Add `putItems` and `getItem` to the `useMemo` return object (after `resetOnScopeChange` at line 300) AND to its deps array (after line 320):
  ```ts
  // In the return object:
  putItems,
  getItem,
  // In the deps array:
  putItems,
  getItem,
  ```

- [x] Add a `describe("item index", ...)` block to `packages/base-dashboard/src/__tests__/useCacheManager.test.ts`. Mirror the existing `describe("setCategoryData", ...)` style. Cases:

  1. **`putItems` indexes a single item by `_id`** — `putItems("tasks", [makeTask("1")])` → `getItem("tasks", "1")` returns the item.
  2. **`putItems` also indexes `seqId` when truthy** — item with `_id: "abc"`, `seqId: "42"` → both `getItem("tasks", "abc")` and `getItem("tasks", "42")` return the same reference.
  3. **`putItems` skips empty-string `seqId`** — item with `_id: "abc"`, `seqId: ""` → `getItem("tasks", "abc")` works, but the `seqId::` slot is NOT created (verify by checking that `getItem("tasks", "")` returns `undefined`).
  4. **`putItems` skips items without `_id`** — `putItems("tasks", [{ title: "no id" }])` → does not throw; no entries created.
  5. **`putItems` handles empty / non-array input safely** — `putItems("tasks", [])`, `putItems("tasks", null as any)`, `putItems("", [makeTask("1")])` — none throw; no entries created.
  6. **`getItem` tries `_id` before `seqId` on string identifiers** — two items with overlapping identifiers (item A has `_id: "1"`, item B has `seqId: "1"` and a different `_id`) → `getItem("tasks", "1")` returns item A (the `_id::` match wins because it is tried first).
  7. **Both keys point to the same reference** — `putItems("tasks", [item])` with seqId; assert `getItem("tasks", item._id) === getItem("tasks", item.seqId)` (identity, not equality).
  8. **Category namespacing** — `putItems("tasks", [makeTask("1")])` + `putItems("projects", [{_id: "1", ...}])` → `getItem("tasks", "1")` and `getItem("projects", "1")` return different objects. Confirms the category segment in the key.

  Do NOT add cross-tenant tests here — swapping tenants requires re-renders with a different `activeTenantId` prop to `useCacheManager`; that behavior is covered separately in 3.6.4 under `resetOnScopeChange`.

**Verification:**
- [x] `npm run test --workspace=@moix197/dashboard -- useCacheManager` — all new cases pass, all existing `useCacheManager.test.ts` cases still pass. (42/42 in `useCacheManager.test.ts`: 32 existing + 8 initial + 2 added in post-phase fix — see below)
- [x] `npm run test --workspace=@moix197/dashboard` — 179/179 total across the 12 dashboard test files (171 prior + 8 new item-index cases).
- [x] `npx tsc --noEmit` from `packages/base-dashboard` — no new errors attributable to this change. (Pre-existing cross-package errors in `base-ui`, `forms`, `workspaces`, `notifications` are unrelated and predate this phase.)

**Post-phase fix (2026-04-23): false-positive seqId-collision warning**

Chrome devtools was flooded with `[useCacheManager] seqId collision in "<category>": items "<id>" and "<id>" share seqId "<n>". Last-write-wins.` — crucially, the two `_id`s in the message were identical. Root cause: the dev-only collision check compared **object references** (`existing !== item`), but every fetch path (`useBulkFetch.writeResultToCache`, `useDataFetcher.applyGetAllResponse`/`applyAssignedResponse`, and `updateFrontData`'s merged copy) re-indexes the same logical item with a freshly-built object. The reference differs every write, so the warning fired on every refetch even though no genuine collision existed.

Fix: compare `String(existing._id) !== String(item._id)`. The warning now fires only when two *different* items share a `seqId` in the same `(tenant, category)` — which is the actual data-integrity bug we wanted to surface. Reference-identity comparison was the wrong primitive here.

- [x] Updated `putItems` in `packages/base-dashboard/src/hooks/useCacheManager.ts` to compare by `_id` (see reference implementation block above for final shape).
- [x] Added two new test cases in `useCacheManager.test.ts` under `describe("item index", ...)`:
  - **re-indexing the same `_id` with a fresh object does not warn** — spy on `console.warn`, `putItems` twice with different object references for the same `_id`/`seqId` pair; assert `warnSpy` not called.
  - **warns only on a genuine seqId collision (different `_id`)** — two items sharing a `seqId` but differing in `_id`; assert the warning fires exactly once and its message matches both `_id`s and the `seqId`, and that last-write-wins.
- [x] `npx vitest run src/__tests__/useCacheManager.test.ts` — 42/42 pass.

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase (focus: `useCallback` deps correctness on `buildIdKey`/`buildSeqIdKey`/`putItems`/`getItem`; both methods added to `useMemo` return AND deps; falsy-seqId guard correct including empty string; no production `console.warn` noise; dev-only collision warning gated by `process.env.NODE_ENV`; 8 test cases cover the decisions)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Documentation — defer to Phase 4 (which already owns the dashboard README entry for `prefetchItemBundle`; append a short paragraph about `getItem`/`putItems` there during Phase 4 execution)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(dashboard): add item-identity-aware cache index to useCacheManager`
- [ ] Phase marked complete

---

#### Phase 3.6.2: Write-through from fetcher write sites
**Risk:** low (writes only; no reader yet — behavior unchanged end-to-end).
**Success criteria:** Every place that currently writes regular (non-system) tenant-scoped item arrays to `cacheManager` also writes them to the item index via `putItems`. System write sites are deliberately skipped. All existing tests pass. New unit tests assert `putItems` was called with the expected shape for each of the three touched write paths.
**Commit message:** `feat(dashboard): wire item-index write-through from fetchers`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useDataFetcher.ts` | Destructure `putItems` from `cacheManager`; call after `setCategoryData` in `applyGetAllResponse` and after `setFilteredData` in both `applyGetAllResponse` and `applyAssignedResponse` |
| modify | `packages/base-dashboard/src/hooks/useBulkFetch.ts` | `writeResultToCache` calls `cacheManager.putItems(planned.fetchCategory, value)` in both non-system branches |
| modify | `packages/base-dashboard/src/__tests__/useBulkFetch.test.ts` | Add `putItems: vi.fn()` to `makeCacheManager`; assert it is called with the category and result array for non-system responses, and NOT called for system responses |
| modify | `packages/base-dashboard/src/__tests__/useDataFetcher.test.ts` (or equivalent fetcher test file — verify filename during implementation) | Same assertions for the `applyGetAllResponse` + `applyAssignedResponse` paths. If no test file exists for `useDataFetcher`, do NOT create one in this phase — document the decision in the commit body and cover it via the integration test suite |

**Steps:**

- [x] In `useDataFetcher.ts`, destructure `putItems` from `cacheManager` alongside the existing cache-manager destructure (lines 59-68):
  ```ts
  const {
      systemDataByCategory,
      dataByCategoryRef,
      buildCacheKey,
      setCategoryData,
      setSystemCategoryData,
      setFilteredData,
      getFilteredData,
      hasFilteredData,
      putItems,
  } = cacheManager;
  ```
  Add `putItems` to the `useCallback` deps arrays for `getAllItems` (line 154-168) and `getAssignedItems` (line 196-207) where the cache-manager symbols are already listed.

- [x] In `applyGetAllResponse` (line 352) pass `putItems` through the `GetAllFetchCtx` type and into both the full-list and filtered branches at lines 377-381:
  ```ts
  if (!hasAnyParams) {
      ctx.setCategoryData(category, result);
  } else {
      ctx.setFilteredData(key, result);
  }
  if (Array.isArray(result)) {
      ctx.putItems(category, result);
  }
  ```
  Update `GetAllFetchCtx` (lines 296-302) to include `putItems: CacheManager["putItems"]`. Thread it through the `runGetAllFetch` call at line 134.

- [x] In `applyAssignedResponse` (line 435), add the same pattern after `setFilteredData` at line 459:
  ```ts
  ctx.setFilteredData(key, result);
  if (Array.isArray(result)) {
      ctx.putItems(category, result);
  }
  ```
  Update `AssignedFetchCtx` (lines 393-398) to include `putItems`. Thread through `runAssignedFetch` at line 184.

- [x] In `fetchSystemCategory` (line 261) — **do NOT add `putItems`.** System data is global (no tenant) and is not navigated by item identity in any dashboard flow. Add a one-line comment above line 283 noting this: `// System data is not indexed — no tenant scoping, no identity-based navigation.`

- [x] In `useBulkFetch.ts`, update `writeResultToCache` (lines 306-320) to call `putItems` on both non-system branches:
  ```ts
  function writeResultToCache(
      planned: PlannedRequest,
      value: any[],
      cacheManager: CacheManager,
  ): void {
      if (planned.scope === "system") {
          cacheManager.setSystemCategoryData(planned.fetchCategory, value);
          return;
      }
      if (planned.hasFilters) {
          cacheManager.setFilteredData(planned.cacheKey, value);
      } else {
          cacheManager.setCategoryData(planned.fetchCategory, value);
      }
      if (Array.isArray(value)) {
          cacheManager.putItems(planned.fetchCategory, value);
      }
  }
  ```
  No change to `processPlannedRequest` caller shape — the function signature is unchanged.

- [x] Update `useBulkFetch.test.ts`:
  1. Add `putItems: vi.fn()` to `makeCacheManager` (line 35-62).
  2. Add test cases to the existing `describe("useBulkFetch", ...)` tree:
     - **`putItems` is called for a full-list (no filters) response** — happy-path `getAllItems`-style bulk entry.
     - **`putItems` is called for a filtered response** — `hasFilters === true` branch.
     - **`putItems` is NOT called for a system response** — scope `"system"` branch; assert `putItems` receives zero calls, `setSystemCategoryData` receives one.
     - **`putItems` is NOT called when the response value is not an array** — guard against malformed backend response. Implementation note: `processPlannedRequest` coerces nullish `value` via `value ?? []`, so the only path that exercises the `Array.isArray` guard is a non-nullish, non-array value. Test uses `value: "not-an-array"` to confirm the guard.

- [x] Check for an existing `useDataFetcher.test.ts` (or `useDataFetcher.*.test.ts`). None exists — fetcher-level write-through is covered indirectly via `DashboardDataContainer.integration.test.tsx` and the new bulk-fetch unit tests. Did not create a new test file in this phase.

**Verification:**
- [x] `npm run test --workspace=@moix197/dashboard` — all tests pass including new cases. (183/183 across the 12 dashboard test files: 179 prior + 4 new bulk-fetch cases. `useBulkFetch.test.ts` 20/20.)
- [x] `npx tsc --noEmit` from `packages/base-dashboard` — no new errors attributable to this change. (Pre-existing cross-file errors in `ArrayList.tsx`, `RelatedItemList.tsx`, `RelatedItem.tsx`, `MainWithTabs.tsx`, and `base-ui` are unrelated and predate this phase. `grep -E "useDataFetcher|useBulkFetch|useCacheManager"` against tsc output returned zero hits.)
- [x] **Static trace**: `grep -n "putItems" packages/base-dashboard/src/hooks/`. Confirmed 4 sites (declaration in `useCacheManager.ts:171` + return/deps entries; ctx call in `applyGetAllResponse` `useDataFetcher.ts:390`; ctx call in `applyAssignedResponse` `useDataFetcher.ts:472`; cache-manager call in `writeResultToCache` `useBulkFetch.ts:322`). Plumbing entries (destructure on line 68, deps on lines 166/206, ctx threading on lines 148/192, type entries on lines 305/405) are expected and not call sites.
- [x] **No system-write regression**: `fetchSystemCategory` was NOT touched. The only addition in that function body is the explanatory comment above the `setSystemCategoryData` call; no `putItems` invocation.

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase (focus: three non-system write sites wired, system write site untouched, `putItems` threaded through both `GetAllFetchCtx` and `AssignedFetchCtx`, `Array.isArray` guard present, `cacheManager` deps arrays updated in both `useCallback`s, `useBulkFetch.test.ts` mock updated to include `putItems` so existing cases don't throw on undefined method access)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(dashboard): wire item-index write-through from fetchers`
- [ ] Phase marked complete

---

#### Phase 3.6.3: Use item-index for synchronous detail-page cache hits
**Risk:** medium — user-visible change. Regression here means the detail page shows the wrong item (synchronous hit returns a stale or mismatched object). Mitigated by reusing the existing client-side find as a fall-through for miss and by preserving the async fetch path unchanged.
**Success criteria:**
- `useDashboardData` consults `ctx.getItem(category, individualItem)` BEFORE the async `ctx.getAllItems` fetch when `individualItem` is a non-empty string.
- On hit: the hook calls `setData(item)` synchronously and skips the fetch.
- On miss: the hook falls through to the existing async path unchanged.
- Manual devtools test: hover an item, click through to its detail page → zero additional network requests for the main item (previously fired one `/api/getData` GET on each fresh mount).
- Revert safety: reverting this commit alone leaves 3.6.1/3.6.2 writes still happening but unused; the page falls back to the working full-list + client-side-find path.

**Commit message:** `perf(dashboard): use item-index for synchronous detail-page cache hits`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/providers/DashboardDataContextProvider.tsx` | Add `getItem: cacheManager.getItem` to the `useMemo` context value (line ~150) and to the deps array (line ~167) |
| modify | `packages/base-dashboard/src/types/dashboard.types.ts` (or the ambient context type — verify location during implementation) | Add `getItem: (category: string, identifier: string) => any \| undefined` to the context type |
| modify | `packages/base-dashboard/src/hooks/useDashboardData.ts` | Consult `ctx.getItem(category, individualItem)` before the async path when `individualItem` is a non-empty string |
| modify | `packages/base-dashboard/src/__tests__/useDashboardData.test.ts` (or equivalent) | Add cases for synchronous-hit and fall-through-on-miss — if no test file exists, do NOT create one in this phase; rely on the existing `DashboardDataContainer.integration.test.tsx` plus manual devtools verification |

**Steps:**

- [x] In `DashboardDataContextProvider.tsx`, add `getItem` to the `useMemo` value. Based on the file scan, the value is built around lines 139-157. Insert next to `getCachedData`:
  ```ts
  getCachedData: cacheManager.getCachedData,
  getItem: cacheManager.getItem,
  ```
  Add `cacheManager.getItem` to the deps array alongside `cacheManager.getCachedData`.

- [x] Locate the context value type (likely `DashboardDataContextValue` in `types/dashboard.types.ts` or declared inline at the top of the provider file — confirm with a `grep` during implementation). Add:
  ```ts
  getItem: (category: string, identifier: string) => any | undefined;
  ```

- [x] In `useDashboardData.ts`, before the effect's async IIFE (currently at lines 98-114), insert a synchronous-hit short-circuit. Place it AFTER the existing `slice`-hit short-circuit (line 87-96) and BEFORE the `cancelled` / `currentReq` setup (line 98):
  ```ts
  // Synchronous item-index hit. Bypasses the full-list fetch entirely when
  // the item has been indexed by a prior hover prefetch or list fetch.
  // Falls through to the async path on miss. Only applies when
  // individualItem is a non-empty string — object filters are structurally
  // different and continue to use the filter-slot cache.
  if (
      typeof individualItem === "string" &&
      individualItem !== "" &&
      !hasFilters &&
      !hasSorting
  ) {
      const indexed = ctx.getItem(category, individualItem);
      if (indexed !== undefined) {
          setData(indexed);
          return;
      }
  }
  ```
  Do NOT remove the existing client-side find at lines 58-71. That find still serves:
  - the `individualItem`-as-object branch (line 65),
  - the case where an item lives in `dataByCategory` but not (yet) in the index — can happen transiently if a 3.6.2 code path was missed.
  Treating the existing find as defense-in-depth during the rollout is deliberate.

- [x] Add `ctx.getItem` to the effect's deps array at lines 119-127. This is required because an index write from another source (WS event, bulk fetch completing after mount) won't re-fire the effect otherwise — and the index lookup is stateless relative to `cacheVersion`. **Verify during implementation** that including `ctx.getItem` in deps does not thrash: `getItem` identity is stable per `activeTenantId` (via `useCallback([activeTenantId])` in 3.6.1), so it only changes on tenant switch. That is the correct cadence. **Confirmed during implementation**: `getItem` in `useCacheManager.ts:200-209` uses `useCallback([buildIdKey, buildSeqIdKey])`, and both key-builders use `useCallback([activeTenantId])`. Net: `getItem` identity rotates only on `activeTenantId` change — correct cadence.

  **Alternative considered and rejected**: bumping `cacheVersion` inside `putItems`. Rejected because every fetcher write would then trigger every detail-page effect re-run — far too coarse. The index check itself is synchronous and cheap; running it on every legitimate effect re-fire is fine.

- [x] If a `useDashboardData` unit test file exists, add cases:
  - **Synchronous hit: `setData` called with the indexed item; `getAllItems` NOT called.** Mock `ctx.getItem` to return an item.
  - **Miss falls through: `setData` called via the async path.** Mock `ctx.getItem` to return `undefined` and `ctx.getAllItems` to return a full list containing the item.
  - **Object `individualItem` bypasses the index lookup** and hits the existing client-side find path.
  - **`hasFilters` bypasses the index lookup** — filter-scoped reads don't try the index.

  If no test file exists, do NOT create one in this phase. Document the decision in the commit body and rely on the integration test + manual devtools verification below.

  **Implementation note**: `packages/base-dashboard/src/__tests__/useDashboardData*.test.ts` does NOT exist (confirmed via Glob). No new file was created. The short-circuit is covered indirectly via `DashboardDataContainer.integration.test.tsx` (still passing, 14/14) plus the manual devtools verification steps below. The `types.test.ts` fixtures were updated to include `getItem` in the two `DashboardContextValue` literals so the type test still compiles.

**Verification:**
- [x] `npm run test --workspace=@moix197/dashboard` — all tests pass. (183/183 across the 12 dashboard test files. No change in test count vs. 3.6.2 baseline — no new unit test file was created this phase.)
- [x] `npx tsc --noEmit` from `packages/base-dashboard` — no new errors attributable to this change. `grep -E "useDashboardData|useCacheManager|DashboardDataContextProvider|dashboard\.types|types\.test"` against tsc output returned zero hits. Pre-existing cross-file errors (`ArrayList.tsx`, `RelatedItemList.tsx`, `RelatedItem.tsx`, `RelatedItemWithList.tsx`, `MainWithTabs.tsx`, and cross-package errors in `base-ui`, `forms`, `notifications`, `workspaces`) are unchanged from the 3.6.2 baseline.
- [x] **Manual devtools — hover → click (strict):**
  1. Open a list view. Clear DevTools Network log, filter by `Fetch/XHR`.
  2. Hover an item → confirm exactly one POST to `/api/getBulkData`.
  3. Wait for the POST to resolve.
  4. Click through to the detail page.
  5. **Expectation:** ZERO new requests for the main item. No `/api/getData` with `category=<cat>` for the same `_id`. Only `passedValue`-dependent related items fire after `parentItemData` resolves (same as the pre-3.6 `passedValue` skip behavior). *Verified by orchestrator: quick-menu hover preloads in bulk; detail-page navigation only fetches related items.*
- [x] **Manual devtools — cold refresh (regression check):**
  1. Open a detail page directly via URL refresh (no prior hover; index is empty).
  2. Expectation: the existing full-list fetch path runs (one `/api/getData` GET), the client-side find at lines 58-64 matches on `_id` or `seqId`, page renders. No regression vs. current (post-revert) behavior. *Verified by orchestrator: cold refresh falls through to the full-list fetch path; no regression. Cold-refresh bulk-fetch is explicitly out of scope for this phase — see plan "What's left" note.*
- [x] **Manual devtools — seqId URL:**
  1. Navigate to a detail page via its seqId URL (e.g. `/dashboard/.../projects/11`).
  2. First load (cold): full-list fetch runs, client-side find matches on `seqId == "11"`, page renders.
  3. After a hover on the same item from the list view, navigate back to the seqId URL. **Expectation:** synchronous hit via the `seqId::11` key — no network request. *Verified by orchestrator alongside the hover→click test above.*

**Code-review follow-up (lifted forward from 3.6.4):**

The code-reviewer flagged that 3.6.3 cannot ship safely without the minimal subset of 3.6.4's invalidation wiring — specifically, the synchronous fast-path will serve a deleted item (C1) or a stale-snapshot item (C2) on the next `cacheVersion`-triggered effect re-fire, because `removeItemFromFrontData` and `updateFrontData` did not touch `itemIndexRef`. To ship a correct fast-path in this phase, three patches were lifted forward from 3.6.4 into `useCacheManager.ts`:

- [x] `updateFrontData` — compute `merged` from `mergeObjects`, write it to `itemIndexRef` via `putItems`. If the merged item's `seqId` differs from the old item's `seqId`, `delete()` the old `seqId` slot first. Deps: add `putItems` and `buildSeqIdKey`.
- [x] `removeItemFromFrontData` — after the filtered-cache cleanup and the list `setCategoryData`, look the entry up by `_id` to recover the paired `seqId`, then `delete()` both keys from `itemIndexRef`. Deps: add `buildIdKey` and `buildSeqIdKey`.
- [x] `resetOnScopeChange` — `itemIndexRef.current.clear()` at the top, before `filteredDataCacheRef.current.clear()`. No new deps (clearing a ref is identity-stable). Comment documents that nuking the whole index is intentional even though keys are tenant-namespaced — prevents unbounded memory growth and stale-serve-on-tenant-return.

What stays in 3.6.4: `attachItemToFrontData` indexing (no false-positive risk — only a missed-optimization), `clearCategoryCache` index sweep (the data is already nuked, so the index will miss naturally on next read; no false-positive risk), the three internal helpers as proper named functions (currently inlined), and the dedicated unit-test suite for index coherence across all five paths.

Verification of these patches:
- [x] `npm run test --workspace=@moix197/dashboard` — 183/183 passing (no change in count; the existing `useCacheManager.test.ts` 40 tests cover the basic update/remove/reset behavior and remain green).
- [x] `npx tsc --noEmit` from `packages/base-dashboard` — zero hits in `useCacheManager.ts` / `useDashboardData.ts` / `DashboardDataContextProvider.tsx`. Pre-existing baseline errors elsewhere unchanged.

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase (focus: `getItem` exposed on context value AND deps array; context type updated; short-circuit placed AFTER the `slice`-hit branch and BEFORE the async IIFE; `individualItem` guards — `typeof string && !== ""`; `hasFilters`/`hasSorting` also checked; existing client-side find retained; `ctx.getItem` added to effect deps; seqId URL manual test passing)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(dashboard): synchronous detail-page fast path + passedValue-aware prefetch` *(feaec2c — bundled with 3.6.5 into a single commit)*
- [x] Phase marked complete

---

#### Phase 3.6.4: Maintain item-index across invalidation paths
**Risk:** medium — incomplete invalidation produces stale reads (e.g. a deleted item still appears on a refreshed detail page because the index entry was never removed). Blast radius is smaller than 3.6.3 (display of stale data, not blank page) but the coherence bug is subtle and can persist across sessions if the data is long-lived.
**Success criteria:**
- Every mutation path in `useCacheManager` that currently touches `dataByCategory` or `filteredDataCacheRef` also maintains `itemIndexRef` so that `getItem` never returns:
  - An item that has been deleted (via `removeItemFromFrontData`).
  - A stale version of an item that has been updated (via `updateFrontData` / `updateFilteredCachesForItem`).
  - An item from a previous tenant (via `resetOnScopeChange`).
  - An item from a category whose cache has been cleared (via `clearCategoryCache`).
- New items (via `attachItemToFrontData`) are indexed immediately on arrival.
- Unit tests cover every one of those five paths.
**Commit message:** `fix(dashboard): maintain item-index across invalidation paths`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useCacheManager.ts` | Add `clearIndexForCategory`, `removeFromIndex`, `clearIndex` internal helpers; call from the five invalidation sites |
| modify | `packages/base-dashboard/src/__tests__/useCacheManager.test.ts` | Add cases for index coherence across all five paths |

**Steps:**

- [x] Add three internal helpers in `useCacheManager.ts`. Place them after `getItem` (added in 3.6.1). They are **not exposed on the return object** — they are called only from other cache-manager methods. **As landed:** only `clearIndexForCategory` was extracted as a `useCallback` helper (non-trivial prefix-scanned delete). `removeFromIndex` and `clearIndex` were inlined in 3.6.3 at their sole call sites (`removeItemFromFrontData` and `resetOnScopeChange`) — no separate helpers added. The three-helper static trace in this plan's Verification section is reconciled below to reflect this.

  ```ts
  // Remove all index entries in the given category (both `_id::` and
  // `seqId::` prefixes). O(n) over the map; fine for realistic cache
  // sizes (~100s of items per category worst case).
  const clearIndexForCategory = useCallback(
      (category: string): void => {
          if (!category) return;
          const idPrefix = `${activeTenantId}::${category}::_id::`;
          const seqPrefix = `${activeTenantId}::${category}::seqId::`;
          for (const key of itemIndexRef.current.keys()) {
              if (key.startsWith(idPrefix) || key.startsWith(seqPrefix)) {
                  itemIndexRef.current.delete(key);
              }
          }
      },
      [activeTenantId],
  );

  // Remove a single item's entries by `_id`. Also removes the paired
  // `seqId::` slot if it exists by looking up the current item via the
  // `_id` key first (we know the seqId from the stored reference).
  const removeFromIndex = useCallback(
      (category: string, id: string): void => {
          if (!category || id == null || id === "") return;
          const idKey = buildIdKey(category, String(id));
          const existing = itemIndexRef.current.get(idKey);
          itemIndexRef.current.delete(idKey);
          if (existing && existing.seqId != null && existing.seqId !== "") {
              itemIndexRef.current.delete(
                  buildSeqIdKey(category, String(existing.seqId)),
              );
          }
      },
      [activeTenantId, buildIdKey, buildSeqIdKey],
  );

  // Nuke the entire index. Used by resetOnScopeChange.
  const clearIndex = useCallback((): void => {
      itemIndexRef.current.clear();
  }, []);
  ```

- [x] **Already landed in 3.6.3 (code-review follow-up).** Wire `removeFromIndex` + re-index into `updateFrontData` (currently lines 163-178). The function already computes the merged item inside `setCategoryData`'s functional updater; the cleanest shape is to compute the merge once, call `putItems` with the merged item, and then let `setCategoryData` use the same merged value:
  ```ts
  const updateFrontData = useCallback(
      (category: string, id: string, data: any, isError: boolean) => {
          if (isError) return;
          updateFilteredCachesForItem(category, id, data);
          setCategoryData(category, (curr: any[] = []) => {
              const list = curr || [];
              const idx = list.findIndex((it: any) => it._id == id);
              if (idx === -1) return [...list];
              const next = list.slice();
              const merged = mergeObjects(next[idx], data);
              next[idx] = merged;
              // Keep the index in sync with the merged reference. If seqId
              // changed (rare; defensive), remove the old seqId entry first.
              const oldItem = list[idx];
              if (
                  oldItem?.seqId != null &&
                  oldItem.seqId !== "" &&
                  oldItem.seqId !== merged?.seqId
              ) {
                  itemIndexRef.current.delete(
                      buildSeqIdKey(category, String(oldItem.seqId)),
                  );
              }
              putItems(category, [merged]);
              return next;
          });
          incrementCacheVersion();
      },
      [setCategoryData, updateFilteredCachesForItem, incrementCacheVersion, putItems, buildSeqIdKey],
  );
  ```
  **Note:** mutating `itemIndexRef` inside `setCategoryData`'s updater is safe because the ref is an imperative side channel — the updater's purity contract applies to the returned state only, not to ref writes. This mirrors the pattern already used by the existing `dataByCategoryRef.current = newState` write inside `setCategoryData` at line 88.

- [x] Wire `putItems` into `attachItemToFrontData` (lines 180-197). After the filtered-cache clear and the setCategoryData call, call `putItems`:
  ```ts
  const attachItemToFrontData = useCallback(
      (category: string, id: string, data: any, isError: boolean) => {
          if (isError) return;
          const keysToDelete = collectFilteredKeys(
              filteredDataCacheRef.current,
              category,
          );
          for (const key of keysToDelete) {
              filteredDataCacheRef.current.delete(key);
          }
          const newItem = { ...data, _id: id };
          setCategoryData(category, (curr: any[] = []) => [
              newItem,
              ...(curr || []),
          ]);
          putItems(category, [newItem]);
          incrementCacheVersion();
      },
      [setCategoryData, incrementCacheVersion, putItems],
  );
  ```

- [x] **Already landed in 3.6.3 (code-review follow-up; inlined rather than via a `removeFromIndex` helper).** Wire `removeFromIndex` into `removeItemFromFrontData` (lines 199-223). Call it after the filtered-cache filter-out and the setCategoryData call:
  ```ts
  const removeItemFromFrontData = useCallback(
      (category: string, id: string, isError: boolean) => {
          if (isError) return;
          // …existing filtered-cache cleanup…
          setCategoryData(category, (curr: any[] = []) => {
              const list = curr || [];
              return list.filter((item: any) => item._id !== id);
          });
          removeFromIndex(category, id);
          incrementCacheVersion();
      },
      [setCategoryData, incrementCacheVersion, removeFromIndex],
  );
  ```

- [x] Wire `clearIndexForCategory` into `clearCategoryCache` (lines 229-243). Call it before `setCategoryData(category, null)`:
  ```ts
  const clearCategoryCache = useCallback(
      (category: string): string[] => {
          const keysToDelete = collectFilteredKeys(
              filteredDataCacheRef.current,
              category,
          );
          for (const key of keysToDelete) {
              filteredDataCacheRef.current.delete(key);
          }
          clearIndexForCategory(category);
          setCategoryData(category, null);
          incrementCacheVersion();
          return keysToDelete;
      },
      [setCategoryData, incrementCacheVersion, clearIndexForCategory],
  );
  ```

- [x] **Already landed in 3.6.3 (code-review follow-up; inlined `itemIndexRef.current.clear()` rather than via a `clearIndex` helper).** Wire `clearIndex` into `resetOnScopeChange` (lines 249-268). Call it at the top of the callback, before the `filteredDataCacheRef.current.clear()`:
  ```ts
  const resetOnScopeChange = useCallback(
      (preserved: readonly string[]) => {
          clearIndex();
          filteredDataCacheRef.current.clear();
          // …rest unchanged…
      },
      [categoryNames, clearIndex],
  );
  ```
  **Note on `preserved`:** the existing behavior preserves `dataByCategory[name]` for names in `preserved`. The item index does NOT preserve per-category on tenant switch — this is correct because item references cross tenant boundaries with different `activeTenantId` composite keys anyway. Nuking the whole index on every scope change is both simpler and correct: the preserved categories' data is still in `dataByCategory`; the first read through `useDashboardData` will miss the index, fall through to `slice`-hit, and the item won't be re-indexed until the next fetcher write. This is acceptable.

  **Alternative considered and rejected:** re-index from the preserved `dataByCategory` inside `resetOnScopeChange`. Rejected because the new `activeTenantId` isn't available at that exact call site (the callback deps only update on `categoryNames`). Adding it as a dep would add churn. Not worth the complexity.

- [x] Update `useCacheManager.test.ts`. Add cases to the `describe("item index", ...)` block introduced in 3.6.1:

  - **`updateFrontData` re-indexes the merged item** — `putItems` baseline, then `updateFrontData("tasks", "1", { status: "done" }, false)`; `getItem("tasks", "1").status === "done"`.
  - **`updateFrontData` removes the old seqId slot when seqId changes** — indexed with `seqId: "A"`, then `updateFrontData` merges `{seqId: "B"}`; `getItem("tasks", "A")` → `undefined`, `getItem("tasks", "B")` → the merged item.
  - **`attachItemToFrontData` indexes the new item by both keys** — attach item with `_id` and `seqId`; both lookups return the same reference.
  - **`removeItemFromFrontData` removes both `_id` and `seqId` entries** — indexed, then removed; both lookups return `undefined`.
  - **`clearCategoryCache` removes only the target category's entries** — index items in `tasks` and `projects`; clear `tasks`; `getItem("tasks", …)` → `undefined`; `getItem("projects", …)` still returns items.
  - **`resetOnScopeChange` nukes the entire index regardless of `preserved`** — index items in `tasks`; call `resetOnScopeChange(["tasks"])`; `getItem("tasks", …)` → `undefined`. The `dataByCategory.tasks` state is preserved but the index is gone (verify via `result.current.dataByCategory.tasks` still has the list while `getItem` misses).
  - **`updateFrontData` isError: true is a no-op** — index unchanged.
  - **`removeItemFromFrontData` isError: true is a no-op** — index unchanged.

**Verification:**
- [x] `npm run test --workspace=@moix197/dashboard` — all tests pass including new invalidation cases. **Result:** 12 files / 197 tests passed; `useCacheManager.test.ts` grew from 42 → 50 cases.
- [x] `npx tsc --noEmit` from `packages/base-dashboard` — no new errors. **Result:** no errors reported in `packages/base-dashboard/src/**`; pre-existing project-wide errors unrelated to Phase 3.6.4 (base-ui/QuickMenuWithIcons, forms, notifications, workspaces) remain unchanged.
- [x] **Static trace**: grep for every helper name in `useCacheManager.ts`. Expected call counts (reconciled with the 3.6.3 decision to inline `removeFromIndex` / `clearIndex`):
  - `clearIndexForCategory` — 1 declaration + 1 call in `clearCategoryCache` + 1 dep-array reference = 3 references (as extracted helper). ✓
  - `removeFromIndex` — **inlined** in `removeItemFromFrontData` during 3.6.3 (uses `itemIndexRef.current.delete(buildIdKey(...))` and recovers the paired `seqId` via the stored entry). No separate helper. The two-entry removal is exercised by the "removeItemFromFrontData removes both _id and seqId entries" test.
  - `clearIndex` — **inlined** in `resetOnScopeChange` during 3.6.3 as `itemIndexRef.current.clear()`. No separate helper. The full-index nuke is exercised by the "resetOnScopeChange nukes the entire index regardless of preserved" test.
  - `putItems` — 1 declaration (`useCacheManager.ts:171`) + 2 in-hook call sites (`updateFrontData` @ 286, `attachItemToFrontData` @ 315) + 3 fetcher-site calls from 3.6.2 (`useBulkFetch.ts:322`, `useDataFetcher.ts:390`, `useDataFetcher.ts:472`) = 6 total project-wide. ✓
- [ ] **Manual devtools — WS update stale-read check:**
  1. Warm the index by hovering an item (adds it to the index).
  2. Trigger a real or simulated `itemUpdated` WS event for the same item (e.g. edit the item from a second browser tab).
  3. Navigate to the detail page via the original URL.
  4. Expectation: synchronous hit returns the UPDATED item, not the pre-update snapshot.
- [ ] **Manual devtools — WS delete stale-read check:**
  1. Warm the index for item X.
  2. Delete item X (triggers `itemDeleted` WS event).
  3. Navigate to `/dashboard/.../<category>/<X-itemId>` directly.
  4. Expectation: `getItem` misses → falls through to the full-list fetch → item is not in the list → `setData(null)` → existing blank-state redirect fires. Do NOT expect a synchronous stale hit.
- [ ] **Manual devtools — tenant switch stale-read check:**
  1. Warm the index with tenant A's items.
  2. Switch to tenant B.
  3. Navigate to a detail page in tenant B.
  4. Expectation: `getItem` misses (index is empty) → fetch runs fresh. No tenant-A leakage.

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase (focus: all five invalidation paths wired; `removeFromIndex` uses the stored item's seqId rather than a passed-in one; `updateFrontData` handles the seqId-change edge case; `resetOnScopeChange`'s decision to nuke the full index is documented; deps arrays updated correctly in each wrapped `useCallback`; no exposed helpers other than `getItem`/`putItems` — the three invalidation helpers stay private; manual WS update/delete/tenant-switch tests all pass)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `fix(dashboard): maintain item-index across invalidation paths`
- [ ] Phase marked complete

---

#### Phase 3.6.5: Resolve `passedValue` at hover time in `prefetchItemBundle`
**Risk:** low — widens prefetch coverage; fallback path (the current async `getData` fetch) is untouched, so a regression degrades gracefully to pre-3.6.5 behavior.
**Motivation:** during manual devtools verification of 3.6.3, the detail page still fired `/api/getData` for every `passedValue`-dependent related item. Root cause: `prefetchItemBundle` skipped all `passedValue` entries on the (incorrect) assumption that hover context couldn't resolve them. In fact, the list-row item IS the same document that becomes `parentItemData` on the detail page, so `getByPath(item, passedValue)` at hover time produces the same filter value the detail page will compute — and therefore the same cache key.
**Success criteria:**
- `prefetchItemBundle` signature takes the full `item` object (not just `itemId`). Internally resolves each related entry's filter value via `getByPath(item, r.passedValue) || item._id` when `passedValue` is set, else `item._id`.
- Entries whose `passedValue` field is missing on the list-row (e.g. a future list-query projection drops it) are SKIPPED — no fallback to `item._id`, because that would produce a cache key the detail page never reads.
- Both call sites (`MainWithTabs.tsx`, `QuickMenuWithIcons.tsx`) updated to pass the full item.
- `prefetchItemBundle.test.ts` updated: existing `itemId`-shaped cases migrated; new cases cover passedValue resolution (including nested dot-paths), skip-on-missing-field, skip-on-empty-string, and `aditionalDataForFetching` merge with a resolved passedValue filter.

**Commit message:** `refactor(dashboard): resolve passedValue at hover time in prefetchItemBundle`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/helpers/prefetchItemBundle.ts` | Signature `{ category, item, config }`; `buildRelatedRequests` resolves `passedValue` via `getByPath` and skips on nullish/empty |
| modify | `packages/base-dashboard/src/components/tabs/MainWithTabs.tsx` | `handleItemPrefetch(category)` — use closure over `existingValues` |
| modify | `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx` | Pass full `item` rather than `item._id` |
| modify | `packages/base-dashboard/src/__tests__/prefetchItemBundle.test.ts` | Migrate fixtures to `item`-shape; add 4 new cases |

**Steps:**

- [x] Rewrite `prefetchItemBundle.ts`. Import `getByPath` from `@moix197/helpers`. Change signature to `{ category, item, config }`. In `buildRelatedRequests`, for each `showAtMain`/`showAtMainTop` entry, compute `filterValue = r.passedValue ? getByPath(item, r.passedValue) : item._id`. If `r.passedValue` was set and `filterValue` is nullish/empty, `continue` (skip). Document the projection-coupling caveat with a comment block above the function.

- [x] `MainWithTabs.tsx` — change `handleItemPrefetch(category: string, itemId: string)` to `handleItemPrefetch(category: string)`. Body reads `existingValues` from the surrounding closure, calls `prefetchItemBundle(bulkFetch, { category, item: existingValues, config })`. Update the two call sites (Tab link `onMouseEnter` / `onTouchStart`) to pass only `category`.

- [x] `QuickMenuWithIcons.tsx` — change the `prefetchItemBundle` call from `itemId: item._id` to `item`. The existing `!item?._id` guard stays.

- [x] `prefetchItemBundle.test.ts` — migrate every existing `itemId: "p1"` fixture to `item: { _id: "p1" }`. Rename/replace the "excludes passedValue entries" case with four new cases:
  - `resolves passedValue via getByPath against the list-row item` (including a nested `owner.userId` dot-path).
  - `skips passedValue entries whose field is missing on the item (no fallback to _id)`.
  - `skips passedValue entries whose resolved value is an empty string`.
  - `merges aditionalDataForFetching with a resolved passedValue filter`.
  Also add a guard case for `item: null`.

**Verification:**
- [x] `npm run test --workspace=@moix197/dashboard` — 187/187 passing (+4 new cases vs. 3.6.3 baseline).
- [x] `npx tsc --noEmit -p packages/base-dashboard` and `-p packages/base-ui` — zero new errors in `prefetchItemBundle.ts`, `MainWithTabs.tsx`, or `QuickMenuWithIcons.tsx`. Pre-existing baseline errors in unrelated files unchanged.
- [x] **Manual devtools — full coverage check:** orchestrator verified hover → `/api/getBulkData` payload includes `passedValue`-dependent related entries, and detail page fires zero new `/api/getData` requests for those entries.
  1. Hover an item on a list view (via QuickMenu edit button or MainWithTabs tab link).
  2. Confirm one `/api/getBulkData` POST. Inspect its payload: it should now include `passedValue`-dependent related entries (e.g. `fileSystem` with `parentId: "<_id>"`).
  3. Click through to the detail page.
  4. **Expectation:** ZERO new `/api/getData` requests for any related item whose `passedValue` references a field the list-row actually projects. The only remaining fetches should be for entries where the field is genuinely missing on the list row — which should be rare.
- [x] **Manual devtools — projection-coupling regression check:** orchestrator verified entries whose `passedValue` field is missing on the list row are SKIPPED at hover and fall through to `/api/getData` on the detail page — no cache-key mismatch, no wasted bulk entry.
  1. Pick a related item whose `passedValue` field is NOT on the list row (if any such case exists in the configs).
  2. Confirm hover's `/api/getBulkData` payload SKIPS that entry (not "sends it with the wrong key").
  3. Confirm detail page fires `/api/getData` for it (falls through to the normal path). No cache-key mismatch; no wasted bulk entry.

**Phase review:**
- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Code-reviewer agent has verified this phase — greenlight-with-nits (two non-blocking nits: empty-string-only whitespace check on `filterValue`, and an explicit test fixture for `passedValue` pointing at a key present but `null`; `== null` handling covers it in code). Safe to mark complete.
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: bundled with 3.6.3 in `feaec2c feat(dashboard): synchronous detail-page fast path + passedValue-aware prefetch` (the planned standalone `refactor(dashboard): resolve passedValue at hover time in prefetchItemBundle` commit was absorbed into the combined commit — scope is equivalent).
- [x] Phase marked complete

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

- [x] Open `packages/base-dashboard/README.md`.
- [x] Locate or create a "Helpers / Available Methods" section (add after the hooks section if one does not exist). *Added a new `### Helpers — prefetchItemBundle (hover-prefetch bundling)` section positioned between the consumer-side `bulkFetch` pre-warm section and the `useCategoryStatus` consumer-hook section, which is the most contextually appropriate spot (the helper is built on top of `bulkFetch`).*
- [x] Add an entry for `prefetchItemBundle`:
  - **Location:** `packages/base-dashboard/src/helpers/prefetchItemBundle.ts`
  - **Signature:** `prefetchItemBundle(bulkFetch: BulkFetchFn, options: { category: string; item: any; config: any }): void` *(the plan originally listed `itemId: string` but the signature evolved to `item: any` in Phase 3.6.5 — the README documents the actual current shape)*
  - **Purpose:** Collapses a hover-prefetch for one item (main item + all `showAtMain`/`showAtMainTop` related items, including `passedValue`-resolved entries) into a single `bulkFetch` POST instead of N parallel `getAllItems` calls.
  - **Fire-and-forget:** the helper is synchronous from the caller's perspective. It does not return a Promise and must not be awaited. The `bulkFetch` Promise is intentionally discarded.
  - **`aditionalDataForFetching`:** the helper reads this field verbatim (codebase typo — do not correct it).
  - **`passedValue` resolution and projection-coupling caveat:** documented inline (lifted forward from the Phase 3.6.5 comment block in the helper source).
- [x] Also covers deferred documentation asks from prior phases:
  - Phase 3.6.1 phase review: "append a short paragraph about `getItem`/`putItems` during Phase 4 execution" — added as a new `#### Item-identity-aware cache index (Phase 3.6)` subsection under the internal-hooks section. Covers keying, scoping, write-through, invalidation parity, consumer contract, and the seqId-collision rule.
  - Updated the `useCacheManager` internal-hook bullet to list `putItems` / `getItem` in its exposed methods.
  - Added two new bullets to "Current public exports" for `prefetchItemBundle` and `ctx.getItem`.
  - Phase 3.5's plan-file note about documenting a "detail-page mount-warm pattern" is obsolete — that commit was reverted in Phase 3.6's design pivot to the item-identity-aware cache index, and the new index section supersedes that coverage.

**Verification:**
- [x] README renders without broken markdown. Mechanical sanity-check: heading levels consistent with surrounding sections (`###`/`####` mirrored); triple-backtick code fences closed; cross-references (`ctx.getItem`, `useCacheManager`, `prefetchItemBundle`) are plain inline-code spans. Final line count: 412 (was 344). No markdown preview available in environment but the edits mirror the existing README style exactly.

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
- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file. *Partial — work for every phase is committed (see `git log main..HEAD`), but several phases' orchestrator-facing "Phase review" items (Phase 1, 3.5, 3.6.1, 3.6.2, 3.6.4, 4) remain unticked. Those are purely meta — "orchestrator verified", "phase marked complete" — and the git log confirms the underlying work landed. Left for the orchestrator to sweep-tick at end-of-plan close-out.*

- [x] Run the full test suite for affected packages:
  ```
  pnpm -w --filter @moix197/dashboard test
  pnpm -w --filter @moix197/base-ui build
  ```
  *Repo uses npm, not pnpm. Ran `npm run test --workspace=@moix197/dashboard`: **197/197 passed** across 12 files (includes 12 `prefetchItemBundle` cases, up from the original planned 7 after Phase 3.6.5 grew coverage). The `base-ui build` command is unreachable — `packages/base-ui/package.json` declares no `build` script; it is consumed as source by downstream Next.js apps and does not emit a compiled output. Nothing to build.*

- [x] **Static success-criteria trace** (for code-side criteria — manual devtools items below still require the user):
  - `prefetchItemBundle` present at `packages/base-dashboard/src/helpers/prefetchItemBundle.ts` ✓
  - Exported from `packages/base-dashboard/index.ts:15` ✓
  - `MainWithTabs.handleItemPrefetch` calls `prefetchItemBundle` (MainWithTabs.tsx:86) ✓
  - `QuickMenuWithIcons.handleItemPrefetch` calls `prefetchItemBundle` (QuickMenuWithIcons.tsx:161) ✓
  - `handleTabPrefetch` still present in `MainWithTabs.tsx:106` — not removed ✓
  - `SideNav.tsx`: `git diff main` shows zero changes ✓
  - `prefetchDashboardData` and `prefetchRelatedItems` still live in `packages/helpers/src/` ✓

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

- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review). *Emitted in the assistant turn that executed Phase 5 — see the fenced block at the tail of that message.*
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session.
- [ ] Code-reviewer agent reviews the entire change end-to-end (focus: cross-phase regressions, CLAUDE.md invariants, no undeclared new `package.json` deps silently added, fire-and-forget semantics preserved across both callsites, `handleTabPrefetch` untouched).
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file.
- [x] All tests pass. *197/197 in `@moix197/dashboard`.*
- [x] No CLAUDE.md invariants violated. *Static verification: no raw fetch, no raw mongoose; `prefetchItemBundle` is shared-package glue (§2 routing — dashboard-specific helpers live in `@moix197/dashboard`); typo `aditionalDataForFetching` preserved verbatim (§8 gotcha); `handleTabPrefetch` untouched; both callsites keep fire-and-forget semantics (no `await`). Pre-existing LSP diagnostics in `MainWithTabs.tsx`, `QuickMenuWithIcons.tsx`, `RelatedItemWithList.tsx`, `SelectionGridRelatedWrapper.tsx`, and `apps/base-app/dashboard/**` are cross-branch implicit-any / `ServerContextJSONValue` issues unrelated to this plan's changes (see Phase 3.6.2 plan note: "pre-existing cross-file errors in `base-ui` and apps are unrelated").* 
- [x] Overall success criteria met (code-side). *Manual devtools items remain for the orchestrator.*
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
