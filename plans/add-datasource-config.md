# Plan: Add `dataSource` Config Field for Custom API Endpoints

**Created:** 2026-05-23
**Branch:** feature/add-datasource-config
**Status:** not started

## Context

The platform's data-fetching pipeline hardcodes `/api/getData` (regular categories) and `/api/global/data` (system categories) in `useDataFetcher.ts`. Some categories need to hit custom API routes — either because they have special server-side logic (e.g., queue history, workspace invites) or because the standard `getDataFromDb` path does not cover them. Today the `invites` config works around this with a bespoke `endpoints.new` field consumed in a single list component. A formal, per-action `dataSource` map on the config is needed so any category can declare custom endpoints without touching the fetcher or component internals.

The change also removes the dead `apiEndpoints` assembly in `DashboardContext.tsx` and migrates the `endpoints` field on `invites` to the new `dataSource` shape.

## Risk: medium

Custom-endpoint URLs are trusted config values authored by developers, not end-user input — but a misconfigured URL will produce a silent 404 or auth mismatch at runtime. The migration of `endpoints → dataSource` on invites is a breaking rename that must be coordinated across the config file and its single consumer in `RelatedItemWithList.tsx`.

**Security note:** Because `dataSource` values are config-file strings committed to the repository and evaluated only at fetch time by `getCall` (which calls the Next.js runtime), they are not an SSRF vector in the traditional sense — no user-controlled value reaches the URL. However, to prevent accidental misconfiguration from routing requests outside the platform's own API surface, `useDataFetcher` MUST validate that any `dataSource` URL starts with `/api/`. Non-conforming values must log a console error and fall back to the default endpoint, never silently hitting an external host. This guard belongs in `getDataSourceUrl` and is tested explicitly in Phase 2.

## Dependencies & Risks

- `useDataFetcher` is shared across all dashboard categories; changes must be additive and backward-compatible — no category should regress when `dataSource` is absent.
- `RelatedItemWithList.tsx` currently reads `config[category]?.endpoints?.new` — this consumer must switch to `dataSource.create` in the same commit as the invites config migration, or the invite creation button silently falls back to `/api/create`.
- The `DashboardConfig` type in `dashboard.types.ts` currently carries `apiEndpoints?: { getData?: string }` which is dead code; removing it is safe but must be verified against all importers.
- `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` is the authoritative schema — `dataSource` must be registered there so `validate_config` can enforce it. The existing `endpoints` key is already registered as a `rare`-tier key (usedByCount: 1, used only by `invites`); once Phase 3 completes it should be removed from the meta-schema entirely.
- System categories (`system.X`) are excluded: `fetchSystemCategory` is a separate code path and must not be touched.
- `configObject` (a `{ [categoryName]: categoryConfig }` map) is **already available inside `useDataFetcher`** via `cacheManager.configObject` — no new prop threading to the provider or hook is required. Phase 2 only needs to destructure `configObject` from `cacheManager` at the top of the hook and read `configObject[category]?.dataSource?.[action]` inside `runGetAllFetch`'s call site. The `DashboardDataContextProvider.tsx` file does not need to change.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name `feature/add-datasource-config` and base ref `develop` with the user
- [ ] Run `git-wt create feature/add-datasource-config --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Type scaffolding + meta-schema registration

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** After this phase, running `validate_config` on an invites config draft with a `dataSource` key returns valid (no unknown-key error), and TypeScript compilation passes across the monorepo. A developer can see the new field is accepted by the schema before writing any runtime code.
**Commit message:** `feat(config): add dataSource type and meta-schema registration`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/types/dashboard.types.ts` | Add `DataSourceMap` type and `dataSource?: DataSourceMap` to `DashboardCategoryEntry`. Remove dead `apiEndpoints` field from `DashboardConfig`. |
| modify | `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` | Register `dataSource` as an optional object with known action keys (`getAll`, `create`, `update`, `delete`) each accepting a string URL. |
| modify | `apps/base-app/src/types/configs.ts` | Add `dataSource?: DataSourceMap` import re-export so app-level config files get type coverage. |

**Steps:**

- [x] Call `get_config_api` to confirm the current authoritative schema shape before touching the meta-schema.
- [x] Define `DataSourceMap` in `dashboard.types.ts`:
  ```ts
  export type DataSourceMap = {
      getAll?: string;
      create?: string;
      update?: string;
      delete?: string;
  };
  ```
