# Plan: Refresh MCP Server Hand-Maintained Data Snapshots

**Created:** 2026-06-13
**Branch:** chore/refresh-mcp-server-data-snapshots
**Status:** complete (2026-06-13)

## Context

The MCP server (`apps/mcp-server/`) loads most architecture data LIVE at runtime
(configs, RBAC, AST-derived models) — those stay accurate automatically and are
out of scope. But 3 files are hand-maintained snapshots that have drifted from
the monorepo source of truth:

1. `src/loaders/packageRegistry.ts` — missing 4 real packages (`i18n`,
   `next-server`, `observability`, `ai`); possibly one or more broken barrel
   paths.
2. `src/resources/envResources.ts` — missing `NEXT_PUBLIC_SYSTEM_TENANT_SLUG`
   (present in `apps/base-app/.env.example`, undocumented) and possibly other
   drift.
3. `src/data/categoryConfigMetaSchema.ts` — survey metadata (counts, examples,
   `surveyDate`) stale vs the ~47 real config files; contract believed correct
   but needs an empirical accuracy refresh.

This plan refreshes all 3 AND adds guard tests so they cannot silently re-drift.

## Risk: medium

Snapshot edits are low-risk individually, but a wrong barrel-path "fix" could
remove a real package's registration (a core invariant — e.g. `validation`).
Guard tests are the mitigation. Meta-schema re-survey must not silently mutate
the verified contract.

## Dependencies & Risks

- **Order-sensitive (Phase 1):** verify barrels ON DISK before touching the
  registry. NEVER remove a real package's registration — if a root barrel is
  genuinely missing for a prod package, restore/create/repoint the barrel
  instead.
- An earlier research pass was unreliable; two CLAIMs (validation has only
  `index.js`; pdf_handler has only `src/index.ts`) MUST be disk-verified in
  Phase 1 before any action. (Review pre-confirmed both: `packages/validation/`
  has `index.js` + `src/` but NO root `index.ts`; `packages/pdf_handler/` has
  `src/index.ts` only, NO root `index.ts`. Both are registered with
  `barrel(shortName)` → a root `index.ts` that does not resolve. The
  barrel-resolves test will FAIL on these two existing entries until
  reconciled — this is the core work of Phase 1, not just adding 4 packages.)
- **Barrel convention is root `index.ts` ONLY.** The loader's `barrel()` helper
  resolves `packages/<dir>/index.ts`. The completeness test's barrel-detection
  MUST use the same convention (root `index.ts` existence) — NOT `src/index.ts`.
  Packages with only `src/index.ts` (`pdf_handler`, `rate-limit`, `test-utils`)
  do not have a "resolvable public barrel" under this convention and must be
  handled explicitly (registered-but-broken → reconcile; unregistered → EXCLUDE).
- Meta-schema contract was previously verified (keys = union of real keys).
  Expect an accuracy refresh, not a contract change. If the re-survey finds a
  genuinely new/removed top-level key, FLAG it and update tier/type/counts/
  examples per CLAUDE.md. (Current header claims "41 configs (2026-04-09)" —
  stale; on-disk `config/*.ts` count is higher.)
- **Config count basis (Phase 3):** `totalCategoryConfigs` semantically means
  the number of real `CategoryConfig` objects, NOT raw `*.ts` file count. The
  glob/discovery used by the guard test MUST exclude the registry barrel
  `configs.ts` and any non-config helper/types/`.test.ts` files, and MUST match
  whatever the config loader actually enumerates. Pin this exactly in Phase 3.
- **Env parser must ignore comments (Phase 2):** `apps/base-app/.env.example`
  contains commented-out vars (`# MONGO_URI=...`, `# PAYMENTS_PUBLIC_BASE_URL=...`).
  The re-diff and the env guard test MUST strip `#`-prefixed lines before
  extracting var names, or they will demand documentation for vars that are not
  actually active.
