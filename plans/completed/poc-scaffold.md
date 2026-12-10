# Plan: POC scaffold (one command per client industry, demo seed, graduation docs)

**Created:** 2026-12-09
**Branch:** `feat/poc-scaffold` (worktree `H:/proyectos/web_template-wt/poc-scaffold`, base `develop`)
**Status:** completed (2026-12-10)
**Depends on:** hard (must be merged into `develop` first): `industry-registry`, `generated-models`, `industry-features`, `poc-workspaces`, `first-boot-setup`; soft: none

## Context

Goal (poc-factory criterion c): `npm run new:industry -- <key> --label "..."` creates a POC industry with 2 example categories; after `git push` the system owner creates the client's workspace on the shared POC host, loads demo data and invites the client, in under 30 minutes end to end. This plan adds tooling, a folder convention and docs only; it redoes none of the dependency PRDs.

Contracts this plan is written against (FINAL; unit 1 step 1 re-checks names against the landed code and fails loudly on a mismatch rather than guessing):
- `industry-registry`: `IndustryDefinition` + `defineIndustry()` in `apps/base-app/src/industries/_core/defineIndustry.ts`; new fields optional with `resolve<Field>(entry)` defaults. Registration file `apps/base-app/src/industries/registry.ts`: one import between `// @industry-imports:start` / `// @industry-imports:end`, one `industryList` element between `// @industry-list:start` / `// @industry-list:end`. Entry at `apps/base-app/src/industries/<key>/industry.ts`. `roles: "standard"` builds owner (`["*"]`) / member (create, read, update on own categories) / viewer (read) from the entry's own categories; `roles: "custom"` is the escape hatch. Nothing reachable from the entry may import roles, models, mongoose, db, server-helpers, `configs.ts`, `tenants.ts`; seed and custom server code must NOT be imported by the entry (guard test exists). Category keys are global and collision-checked.
- `generated-models`: opt-in per category via `generatedModels` on the entry; v1 field types: text, textarea, number, checkbox, date, string select, objectId `searchableSelect`; category `data.name === key`; collection must be unused.
- `industry-registry` also owns the required entry field `visibility` (`"public" | "internal"`; a hidden POC industry is `internal`).
- `industry-features` + `poc-workspaces`: optional entry fields `features` (`billing` = platform billing, `payments` = the workspace's own customer payments, `aiEmail`, `gmail`, `files`, `realtime`), `branding` (`appName`, `logo`, `primaryColor`); hidden industries; operator creates the workspace via `POST /api/admin/workspaces`; `ENABLED_INDUSTRIES` env var limits a deployment.
- `first-boot-setup`: automatic bootstrap, system owner = `SYSTEM_OWNER_EMAIL`.

Repo facts used: `apps/base-app/scripts/seed-system.ts` (dotenv, `setDatabaseConfig`, `connectToDatabase`, `addItemToDb`, run via `tsx`); `rbacReadMatrix.test.ts` snapshots readable categories per `<industry>/<role>` over every industry in the role registry, so a new industry changes `apps/base-app/src/__tests__/__snapshots__/rbacReadMatrix.test.ts.snap`; `typedConfigsShape.test.ts` / `preConversionConfigs.json` list pre-existing configs explicitly (new configs are not added); `packages/test-utils` has `setupTestDb` (mongodb-memory-server).

## Risk: medium

Source-file edits by a generator (registry markers) and tenant-data writes by the seed (possibly a remote DB). Mitigated by refuse-to-overwrite, tenant-pinned validated writes, industry guard, `--yes` for remote, never implicit.

## Dependencies & Risks

- Execute only after the five PRDs above are merged. If a contract name differs from what is written here, unit 1 stops and reports.
- CRUD proof DB strategy: `setupTestDb` (mongodb-memory-server). If base-app CI cannot download the binary, fall back to DI-mocked db helpers plus the generated model's `validate()`. Decided in unit 1 step 1.
- Hand-edited `registry.ts` without markers makes the command refuse; it never guesses.
- No new npm dependency (no plop/hygen). No `.npmrc`/lockfile change. Agents cannot edit `.env*.example`; docs list variables for the owner.
- Out of scope / later: no-code builder, custom domains, thin client repo, converting existing industries into the folder layout, `--remove`, seed export, any deletion mode in the seed.

## Convention: where client code lives

```
apps/base-app/src/industries/<key>/
  industry.ts          defineIndustry({ roles: "standard", categories, generatedModels, home, POC profile })
  config/<key>_items.ts, config/<key>_activities.ts     2 example categories (defineCategoryConfig; v1 generated-model field types only)
  home.ts              HomeConfig
  seed/demo.ts         demo seed (NOT imported by industry.ts)
  custom/README.md     client-only hooks / components / server code go under custom/ (NOT imported by industry.ts)
```

Rules (in `docs/new-poc.md`): configs and lifecycle hooks first; only when config cannot express it, add code under `custom/`; a custom route is a thin `apps/base-app/src/app/...` page re-exporting from `custom/` (Next routing requires it; list such files in `custom/README.md`). Category names are `<key>_*` (global, collision-checked). The scaffold generates no roles file; to hand-tune permissions switch the entry to `roles: "custom"` and follow the registry README.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

**Steps:**

- [ ] Run `git worktree add H:/proyectos/web_template-wt/poc-scaffold -b feat/poc-scaffold develop`
- [ ] Verify worktree is active and on the correct branch (`git worktree list`)

---

### Phase 1: `new:industry` generates a typechecking industry whose 2 categories do CRUD

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** sonnet  <!-- well-specified generator in one area; registration is a marker-delimited text insert; no auth/tenant logic written here. -->
**Success criteria:** `npm run new:industry -- acme --label "Acme Dental"` writes `apps/base-app/src/industries/acme/`, registers it, updates exactly the RBAC snapshot, and prints the created files plus the snapshot diff stat; typecheck and `npm test` are green; the generic CRUD test creates/reads/updates/deletes a record in each of acme's 2 categories scoped by `tenantId`; a second run or an invalid/taken key refuses and changes nothing.
**Commit message:** `feat(scaffold): add new:industry command that generates a POC industry`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/scripts/new-industry.ts` | CLI: parse `<key> --label [--no-snapshot]`, call `scaffoldIndustry`, print summary |
| create | `apps/base-app/scripts/lib/scaffoldIndustry.ts` | `validateIndustryKey`, `scaffoldIndustry({ key, label, industriesDir, registryFile, updateSnapshots })`: plan all writes, refuse if any target exists, write, insert registry import + list element at the markers, then run the snapshot step |
| create | `apps/base-app/scripts/lib/industryTemplates.ts` | pure functions returning file text (industry.ts, 2 configs, home.ts, seed/demo.ts, custom/README.md) |
| create | `apps/base-app/src/industries/_seed/defineDemoSeed.ts` | type-only `DemoSeed` / `DemoSeedItem` + identity `defineDemoSeed` (contract shared with unit 2; imports nothing from the guarded list) |
| modify | `apps/base-app/package.json`, root `package.json` | script `new:industry` (`tsx scripts/new-industry.ts` / `npm run new:industry --workspace=apps/base-app --`) |
| create | `apps/base-app/src/__tests__/pocScaffold.test.ts` | unit tests (temp dir + temp copy of `registry.ts`) |
| create | `apps/base-app/src/__tests__/industriesCrud.test.ts` | CRUD for every registry industry that declares `generatedModels` (sentinel case when none) |

**Steps:**

- [x] Re-check the landed contracts (paths, markers, `defineIndustry` field names, `generatedModels` shape, snapshot tests that enumerate industries: grep `__snapshots__` for industry keys). Put the discovered snapshot test files in one constant `SNAPSHOT_TESTS` in `scaffoldIndustry.ts`. Pick the CRUD-test DB strategy.
- [x] Templates: `<key>_items` (name text, status select from `statusTypes.ts` values, notes textarea, amount number, active checkbox) and `<key>_activities` (item objectId `searchableSelect`, title text, dueDate date, done checkbox), `defineCategoryConfig`, `data.name` equal to the key, v1 field types only; `beforeNew` `addValue` for `tenantId`/`userTenantId` copied from the nearest existing simple category (inspect `tasks.ts`/`interests.ts`; do not invent hook shapes). `industry.ts`: `defineIndustry({ key, label, roles: "standard", categories, generatedModels, home, features: { billing, payments, aiEmail, gmail, files, realtime all false }, visibility: "internal", branding: { appName: label } })` using the landed field names. `home.ts`: `HomeConfig` with a stats + recent widget per standard role, as in `home_gyms.ts`. `seed/demo.ts`: `defineDemoSeed` with 3 items and 2 activities, each with `matchOn` natural-key fields; activities link items via `ref`.
- [x] `scaffoldIndustry`: validate key; compute all output paths; abort before any write when a target exists, the key is already registered, or any registry marker is missing; write files; insert registry lines; on a write failure after the first file, delete exactly the files this run created and restore `registry.ts` from the in-memory original.
- [x] Snapshot step: after registration, spawn (no shell) `npx vitest run <file> -u` for each file in `SNAPSHOT_TESTS` only, cwd `apps/base-app`, then print `git diff --stat -- <snap files>`. Never a blanket `-u`. `--no-snapshot` skips it (tests use it). If the step fails, exit non-zero and print the exact command to rerun; created files stay. Justification for automating: the matrix changes deterministically from the new industry and a forgotten update fails `npm test`.
- [x] Add scripts; confirm `scripts/**` is typechecked (base-app tsconfig includes `**/*.ts`).
- [x] Docs step: add `new:industry` to root `README.md` Quick Commands (full guide in unit 3).

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/pocScaffold.test.ts` | key table; templates contain `defineIndustry`, `roles: "standard"`, `visibility: "internal"`, features false; no generated roles file; `industry.ts` text imports nothing from `seed/` or `custom/`; refuse paths leave the temp tree byte-identical; rollback on injected write failure; snapshot step called only for `SNAPSHOT_TESTS` entries with `-u`, never bare `-u` |
| create | integration | `apps/base-app/src/__tests__/industriesCrud.test.ts` | create/read/update/delete per category, `tenantId`-scoped, cross-tenant read empty, invalid field rejected |
| run | regression | `rbacReadMatrix.test.ts`, `roleRegistry.test.ts`, `typedConfigsShape.test.ts`, the registry PRD's guard/collision tests | green with and without a scaffolded industry |

**Proof:** red-green — `npx vitest run apps/base-app/src/__tests__/pocScaffold.test.ts` → fails before (modules missing), passes after. Scripted (Git Bash, from repo root; precondition `git status --porcelain` empty, otherwise abort):
`bash -c 'set -e; trap "git checkout -- apps/base-app/src/industries/registry.ts apps/base-app/src/__tests__/__snapshots__; rm -rf apps/base-app/src/industries/pocsmoke" EXIT; npm run new:industry -- pocsmoke --label "Poc Smoke"; npx turbo run typecheck --filter=web_template; npx vitest run apps/base-app/src/__tests__/industriesCrud.test.ts apps/base-app/src/__tests__/rbacReadMatrix.test.ts; ! npm run new:industry -- pocsmoke --label x'` → exit 0 (the second scaffold is expected to fail, `!` inverts), CRUD green for `pocsmoke_items` and `pocsmoke_activities`; afterwards `git status --porcelain` → empty (the EXIT trap restores `registry.ts`, the snapshot and the folder even when a step fails).
**Invariant:** the generator never partially writes and never overwrites. Key rule `^[a-z][a-z0-9]{2,19}$`, not reserved, not registered: `acme`→ok · `acme-dental`→reject · `Acme`→reject · `ab`→reject · `9lives`→reject · `system`→reject · `gyms`→reject (existing) · `../x`→reject. Refusals write nothing: folder exists · key registered · marker missing · second identical run.

**Verification:**

- [x] Both new test files pass; regression files pass
- [x] Gate: `npx turbo run typecheck --continue --force`, `npm test`, `npm run lint`
- [x] Scripted Proof run and `git status --porcelain` empty afterwards
- [x] No new dependency in `package.json`/lockfile

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(scaffold): add new:industry command that generates a POC industry`
- [x] Code review **green with zero blocking findings and zero nits** — every finding fixed and re-reviewed (fix rounds: 0; review rounds: 1)
- [x] Any changes made in response to the review reflected back into this plan file
  - Review notes: no beforeNew `addValue` hook in templates (generated model pins tenantId); `@moix197/test-utils` import undeclared like existing integration test
- [x] Tests for this phase written and passing
- [x] Documentation updated (see Documentation section)
- [x] Phase marked complete

---

### Phase 2: `seed:demo` loads demo data into one workspace safely

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus  <!-- writes tenant-scoped data and can target a remote database; tenant pinning and industry-guard mistakes are security bugs; a failed cheap attempt costs more. -->
**Success criteria:** `npm run seed:demo -- acme --tenant acme-demo` loads the industry's demo seed into that workspace through the db helpers (validation, `tenantId` pinned); a re-run creates nothing; wrong-industry, system or missing workspace refuses; `--dry-run` prints counts only; non-local hosts need `--yes`; the connection string is never printed.
**Commit message:** `feat(scaffold): add seed:demo command to load an industry demo seed into a workspace`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/scripts/seed-demo.ts` | CLI: args, dotenv (as `seed-system.ts`), connect, call `seedDemo`, print summary. Direct DB script: no HTTP, no auth calls |
| create | `apps/base-app/scripts/lib/seedDemo.ts` | `seedDemo({ industry, tenantSlug, seed, deps, dryRun })` with injected db fns; `classifyMongoHost`, `describeTarget`, `sanitizeError` |
| modify | `apps/base-app/package.json`, root `package.json` | script `seed:demo` |
| create | `apps/base-app/src/__tests__/seedDemo.test.ts` | DI-mock unit tests |
| create | `apps/base-app/src/__tests__/seedDemoNotReachable.test.ts` | scans `apps/base-app/src/**` (excluding `__tests__` and `industries/*/seed/`) and root/Docker/Vercel files: nothing imports `scripts/` or `seed/demo`, no lifecycle/instrumentation/Dockerfile/`vercel.json` reference to `seed:demo`/`seed-demo` |

**Steps:**

- [x] Load `src/industries/<key>/seed/demo.ts` by dynamic `import()` only after the key passes `validateIndustryKey` (Phase 1) and is in the registry list; no path built from unvalidated input.
- [x] Resolve the workspace via `getDataFromDb` on `tenants` by validated `{ slug }`; refuse unless found, `industry === key`, `!isSystem`, status active. Resolve the workspace owner's active `userTenants` (filter includes `tenantId`) for `userTenantId`; refuse if none.
- [x] Per seed item: `tenantId` always taken from the resolved workspace (a seed item carrying `tenantId` is a type error and a runtime refusal); resolve `ref`s to ids created/found earlier in the run; `validateValuesFromDataModelAndReturnOnlyValidOnes`; idempotency: lookup by `{ tenantId, ...matchOn }` (fields picked explicitly, never spread) then skip, else `addItemToDb`. No raw Mongoose, no update/delete calls at all (no deletion mode).
- [x] Output hygiene: never print the connection string (`DB_CONN_STRING`) or any part with credentials; print only `local|remote`, DB name, workspace slug, industry. Driver errors pass through `sanitizeError` which strips any occurrence of the URI. Non-local host (anything other than `localhost`, `127.0.0.1`, `host.docker.internal`, `mongo`) requires `--yes`. `--dry-run` runs reads and validation, writes nothing, prints counts only (`would create N, skip M`).
- [x] A validation failure stops the run, names the item index (not its data), exits non-zero; created items stay (re-run safe).
- [x] Docs step: `seed:demo` line in root `README.md` Quick Commands (guide in unit 3).

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/seedDemo.test.ts` | guards, idempotency, tenant pinning, dry-run, remote guard, no URI in any output/error (DI mocks, `makeTenant`/`makeUserTenant` factories with `tenantId`; failure paths assert `addItemToDb` NOT called) |
| create | unit | `apps/base-app/src/__tests__/seedDemoNotReachable.test.ts` | not importable by app code, never implicit |
| run | regression | Phase 1 test files | intact |

**Proof:** red-green — `npx vitest run apps/base-app/src/__tests__/seedDemo.test.ts apps/base-app/src/__tests__/seedDemoNotReachable.test.ts` → fail before, pass after.
**Invariant:** the seed writes only rows of the target workspace's own industry, pinned to that workspace's `tenantId`, at most once per natural key, and never reveals the connection string. Cases: workspace industry `gyms`, seed `acme` → refuse, 0 writes · slug missing → refuse · workspace `isSystem` → refuse · seed item with foreign `tenantId` → refuse, 0 writes · empty workspace → `created 5, skipped 0` (3 items + 2 activities) · re-run → `created 0, skipped 5` · `--dry-run` → 0 writes, `would create 5` · host `cluster0.abcd.mongodb.net` without `--yes` → refuse · host `localhost` without `--yes` → proceeds · injected driver error containing `mongodb+srv://u:p@h/db` → printed text contains neither `u:p` nor the URI · key `../x` or unregistered → refuse before import · no active owner membership → refuse · app-code import of `scripts/seed-demo` → test fails.

**Verification:**

- [x] New tests and Phase 1 regression pass
- [x] Gate: `npx turbo run typecheck --continue --force`, `npm test`, `npm run lint`
- [x] Local smoke only if Docker Mongo is available: `npm run seed:demo -- pocsmoke --tenant <slug>` twice → `created 5` then `skipped 5`; otherwise state it was not run

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(scaffold): add seed:demo command to load an industry demo seed into a workspace`
- [x] Code review **green with zero blocking findings and zero nits** — every finding fixed and re-reviewed (fix rounds: 1)
- [x] Any changes made in response to the review reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (see Documentation section)
- [x] Phase marked complete

---

### Phase 3: "New POC in 30 minutes", "Graduating a client" and the `new-industry` skill

**Risk:** low
**Mode:** afk
**Type:** docs
**Model:** haiku  <!-- docs and a short skill; commands and names fixed by phases 1-2 and the landed PRDs. -->
**Success criteria:** a reader can go from scaffold to invited client with exact commands; the tier-2 graduation lists the 6 Vercel values and the migration rule; an agent using the `new-industry` skill follows the same flow; CLAUDE.md no longer references a nonexistent skill.
**Commit message:** `docs(scaffold): add new POC and graduation guides and new-industry skill`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `docs/new-poc.md` | both guides |
| modify | `README.md` | Quick Commands: link + `new:industry`, `seed:demo` |
| create | `.claude/skills/new-industry/SKILL.md` | agent flow |
| modify | `CLAUDE.md` | fix line 38 and add the `industries/<key>/` convention bullet |

**Steps:**

- [x] "New POC in 30 minutes", real steps with time budget (total < 30 min): (1) `npm run new:industry -- <key> --label "..."` (also updates the RBAC snapshot; review the printed diff stat); (2) edit configs, `home.ts`, branding, optionally features; custom code convention; `roles: "custom"` switch; (3) `npm run typecheck && npm test`; (4) `git push` to the branch the shared POC host deploys; add `<key>` to `ENABLED_INDUSTRIES` on that host if it is set; wait for the deploy; (5) system owner signs in and creates the workspace for `<key>` (operator form at `/dashboard/workspaces/new`, which posts to `POST /api/admin/workspaces`; per `poc-workspaces`); (6) `DB_CONN_STRING=... DB_NAME=... npm run seed:demo -- <key> --tenant <slug> --yes` (local Docker: omit `--yes`; use `--dry-run` first); (7) invite the client from the workspace members page.
- [x] "Graduating a client": tier 1 POC = workspace on shared host; tier 2 = new Vercel project on this repo, own database, `ENABLED_INDUSTRIES=<key>`, domain in Vercel; the 6 values: `DB_CONN_STRING` (Mongo URI), `DB_NAME`, `APP_SECRET` (new, unique per project), `SYSTEM_OWNER_EMAIL`, `SMTP_URL`, `CRON_SECRET` (+ Supabase storage keys only if `files` is enabled); move data manually with `mongodump`/`mongorestore` filtered by `tenantId` (no tooling); migration rule: a migrated deployment keeps the SAME `APP_SECRET` as the source and the same database, and `APP_SECRET` is never changed on a live deployment; one push updates all tier-2 projects. Tier 3 = fork: `git remote add upstream <repo>`, `git fetch upstream`, merge `upstream/develop` regularly, keep client code in `industries/<key>/`.
- [x] Skill: `name: new-industry`; agent flow mirrors the doc; must not run `seed:demo` against a remote DB or push without the user's explicit instruction.
- [x] CLAUDE.md line 38: `new-config-category` skill does not exist. Replace with: new POC industry → `new-industry` skill; a category in an existing industry → MCP `get_config_api` before writing and `validate_config` after (both verified in `apps/mcp-server/src/tools/configTools.ts`). Add the `industries/<key>/` convention bullet. No other CLAUDE.md change.
- [x] Verify every command, env var and path named in the docs exists (grep scripts, landed READMEs).

**Tests:**

No automated tests — justified because: pure docs/skill change; commands are checked by the Proof greps.

**Proof:** check — `grep -c "new-config-category" CLAUDE.md` → `0`; `node -e "const p=require('./package.json').scripts;process.exit(p['new:industry']&&p['seed:demo']?0:1)"` → exit 0; `grep -c "APP_SECRET\|SYSTEM_OWNER_EMAIL\|SMTP_URL\|CRON_SECRET\|ENABLED_INDUSTRIES" docs/new-poc.md` → at least 5.

**Verification:**

- [x] Proof commands give expected output
- [x] `npm test` and `npm run typecheck` still pass
- [x] Variable and endpoint names match the landed `first-boot-setup`, `industry-features` and `poc-workspaces` READMEs

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `docs(scaffold): add new POC and graduation guides and new-industry skill`
- [x] Code review **green with zero blocking findings and zero nits** — every finding fixed and re-reviewed (fix rounds: 2; review rounds: 3)
- [x] Any changes made in response to the review reflected back into this plan file
- [x] Tests: no-tests justification accepted
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 4: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** afk
**Model:** opus

**Overall success criteria:**

- On a tree with the five prerequisite PRDs merged: a throwaway industry scaffolds, typechecks, passes CRUD; the seed loads and is idempotent, refuses a wrong-industry workspace and never prints the connection string; docs cover the whole path in under 30 minutes; the committed tree ships no scaffolded industry.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] `npx turbo run typecheck --continue --force`, `npm test`, `npm run lint`, `npm run build` pass; Vercel build `VERCEL=1 QUEUE_DRIVER=inline NEXT_PUBLIC_REALTIME_DRIVER=none STORAGE_ENVIROMENT=supabase npx turbo run build --filter=web_template --force` passes
- [x] Re-run the Phase 1 scripted Proof (trap-cleaned, Git Bash) and confirm `git status --porcelain` is empty afterwards
- [x] End-to-end code review (opus) **green with zero blocking findings and zero nits** — tenant safety of the seed, key path traversal, entry-import guard still green, seed not reachable from app code, no new dependency, CLAUDE.md invariants
- [x] Any changes made in response to the final review reflected back into this plan file
  - Final review r1 (opus, RED, docs only) fixed in `1a916c3a`: new-industry skill frontmatter; explicit no-push / no-remote-seed rules; feature flags "set to true"; tier-2 seed after workspace creation; CLAUDE.md "not reachable from the entry/registry". r2 GREEN. Gate @1a916c3a: tc 27/27, lint ok, 466 files / 8,192 tests, payments integ 51/1, build + Vercel build ok, Phase 1 smoke exit 0, tree clean. Crosscheck skipped (timeout).
- [x] Overall success criteria met
- [x] No `.ai/` knowledge base in this repo (no KB impact)
- [x] Orchestrator (user) explicitly approved the merge (user approved 2026-12-10; local develop, no push)

## Documentation

| Change | Documentation location |
|---|---|
| `new:industry`, `seed:demo`, folder convention, graduation tiers, 6 Vercel values, migration rule | `docs/new-poc.md` |
| Commands in Quick Commands + link | `README.md` |
| Agent flow | `.claude/skills/new-industry/SKILL.md` |
| Skill reference fix, `industries/<key>/` convention | `CLAUDE.md` |

## Knowledge Base Impact

_None — no knowledge-base impact (this repo has no `.ai/`)._

## Tests

| Phase | Kind | Behavior / scenario | Test file |
|---|---|---|---|
| Phase 1 | unit | key table, templates, refusals, rollback, targeted snapshot update | `apps/base-app/src/__tests__/pocScaffold.test.ts` |
| Phase 1 | integration | CRUD per generated category, tenant scoped | `apps/base-app/src/__tests__/industriesCrud.test.ts` |
| Phase 1 | regression | RBAC matrix, role registry, frozen shapes, registry guards | `rbacReadMatrix.test.ts`, `roleRegistry.test.ts`, `typedConfigsShape.test.ts` |
| Phase 2 | unit | seed guards, idempotency, pinning, dry-run, remote guard, no URI leak | `apps/base-app/src/__tests__/seedDemo.test.ts` |
| Phase 2 | unit | seed unreachable from app code and never implicit | `apps/base-app/src/__tests__/seedDemoNotReachable.test.ts` |
| Phase 3 | n/a | docs/skill only; grep Proof | no automated tests (justified above) |

## Human Summary

- **What**: `new:industry` generates a client's whole industry folder (2 example categories, standard roles, POC-profile entry, demo seed) and registers it; `seed:demo` loads demo data into one workspace safely; docs describe the 30-minute path and graduation to its own Vercel project or a fork.
- **Phases**: 1 generator + CRUD proof, 2 guarded seed loader, 3 docs/skill, then final verification.
- **Trade-offs**: new `industries/<key>/` convention, no roles file (standard roles), RBAC snapshot updated automatically by a targeted `-u`, no `--remove`, no deletion mode, remote seeding needs `--yes`.