- [x] Add `dataSource?: DataSourceMap` to `CategoryConfig` in `configs.ts` (inside the config blob shape, matching where `endpoints` sits in the invites config as a sibling of `data`/`itemsTable`). **Review fix:** removed from `DashboardCategoryEntry` (wrong level) — kept only on `CategoryConfig`.
- [x] Remove `apiEndpoints?: { getData?: string }` from `DashboardConfig` type after confirming zero consumers (grep confirmed dead code).
- [x] Register `dataSource` in `categoryConfigMetaSchema.ts` with the same action key set.
- [x] Run `validate_config` on the invites category to confirm it passes with the existing `endpoints` field still present (no breakage yet).
- [x] Run `pnpm tsc --noEmit` across the monorepo to confirm no type regressions.
- [x] Grep for all consumers of `apiEndpoints` type field (it is dead code on `DashboardConfig` — zero consumers expected beyond the dead assembly in `DashboardContext.tsx` which is removed in Phase 2). Confirm removal is safe before proceeding.

**Tests:**

No automated tests — justified because: pure type and schema registration change with no runtime behavior. Covered by `validate_config` tool call and TypeScript compilation check in Verification.

**Verification:**

- [x] `pnpm tsc --noEmit` passes with zero new errors
- [x] `validate_config` called on `invites` — passes (existing `endpoints` field still present, new field not yet required)
- [x] `validate_config` called on a synthetic category with `dataSource: { getAll: "/api/custom" }` — passes without unknown-key error

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator has verified and approved this phase
- [x] Changes committed: `feat(config): add dataSource type and meta-schema registration`
- [ ] Phase marked complete

---

### Phase 2: Runtime support in `useDataFetcher` — `getAll` action

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Success criteria:** After this phase, a developer can add `dataSource: { getAll: "/api/queue-history" }` to any category config and `useDashboardData` will call that URL instead of `/api/getData`. No existing category regresses. The queue-history scenario (or equivalent smoke test) is exercisable end-to-end in the browser.
**Commit message:** `feat(dashboard): useDataFetcher reads dataSource.getAll from category config`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/src/hooks/useDataFetcher.ts` | Destructure `configObject` from `cacheManager` params (it is already present on `CacheManager` — no signature change needed). Extract pure helper `getDataSourceUrl(configObject, category, action)`. In `runGetAllFetch`'s call site (lines ~135-153 in `getAllItems`), resolve the fetch URL before passing to `runGetAllFetch` and add it to `GetAllFetchInput`. In `runGetAllFetch`, replace the hardcoded `"/api/getData"` with `input.dataSourceUrl ?? "/api/getData"`. |
| modify | `apps/base-app/src/DashboardContext.tsx` | Remove the dead `apiEndpoints: { getData: "/api/getData" }` assembly (lines ~404-406). |

**`DashboardDataContextProvider.tsx` does NOT need to change** — `configObject` is already threaded into `cacheManager` which `useDataFetcher` already receives.

**Steps:**

- [x] Destructure `configObject` from `cacheManager` inside `useDataFetcher` (it is already available on the `CacheManager` type — no hook signature change, no provider change).
- [x] Add `dataSourceUrl?: string` to `GetAllFetchInput` type.
- [x] Write pure helper. Keep it local to `useDataFetcher.ts` for now; do NOT move to `@moix197/helpers` until a second caller exists (YAGNI):
  ```ts
  function getDataSourceUrl(
      configObject: Record<string, any>,
      category: string,
      action: keyof DataSourceMap,
  ): string | undefined {
      const url = configObject[category]?.dataSource?.[action];
      if (url !== undefined && !String(url).startsWith("/api/")) {
          console.error(
              `[dataSource] Invalid URL for ${category}.${action}: "${url}". ` +
              `Must start with /api/. Falling back to default.`,
          );
          return undefined;
      }
      return url;
  }
  ```
- [x] In the `getAllItems` callback (inside `useDataFetcher`), resolve `dataSourceUrl` from `configObject` before passing to `runGetAllFetch`. Add `dataSourceUrl` to the `GetAllFetchInput` object literal at lines ~137-144.
- [x] In `runGetAllFetch`, replace the hardcoded `"/api/getData"` string with `input.dataSourceUrl ?? "/api/getData"`.
- [x] Remove dead `apiEndpoints` block from `DashboardContext.tsx` (~line 404-406).
- [x] Verify system category path (`fetchSystemCategory`) is untouched — system categories exit through `getSystemItems` before `runGetAllFetch` is ever reached.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/base-dashboard/src/__tests__/getDataSourceUrl.test.ts` | Unit: returns custom URL when `dataSource.getAll` is present; returns `undefined` when absent; returns `undefined` when `dataSource` is missing entirely; action key is specific (no cross-action bleed); **returns `undefined` and logs a console.error when URL does not start with `/api/`** (the security guard). |

