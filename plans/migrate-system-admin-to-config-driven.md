# Plan: Migrate System Admin Categories to Config-Driven Dashboard UI

**Created:** 2026-05-23
**Branch:** feature/migrate-system-admin-to-config-driven
**Status:** not started

## Context

The platform is config-driven: categories defined in config files auto-generate DB models, API endpoints, UI forms, and CRUD via the standard dashboard route at `[tenantSlug]/[category]`. A `dataSource` field was recently added to configs, allowing categories with custom API endpoints to plug into the standard dashboard UI without rewriting those endpoints.

Three system-admin categories (`queueJobHistory`, `userActivity`, `queue-management`) currently bypass the standard dashboard entirely: each has a hand-rolled custom page and a hard-coded nav entry in `layout.tsx`. This creates unnecessary duplication — two of the three (`queueJobHistory`, `userActivity`) map cleanly to the standard list UI and only need a `dataSource.getAll` pointer to their existing API endpoints.

This plan migrates `queueJobHistory` and `userActivity` to config-driven standard UI, cleans up the hard-coded nav entries, and scopes the more complex `queue-management` migration for a follow-up plan.

## Risk: low

Both categories being migrated are read-only, list-only, admin-only views. No writes, no lifecycle hooks, no tenant-scoped data concerns. The custom pages being deleted are thin wrappers around existing APIs that remain untouched.

## Dependencies & Risks

- `dataSource.getAll` is wired in `useDataFetcher.ts` for `getAll` only — confirm no other `dataSource` operations are needed for either category before starting
- The "System admin" parent stub in `layout.tsx` must remain after migration (queue-management still needs it)
- `navParent: "system-admin"` on a child config is consumed by the nav renderer to group items under the matching parent stub. It is **not** the `navParentDef` mechanism (line 304+) — that mechanism only auto-creates parent stubs when no matching `categoryKey` already exists in `navItems`. The hard-coded stub already has `categoryKey: "system-admin"`, so the auto-inject will never create a duplicate. No risk of collision.
- `validate_config` must pass after every config edit; errors block the phase
- Deleting the custom pages removes the client-side system-tenant guard in `userActivity/page.tsx`. That guard was defending the wrong call path: the custom page was calling `useDashboardData("userActivity")` which routes to the standard `/api/getData` endpoint, not the admin endpoint. The `dataSource.getAll` path calls `/api/admin/user-activity`, which has its own `requireUserWithRole({ allowedSystemRoles: ["owner"] })` guard. The deleted client-side guard was redundant and on the wrong endpoint. No access control gap is introduced.
- **Response shape is compatible**: Both admin API endpoints return `{ result: { value: [...] } }`. `useDataFetcher` reads `response?.result?.value ?? []` — exact match, no transformation needed. Neither endpoint returns a `total` field; the standard table pagination count will degrade gracefully (no page count label, but navigation still functions via cursor/offset).
- **Stale comment in `layout.tsx`**: Line 258 states "Phases 3 and 4 of observability-completion.md will extend this same block with additional entries (queue-history, user-activity)." This comment becomes stale after migration and must be updated in both Phase 1 and Phase 2.
- **`buildGetAllRequestParams` sends extra params**: When `dataSource.getAll` is active, the fetcher appends `category` and `activeTenantId` as query params to the admin URL. Both admin endpoints parse their own `searchParams` and ignore unknown params — harmless.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name (`feature/migrate-system-admin-to-config-driven`) and base ref (`develop`) with the user
- [ ] Run `git-wt create feature/migrate-system-admin-to-config-driven --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Migrate queueJobHistory to standard dashboard UI

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** Navigating to `System admin > Queue History` in the sidebar opens the standard `[tenantSlug]/queueJobHistory` dashboard route and displays the paginated job history table via `dataSource.getAll`. The old `/queue-history` custom route returns 404.
**Commit message:** `feat(config): migrate queueJobHistory to config-driven dashboard with dataSource`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/queueJobHistory.ts` | Add `dataSource: { getAll: "/api/admin/queue-history" }`, set `hideFromNav: false`, add `navParent: "system-admin"` |
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Remove hard-coded nav entry for queue-history (lines 282–290) |
| delete | `apps/base-app/src/app/dashboard/[tenantSlug]/queue-history/page.tsx` | Replaced by standard `[category]` route |

