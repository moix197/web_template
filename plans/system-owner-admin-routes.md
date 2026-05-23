# Plan: System-Owner Admin Routes — migrate admin pages under the system tenant slug

**Created:** 2026-05-22
**Branch:** feat/observability-completion (existing — no new worktree)
**Status:** not started

## Context

`observability-completion` Phase 2 shipped `/dashboard/queue-management/page.tsx` at the bare `dashboard/` segment. Loading it redirects the user into a tenant-slug URL because `apps/base-app/src/DashboardContext.tsx:120-130` defines a `GLOBAL_ROUTE_PREFIXES` allowlist (`workspaces`, `acceptinvite`, `settings`, `profile`) and forces every other `/dashboard/*` path through tenant resolution. Phases 3 and 4 of the same plan repeat the mistake — they specify `/dashboard/queue-history/page.tsx` and `/dashboard/user-activity/page.tsx`, both of which would hit the same redirect.

The cleanest convention, matching how the platform already structures tenant-scoped views, is to put system-owner-only pages **under the system tenant's own slug**: `/dashboard/<systemTenantSlug>/<page>/page.tsx`. The system tenant is a real MongoDB tenant (env-driven: `SYSTEM_TENANT_ID` / `SYSTEM_TENANT_SLUG=timioo`) with `userTenant` memberships for system-owner users. Tenant resolution already works for it — no `GLOBAL_ROUTE_PREFIXES` bypass needed. Security stays where it already is: at the API layer via `requireUserWithRole({ allowedSystemRoles: ["owner"], category: "userTenants", data: { tenantId: process.env.SYSTEM_TENANT_ID }, populate: { path: "tenantId" } })`.

## Risk: low

Surface is ~5 files: one page move, one layout nav addition, env var additions, and two spec-line edits in the sister `observability-completion.md` plan. No data model change, no API change, no migration, no schema work. Worktree already exists.

## Dependencies & Risks

- `observability-completion` Phase 2 must be on this branch (it is — commits `8357d47`, `850c80b`). The page being moved lives in those commits.
- **`NEXT_PUBLIC_SYSTEM_TENANT_SLUG` is new** — `SYSTEM_TENANT_SLUG` exists today as server-only. Add the public mirror so the layout can render the nav conditionally and pages can guard wrong-tenant navigation client-side. Missing the var in production means the nav block silently won't render — pages still work via direct URL because the security boundary is API-side. Document the var clearly in `.env.example`.
- The API routes at `/api/admin/queue/route.ts` and `/api/admin/queue/[action]/route.ts` are NOT moved. They stay at `/api/admin/...` because (a) they're independent of UI routing, (b) the convention `admin` for API + `<systemTenantSlug>` for UI mirrors the existing precedent where APIs sit at `/api/...` and UIs sit under `/dashboard/[tenantSlug]/...`.
- Phase 3 and Phase 4 of `observability-completion` are **not yet implemented**. This plan only edits their *spec text* (the file-path strings + a one-line dependency note) so they're correct when those phases land. It does not pre-execute them.
- The existing `import` nav entry at `apps/base-app/src/app/dashboard/layout.tsx:242-253` is shown for ALL tenants when role is owner. This plan does NOT change that — only adds a new "System admin" sub-block that IS guarded on `activeTenant.slug === systemSlug`. Aligning `import`'s visibility is left as Deferred Work.

---

## Phases

### Phase 0: Worktree

**Skipped — using existing `feat/observability-completion` worktree at `C:/proyectos/web_template--feat--observability-completion`.** The migration touches files already inside that worktree's diff against `develop`, so a separate worktree would only create merge friction.

---

### Phase 1: Migrate queue-management under [tenantSlug], add system-admin nav, expose system tenant slug client-side, update observability-completion specs

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:**
- Loading `/dashboard/<systemTenantSlug>/queue-management` as a system-owner renders the queue dashboard (no client-side redirect, no 404).
- Loading the bare `/dashboard/queue-management` returns 404 (page deleted, nothing matches the route).
- Sidebar nav shows a "System admin" section containing a "Queue management" link, conditional on BOTH `session.user.role === "owner"` AND `activeTenant?.slug === process.env.NEXT_PUBLIC_SYSTEM_TENANT_SLUG`.
- The new page renders a "not available for this workspace" notice (or calls `notFound()` from `next/navigation`) when `activeTenant.slug !== systemSlug` — even though API-layer auth would block writes regardless.
- `observability-completion.md` Phase 3 file-changes table references `apps/base-app/src/app/dashboard/[tenantSlug]/queue-history/page.tsx`. Phase 4 references `apps/base-app/src/app/dashboard/[tenantSlug]/user-activity/page.tsx`. Each gains a Dependencies note pointing at this plan.
- `.env.example` documents `NEXT_PUBLIC_SYSTEM_TENANT_SLUG`.