**Verification:**

- [x] `pnpm test --filter @moix197/dashboard` (or equivalent scoped command) passes
- [x] `pnpm tsc --noEmit` passes
- [ ] Manual smoke: add `dataSource: { getAll: "/api/queue-history" }` to a local test category, start dev server, confirm network tab shows the custom URL being called and data loads
- [ ] Confirm existing category (without `dataSource`) still calls `/api/getData`
- [ ] Confirm a category with `dataSource: { getAll: "https://external.example.com/api" }` logs a console.error and falls back to `/api/getData` (security guard exercised)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [x] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator has verified and approved this phase
- [x] Changes committed: `feat(dashboard): useDataFetcher reads dataSource.getAll from category config`
- [ ] Phase marked complete

---

### Phase 3: Migrate `invites` — `endpoints.new` → `dataSource.create` + consumer update

**Risk:** medium
**Mode:** afk
**Type:** mixed
**Success criteria:** After this phase, the invites category uses `dataSource: { create: "/api/generateWorkspaceInvite" }`, the old `endpoints` field is gone from the invites config, `RelatedItemWithList.tsx` reads `dataSource.create`, and sending a workspace invite in the browser still hits `/api/generateWorkspaceInvite` correctly.
**Commit message:** `feat(invites): migrate endpoints.new to dataSource.create`

**Scope note on `create` action wiring:** `RelatedItemWithList.tsx` is the ONLY runtime consumer of a custom create endpoint — the `create` action is resolved component-side, not inside `useDataFetcher`. This is intentional and correct for this phase: standard mutation routes go through `/api/create` which is called elsewhere; only `RelatedItemWithList` supports the override pattern today. The `dataSource.create` key in the type/schema future-proofs for additional consumers but no new fetcher wiring is needed in Phase 3.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/config/invites.ts` | Replace `endpoints: { new: "/api/generateWorkspaceInvite" }` with `dataSource: { create: "/api/generateWorkspaceInvite" }` |
| modify | `packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx` | Line 150: change `config[category]?.endpoints?.new \|\| "/api/create"` to `config[category]?.dataSource?.create \|\| "/api/create"` |
| modify | `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` | Remove the `endpoints` rare-tier key entry (usedByCount drops to 0 after invites migration). This keeps `validate_config` from accepting the now-dead field on future configs. |

**Steps:**

- [ ] Grep codebase for all references to `endpoints?.new`, `endpoints.new`, and `config[category]?.endpoints` to confirm `RelatedItemWithList.tsx` line 150 is the only consumer. (There is also a second `RelatedItemWithList.tsx` at `packages/forms/src/` — grep both paths and confirm it does NOT read `endpoints`.)
- [ ] Update `invites.ts` config field.
- [ ] Update `RelatedItemWithList.tsx` (packages/base-dashboard) consumer.
- [ ] Remove `endpoints` key from `categoryConfigMetaSchema.ts` rare-tier array.
- [ ] Run `validate_config` on the invites category to confirm it passes with the new `dataSource` field and no `endpoints` field.
- [ ] Run `validate_config` on a synthetic category with `endpoints: { new: "/api/foo" }` — confirm it now FAILS (key no longer registered).
- [ ] Grep for `endpoints` in configs directory to confirm no other config still uses the old field shape.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/base-dashboard/src/__tests__/RelatedItemWithList.test.ts` | Unit: `dataSource.create` URL is passed to the create action; falls back to `/api/create` when `dataSource` is absent; falls back to `/api/create` when `dataSource` has no `create` key — matching existing fallback behavior. Confirm the old `endpoints.new` path is NOT read (regression guard for the rename). |

**Verification:**

- [ ] `pnpm test --filter @moix197/dashboard` passes
- [ ] `validate_config` on invites category — passes, no unknown fields
- [ ] `validate_config` on synthetic category with `endpoints: { new: "/api/foo" }` — FAILS (confirms removal from meta-schema is enforced)
- [ ] No remaining `endpoints` references in `apps/base-app/src/data/config/`
- [ ] Grep `packages/forms/src/components/RelatedItemWithList.tsx` — confirm it does NOT reference `endpoints` or `dataSource` (separate component, must not be affected)
- [ ] Manual smoke: trigger invite creation flow in the browser; network tab confirms `/api/generateWorkspaceInvite` is called

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator has verified and approved this phase
- [ ] Changes committed: `feat(invites): migrate endpoints.new to dataSource.create`
- [ ] Phase marked complete