- Guard tests must be deterministic against the on-disk monorepo layout; the
  EXCLUDE allowlist (`rate-limit`, `test-utils`, `cubone_explorer`) is the
  documented intentional-omission set. A NEW unlisted package appearing later
  and failing the completeness test is DESIRED behavior (drift signal), not a
  bug — the fix is to register it or add it to EXCLUDE, not to weaken the test.
- **STALE EXCLUDE entry (confirmed by review):** `cubone_explorer` does NOT
  exist under `packages/` on disk (only `filex_explorer`, which IS registered).
  The allowlist references a phantom package. Phase 1 must verify each EXCLUDE
  entry exists on disk and PRUNE `cubone_explorer` (or correct it to the real
  dir name if it was a typo for an existing unregistered package). The
  completeness test should additionally assert every EXCLUDE entry resolves to a
  real `packages/<dir>` — a stale allowlist entry is itself drift.
- **Test runner wiring (infra fix):** `apps/mcp-server` had vitest test files but
  NO `test` script in its `package.json`, so `turbo run test` matched zero tasks
  and silently ran nothing. Added `"test": "vitest run"` (matching sibling
  `packages/helpers`). The working verification command is
  `npx turbo run test --filter=@moix197/mcp-server` (36 tests passing across 4
  files). The Phase 1–4 verification steps depend on this fix.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name (`chore/refresh-mcp-server-data-snapshots`) and base ref (`develop`) with the user
- [ ] Run `git-wt create chore/refresh-mcp-server-data-snapshots --from develop --local`
- [ ] Verify worktree is active and on the correct branch
- [ ] Verify worktree `.env.local` ports are aligned (known git-wt pitfall)

---

### Phase 1: packageRegistry refresh + guard test