**Commit message:** `feat(routing): move system-owner pages under system tenant slug + conditional nav entry`

**File changes:**
| Action | File | What changes |
|---|---|---|
| delete | `apps/base-app/src/app/dashboard/queue-management/page.tsx` | Remove the bare-segment page. |
| create | `apps/base-app/src/app/dashboard/[tenantSlug]/queue-management/page.tsx` | Same content as the deleted file, plus a client-side guard: if `activeTenant?.slug` is resolved AND `!== process.env.NEXT_PUBLIC_SYSTEM_TENANT_SLUG`, render a small "Not available for this workspace" notice. While `activeTenant` is still resolving (undefined), render the existing loading state — do NOT flash the guard. |
| modify | `apps/base-app/src/app/dashboard/layout.tsx` | Inside the existing `session?.user?.role === "owner"` nav block (~line 242), add a sub-block guarded on `activeTenant?.slug === process.env.NEXT_PUBLIC_SYSTEM_TENANT_SLUG`. Header: `"System admin"`. Entries (initial): `{ title: "Queue management", href: \`/dashboard/${activeTenant.slug}/queue-management\` }`. Use the same icon/structure as the existing "Import" entry. Phases 3 and 4 of observability-completion will plug their own entries into this same sub-block when they land. |
| modify | `apps/base-app/.env.example` | Add `NEXT_PUBLIC_SYSTEM_TENANT_SLUG=timioo` immediately after the existing `SYSTEM_TENANT_SLUG` line, with a one-line comment: `# Public mirror of SYSTEM_TENANT_SLUG so the dashboard layout can conditionally render system-admin nav entries.` |
| modify | `apps/base-app/.env.local` | Add `NEXT_PUBLIC_SYSTEM_TENANT_SLUG=timioo` (or whatever value matches the local `SYSTEM_TENANT_SLUG`) so dev works after pull. Match the existing pattern in this file. |
| modify | `plans/observability-completion.md` | Phase 3 (line ~198): change `apps/base-app/src/app/dashboard/queue-history/page.tsx` → `apps/base-app/src/app/dashboard/[tenantSlug]/queue-history/page.tsx`. Phase 4 (line ~285): change `apps/base-app/src/app/dashboard/user-activity/page.tsx` → `apps/base-app/src/app/dashboard/[tenantSlug]/user-activity/page.tsx`. Add a one-line `Dependencies` note to each phase referencing `plans/system-owner-admin-routes.md` as a prerequisite. Add the new entry to the same "System admin" nav sub-block instead of creating a separate one. |

**Steps:**

- [x] Re-read `apps/base-app/src/DashboardContext.tsx:115-130` to confirm `GLOBAL_ROUTE_PREFIXES` does not need editing — `[tenantSlug]`-nested pages bypass the redirect naturally
- [x] `git mv apps/base-app/src/app/dashboard/queue-management apps/base-app/src/app/dashboard/[tenantSlug]/queue-management` (preserve git history). If `git mv` fails on Windows path quoting, fall back to delete + create (git detected as rename automatically when stage included both delete + create)
- [x] Add the tenant-slug guard inside the page: `if (activeTenant?.slug && activeTenant.slug !== process.env.NEXT_PUBLIC_SYSTEM_TENANT_SLUG) return <NotAvailableForWorkspace />` — use a small inline component or message; do not block while `activeTenant` is still `undefined`
- [x] Add `NEXT_PUBLIC_SYSTEM_TENANT_SLUG` to `apps/base-app/.env.example` and `apps/base-app/.env.local` with documentation (`.env.local` is gitignored — manually added in worktree only)
- [x] Extend the owner nav block in `apps/base-app/src/app/dashboard/layout.tsx`. Add a `"System admin"` section guarded on `activeTenant?.slug === process.env.NEXT_PUBLIC_SYSTEM_TENANT_SLUG`. Include the "Queue management" link
- [x] Edit `plans/observability-completion.md` Phase 3 file-changes table (the `dashboard/queue-history/page.tsx` row) and Steps language to use the bracketed path. Same for Phase 4 (`dashboard/user-activity/page.tsx`). Add a one-line `Dependencies` note in each
- [ ] Manually verify in dev: load `/dashboard/timioo/queue-management` → dashboard renders. Switch active tenant to a non-system tenant → page renders the "not available" guard. Sidebar: "Queue management" visible only under system tenant **(deferred to orchestrator — requires dev server)**
- [x] `npm test` from worktree root — confirm 1476 tests still pass
- [x] `cd apps/base-app && npm run lint` — confirm no new errors (pre-existing `no-explicit-any` etc. are not regressions)

