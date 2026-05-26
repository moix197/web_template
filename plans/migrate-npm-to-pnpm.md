# Plan: Migrate npm to pnpm

**Created:** 2026-05-26
**Branch:** feat/migrate-npm-to-pnpm
**Status:** not started

## Context

npm security vulnerabilities and the phantom dependency problem prompted a move to pnpm 10.x. pnpm enforces strict hoisting (no undeclared dependencies can be imported silently), provides content-addressable storage (faster, smaller disk footprint), and locks down install scripts with `onlyBuiltDependencies`. The monorepo already has a stub `pnpm-workspace.yaml` and a `pnpm-lock.yaml` present, indicating a previous intent to migrate that was never completed.

Success means: `pnpm install` works, local dev runs, CI passes, all three Dockerfiles build, and staging + production deploys complete without npm.

## Risk: medium

## Dependencies & Risks

- `package-lock.json` must be deleted — its presence causes pnpm to warn and may confuse tools. It is preserved in git history for rollback.
- Root `overrides` field: pnpm 10 supports npm-compatible `overrides` natively — no syntax change needed. Verify post-install that React 19.2.4 and mongoose ^8.10.1 overrides are honoured.
- GitHub Packages registry auth: `.npmrc` must be in place before `pnpm install` resolves `@moix197/*` packages, otherwise Phase 1 install fails with 401. The `${NODE_AUTH_TOKEN}` placeholder in `.npmrc` is intentional and safe to commit — it is an environment variable reference, not a literal secret. Add `.npmrc` to `.gitignore` only if it ever contains a hardcoded token; as long as it uses the `${VAR}` syntax it is safe in source control. CI must export `NODE_AUTH_TOKEN` as an env var (from repository secrets) before running `pnpm install`. Docker builds must pass the token via a build secret (`--secret id=NODE_AUTH_TOKEN`) or a build arg — never bake a literal token into the image layer.
- CI `npm run postinstall` is a no-op — remove rather than translate to avoid confusion.
- Docker base image `node:20-alpine` ships with Node 20 which includes corepack (it was bundled starting Node 16.9). However, corepack is disabled by default in the Alpine image. Use `corepack enable && corepack prepare pnpm@10 --activate` rather than `npm install -g pnpm@10` — the latter would leave npm in the image and is slower. If corepack is unavailable for any reason, fall back to `npm install -g pnpm@10` but treat it as a last resort.
- **Phantom dependency failures:** if `pnpm install` succeeds but the app fails to start due to a `Cannot find module` error, the package is importing a transitive dep it never declared. Fix: add the missing dep to that package's `package.json` directly. Do not add `shamefully-hoist=true` to `.npmrc` — it defeats the purpose of migrating to pnpm.
- **pnpm-lock.yaml already present:** the existing stub `pnpm-lock.yaml` is likely incomplete (generated without full registry auth). Phase 1 must delete it and let `pnpm install` regenerate it from scratch with all `@moix197/*` packages resolved.
- PM2 configs reference `node_modules/.bin/next` — this path still resolves under pnpm's isolated `node_modules` layout, so breakage is unlikely but the reference should be updated to `next` (resolved via PATH) for portability.
- Rollback: `git revert` the migration commit restores `package-lock.json` and all npm references.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name `feat/migrate-npm-to-pnpm` and base ref `develop` with the user
- [ ] Run `git-wt create feat/migrate-npm-to-pnpm --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Core config swap — local dev works end-to-end

**Risk:** medium
**Mode:** hil
**Type:** config
**Success criteria:** Developer runs `pnpm install && pnpm dev` from the repo root and the app starts. `pnpm test` passes. `pnpm build` completes. No npm commands remain in root package.json or pnpm-workspace.yaml.
**Commit message:** `chore(deps): migrate package manager from npm to pnpm 10`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `package.json` | `packageManager` → `pnpm@10.x.x`; remove `workspaces` array (moved to pnpm-workspace.yaml); replace `npm run --workspace=` references in scripts with `pnpm --filter`; keep `overrides` as-is (pnpm 10 supports it natively); check if `pipeline` key exists — Turbo 2+ renamed it to `tasks`. If present, rename to `tasks` and verify `pnpm exec turbo` still resolves correctly. |
| modify | `pnpm-workspace.yaml` | Add `packages:` glob (`apps/*`, `packages/*`) alongside existing `allowedBuilds` key |
| create | `.npmrc` | `@moix197:registry=https://npm.pkg.github.com/` + `//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}` for GitHub Packages auth. Uses env-var placeholder — safe to commit. Do NOT hardcode a token. |
| delete | `package-lock.json` | Replaced by pnpm-lock.yaml; preserved in git history |
| delete/regen | `pnpm-lock.yaml` | Delete the existing stub and regenerate via `pnpm install` with full registry auth so it captures all `@moix197/*` packages |

**Steps:**

- [ ] Ensure pnpm is available locally: run `corepack enable` if `pnpm --version` fails (Node 20 ships corepack but it may be disabled)
- [ ] Record the exact current pnpm version: `pnpm --version` (use that version string in `packageManager` field, e.g. `pnpm@10.11.0`)
- [ ] Update `packageManager` field in root `package.json` to `pnpm@<version>`
- [ ] Remove the `workspaces` array from root `package.json`
- [ ] Replace every `npm run --workspace=<pkg>` occurrence in root scripts with `pnpm --filter <pkg> run <script>`
- [ ] Check `turbo.json` (or `package.json` `turbo` key) for the deprecated `pipeline` key — if present, rename it to `tasks` (Turbo 2+ breaking change). Run `pnpm exec turbo --version` to confirm the installed version.
- [ ] Add `packages:` section to `pnpm-workspace.yaml`: `- 'apps/*'` and `- 'packages/*'`
- [ ] Review `allowedBuilds` (formerly `onlyBuiltDependencies`) in `pnpm-workspace.yaml` — list only the packages that genuinely require a native postinstall build (e.g., `esbuild`, `@img/sharp-*`, `prisma`). Do not use a wildcard.
- [ ] Create `.npmrc` with GitHub Packages registry entry and `${NODE_AUTH_TOKEN}` placeholder (env-var reference, not a literal token — safe to commit)
- [ ] Verify `NODE_AUTH_TOKEN` is exported in your shell before running install: `echo $NODE_AUTH_TOKEN` must be non-empty
- [ ] Delete the existing stub `pnpm-lock.yaml` so a fresh one is generated: `rm pnpm-lock.yaml`
- [ ] Delete `package-lock.json`
- [ ] Run `pnpm install` — resolve any hoisting / peer-dep warnings. If install fails with `Cannot find module`, add the missing dependency to the declaring package's `package.json` (do NOT use `shamefully-hoist=true`)
- [ ] Confirm `overrides` are honoured: `pnpm ls react` should show 19.2.4 across all workspaces
- [ ] Run `pnpm dev` and confirm the app starts
- [ ] Run `pnpm test` and confirm all package tests pass
- [ ] Run `pnpm build` and confirm build succeeds
- [ ] Update root `README.md` "Getting Started / Installation" section: replace `npm install` with `pnpm install`, add note that `corepack enable` is required if pnpm is not already available, document the `NODE_AUTH_TOKEN` requirement for `@moix197/*` packages

**Tests:**

No automated tests — justified because: this phase is pure package manager configuration with no application logic. Correctness is verified by `pnpm install` succeeding (lockfile generated), `pnpm test` passing (all existing test suites run under the new package manager), and `pnpm build` completing without errors. The existing test suite is the regression check.

**Verification:**

- [ ] `pnpm install` exits 0, `pnpm-lock.yaml` is freshly generated (not the old stub — verify it contains `@moix197/*` package entries)
- [ ] `pnpm ls react` shows 19.2.4 (override respected)
- [ ] `pnpm ls mongoose` shows a version matching `^8.10.1` (override respected)
- [ ] `pnpm dev` starts the base-app without errors
- [ ] `pnpm test` passes all existing tests
- [ ] `pnpm build` exits 0
- [ ] `package-lock.json` no longer exists in the working tree

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing (see Tests subsection above) — or no-tests justification accepted
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `chore(deps): migrate package manager from npm to pnpm 10`
- [ ] Phase marked complete

---

### Phase 2: CI pipeline + Dockerfiles + deploy scripts

**Risk:** medium
**Mode:** afk
**Type:** config
**Success criteria:** Pushing the branch triggers CI and the workflow completes green. Running `docker build -f Dockerfile .` (and the mcp/realtime variants) locally produces a valid image. The deploy scripts (`deploy-staging.sh`, `deploy-prod.sh`) contain no npm references.
**Commit message:** `chore(ci): migrate CI, Dockerfiles, and deploy scripts to pnpm`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `.github/workflows/ci.yml` | Add `pnpm/action-setup@v4` step before `actions/setup-node`; set `cache: 'pnpm'` in setup-node; expose `NODE_AUTH_TOKEN: ${{ secrets.GITHUB_PACKAGES_TOKEN }}` as an env var on the install step; replace `npm ci` → `pnpm install --frozen-lockfile`; remove the `npm run postinstall` step entirely (no-op); replace `npm run lint` → `pnpm lint`; replace `npx turbo` → `pnpm exec turbo` (or `pnpm turbo`); replace `npm test` → `pnpm test`; replace `npm audit` → `pnpm audit` |
| modify | `Dockerfile` | Install pnpm via `corepack enable && corepack prepare pnpm@10 --activate`; COPY order: `pnpm-workspace.yaml`, `pnpm-lock.yaml`, all `package.json` files first (before source) to maximise layer cache hits; replace `npm ci` → `pnpm install --frozen-lockfile`; pass `NODE_AUTH_TOKEN` via `--secret id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN` (BuildKit secret — never a plain ARG); replace `npm run build` → `pnpm build` |
| modify | `Dockerfile.mcp` | Same pnpm/corepack activation; COPY order: workspace config + lockfile + package.json files before source; replace `npm ci` → `pnpm install --frozen-lockfile --secret id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN`; replace `npm run compile` → `pnpm compile`; update `COPY package-lock.json* ./` → `COPY pnpm-lock.yaml ./` |
| modify | `Dockerfile.realtime` | Same pnpm/corepack activation and COPY ordering; replace `npm ci` → `pnpm install --frozen-lockfile`; replace `npm install --omit=dev` → `pnpm install --prod`; replace `npm run build` → `pnpm build`; pass `NODE_AUTH_TOKEN` via BuildKit secret on the install step |
| modify | `deploy-staging.sh` | Replace `npm run seed:system` → `pnpm seed:system` (or `pnpm run seed:system`) |
| modify | `deploy-prod.sh` | Same as deploy-staging.sh |

**Steps:**

- [ ] Update `.github/workflows/ci.yml`: add `pnpm/action-setup@v4` before setup-node, set `cache: 'pnpm'`, add `NODE_AUTH_TOKEN: ${{ secrets.GITHUB_PACKAGES_TOKEN }}` env var on the install step, replace all 6 npm commands, remove the postinstall step
- [ ] Confirm the `GITHUB_PACKAGES_TOKEN` secret exists in the GitHub repository settings (Settings → Secrets → Actions). If it uses a different name, update the workflow reference to match.
- [ ] Verify no remaining `npm` references in ci.yml: `grep -n 'npm' .github/workflows/ci.yml` should return 0 matches
- [ ] Update `Dockerfile`: add corepack pnpm activation, reorder COPY to put workspace config + lockfile + package.json files before source code, add `--mount=type=secret,id=NODE_AUTH_TOKEN` on the RUN install step, replace npm commands
- [ ] Update `Dockerfile.mcp`: fix COPY lockfile line, same corepack + COPY order + BuildKit secret pattern, replace npm commands
- [ ] Update `Dockerfile.realtime`: same corepack + COPY order + BuildKit secret pattern, replace all three npm commands
- [ ] Verify `DOCKER_BUILDKIT=1` (or `docker buildx build`) is used when building locally — BuildKit secrets require it
- [ ] Update `deploy-staging.sh`: replace `npm run seed:system`
- [ ] Update `deploy-prod.sh`: replace `npm run seed:system`
- [ ] Build each Dockerfile locally to confirm no syntax errors or install failures:
  - `docker build -f Dockerfile .`
  - `docker build -f Dockerfile.mcp .`
  - `docker build -f Dockerfile.realtime .`
- [ ] Push branch and confirm CI workflow passes

**Tests:**

No automated tests — justified because: all changes are CI/Docker/shell configuration with no application logic. Correctness is verified by Docker builds succeeding locally and CI passing on push. There is no testable logic to extract.

**Verification:**

- [ ] `grep -rn 'npm' .github/workflows/ci.yml` returns 0 matches
- [ ] `grep -rn ' npm ' Dockerfile Dockerfile.mcp Dockerfile.realtime` returns 0 matches
- [ ] `grep -n 'npm' deploy-staging.sh deploy-prod.sh` returns 0 matches
- [ ] `docker build -f Dockerfile .` exits 0
- [ ] `docker build -f Dockerfile.mcp .` exits 0
- [ ] `docker build -f Dockerfile.realtime .` exits 0
- [ ] CI workflow passes on push (green checkmarks on all jobs)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing — or no-tests justification accepted
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `chore(ci): migrate CI, Dockerfiles, and deploy scripts to pnpm`
- [ ] Phase marked complete

---

### Phase 3: Legacy PM2 configs + docs sweep

**Risk:** low
**Mode:** afk
**Type:** docs
**Success criteria:** No `npm` command references remain anywhere in the repo (excluding git history and `node_modules`). PM2 ecosystem configs no longer reference `node_modules/.bin/next`. All README files and CLAUDE.md are consistent with pnpm.
**Commit message:** `docs: update PM2 configs, READMEs, and CLAUDE.md to pnpm`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `ecosystem.config.js` | Replace `node_modules/.bin/next` with `next` (resolved via PATH / pnpm shim) |
| modify | `ecosystem.staging.config.js` | Same PM2 binary reference fix |
| modify | `ecosystem.production.config.js` | Same PM2 binary reference fix |
| modify | `apps/mcp-server/README.md` | Replace npm commands with pnpm equivalents |
| modify | `CLAUDE.md` | Replace any remaining `npm` command references with `pnpm`; add note that `pnpm` is the package manager |
| modify | `README.md` (root, if it contains npm references) | npm → pnpm |

**Steps:**

- [ ] Search for all remaining npm references: `grep -rn 'npm ' --include='*.md' --include='*.js' --include='*.sh' --include='*.yml' --include='*.json' . | grep -v node_modules | grep -v '.git'`
- [ ] Update `ecosystem.config.js`, `ecosystem.staging.config.js`, `ecosystem.production.config.js`: replace `node_modules/.bin/next` with `next`
- [ ] Update `apps/mcp-server/README.md`: replace all npm install/run/test commands with pnpm equivalents
- [ ] Update `CLAUDE.md`: replace remaining npm references; confirm `pnpm test --filter <pkg>` is consistent throughout
- [ ] Update root `README.md` if it has npm references
- [ ] Run final audit: `grep -rn '\bnpm\b' --include='*.md' --include='*.js' --include='*.sh' --include='*.yml' . | grep -v node_modules | grep -v '.git'` — only acceptable matches are prose mentions of "npm" in explanatory text (e.g. "previously used npm"), not command invocations
- [ ] Confirm `pnpm install`, `pnpm dev`, `pnpm test`, `pnpm build` all still pass after docs changes (no accidental edit broke config)

**Tests:**

No automated tests — justified because: pure documentation and PM2 config changes with no application logic. Final grep audit is the verification mechanism.

**Verification:**

- [ ] Zero `npm` command invocations remain in `.md`, `.sh`, `.yml`, `.js` files (outside node_modules and git history)
- [ ] `ecosystem.config.js` (and staging/production variants) no longer reference `node_modules/.bin/next`
- [ ] `pnpm install && pnpm test` still passes (regression check after docs edits)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing — or no-tests justification accepted
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `docs: update PM2 configs, READMEs, and CLAUDE.md to pnpm`
- [ ] Phase marked complete

---

### Phase 4: Final Verification

**Mode:** hil

**Overall success criteria:**

- `pnpm install` resolves all `@moix197/*` packages from GitHub Packages without 401 errors
- `pnpm dev` starts the base-app in development mode
- `pnpm test` passes all package tests
- `pnpm build` produces a production build for all apps
- All three Docker images build successfully from a clean checkout
- CI workflow is green on the `feat/migrate-npm-to-pnpm` branch
- Staging deploy (`deploy-staging.sh`) completes successfully using pnpm
- Production deploy (`deploy-prod.sh`) completes successfully using pnpm
- Zero npm command invocations remain in tracked files (verified by grep)
- No phantom dependency regressions observed (app runs correctly under pnpm's strict hoisting)

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `pnpm test`
- [ ] MCP `validate_config` called on any touched configs (none in this plan — N/A)
- [ ] MCP meta-schema: no config top-level keys added or removed — N/A
- [ ] No CLAUDE.md invariants violated
- [ ] Feature tested manually: `pnpm install` from clean checkout, `pnpm dev`, `pnpm build`, all Docker builds
- [ ] Staging deploy verified end-to-end
- [ ] Production deploy verified end-to-end
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| pnpm as package manager, workspace config, .npmrc setup, NODE_AUTH_TOKEN requirement, corepack enable | Root `README.md` — "Getting Started / Installation" section (Phase 1) |
| pnpm commands for mcp-server dev workflow | `apps/mcp-server/README.md` (Phase 3) |
| CLAUDE.md npm → pnpm references | `CLAUDE.md` (Phase 3) |

Documentation is added as a step within each relevant phase (Phase 1 for root README, Phase 3 for mcp-server README and CLAUDE.md).

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | Package manager config correctness | Existing test suites under `packages/*/src/__tests__/` serve as the regression check — no new test files needed |
| Phase 2 | CI/Docker/shell config — no application logic | No automated tests — pure infra config, verified by Docker build + CI run |
| Phase 3 | Docs/PM2 config — no application logic | No automated tests — verified by grep audit |

---

## Human Summary

**What and why:** We are swapping the monorepo's package manager from npm 10.x to pnpm 10.x. The motivation is two-fold: npm security vulnerabilities reported in the current version, and pnpm's stricter phantom-dependency isolation (packages can only import what they declare, preventing accidental reliance on hoisted transitive deps).

**How the phases connect:**
- Phase 1 makes the repo functional under pnpm locally — it is the highest-risk phase because it touches the lockfile and root config. Once this lands, every developer can `pnpm install` and work normally.
- Phase 2 updates the automated infrastructure (CI, Docker, deploy scripts) so that the broader delivery pipeline uses pnpm. Until this phase, CI would still use npm.
- Phase 3 cleans up legacy references in PM2 configs and documentation. Low risk, but necessary for consistency and to avoid future confusion.
- Phase 4 is the human sign-off: staging and production deploys confirmed, no regressions.

**End result:** The monorepo has a single, consistent package manager. npm is no longer referenced anywhere in tracked files. Developers and CI both run `pnpm install`. Docker images install dependencies via pnpm. Deploy scripts invoke pnpm. The phantom dependency surface is reduced under pnpm's strict hoisting.

**Key trade-offs:**
- pnpm's strict `node_modules` layout can surface previously-hidden phantom dependencies. If a package accidentally imported a transitive dep without declaring it, `pnpm install` or runtime will fail. This is the intended behaviour — it forces explicit dependency declarations — but it may require adding missing entries to a package's `package.json`.
- `overrides` field syntax is unchanged (pnpm 10 supports the npm-compatible form). If future pnpm versions deprecate it in favour of `pnpm.overrides`, a follow-up migration will be needed.
- Rollback is a single `git revert` — `package-lock.json` is preserved in git history and can be restored alongside reverting all config changes.