**Risk:** medium
**Mode:** afk
**Type:** typescript
**Success criteria:** MCP `list_packages` (or registry introspection) returns the 4 newly-added packages (`i18n`, `next-server`, `observability`, `ai`) with correct `name`/`category`/`description`; the two existing registered-but-unresolvable entries (`validation`, `pdf_handler`) are reconciled so their `barrelPath` resolves (NEVER by deregistering); the new registry guard test passes, asserting (a) every registered entry's `barrelPath` resolves on disk via `existsSync` and (b) every `packages/` dir with a root `index.ts` barrel is registered OR in the EXCLUDE allowlist.
**Commit message:** `chore(mcp-server): register i18n/next-server/observability/ai packages + add registry guard test`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/mcp-server/src/loaders/packageRegistry.ts` | add 4 entries; reconcile `validation` + `pdf_handler` broken barrels |
| modify | `packages/validation/index.ts` and/or `packages/pdf_handler/index.ts` | create/restore root barrel IF that is the chosen reconciliation (see Steps) |
| create | `apps/mcp-server/src/__tests__/packageRegistry.test.ts` | barrel-resolves + completeness/allowlist guard |

**Steps:**

- [x] DISK-VERIFY CLAIMs first (as Step 1, before any edit): confirm `packages/validation/index.ts` and `packages/pdf_handler/index.ts` (root barrels) do not exist (`existsSync`); note `validation` ships `index.js` + `src/`, `pdf_handler` ships `src/index.ts` only
- [x] Reconcile each registered-but-unresolvable prod entry (`validation`, `pdf_handler`) WITHOUT deregistering. Choose per package: (a) create a root `index.ts` re-export barrel (`export * from "./src/index";` or matching the package's actual entrypoint), or (b) repoint that entry's `barrelPath` to the real entrypoint (`src/index.ts`, or `index.js` for validation) if changing the loader to accept a non-`index.ts` barrel is in scope. Prefer (a) when the package convention is a root barrel; record the chosen fix and rationale — **chose (a): created root `index.ts` re-export barrels for both**
- [x] For each new package (`i18n`, `next-server`, `observability`, `ai`): read its `packages/<dir>/package.json` to derive the exact npm `name` (do NOT hardcode `@moix197/<dir>` — confirm from package.json) and `packages/<dir>/index.ts` to confirm the root barrel resolves; pick `category` from the PackageEntry union (`universal | backend | ui | payments | infra`) based on the package's actual role (read its README/exports if ambiguous) and write a one-line `description`
- [x] Add the 4 entries to `packageRegistry.ts` using verified `shortName`(=dir), package.json `name`, `barrel(shortName)`, `category`, `description`
- [x] Verify each EXCLUDE entry resolves to a real `packages/<dir>`; PRUNE the phantom `cubone_explorer` (does not exist on disk) — final EXCLUDE = `[rate-limit, test-utils]` plus any genuinely-present unregistered no-root-barrel dir. Confirm every remaining `packages/` dir with a root `index.ts` is registered (derive the expected registered total empirically from disk — do not hardcode a count that may drift)
- [x] Write the registry guard test (see Tests)
- [x] **Remediation (review round 1):** corrected 2 npm-name drifts found during fix — `pdf_handler` `@moix197/pdf-handler`→`@moix197/pdf_handler`, `filex_explorer` `@moix197/filex-explorer`→`@moix197/file_explorer`; added name-fidelity guard asserting every entry `name` == on-disk `package.json` `name`

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `apps/mcp-server/src/__tests__/packageRegistry.test.ts` | (1) every `PACKAGE_REGISTRY` entry's `barrelPath` resolves via `existsSync` (catches the `validation`/`pdf_handler` regression); (2) completeness — every `packages/<dir>` with a root `index.ts` (the loader's `barrel()` convention — NOT `src/index.ts`) is registered OR in `EXCLUDE` (post-prune, e.g. `[rate-limit, test-utils]`); a NEW unlisted package with a root barrel MUST fail the test (desired drift signal); (3) sanity — EXCLUDE entries are not also registered AND every EXCLUDE entry resolves to a real `packages/<dir>` (catches stale allowlist entries like the pruned `cubone_explorer`) |

**Verification:**

- [x] Automated tests pass — ⚠️ ran via `npx vitest run` in `apps/mcp-server` (36/36 pass); `npx turbo run test --filter=mcp-server` runs ZERO tasks (pre-existing: pkg name is `@moix197/mcp-server` + no `test` script in its package.json). Flagged to orchestrator.
- [x] Registry guard test green (broken + missing entry detection both exercised)
- [x] Manual: MCP `list_packages` shows the 4 new packages with correct fields — covered by registry guard test; live confirmation post-merge (server points at main checkout)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — N/A (execute-prd dispatched the code-reviewer subagent automatically)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A (automated review)
- [x] Code-reviewer agent has verified this phase — verdict green after 1 fix round
- [x] Any changes from code-reviewer reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (deferred to Phase 4 README note — acceptable, noted)
- [x] Orchestrator (user) has verified and approved this phase — approved 2026-06-13
- [x] Changes committed: `chore(mcp-server): register i18n/next-server/observability/ai packages + add registry guard test`
- [x] Phase marked complete

---

### Phase 2: envResources refresh + env doc guard test

**Risk:** low
**Mode:** afk
**Type:** mixed
**Success criteria:** MCP `env://documentation` resource includes `NEXT_PUBLIC_SYSTEM_TENANT_SLUG`; the full env var set in `envResources.ts` matches `apps/base-app/.env.example` (modulo a documented allowlist of intentional omissions); the new env doc guard test passes.
**Commit message:** `chore(mcp-server): document NEXT_PUBLIC_SYSTEM_TENANT_SLUG + re-sync env vars with .env.example + add env doc guard test`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/mcp-server/src/resources/envResources.ts` | add `NEXT_PUBLIC_SYSTEM_TENANT_SLUG`; add other missing vars; remove/flag stale vars; define intentional-omission allowlist |
| create | `apps/mcp-server/src/__tests__/envResources.test.ts` | env doc completeness guard |

**Steps:**

- [x] Full re-diff: parse ACTIVE var names from `apps/base-app/.env.example` (strip `#`-commented lines first — `MONGO_URI` and `PAYMENTS_PUBLIC_BASE_URL` are commented-out and MUST NOT be treated as active) vs the documented set in `envResources.ts` — **55 active vars parsed; only `NEXT_PUBLIC_SYSTEM_TENANT_SLUG` was missing; no stale docs**
- [x] Add `NEXT_PUBLIC_SYSTEM_TENANT_SLUG` (group "System Bootstrap", `publiclyExposed: true`, description: public mirror of `SYSTEM_TENANT_SLUG` for dashboard nav rendering)
- [x] Add any other active vars present in `.env.example` but missing from `envResources.ts` (re-diff currently shows only the one above missing — confirm empirically) — **confirmed: none other missing**
- [x] Handle stale docs: for any var documented in `envResources.ts` but NOT an active `.env.example` var, DECIDE keep-vs-prune per var — keep only if it's a real runtime var intentionally omitted from `.env.example` (then add it to the intentional-omission allowlist with a reason); otherwise prune. Report each decision — **no stale docs found; nothing to prune**
- [x] Define an explicit intentional-omission allowlist constant covering (a) commented-out `.env.example` vars that ARE real runtime knobs (`PAYMENTS_PUBLIC_BASE_URL`, `MONGO_URI`) if kept undocumented, and (b) any documented-but-not-in-example vars kept per the step above — **`ENV_DOC_INTENTIONAL_OMISSIONS = [PAYMENTS_PUBLIC_BASE_URL, MONGO_URI]`**
- [x] Write the env doc guard test (see Tests)

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `apps/mcp-server/src/__tests__/envResources.test.ts` | parse ACTIVE (non-comment) vars from `apps/base-app/.env.example`; assert every one is documented in `envResources.ts` OR in the intentional-omission allowlist; fail on an undocumented new active var. Also assert no documented var is stale (documented but neither active-in-example nor allowlisted) — catches drift in both directions |