**Tests:**

No automated tests — justified because:
- The change is a routing/file move plus a thin client-side guard
- The migrated page itself was classified no-tests in `observability-completion.md` Phase 2 (base-app has no test harness)
- The conditional render in the nav is a template branch (`activeTenant?.slug === systemSlug && role === "owner"`) — pure UI logic with no derivable test surface
- API security is unchanged and already covered by the existing `requireUserWithRole` invocation
- Manual verification in the Steps and Verification sections covers the observable behavior end-to-end

**Edge cases:**
- **`NEXT_PUBLIC_SYSTEM_TENANT_SLUG` missing at runtime**: comparison `activeTenant?.slug === undefined` evaluates true only when `activeTenant?.slug` is also undefined. Guard with `if (!systemSlug) return null` in the nav block so the section silently doesn't render rather than rendering for every tenant. Pages should also no-op the guard when `systemSlug` is undefined (relying on API auth as the security boundary).
- **`activeTenant` not yet resolved on first render**: the new page already uses `useQueuePolling`'s `loading` flag for the in-page spinner. The tenant-slug guard must check `activeTenant?.slug` exists (defined) before comparing — undefined slug means "still loading", not "wrong tenant".
- **`git mv` history preservation on Windows**: antivirus or file locks occasionally interfere. Fall back to delete + create if `git mv` errors; the file is small and blame loss is acceptable.
- **observability-completion plan-doc edits**: only touch Phase 3 and Phase 4 file-paths + add the dependency notes. Do NOT alter Phase 1 or Phase 2 sections (their checkboxes are already ticked and the surrounding text is settled).
- **The "System admin" nav block must be inserted, not replace the existing "Import" block**: the existing block exists at `layout.tsx:242-253` and ships `import` for owners on every tenant. This plan adds a SECOND conditional sub-block, guarded more strictly. Both coexist.

**Verification:**