**Steps:**

- [ ] Call `get_config_api` to confirm the authoritative top-level shape for `queueJobHistory` before editing
- [ ] Add `dataSource: { getAll: "/api/admin/queue-history" }` to `queueJobHistory.ts`
- [ ] Set `hideFromNav: false` and add `navParent: "system-admin"` to `queueJobHistory.ts`
- [ ] Remove hard-coded nav entry for queue-history from `layout.tsx` (lines 282–290)
- [ ] Update the stale comment at `layout.tsx` line 258 (currently references "Phases 3 and 4 of observability-completion.md" — replace with a note that queue-history is now config-driven via `navParent`)
- [ ] Delete `apps/base-app/src/app/dashboard/[tenantSlug]/queue-history/page.tsx`
- [ ] Call `validate_config` on `queueJobHistory`
- [ ] Resolve any `validate_config` errors before proceeding

**Tests:**

No automated tests — justified because: this phase is pure config registration (adding `dataSource`, `navParent`, toggling `hideFromNav`) with no new business logic. Correctness is verified by `validate_config` and the manual acid test against the live standard dashboard route. If `packages/base-dashboard/src/__tests__/useDataFetcher.test.ts` does not have a test for the `dataSource.getAll` code path, add one as part of this phase.

**Verification:**

- [ ] `validate_config` on `queueJobHistory` passes with no errors
- [ ] Navigate to the standard dashboard route `[tenantSlug]/queueJobHistory` — table loads with data; rows are populated from `/api/admin/queue-history` (verify in network tab that the custom URL is called, not `/api/getData`)
- [ ] "Queue History" appears in the sidebar under "System admin" (grouped via `navParent: "system-admin"` matching the hard-coded parent stub's `categoryKey`)
- [ ] `/dashboard/[tenantSlug]/queue-history` returns 404 (custom page deleted)
- [ ] Stale comment at `layout.tsx` line 258 is updated
- [ ] No broken imports or TypeScript errors (`pnpm typecheck --filter base-app` or equivalent)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing (or no-tests justification accepted — see above)
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(config): migrate queueJobHistory to config-driven dashboard with dataSource`
- [ ] Phase marked complete

---

### Phase 2: Migrate userActivity to standard dashboard UI

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** Navigating to `System admin > User Activity` in the sidebar opens the standard `[tenantSlug]/userActivity` dashboard route and displays the paginated activity table via `dataSource.getAll`. The old `/user-activity` custom route returns 404. Access is still restricted to system-tenant admins via the standard `requireUserWithRole` guard (not the deleted client-side guard).
**Commit message:** `feat(config): migrate userActivity to config-driven dashboard with dataSource`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/userActivity.ts` | Add `dataSource: { getAll: "/api/admin/user-activity" }`, set `hideFromNav: false`, add `navParent: "system-admin"` |
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Remove hard-coded nav entry for user-activity (lines 291–299) |
| delete | `apps/base-app/src/app/dashboard/[tenantSlug]/user-activity/page.tsx` | Replaced by standard `[category]` route; client-side tenant guard removed (server-side `requireUserWithRole` is sufficient) |

**Steps:**

- [ ] Call `get_config_api` to confirm the authoritative top-level shape for `userActivity` before editing
- [ ] Add `dataSource: { getAll: "/api/admin/user-activity" }` to `userActivity.ts`
- [ ] Set `hideFromNav: false` and add `navParent: "system-admin"` to `userActivity.ts`
- [ ] Remove hard-coded nav entry for user-activity from `layout.tsx` (lines 291–299)
- [ ] Update the stale comment at `layout.tsx` line 258 if not already updated in Phase 1 (after both entries are removed, update to reflect that all config-driven children use `navParent: "system-admin"`)
- [ ] Delete `apps/base-app/src/app/dashboard/[tenantSlug]/user-activity/page.tsx`
- [ ] Call `validate_config` on `userActivity`
- [ ] Resolve any `validate_config` errors before proceeding

**Tests:**

No automated tests — justified because: this phase is pure config registration (adding `dataSource`, `navParent`, toggling `hideFromNav`) with no new business logic. Correctness is verified by `validate_config` and the manual acid test against the live standard dashboard route.

**Verification:**

- [ ] `validate_config` on `userActivity` passes with no errors
- [ ] Navigate to the standard dashboard route `[tenantSlug]/userActivity` — table loads with paginated user activity data
- [ ] "User Activity" appears in the sidebar under "System admin" (auto-injected via `navParent`)
- [ ] `/dashboard/[tenantSlug]/user-activity` returns 404 (custom page deleted)
- [ ] Accessing the route as a non-system-tenant user is correctly blocked — `requireUserWithRole({ allowedSystemRoles: ["owner"] })` on `GET /api/admin/user-activity` is the authoritative gate. The deleted client-side guard was calling the standard `/api/getData` endpoint (via `useDashboardData`), not this admin endpoint — it was never guarding the right call path. No replacement guard is needed.
- [ ] No broken imports or TypeScript errors

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing (or no-tests justification accepted — see above)
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(config): migrate userActivity to config-driven dashboard with dataSource`
- [ ] Phase marked complete

---

### Phase 3: Fix getDataFromDb call signature in admin endpoints

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** Both admin endpoints (`/api/admin/queue-history` and `/api/admin/user-activity`) return data successfully when called via the standard dashboard `dataSource.getAll` path. The `useDataFetcher` sends `category` and `activeTenantId` as query params — these must not break the endpoints.
**Commit message:** `fix(api): use correct getDataFromDb signature in admin endpoints`

**Root cause:**

Both admin endpoints call `getDataFromDb` with `model: basicModels.queueJobHistory` (singular) — a parameter that `getDataFromDb` does not recognize. The function's interface expects `models: any` (the full models registry) and `category: string` (a key to look up inside that registry). Internally it does `models[actualModelKey]` at `packages/db/server/crud.ts:124`. Since `models` is never passed, it is `undefined`, and the lookup throws `TypeError: Cannot read properties of undefined`.

This bug was latent: the old custom pages never called these endpoints (they used `useDashboardData` → `/api/getData`). The `dataSource.getAll` migration in Phases 1–2 exposed it by routing the standard fetcher through these admin endpoints for the first time.

**Additionally:** `useDataFetcher` sends a `filters` query param (JSON-encoded, containing `_fieldTypes`, `_limit`, `_offset`). The admin endpoints currently read `_limit` and `_offset` from top-level query params, not from inside `filters`. The `filters` param is ignored — but the pagination params embedded in it are also ignored, meaning the endpoints use their own hardcoded defaults (limit 25, offset 0). This is acceptable for now since the admin endpoints already handle their own pagination via direct `_limit`/`_offset` query params, which `buildGetAllRequestParams` does NOT send (those are inside `filters`). The standard fetcher's pagination will not work with these endpoints — but the data will load. Fixing pagination parity is out of scope for this phase.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/admin/queue-history/route.ts` | Replace `model: basicModels.queueJobHistory` with `models: basicModels, category: "queueJobHistory"` in `getDataFromDb` call |
| modify | `apps/base-app/src/app/api/admin/user-activity/route.ts` | Replace `model: basicModels.userActivity` with `models: basicModels, category: "userActivity"` in `getDataFromDb` call |

**Steps:**

- [ ] Read both admin endpoint files to confirm the current broken call signature
- [ ] In `queue-history/route.ts`: replace `model: basicModels.queueJobHistory` with `models: basicModels, category: "queueJobHistory"` in the `getDataFromDb` call
- [ ] In `user-activity/route.ts`: replace `model: basicModels.userActivity` with `models: basicModels, category: "userActivity"` in the `getDataFromDb` call
- [ ] Verify no other `getDataFromDb` callers in `apps/base-app/src/app/api/admin/` use the wrong `model:` (singular) pattern
- [ ] Test by hitting both endpoints manually or via the dashboard UI

**Tests:**

No automated tests — the fix is a two-line call-signature correction. Verification is manual: both endpoints return data when accessed via the standard dashboard route.

**Verification:**

- [ ] `GET /api/admin/queue-history?category=queueJobHistory&activeTenantId=<id>` returns `{ result: { value: [...] } }` (not 500)
- [ ] `GET /api/admin/user-activity?category=userActivity&activeTenantId=<id>` returns `{ result: { value: [...] } }` (not 500)
- [ ] Standard dashboard route `[tenantSlug]/queueJobHistory` renders the table with data
- [ ] Standard dashboard route `[tenantSlug]/userActivity` renders the table with data
- [ ] No TypeScript errors

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Code-reviewer agent has verified this phase
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `fix(api): use correct getDataFromDb signature in admin endpoints`
- [ ] Phase marked complete

---

### Phase 4: Scope queue-management migration (planning only)

**Risk:** low
**Mode:** hil
**Type:** config
**Success criteria:** A clear scoping document (`plans/migrate-queue-management.draft.md`) exists that documents all challenges, proposed approach, and open decisions for migrating `queue-management` to config-driven UI. No code is changed in this phase.
**Commit message:** `docs(plans): add queue-management migration scoping document`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `plans/migrate-queue-management.draft.md` | Scoping document for queue-management migration |

**Steps:**

- [ ] Document the challenges that make queue-management non-trivial to migrate:
  - Nested response shape from `GET /api/admin/queue` (`{queues: [...], activeCount, available, queueNames}`) — not a flat array; standard `dataSource.getAll` expects a flat list
  - Destructive write actions (`drain`, `retry`, `remove`) — standard dashboard CRUD doesn't map to queue-specific operations
  - Live Redis polling via `useQueuePolling` (5s interval, visibility-aware) — standard `useDashboardData` has no polling primitive
  - No config file exists — would need `new-config-category` skill to scaffold one
  - Custom components (`QueueDashboard.tsx`, `QueueConfirmDialog.tsx`) that encapsulate queue-specific layout
- [ ] Outline the proposed migration approach:
  - Option A: Extend `dataSource` to support a `responseTransformer` so the nested API response can be flattened to a list before the standard table renders it — minimal custom code, stays config-driven
  - Option B: Create a config category with `dataSource.getAll` but keep `QueueDashboard.tsx` as a custom `itemsTable` renderer injected via config — reuses nav/auth machinery, keeps custom rendering
  - Option C: Leave entirely custom; accept the duplication
  - Recommend Option A or B and document the decision rationale
- [ ] Document open decisions requiring user input before implementation starts (polling strategy, action button surface, whether `QueueConfirmDialog` maps to a standard confirm pattern)
- [ ] Write the scoping document to `plans/migrate-queue-management.draft.md`

**Tests:**

No automated tests — justified because: this phase produces only a planning document; there is no executable logic to test.

**Verification:**

- [ ] `plans/migrate-queue-management.draft.md` exists and covers all three challenges listed above
- [ ] At least two migration options are documented with trade-offs
- [ ] Open decisions are enumerated with enough context for the user to decide without additional digging
- [ ] Existing `queue-management` custom page is untouched and still functional
- [ ] Hard-coded "System admin" parent stub and queue-management nav entry in `layout.tsx` are untouched

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing (or no-tests justification accepted — see above)
- [ ] Orchestrator (user) has reviewed and approved the scoping document
- [ ] Changes committed: `docs(plans): add queue-management migration scoping document`
- [ ] Phase marked complete

---

### Phase 5: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- Both `queueJobHistory` and `userActivity` load correctly in the standard dashboard table via the `[tenantSlug]/[category]` route
- Both appear in the sidebar under "System admin" via the auto-inject mechanism (no hard-coded entries remaining for them in `layout.tsx`)
- Their old custom routes (`/queue-history`, `/user-activity`) return 404
- `queue-management` custom page remains fully functional at its existing route
- A clear scoping document for queue-management migration exists in `plans/`
- No CLAUDE.md invariants are violated; no TypeScript errors; `validate_config` passes for both migrated categories

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass (no new automated tests introduced — `validate_config` is the primary gate)
- [ ] MCP `validate_config` called on `queueJobHistory` and `userActivity`
- [ ] No CLAUDE.md invariants violated
- [ ] Manual golden path: navigate sidebar → System admin → Queue History → rows render; System admin → User Activity → rows render
- [ ] Manual edge case: navigate to old custom routes (`/queue-history`, `/user-activity`) — both 404
- [ ] Manual edge case: queue-management page at its existing route still loads and polling works
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

## Documentation

| Change | Documentation location |
|---|---|
| `dataSource` field usage in `queueJobHistory` and `userActivity` configs | `apps/base-app/src/data/config/` inline comments sufficient; no README update required (dataSource field is already documented in the datasource config plan) |
| Removal of hard-coded nav entries from `layout.tsx` | Comment in `layout.tsx` near the auto-inject block noting that system-admin children are now config-driven via `navParent` |
| Queue-management scoping document | `plans/migrate-queue-management.draft.md` is self-documenting |

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | Pure config registration — no testable logic | `validate_config` is the verification gate |
| Phase 2 | Pure config registration — no testable logic | `validate_config` is the verification gate |
| Phase 3 | Planning document only — no executable logic | N/A |

No phases in this plan introduce new extractable business logic. Both migrated categories are read-only list views wired to existing, already-tested API endpoints. The `dataSource` wiring in `useDataFetcher.ts` was tested when the field was introduced. If `useDataFetcher` needs a test for the `dataSource.getAll` path and none exists, add it as a step in Phase 1 pointing to `packages/dashboard/src/__tests__/useDataFetcher.test.ts`.

## Human Summary

**What and why:** Two system-admin categories (`queueJobHistory`, `userActivity`) currently bypass the standard config-driven dashboard with hand-rolled custom pages and hard-coded sidebar entries. Since a `dataSource` field now lets configs point to custom API endpoints while reusing the standard table UI, these categories can be migrated with a two-line config change each — eliminating the custom pages and the nav duplication.

**How the phases connect:**
- Phase 0 creates the worktree.
- Phase 1 migrates `queueJobHistory`: adds `dataSource.getAll`, flips `hideFromNav`, adds `navParent`, removes the hard-coded nav entry, deletes the custom page. Fully testable end-to-end after this commit.
- Phase 2 does the same for `userActivity`, with an extra check that the deleted client-side tenant guard is covered by the server-side `requireUserWithRole`.
- Phase 3 is planning-only: documents why `queue-management` is harder (nested API response, destructive actions, Redis polling, no config file) and produces a scoping document with migration options for a future plan. No code touched.
- Phase 4 verifies the full end state: both migrated categories work, old routes 404, queue-management still runs, scoping doc exists.

**End result:** The "System admin" sidebar section has two fewer hard-coded entries; both views are config-driven and maintainable through the standard config tooling. The groundwork for migrating queue-management is documented and ready for prioritization.

**Trade-offs accepted:**
- The "System admin" parent stub in `layout.tsx` stays hard-coded for now (queue-management still needs it). Making the parent itself config-driven is a future task once all three children are migrated.
- The client-side system-tenant guard in `userActivity/page.tsx` is removed without a direct replacement in the standard route; this is acceptable because `requireUserWithRole` on the API endpoint is the authoritative access control layer. Additionally, the guard was defending the wrong call — the custom page used `useDashboardData("userActivity")` which hits `/api/getData`, not the admin endpoint. The `dataSource.getAll` path correctly targets `/api/admin/user-activity` which is independently gated.