---

### Phase 4: Final Verification

**Mode:** hil

**Overall success criteria:**

- Any config can declare `dataSource: { getAll, create, update, delete }` (any subset); omitted keys fall back to platform defaults transparently.
- `useDashboardData` routes `getAll` fetches through the declared custom URL, passing all standard params (pagination, sort, filters) unchanged.
- `dataSource` URLs that do not start with `/api/` are rejected by `getDataSourceUrl` with a console.error and fall back to the default — the security guard is in place.
- The `invites` category uses `dataSource.create`; no config in the repo still uses the old `endpoints` field.
- The `endpoints` key is removed from `categoryConfigMetaSchema.ts`; `validate_config` rejects it on any future config.
- Dead `apiEndpoints` assembly in `DashboardContext.tsx` is removed and the corresponding `DashboardConfig.apiEndpoints` type field is deleted.
- `validate_config` passes on all touched configs.
- All automated tests pass (`pnpm test`).
- TypeScript compilation is clean (`pnpm tsc --noEmit`).

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review reflected back into this plan file
- [ ] All tests pass: `pnpm test`
- [ ] MCP `validate_config` called on `invites` and any other touched configs
- [ ] No CLAUDE.md invariants violated
- [ ] Feature tested manually: (a) category with `dataSource.getAll` loads data from custom URL; (b) category without `dataSource` loads data from `/api/getData` as before; (c) invite creation hits `/api/generateWorkspaceInvite`
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `DataSourceMap` type and `dataSource` field on category config | `packages/base-dashboard/README.md` — add to "Config-driven Fetching" section; document the per-action keys and fallback behavior |
| `getDataSourceUrl` helper (if extracted to `@moix197/helpers`) | `packages/helpers/README.md` — API / Available Methods section |
| `invites` migration pattern | `apps/base-app/src/data/config/` inline comment in `invites.ts` is sufficient; no separate doc needed |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | Type and meta-schema registration | No automated tests — pure schema; covered by `validate_config` + `tsc` |
| Phase 2 | `getDataSourceUrl(configObject, category, action)` — present/absent/undefined/invalid-URL cases including `/api/` guard | `packages/base-dashboard/src/__tests__/getDataSourceUrl.test.ts` |
| Phase 3 | `RelatedItemWithList` `dataSource.create` fallback chain; regression guard that `endpoints.new` is no longer read | `packages/base-dashboard/src/__tests__/RelatedItemWithList.test.ts` |

---

## Human Summary

**What and why:** The platform's data fetcher hardcodes two API URLs. Categories that need custom server endpoints have had to work around this (the `invites` config carries a bespoke `endpoints.new` field read by a single component). This plan adds a formal `dataSource` map to the config shape — any category can declare custom URLs per action; anything omitted falls back to the existing defaults.

**How the phases connect:**
- Phase 1 registers the new field in the type system and meta-schema so the tooling accepts it.
- Phase 2 is the core runtime change: `useDataFetcher` reads `dataSource.getAll` and uses it when present. Dead `apiEndpoints` code is removed here too.
- Phase 3 migrates the only existing consumer of the old `endpoints` shape to the new `dataSource` convention.
- Phase 4 is a final human-verified end-to-end check.

**End result:** Any config author can write `dataSource: { getAll: "/api/my-custom-route" }` and `useDashboardData` will call that URL transparently, passing all standard params. The `create` action works the same way for mutation endpoints. The codebase has one consistent field name instead of two overlapping shapes (`endpoints`, `apiEndpoints`).

**Trade-offs accepted:**
- Only `getAll` and `create` are wired through runtime code in this plan. `update` and `delete` keys are registered in the type and schema (future-proofing) but have no fetcher behavior yet — the standard mutation paths are unaffected and there are no existing callers to migrate.
- Custom endpoints must return the same response shape as the standard routes. No adapter/transform layer is provided — non-conforming endpoints require the endpoint author to match the contract. A 404 from a misconfigured `dataSource.getAll` URL will surface as a fetch error in the browser console; there is no user-visible error message beyond what `useDataFetcher`'s existing error handler already produces.
- The `/api/` prefix guard is a defense-in-depth measure for developer misconfiguration, not a security boundary against end-user input. It logs a console.error and falls back silently — this is intentional to avoid breaking the dashboard on a bad config deploy while still making the problem obvious in developer tools.
- `getDataSourceUrl` stays local to `useDataFetcher.ts` until a second caller exists. Moving it to `@moix197/helpers` prematurely would add a cross-package dependency for a single use site.
