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

**Steps:**
- [ ] Confirm branch name and base ref with the user
- [ ] Run `git-wt create feat/add-prefetch-item-bundle-helper --from main --local`
- [ ] Verify worktree is active and on the correct branch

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

- [ ] Open `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx`.

- [ ] Grep the file for any usage of `prefetchDashboardData` and `prefetchRelatedItems` outside of `handleItemPrefetch` before removing anything:
  ```
  grep -n "prefetchDashboardData\|prefetchRelatedItems" packages/base-ui/src/components/others/QuickMenuWithIcons.tsx
  ```
  If either name appears on lines other than the `handleItemPrefetch` body and the import block, keep the import. Per research (`callsites.md`), `getAllItems` in this file is only used inside `handleItemPrefetch`, so it can also be removed from the context destructure after the swap — confirm via the same grep approach.

- [ ] At the context destructure (line ~70), replace `{ getAllItems }` with `{ bulkFetch }` (remove `getAllItems` only if grep confirms it has no other use in the file).

- [ ] Replace `handleItemPrefetch` (lines 157–169) with:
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

- [ ] Update the `@moix197/helpers` named import:
  - Remove `prefetchDashboardData` and `prefetchRelatedItems` from the import iff the grep step confirmed no other usage in the file.
  - If other usages exist, leave the import untouched.

- [ ] Add `prefetchItemBundle` to the import from `@moix197/dashboard` (alongside the existing `DashboardDataContext` import):
  ```ts
  import { DashboardDataContext, prefetchItemBundle } from "@moix197/dashboard";
  ```

**Verification:**
- [ ] `pnpm -w --filter @moix197/base-ui build` (or `tsc --noEmit`) completes without errors.
- [ ] `pnpm -w --filter @moix197/dashboard test` still passes (no regressions in the dashboard package).
- [ ] Confirm grep step output is recorded in the commit message or PR description so the import-removal decision is traceable.

**Phase review:**
- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase (focus: grep step executed and result applied correctly, `getAllItems` removal only if confirmed unused, import cleanup correct, fire-and-forget preserved — no `await` added)
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Documentation updated (see Phase 4)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `refactor(base-ui): migrate QuickMenuWithIcons handleItemPrefetch to prefetchItemBundle`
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
