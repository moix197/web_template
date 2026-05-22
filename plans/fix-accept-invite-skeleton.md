# Plan: Fix accept-invite skeleton-forever bug

**Created:** 2026-05-22
**Branch:** `fix/accept-invite-skeleton`
**Status:** complete

## Context

Users visiting `/dashboard/acceptinvite?tenantId=...&token=...` see only the dashboard skeleton — the `ConfirmationModal` that asks them to join the workspace never appears, even when authenticated. The same bug latently affects every other "global" dashboard route (any direct child of `apps/base-app/src/app/dashboard/` that does not live under `[tenantSlug]`): `dashboard/page.tsx` and `dashboard/workspaces/*`.

**Root cause** (confirmed by Phase 1 research, see also commit `0d88ef1`):

1. `acceptinvite` is whitelisted as a global route in `apps/base-app/src/DashboardContext.tsx`, so the dashboard renders with `activeTenant === null` and `activeTenantId === ""`.
2. The layout (`apps/base-app/src/app/dashboard/layout.tsx:164-169`) gates `ContentAreaSkeleton` on `userTenantsStatus.phase` (from `useCategoryStatus("userTenants", filter)`).
3. With no active tenant, `useDataFetcher.ts:117-122` early-returns from `getAllItems("userTenants", …)` **before** dispatching `FETCH_START`, because `"userTenants"` is not in the `DEFAULT_PRESERVE = ["users", "tenants"]` whitelist.
4. `useCategoryStatus` therefore returns `phase: "idle"` forever **by design** (documented chicken-and-egg, Decision 1 in `useCategoryStatus.ts`).
5. `shouldShowSkeleton` stays true forever → skeleton masks the page → modal never renders.

**Intended outcome:** invite-acceptance flow works end-to-end; the same fix unblocks every other global dashboard route.

## Risk: low

Tiny, well-scoped surface (one layout file + one new helper). The `[tenantSlug]/layout.tsx` is unaffected — it has no skeleton gate on `userTenantsStatus.phase` (only on `phase === "error"`), confirmed by research. The proposed change is purely additive on the `hasActiveTenant === false` branch (currently broken) and a no-op on the `hasActiveTenant === true` branch (currently working).

## Dependencies & Risks

- **Type import direction** — `packages/helpers` must not import from `packages/base-dashboard` (would risk circular dependency). The helper accepts narrow string-union types defined locally.
- **Behavior preservation on tenant-scoped routes** — on `[tenantSlug]/*` routes, `activeTenant?._id` is truthy, so the helper returns identically to the old inline expression. Verified by truth-table tests.
- **No data fetcher changes** — we deliberately do **not** touch `useDataFetcher`, `useCategoryStatus`, or `DEFAULT_PRESERVE`. The chicken-and-egg comment in `useCategoryStatus.ts:127-130` is explicit that returning `idle` for `tenantId=null` is the documented design. Fixing the consumer (the layout) is the correct surface.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name `fix/accept-invite-skeleton` and base ref `develop` with the user
- [ ] Run `git-wt create fix/accept-invite-skeleton --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Fix skeleton gating on global dashboard routes

**Risk:** low
**Mode:** afk
**Type:** typescript
**Success criteria:** A logged-in user visiting `/dashboard/acceptinvite?tenantId=<valid>&token=<valid>` sees the "You have been invited to a new workspace, feel like joining?" `ConfirmationModal` within the normal render time (no infinite skeleton). The unit tests for `shouldShowDashboardSkeleton` pass, covering the truth table of `(configStatus, userTenantsPhase, hasActiveTenant)`. The other global routes (`/dashboard`, `/dashboard/workspaces/new`) also render their content past the skeleton.
**Commit message:** `fix(dashboard): skip userTenants readiness gate when no active tenant`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/helpers/src/dashboardLoadingState.ts` | New pure helper `shouldShowDashboardSkeleton({ configStatus, userTenantsPhase, hasActiveTenant })`. Logic: returns true if `configStatus` is `"idle"` or `"loading"`; OR if `hasActiveTenant` is true AND `userTenantsPhase` is `"idle"`, `"loading"`, or `"invalidated"`. Pure function, no side effects. Local string-union types — no imports from `@moix197/dashboard`. |
| create | `packages/helpers/src/__tests__/dashboardLoadingState.test.ts` | Unit tests covering the truth table (see Tests section). Follows the pattern in `packages/helpers/src/__tests__/pagination.test.ts`. |
| modify | `packages/helpers/index.ts` | Add `export * from "./src/dashboardLoadingState";` before the "NOT exported" comment block (line 24). |
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Replace the inline `shouldShowSkeleton` expression (lines 164-169) with a call to `shouldShowDashboardSkeleton(...)` from `@moix197/helpers`. Pass `configStatus: configState?.status`, `userTenantsPhase: userTenantsStatus.phase`, `hasActiveTenant: !!activeTenant?._id`. |
| modify | `packages/helpers/README.md` | Add `shouldShowDashboardSkeleton` to the "API / Available Methods & Components" section with a one-line description and the input/output shape. |