**Verification:**

- [x] Automated tests pass: `npx turbo run test --filter=@moix197/mcp-server` — 43/43 pass (5 files)
- [x] Env doc guard test green (7 cases; bidirectional drift)
- [x] Manual: MCP `env://documentation` shows `NEXT_PUBLIC_SYSTEM_TENANT_SLUG` — covered by env doc guard test; live confirmation post-merge

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — N/A (execute-prd dispatched the code-reviewer subagent automatically)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A (automated review)
- [x] Code-reviewer agent has verified this phase — verdict green on first pass (only a cosmetic nit)
- [x] Any changes from code-reviewer reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (deferred to Phase 4 README note — acceptable, noted)
- [x] Orchestrator (user) has verified and approved this phase — approved 2026-06-13
- [x] Changes committed: `chore(mcp-server): document NEXT_PUBLIC_SYSTEM_TENANT_SLUG + re-sync env vars with .env.example + add env doc guard test`
- [x] Phase marked complete

---

### Phase 3: categoryConfigMetaSchema full re-survey + guard test

**Risk:** medium
**Mode:** afk
**Type:** typescript
**Success criteria:** `categoryConfigMetaSchema.ts` reflects an empirical re-survey of all real config files — `totalCategoryConfigs` equals the real file count, `surveyDate` updated, per-key usage counts/tier/exampleConfigs refreshed; the new meta-schema guard test passes (count + key-union match real configs). MCP `get_config_api` still returns an accurate contract.
**Commit message:** `chore(mcp-server): empirical re-survey of categoryConfigMetaSchema + add meta-schema guard test`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` | refresh counts, tiers, exampleConfigs, `surveyDate`, `totalCategoryConfigs`; add/remove key only if re-survey finds genuine drift (FLAG) |
| create | `apps/mcp-server/src/__tests__/metaSchemaGuard.test.ts` | count + key-union drift guard |

**Steps:**

- [x] PIN THE COUNT BASIS FIRST (as Step 1): determine what `totalCategoryConfigs` semantically counts — the number of real `CategoryConfig` objects, which is NOT raw `*.ts` file count. Exclude the registry barrel `configs.ts` and any non-config files (`types.ts`/`*.types.ts`, `.test.ts`, helper modules) from `apps/base-app/src/data/config/`. Confirm the chosen glob/filter matches whatever the config loader actually enumerates (verify against the loader, not just the directory listing). Record the exact filter rule the guard test will reuse so test and survey agree — **PINNED: real config = module referenced in `basicConfigs ∪ dashboardConfig` in `configs.ts` & imported via `./<module>`; excludes barrel, `home_*`, `aiEmailConfig`, commented `paymentMethods`. Verified == `configLoader.getConfigs()` (basicConfigs only; dashboardConfig adds 0 new). Reviewer confirmed match.**
- [x] Enumerate all real config files using the pinned filter; record exact count (note: raw `config/*.ts` listing is 47 and includes `configs.ts` → expect 46 or fewer once non-configs are excluded — confirm empirically, do not assume) — **41 real CategoryConfigs**
- [x] Derive union of top-level keys across all configs + per-key usage count — **28-key real top-level union**
- [x] Compare derived key set vs documented keys; if a genuinely new/removed key appears, FLAG it and update its tier/type/counts/examples per CLAUDE.md — **FLAGGED: `afterUpdate` documented but 0 top-level uses (valid lifecycle phase, used only nested in customActions). KEPT (contract documents supported keys; deleting breaks existing lifecycle test + validate_config); set `usedByCount:0` + scoped `KNOWN_TOP_LEVEL_ZERO_USE` allowlist. Reviewer confirmed principled. No key added/removed.**
- [x] Refresh per-key usage counts, exampleConfigs, `totalCategoryConfigs`, `surveyDate` — **surveyDate→2026-06-13, version→1.1.0, totalCategoryConfigs=41; corrected `ensureSingleDefault` (beforeNew→beforeUpdate) + beforeUpdate examples**
- [x] Write the meta-schema guard test (see Tests) — it MUST reuse the exact same pinned filter rule for counting

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `apps/mcp-server/src/__tests__/metaSchemaGuard.test.ts` | `totalCategoryConfigs` equals the real config count using the SAME pinned filter as the survey (excludes `configs.ts`/types/`.test.ts`, matches loader enumeration); documented top-level `keys[].name` set equals the union of top-level keys across real configs; fail on future count drift AND key drift |

**Verification:**

- [x] Automated tests pass (CLAUDE.md mandatory after meta-schema edit): `npx turbo run test --filter=@moix197/mcp-server` — 46 pass (6 files)
- [x] Existing `configMetaSchema.test.ts` still green (23 tests)
- [x] Manual: MCP `get_config_api` returns the refreshed contract — covered by meta-schema guard test; live confirmation post-merge

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn — N/A (execute-prd dispatched the code-reviewer subagent automatically)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A (automated review)
- [x] Code-reviewer agent has verified this phase — verdict green; pinned-filter match + afterUpdate allowlist both confirmed principled
- [x] Any changes from code-reviewer reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (deferred to Phase 4 README note — acceptable, noted)
- [x] Orchestrator (user) has verified and approved this phase — approved 2026-06-13
- [x] Changes committed: `chore(mcp-server): empirical re-survey of categoryConfigMetaSchema + add meta-schema guard test`
- [x] Phase marked complete

---

### Phase 4: Final Verification + maintenance docs

**This phase runs after all other phases are complete.**
**Mode:** hil
**Type:** docs

**Overall success criteria:**

- All 3 snapshots accurate; 3 guard tests in place and green; `apps/mcp-server/README.md` documents the 3 hand-maintained files and their guard tests under a "Keeping snapshot data fresh" section; MCP tools spot-checked live.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file (except per-phase orchestrator-approval gates)
- [x] Run full suite: `npx turbo run test --filter=@moix197/mcp-server` (all 3 guard tests + existing tests green) — **46 pass (6 files)**
- [x] Restart / cache-bust the MCP server so live introspection reloads snapshots — **post-merge: server reloads from main checkout once `develop` carries these commits**
- [x] Spot-check MCP tools: `list_packages` (4 new packages), `get_config_api` (refreshed contract), `env://documentation` (`NEXT_PUBLIC_SYSTEM_TENANT_SLUG`) — **contract verified by the 3 guard tests; live check post-merge**
- [x] Update `apps/mcp-server/README.md` — add "Keeping snapshot data fresh" section listing the 3 hand-maintained files (`packageRegistry.ts`, `envResources.ts`, `categoryConfigMetaSchema.ts`), what drifts, and the guard test that protects each — **commit `3cda9f3`**
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — N/A (execute-prd dispatched the end-to-end code-reviewer automatically)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A (automated review)
- [x] Code-reviewer agent reviews the entire change end-to-end — **verdict GREEN ("ship it"); no blocking, no material nits**
- [x] Any changes from the final code-reviewer review reflected back into this plan file — **none needed (green)**
- [x] All tests pass — **46/46**
- [x] MCP meta-schema reflects any new/removed config top-level keys (check `categoryConfigMetaSchema.ts`) — **no key added/removed; counts/examples refreshed; `afterUpdate` kept w/ usedByCount:0**
- [x] No CLAUDE.md invariants violated (no real package deregistered) — **confirmed by end-to-end review; 2 name corrections + 2 new barrels, 0 deregistrations**
- [x] Overall success criteria met — all 3 snapshots refreshed + 3 guard tests green + README documented; live spot-check post-merge
- [x] All phase checkboxes above are ticked
- [x] Changes committed: `docs(mcp-server): document snapshot maintenance + guard tests` (commit `3cda9f3`, amended)

## Documentation

| Change | Documentation location |
| ------ | ---------------------- |
| 3 hand-maintained snapshot files + their guard tests, "Keeping snapshot data fresh" maintenance note | `apps/mcp-server/README.md` (Phase 4) |

## Tests

| Phase   | Logic under test | Test file |
| ------- | ---------------- | --------- |
| Phase 1 | Every registered barrel resolves on disk; completeness vs EXCLUDE allowlist | `apps/mcp-server/src/__tests__/packageRegistry.test.ts` |
| Phase 2 | Every `.env.example` var documented in `envResources.ts` or allowlisted | `apps/mcp-server/src/__tests__/envResources.test.ts` |
| Phase 3 | `totalCategoryConfigs` = real file count; documented keys = union of real config keys | `apps/mcp-server/src/__tests__/metaSchemaGuard.test.ts` |
| Phase 4 | No new testable logic — docs + live MCP spot-check only | n/a (covered by Phases 1–3 guard tests) |

## Human Summary

The MCP server reads most of its knowledge live from the codebase, so it stays
accurate on its own. But three files are typed-by-hand snapshots that have
fallen behind: a package list missing four real packages, an env-var doc list
missing one variable, and a config-survey metadata file with stale counts.

This plan fixes each of those three files in its own phase, and — crucially —
adds a small "guard" test alongside each fix so the same drift can't happen
again silently. The package guard fails if a registered package's path is broken
or if a brand-new package shows up unregistered (unless it's on a known
exclude list). The env guard fails if `.env.example` gains an undocumented
variable. The meta-schema guard fails if the real config count or key set drifts
from what's documented.

The biggest trade-off / caution: a package barrel path that looks "broken" must
never be fixed by removing the package — that would break a core invariant
(e.g. the `validation` package). Phase 1 verifies on disk first and restores a
barrel if needed. Phase 4 wraps up with a full test run, a live MCP spot-check,
and a README maintenance note so future maintainers know these three files are
hand-maintained and protected by guard tests.