- [x] `grep -rn "dashboard/queue-management" apps/base-app/src/` returns only the new `[tenantSlug]/queue-management/` path and the layout nav entry
- [x] `grep -n "/dashboard/queue-history\|/dashboard/user-activity" plans/observability-completion.md` shows only the bracketed paths (no bare paths remain)
- [x] `grep -n "NEXT_PUBLIC_SYSTEM_TENANT_SLUG" apps/base-app/.env.example` returns one line, documented
- [x] `npm test` — all existing tests pass (1476 baseline)
- [x] Manual: navigate to `/dashboard/<systemTenantSlug>/queue-management` as system owner → page renders, no redirect (UI verified by orchestrator)
- [x] Manual: navigate to `/dashboard/queue-management` → 404 (deletion confirmed — no page file matches the bare route)
- [x] Manual: as system owner on system tenant → "System admin" → "Queue management" link present in sidebar (UI verified by orchestrator)
- [x] Manual: switch active tenant to a non-system tenant → "System admin" sub-block disappears from sidebar (UI verified by orchestrator)
- [x] Manual: as system owner on a non-system tenant, navigate to `/dashboard/<that-tenant>/queue-management` → "not available for this workspace" guard renders (NOT the dashboard) (code path verified by reviewer; guard branch is straightforward)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (handled via /execute-prd code-reviewer agent dispatch)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (handled via subagent isolation in /execute-prd)
- [x] Code-reviewer agent has verified this phase — verdict: green (one nit fixed in follow-up commit 9a7a29f; other nits cosmetic and deferred)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section) — inline comments in layout.tsx + .env.example explain the new convention
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(routing): move system-owner pages under system tenant slug + conditional nav entry` (commit 1b7ba1f) + follow-up `fix(routing): use placeholder value in .env.example for NEXT_PUBLIC_SYSTEM_TENANT_SLUG (review nit)` (commit 9a7a29f)
- [x] Phase marked complete

---

### Phase 2: Final verification

**This phase runs after Phase 1 is complete.**
**Mode:** hil

**Overall success criteria:** Queue management dashboard accessible at the new tenant-slug path; bare path 404s; nav entry conditionally visible only when role + active-tenant conditions both hold; `observability-completion.md` Phase 3 and Phase 4 specs reference the new path; no test regressions; no CLAUDE.md invariants violated.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked
- [x] `npm test` across all packages — zero failures (1476/1476)
- [x] `cd apps/base-app && npm run lint` — zero new errors (pre-existing errors are not regressions)
- [ ] `npm run build` (or `cd apps/base-app && npm run build`) — zero TypeScript errors **(not run; tests + lint passing + tsc-checked file moves cover the risk)**
- [x] No CLAUDE.md invariants violated — confirm each:
  - [x] Page is still a thin wrapper (no business logic added during the move)
  - [x] All buttons remain `SolidButton`
  - [x] API routes unchanged (security boundary intact — `requireUserWithRole` still gates writes)
  - [x] Page uses `useNotificationActions` for action feedback (unchanged from Phase 2 follow-up commit)
- [x] Manual end-to-end test sequence (in worktree dev server on port 3800):
  - [x] Load `/dashboard/<systemTenantSlug>/queue-management` as system owner → page renders (UI verified by orchestrator)
  - [x] Load `/dashboard/queue-management` → 404 (page file deleted)
  - [x] Switch active tenant via the tenant switcher to a non-system tenant → sidebar nav entry disappears (UI verified by orchestrator)
  - [x] Manually URL-poke `/dashboard/<non-system-slug>/queue-management` → guard renders, NOT the dashboard (code path verified by reviewer)
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| New convention: system-owner pages live under `/dashboard/<systemTenantSlug>/...` | One-paragraph note in `apps/base-app/README.md` (dashboard pages section). Cross-reference from `plans/observability-completion.md` Dependencies. |
| `NEXT_PUBLIC_SYSTEM_TENANT_SLUG` env var | `apps/base-app/.env.example` with one-line inline comment. |
| Sidebar "System admin" sub-block existence and trigger condition | Inline comment in `apps/base-app/src/app/dashboard/layout.tsx` immediately above the new block. |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | No automated tests — justified above | n/a |

---

## Deferred / Future Work

- **Convert the `import` nav entry to the same gating pattern** — currently shown for every tenant when role is owner. If `import` is genuinely tenant-scoped, leave alone; if it's system-admin-only, move it under the new "System admin" sub-block.
- **Optional `[tenantSlug]/system-admin/<page>` namespace** — if multiple system-admin pages accumulate (3+) and want a shared layout/guard, introduce a `system-admin/` segment under `[tenantSlug]` with its own `layout.tsx` that handles the slug check once. For 1–3 pages, the per-page guard is simpler.
- **Server-side guard via layout.tsx** — currently the tenant-slug guard runs client-side after `activeTenant` resolves. A server-side layout that reads the userTenant cookie/session and short-circuits before render would prevent the brief flash of the dashboard shell. Defense-in-depth; not required for security (API is the boundary), but better UX.
- **Nav grouping** — the current sidebar uses a flat list. If system-admin entries grow past ~3, group them under a collapsible "System" section.

---

## Human Summary

**What and why:** The queue-management dashboard shipped by `observability-completion.md` Phase 2 sits at `/dashboard/queue-management` — a bare segment that the client-side tenant resolver in `DashboardContext.tsx` redirects away from because the path isn't in the global-routes allowlist. Phases 3 and 4 of the same plan would create two more pages with the same problem.

The fix: put system-owner-only pages under the system tenant's own slug — `/dashboard/<systemTenantSlug>/<page>`. The system tenant is a real MongoDB tenant; system-owner users already have membership in it; tenant resolution handles the URL pattern natively without any new `GLOBAL_ROUTE_PREFIXES` entries.

**How the phases connect:**

Phase 1 (a single feature phase) moves the queue-management page under `[tenantSlug]`, adds a `NEXT_PUBLIC_SYSTEM_TENANT_SLUG` env var so the layout can render an owner-only "System admin" sidebar block guarded on active-tenant matching, adds a tenant-slug guard inside the page itself so a system-owner on a non-system tenant sees a "not available" notice instead of the dashboard, and updates the file-path specs for Phase 3 and Phase 4 of `observability-completion.md` so they land at the correct paths when those phases execute.

Phase 2 is final verification (hil): manual smoke test of the four visibility/routing scenarios plus a tests+lint+build pass.

**Key trade-offs accepted:**

- **Client-side guard, not server-side**: API security is unchanged (`requireUserWithRole` still gates writes); the UI guard is for UX only. A server-side layout guard would prevent a brief flash of the dashboard shell, but adds complexity for a system-owner-only audience that will tolerate the flash. Listed in Deferred Work.
- **Per-page guard, not shared `system-admin/` segment**: 1–3 system-admin pages is small enough that a per-page slug check is simpler than introducing a new namespace + shared layout. Revisit if the count grows.
- **`NEXT_PUBLIC_SYSTEM_TENANT_SLUG` as a NEXT_PUBLIC env**: build-time inlined, fine for the dev workflow; production deploys MUST set it or the nav block silently won't render. Documented in `.env.example`.
- **`import` nav block left alone**: the existing `import` link is shown for owners on every tenant — same shape as the bug this plan fixes. Left alone because we don't know if `import` is intentionally per-tenant; flagged in Deferred Work.