**Steps:**

- [x] Create `packages/helpers/src/dashboardLoadingState.ts` exporting `shouldShowDashboardSkeleton` with local string-union types for `ConfigPhase` (`"idle" | "loading" | "success" | "error"`) and `CategoryPhase` (`"idle" | "loading" | "success" | "error" | "invalidated"`). Accept `configStatus` and `userTenantsPhase` as optional (allow `undefined` so callers can pass `configState?.status` directly). One short comment above the function explaining the `hasActiveTenant` guard — this is the non-obvious why.
- [x] Add `export * from "./src/dashboardLoadingState";` to `packages/helpers/index.ts` immediately before the "NOT exported" comment block.
- [x] Write `packages/helpers/src/__tests__/dashboardLoadingState.test.ts` covering: (a) config-loading → true regardless of tenant, (b) config-idle → true regardless of tenant, (c) tenant-scoped + userTenants-loading/idle/invalidated → true, (d) tenant-scoped + userTenants-success/error → false, (e) **no-active-tenant + userTenants-idle → false** (regression guard for this exact bug), (f) no-active-tenant + userTenants-loading → false, (g) all-success-with-tenant → false, (h) `configStatus: undefined` and `userTenantsPhase: undefined` → behavior matches documented contract.
- [x] Run tests: `pnpm --filter @moix197/helpers test -- dashboardLoadingState` (or the project's standard scoped test command) and confirm all cases pass.
- [x] Edit `apps/base-app/src/app/dashboard/layout.tsx`: import `shouldShowDashboardSkeleton` from `@moix197/helpers`, replace the inline 6-line boolean with the helper call. Verify no other call sites of the inline expression exist (`Grep "shouldShowSkeleton"` in app).
- [x] Update `packages/helpers/README.md` "API / Available Methods & Components" section.
- [x] Manual smoke check (dev server already running, or `pnpm dev`): visit `/dashboard/acceptinvite?tenantId=<existing-test-tenant>&token=<any>` while logged in. Expect the confirmation modal to render, not the skeleton. Also visit `/dashboard/<an-existing-tenant-slug>` and confirm the normal dashboard still loads (no regression). — user-verified 2026-05-22, golden path + regression both pass

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/helpers/src/__tests__/dashboardLoadingState.test.ts` | Truth-table coverage of `shouldShowDashboardSkeleton`. Specifically includes the regression case `{ configStatus: "success", userTenantsPhase: "idle", hasActiveTenant: false } → false`, which is the exact failure mode being fixed. |

Tests live in `packages/helpers/src/__tests__/` per the project's "extract testable logic into `packages/helpers`" rule. The layout itself remains thin and unit-test-free (no app-level test harness today).

**Verification:**

- [x] `pnpm --filter @moix197/helpers test` passes (all dashboardLoadingState cases green) — ran `npx vitest run packages/helpers/src/__tests__/dashboardLoadingState.test.ts`, 18/18 passed; full helpers suite 1455/1455 across 88 files
- [x] Repo-wide typecheck still passes after the layout edit (`pnpm typecheck` or equivalent) — ran `npx tsc --noEmit -p apps/base-app/tsconfig.json`, exit 0
- [x] Manual: accept-invite URL renders the ConfirmationModal (golden path) — user-verified 2026-05-22
- [x] Manual: a tenant-scoped dashboard URL (`/dashboard/<slug>`) still renders normally (regression check) — user-verified 2026-05-22
- [x] Manual: `/dashboard/workspaces/new` renders its content past the skeleton (the previously latent sibling bug is also fixed) — user-verified 2026-05-22

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (except deferred-to-Phase-2 manual smokes)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — handled by `/execute-prd` via code-reviewer subagent
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A; `/execute-prd` runs the reviewer in a clean subagent context
- [x] Code-reviewer agent has verified this phase — verdict: green
- [x] Any changes made in response to code-reviewer suggestions reflected back into this plan file — no blocking findings; nits noted, no changes required
- [x] Tests for this phase written and passing — 18/18 in `dashboardLoadingState.test.ts`
- [x] Documentation updated (see Documentation section) — `packages/helpers/README.md` updated
- [x] Orchestrator (user) has verified and approved this phase — user-verified 2026-05-22
- [x] Changes committed: `fix(dashboard): skip userTenants readiness gate when no active tenant` — commit `0cc9a38`
- [x] Phase marked complete

---

### Phase 2: Final Verification

**This phase runs after Phase 1 is complete.**
**Mode:** hil

**Overall success criteria:**

- A logged-in user can complete the invite-acceptance flow end-to-end: visit the invite URL → see the ConfirmationModal → click "Yes, I want to join" → land on the new tenant's dashboard.
- No regression on tenant-scoped dashboard routes.
- The helper's truth-table tests cover the regression case explicitly.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — dispatched via `/execute-prd` code-reviewer subagent
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A; subagent runs in clean context
- [x] Code-reviewer agent reviews the entire change end-to-end (helper purity, type safety, no circular deps, layout swap correctness, test coverage adequacy) — verdict: green; confirmed local type unions match upstream `CategoryStatus` + `ConfigState` exactly (no drift)
- [x] Any changes made in response to the final code-reviewer review reflected back into this plan file — only 2 non-blocking nits; no changes required
- [x] All tests pass (`pnpm --filter @moix197/helpers test`) — 1455/1455 across 88 files
- [x] No CLAUDE.md invariants violated (routes-and-pages-remain-thin ✓, reuse-existing-package ✓, small-focused-function ✓)
- [x] Feature tested manually:
    - [x] Golden path: invite URL → modal → click confirm → redirected to new tenant
    - [x] Edge: invalid token → modal renders, accept fails with notification, user stays on the page
    - [x] Edge: `/dashboard/workspaces/new` renders (latent sibling fix verified)
    - [x] Regression: existing tenant-scoped dashboard still loads normally (skeleton clears as before)
- [x] All phase checkboxes above are ticked

**Note — environment side-finding (deferred):** During the golden-path smoke, the browser console showed `WebSocket connection to 'ws://localhost:4001/...' failed`. Root cause: `git-wt`'s port allocator bumped `WS_PORT` to 4501 for this worktree but did NOT rewrite the URL literals `REALTIME_URL` and `NEXT_PUBLIC_REALTIME_WS_URL` (still `:4001`). Fixed in this worktree's `.env.local` by rewriting both URLs to `:4501`. Unrelated to this plan (the redirect did fire once WS was reachable; even without it, the buffered `emit` would not block `window.location.href`). Systemic fix (derive URLs from `WS_PORT` in code + add `.git-wt.json` extending `envVars`) consciously deferred — captured in auto-memory `project-gitwt-env-port-misalignment`.

## Documentation

| Change | Documentation location |
|---|---|
| New `shouldShowDashboardSkeleton` helper | `packages/helpers/README.md` — added under "API / Available Methods & Components" in Phase 1 |
| Layout consumer of the helper | No README update needed — the layout file is app-internal, not a package API |

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `shouldShowDashboardSkeleton` truth table, including the regression case `(success, idle, hasActiveTenant=false) → false` | `packages/helpers/src/__tests__/dashboardLoadingState.test.ts` |
| Phase 2 | None (manual end-to-end verification only — the unit logic is fully covered by Phase 1's tests; the integration path through React contexts has no test harness today) | n/a |

## Human Summary

**What and why.** Right now, anyone clicking an invite link goes to `/dashboard/acceptinvite?...` and just sees a loading skeleton — the "Do you want to join?" modal never shows up. The reason: the dashboard layout waits for a "is the user a member of the current tenant?" data fetch to finish, but on invite-acceptance there's no active tenant yet, so that fetch never starts, so the wait never ends. We were waiting for something that was never going to happen.

**The fix.** One small pure function (`shouldShowDashboardSkeleton`) that says "only wait on the membership fetch if there's actually a tenant to be a member of." It's wrapped in unit tests so the regression can't sneak back in. The layout file imports the helper instead of having the boolean inline. Same behavior on every existing route; the broken route (and a couple of other globally-rendered routes that had the same latent bug) starts working.

**End result.** Invite acceptance works. `/dashboard/workspaces/new` works. Everything else behaves identically. Total surface: one new file (~20 lines), one new test file, one barrel export, one layout import swap, one README line.

**Trade-off considered.** We could have alternatively pushed `"userTenants"` into `DEFAULT_PRESERVE` so the fetch dispatches on global routes too — but the comment block in `useCategoryStatus.ts` is explicit that the idle-on-null-tenant behavior is intentional ("Decision 1"). Fixing the consumer is the right surface; touching the data fetcher would be working against documented design.
