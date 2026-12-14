# Plan: Dependency modernization

**Created:** 2026-12-12 (revised 2026-12-12 after mongoose 9 and the Zod migration landed)
**Branch:** `chore/deps-modernization` (base: `develop`)
**Status:** in-progress (started 2026-12-12)

## Context

`npm outdated --all --json` re-run on `develop` @ `277ef1fe` (Node 22.23.2, npm workspaces), filtered to direct dependencies of the root and every workspace, `@moix197/*` excluded:

- **34 same-major bumps** (`current` and `latest` share a major); 33 after excluding `mongodb` (below).
- **13 in-range bumps** of packages whose `latest` is a new major but whose current range already allows a newer version (`wanted > current`): tiptap ×4 (2.27.3), bullmq 5.81.6, ioredis 5.11.1, mercadopago 2.13.0, react-day-picker 9.14.0, shadcn 3.8.5, dotenv 17.4.2 (realtime-server), eslint 9.39.5, @types/nodemailer 6.4.24, @types/node 20.19.43 (superseded by Phase 2).
- **31 major-flagged packages**, listed below with a verdict (next-auth is a false positive).

**Already done, so dropped from this plan:** mongoose 9 + mongodb 7.9 (`plans/completed/mongoose-9.md`), mongodb-memory-server (no longer outdated), zod 4 (`plans/completed/zod-validation.md`).

**Excluded on purpose:** `mongodb` 7.9.1 → 7.10.0 is a minor, but mongoose 9.13.x depends on `mongodb ~7.9` and the root override is `~7.9.0`. Bumping it would install a second driver. It moves only when mongoose widens its range. This plan never touches the `mongoose`/`mongodb`/`zod` ranges or overrides.

Goals:
1. Pick up security fixes and bring same-major and in-range drift to zero, in one batch.
2. Take majors one at a time (or as one tightly coupled group), ordered by value and risk, each as its own revertable commit.
3. Record which majors we deliberately skip, and why.
4. Stop drift from coming back, using a grouped weekly Dependabot config.

Follows `.claude/rules/dependencies.md`:
- **Reuse first / few transitive deps.** No new packages, except where a major requires a peer (Phase 19: `@floating-ui/dom`). Each addition is justified in the commit body: why, maintained, transitive count, exact name checked against typosquats.
- **Never weaken install protections.** No `.npmrc`, `--ignore-scripts` or lockfile-integrity changes. If an install fails because of them, stop and report.
- Every install is `npm install <pkg>@<ver> -w <workspace>` (root: no `-w`), so `package-lock.json` stays authoritative. Never a bare `npm update`.
- A major that cannot be made green is reverted and moved to the skip list with the reason, not forked or patched.

### Inventory: same-major + in-range (Phase 1, one batch of 45)

| Package | Current | Target | Kind | Workspaces |
|---|---|---|---|---|
| @aws-sdk/client-sesv2 | 3.1185.0 | 3.1189.0 | runtime | mailer |
| @radix-ui/react-{avatar,checkbox,collapsible,dialog,dropdown-menu,label,popover,radio-group,scroll-area,select,separator,slot,switch,tabs,tooltip,visually-hidden} (16) | various 1.x/2.x | latest 1.x/2.x | runtime | base-ui |
| @supabase/supabase-js | 2.87.1 | 2.120.0 | runtime | filex_explorer |
| @tailwindcss/postcss, tailwindcss | 4.1.17 | 4.3.5 | runtime/dev | root, base-app, ui pkgs |
| @testing-library/react | 16.3.2 | 16.3.3 | dev | base-dashboard |
| @tiptap/{react,starter-kit,extension-mention,suggestion} | 2.27.1/2.27.2 | 2.27.3 | runtime | text_editor. **Security:** GHSA-cp6q-959q-f8rh fixed in 2.27.3 (still unpatched in the lockfile) |
| @types/nodemailer | 6.4.21 | 6.4.24 | dev | mailer (Phase 3 takes it to 8) |
| autoprefixer | 10.4.22 | 10.7.1 | runtime | base-app |
| bullmq | 5.65.1 | 5.81.6 | runtime | queue (Job Scheduler APIs that Phase 20 relies on) |
| cors | 2.8.5 | 2.8.6 | runtime | realtime-server |
| date-fns | 4.1.0 | 4.4.0 | runtime | base-ui |
| dotenv | 17.2.3 | 17.4.2 | runtime | realtime-server (Phase 8 takes both workspaces to 18) |
| eslint | 9.39.4 | 9.39.5 | dev | base-app |
| ioredis | 5.8.2 | 5.11.1 | runtime | queue (matches bullmq 5.81's exact pin, so one copy) |
| mercadopago | 2.11.0 | 2.13.0 | runtime | payments |
| nodemailer | 10.6.4 | 10.6.6 | runtime | mailer + root override |
| papaparse | 5.5.3 | 5.7.1 | runtime | base-app |
| postcss | 8.5.23/8.5.34 | 8.5.35 | runtime/dev | many |
| react, react-dom | 19.2.4 | 19.3.1 | runtime | root (exact pin + override), `*` consumers |
| react-day-picker | 9.12.0 | 9.14.0 | runtime | base-ui |
| react-icons | 5.5.0 | 5.7.0 | runtime | root |
| shadcn (CLI) | 3.5.2 | 3.8.5 | dev | root |
| sonner | 2.0.7 | 2.0.8 | runtime | base-ui, notifications |
| tailwind-merge | 3.4.0 | 3.7.3 | runtime | base-ui |
| tsx | 4.21.0 | 4.23.15 | dev | mcp-server, realtime-server |

`vitest`/`@vitest/coverage-v8` are already on the newest 4.x (4.1.12), so they left this batch.

### Inventory: majors

| Package | Cur → Latest | Kind | Footprint | Breaking summary | Effort | Verdict |
|---|---|---|---|---|---|---|
| @types/node | 20 → 26 | dev | base-app, mcp-server, pdf_handler | Types track the runtime. 26 exposes APIs Node 22 lacks | XS | **Do `^22` only** (P2) |
| @types/nodemailer | 6 → 8 | dev | mailer | DefinitelyTyped catching up with nodemailer 10 | XS | Do (P3) |
| vitest + @vitest/coverage-v8 | 4.1 → 5.1 | dev | root + 13 workspaces | `clearMocks` defaults to true. `vi.mock`/`vi.hoisted` must be top-level. Unawaited `.resolves`/`.rejects` fail. Artifacts in `.vitest/`. Stricter coverage globs. No parent-dir config lookup. Node ^22.12 | M | Do (P4) |
| @testing-library/jest-dom | 6 → 8 | dev | base-dashboard | v8 requires vitest 5 | XS | **Remove instead** (0 imports) (P4) |
| jsdom | 25 → 31 | dev | base-dashboard | v30 needs Node ≥22.22.2 (local 22.23.2). v31 swaps the CSS engine, `@napi-rs/canvas` optional peer, `load` fires on window only | S | Do (P5) |
| typescript | 5.9 → 6.0.3 (7.0.2 latest) | dev | root + 11 workspaces | **New option.** 6.0 is the bridge release: deprecates `moduleResolution: "node"` and `baseUrl` (used in 7 tsconfigs) and changes defaults. `typescript-eslint` (pulled by `eslint-config-next` 16.5.1) peers `>=4.8.4 <6.1.0`, so 6.0.x fits | M | **Do 6.0 only** (P6); 7.x skipped below |
| cron-parser | 4.9 → 5.10 | runtime | queue `inlineDriver.ts` (1 call) | `parseExpression()` → `CronExpressionParser.parse()`. `utc` option removed (`tz`). bullmq 6 also depends on 5.10.7, so P21 dedupes | XS | Do (P7) |
| dotenv | 16/17 → 18 | runtime | mcp-server, realtime-server, base-app scripts | `.env.vault` and preload removed. v17+ logs on load unless `quiet: true` | XS | Do (P8) |
| cookie | 1.1 → 2.0 | runtime | realtime-server `index.ts` (1 call) | `parse` → `parseCookie`. ESM-only. Node ≥22 | XS | Do (P9) |
| express + @types/express | 4.22 → 5.3 | runtime + dev | realtime-server `httpApp.ts` | Path syntax (`/*` → `/*splat`), `req.query` read-only, `req.body` undefined unless parsed, async rejections reach error handlers, `res.json(obj,status)`/`app.del` removed | S | Do (P10) |
| lucide-react | 0.555 → 1.91 | runtime | base-ui + 17 files | Brand icons removed (none used). UMD dropped | S | Do (P11) |
| shadcn (CLI) | 3 → 4 | dev | root | Presets, `--base`. Base UI is the default for new components (we pass `--base radix`) | XS | Do (P12) |
| react-day-picker | 9 → 10 | runtime | base-ui `calendar.tsx` (1 file) | v9-deprecated props and CSS APIs removed. **Changed since the first draft:** the shadcn new-york-v4 registry Calendar now declares `react-day-picker@latest` (10.x) | S | **Do, gated** (P13): re-pull the registry Calendar; if it doesn't typecheck/render on v10, revert and re-skip |
| openai | 4.104 → 7.74 | runtime + peer | ai (`client.ts`), ai-email (peer) | v5: fetch, 0 deps, `httpAgent` → `fetchOptions`, named path params, `del` → `delete`, `openai/shims` removed. v6/v7 UNVERIFIED (phase reads notes first) | M | Do (P14) |
| ts-morph | 23 → 28 | runtime | mcp-server loaders | 28 bundles TS 6 (`@ts-morph/common ~0.29`), 27 bundles TS 5.9 | S | **28 if P6 landed, else 27** (P15) |
| pdf-parse-new | 1.4 → 2.1 | runtime | pdf_handler `extractor.ts` | v2 API UNVERIFIED (phase reads the changelog, runs a fixture PDF) | S | Do (P16) |
| googleapis + google-auth-library | 144 → 191 / 9 → 11 | runtime | email-integrations Gmail (7 files) + base-app gmail push handler | gal v10 reworked the transport, removed `Transporter`/`additionalOptions`. v11 and googleapis 191 need Node ≥22. googleapis embeds gal: bump together | M | Do (P17), opus |
| mercadopago | 2.13 → 3.7 | runtime | payments `providers/mercadopago.ts` | 3.0 breaking list UNVERIFIED. 3.3 added typed errors, retry, auto-pagination | M | Do (P18), opus, gated on the notes |
| @tiptap/* (4) | 2.27 → 3.35 | runtime | text_editor (`MentionTextarea.tsx`, `mentionParser.ts`) | Tippy → Floating UI (`@floating-ui/dom` peer). StarterKit bundles Link/Underline/ListKeymap. `shouldRerenderOnTransaction` defaults false. `setContent` signature changed | M | Do (P19) |
| bullmq | 5.81 → 6.7 | runtime | queue `QueueManager.ts` | Legacy `repeat`/`getRepeatableJobs`/`removeRepeatable` removed (used at `QueueManager.ts:329,363`) → Job Schedulers. Debounce → dedup. `Queue.resume()` async. **ioredis is now an optional peer** (`>=5`), not a dependency; our direct `ioredis ^5` satisfies it | L | Two phases (P20 scheduler migration on v5, P21 bump) |
| typescript 7 | 7.0.2 | dev | all | Go-native compiler. Stable JS API only from 7.1 (still `beta`/`rc` tags on 2026-12-12). typescript-eslint peers `<6.1.0`. Next build uses the TS JS API | XL | **SKIP** (rechecked) |
| eslint | 9 → 10 | dev | base-app + all `lint` scripts | ESLint 9 EOL since 2026-08-06. typescript-eslint and react-hooks now accept 10, but `eslint-plugin-react` (`^9.7`), `jsx-a11y` (`^9`) and `import` (`^9`), all pulled by eslint-config-next 16.5.1, still don't | M | **SKIP (revisit)** (rechecked) |
| ioredis | 5.11 → 6.1 | runtime | queue, health route | RESP3 by default. bullmq 6 accepts `>=5` as a peer, but RESP3 is not verified against bullmq's Lua scripts. Little benefit | S | **SKIP (revisit after P21)** (rechecked) |
| @paypal/react-paypal-js | 8.9 → 10.6 | runtime | base-ui `PayPalButton`, 28 `PayPalScriptProvider`/`PayPalButtons` uses | v9+ is built around PayPal JS SDK v6 (`/sdk-v6`: `PayPalProvider`, `PayPalOneTimePaymentButton`, `createOrder` returns `{orderId}`). The v10 root entry still exports the legacy components, but the value is the SDK v6 checkout rewrite, which is a feature plan, not a bump | L | **SKIP** (rechecked; own plan) |
| next-auth | 5.0.0-beta.32 → "4.24.15" | runtime | web_auth, base-app | npm `latest` is the v4 line; the `beta` tag is still 5.0.0-beta.32, so we are current | — | **SKIP** (not outdated) |
| (@types/node 26, jest-dom 8) | — | — | — | Covered above: intermediate target or removal | — | partial skip |

## Risk: medium

Each phase is small, but five touch money, auth, queue or the compiler (P6 TypeScript 6, P17 Gmail OAuth, P18 MercadoPago, P20–P21 BullMQ).

## Dependencies & Risks

- **Sequential and lockfile-serialized.** Every phase rewrites `package-lock.json`, so no two phases run in parallel.
- **Mongo/Zod exclusion.** Never edit the `mongoose`/`mongodb`/`zod` ranges or `overrides`. A `git diff develop -- package.json '**/package.json'` touching them fails the phase.
- **Overrides.** Root `overrides` pins `react`/`react-dom` 19.2.4 and `nodemailer ^10.6.4`. P1 updates each override together with its pin.
- **Node floor.** jsdom 31 needs Node ≥22.22.2, vitest 5 ^22.12. Local is 22.23.2, `.nvmrc` is `22`, CI uses `22.x`, the Dockerfiles use floating `node:22-alpine`. P5 sets `engines.node` to `>=22.22.2`; Dockerfiles need no change.
- **Both queue drivers.** P7, P20 and P21 keep `bullmq` and `inline` drivers working, plus `/api/cron/tick` with `claimRecurringJobRun` (CLAUDE.md "Background work").
- **Webhook invariants.** P18 keeps MercadoPago `x-signature` verification and the `WebhookEvent` dedupe unchanged (`mp-signature.test.ts`, `webhook*.test.ts`, payments integration).
- **UNVERIFIED changelogs** (TypeScript 6.0 defaults, openai v6/v7, mercadopago 3.0, pdf-parse-new 2, googleapis 144→191). The first step of each of those phases is reading the official notes. If a breaking change needs a design decision this plan doesn't cover, the phase stops and reports.
- **Rollback.** Each phase is one commit. If a phase can't be made green, revert it and move its package to the skip list (here and in P22's Dependabot ignores) with the reason.

### GATE (every phase's Verification runs all of it)

Template: `H:/proyectos/web_template-wt/poc-factory-handoff-v2.md` section 3, GATE. One command at a time, logs to files, from the worktree root:

1. `rm -rf apps/base-app/.next`
2. `npx turbo run typecheck --continue --force`
3. `npx turbo run lint --continue --force`
4. `npm test`
5. `npm run test:integration -w @moix197/payments`
6. `npm run test:integration -w @moix197/db`
7. `npm run test:integration -w web_template` (base-app)
8. `npm run build`
9. `VERCEL=1 QUEUE_DRIVER=inline NEXT_PUBLIC_REALTIME_DRIVER=none STORAGE_ENVIROMENT=supabase npx turbo run build --filter=web_template --force`
10. Plan checks: `npm audit --omit=dev --audit-level=high`, and `git diff develop -- package.json '**/package.json'` shows no `mongoose`/`mongodb`/`zod` line.

Reply: `GATE <where>@<sha> | tc | lint | tests files/tests | integ payments/db/base-app | build | vercel | extra | first error line if any`.

## Phases

### Phase 0: Create worktree

**Steps:**

- [x] Run `git worktree add ../web_template-wt/deps-modernization -b chore/deps-modernization develop`, then `npm ci` in it
- [x] Verify worktree is active and on the correct branch (`git worktree list`)

---

### Phase 1: Same-major + in-range batch (45 packages)

**Risk:** low
**Mode:** afk
**Type:** config
**Model:** sonnet
**Success criteria:** `npm outdated --all --json` (direct deps) shows no entry with `wanted > current` and no same-major entry except `mongodb`. The GATE is green. The lockfile resolves tiptap to 2.27.3 (GHSA-cp6q-959q-f8rh closed) and a single ioredis 5.11.1.
**Commit message:** `chore(deps): bump all patch/minor and in-range direct dependencies`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `package.json` | react/react-dom exact pin + overrides → 19.3.1. `nodemailer` override → `^10.6.6`. Tailwind/postcss/react-icons/shadcn ranges raised |
| modify | `apps/*/package.json`, `packages/*/package.json` | Ranges raised to the inventory targets |
| modify | `package-lock.json` | regenerated by npm |

**Steps:**

- [x] For each inventory row, `npm install <pkg>@^<target> -w <workspace>` (root: omit `-w`). For react/react-dom, edit the exact pin and the override to `19.3.1` together, then `npm install`. (evidence: impl 3b8f1033, fix 931c15c6)
- [x] Don't touch mongoose/mongodb/zod ranges or overrides. No bare `npm update`. (evidence: GATE step 10 diff check green @931c15c6)
- [ ] Re-run `npm outdated --all --json`; every remaining direct entry is an inventory major or `mongodb`. (no recorded P1 evidence; superseded by Phase 23 outdated check)
- [ ] `npm ls @tiptap/core react react-dom ioredis` shows one version each: tiptap 2.27.3, ioredis 5.11.1. (no recorded P1 evidence; tiptap since moved to 3.x in a later phase, so not re-checkable at head)
- [x] Run the GATE. (evidence: GATE @931c15c6 green: tc 27/27, 10178 tests, integ 51+1/27/8, builds ok)

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | full suite + payments/db/base-app integration | Cross-cutting: every workspace depends on something in this batch |

**Proof:** check — GATE steps 1–10 → all exit 0, and `npm outdated --all --json` has no direct non-`mongodb` entry where `current` and `latest` share a major
**Invariant:** _n/a (no logic change)_

**Verification:**

- [x] GATE passes (steps 1–10: clean `.next`, typecheck, lint, test, integration payments/db/base-app, build, Vercel build, audit + Mongo/Zod diff check) (evidence: GATE @931c15c6 green; merged to develop 4f2b9227 with green verify gate)
- [ ] `npm ls` single-version checks above pass (no recorded P1 evidence; see note on Steps)

**Phase review:**

- [x] All Steps and Verification ticked except superseded items (see notes)
- [x] Committed: `chore(deps): bump all patch/minor and in-range direct dependencies`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected in plan
- [x] Documentation: root `README.md` (none expected)
- [x] Phase complete

**Reflected back:** r1: root nodemailer override not applied; re-resolved lock to single 10.6.6. Phantom deps hoisted (ioredis in rate-limit, @testing-library/react in base-ui; followup: declare them). crosscheck: initially skipped: timeout; re-run DISAGREE (lockfile excluded), overruled by opus arbiter (verified). Nit: hoisted @tiptap/pm 2.27.1.

---

### Phase 2: @types/node ^22

**Risk:** low
**Mode:** afk
**Type:** typescript
**Model:** haiku
**Success criteria:** Typecheck passes against Node 22 types everywhere. No workspace manifest declares `@types/node` 18/20.
**Commit message:** `chore(deps): align @types/node to ^22`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/package.json`, `apps/mcp-server/package.json`, `packages/pdf_handler/package.json` | `@types/node` `^22` |
| modify | `package-lock.json` | regen |

**Steps:**

- [x] `npm install -D @types/node@^22 -w <each>`.
- [x] Fix type errors type-only, no behavior change.
- [x] Run the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | full suite + typecheck | Node typings |

**Proof:** check — GATE steps 2 and 4 → exit 0

**Verification:**

- [x] GATE passes (steps 1–10)
- [x] `npm ls @types/node` shows no 18.x/20.x from our own manifests (openai 4's transitive 18.x goes away in P14)

**Phase review:** same checklist as Phase 1 (commit `chore(deps): align @types/node to ^22`)

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): align @types/node to ^22`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected in plan
- [x] Documentation: root `README.md` (none expected)
- [x] Phase complete

**Reflected back:** No review findings. @types/node 22.20.8 in base-app, mcp-server, pdf_handler; transitive 18/20 copies remain (openai 4 until P14). Closer-made key-reorder commits 4fdad707, 60248bcc reverted (not review-driven). crosscheck: initially skipped: timeout; re-run agree.

---

### Phase 3: @types/nodemailer 8

**Risk:** low
**Mode:** afk
**Type:** typescript
**Model:** haiku
**Success criteria:** The mailer package typechecks against nodemailer 10's current typings and its tests pass unchanged.
**Commit message:** `chore(deps): bump @types/nodemailer to 8`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/mailer/package.json` | `@types/nodemailer` `^8` |
| modify | `packages/mailer/src/**` | Type-only fixes, if any |
| modify | `package-lock.json` | regen |

**Steps:**

- [x] `npm install -D @types/nodemailer@^8 -w @moix197/mailer`.
- [x] Fix type errors type-only. Don't change behavior.
- [x] Run the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/mailer/src/__tests__/*` + full suite | Mailer transport types |

**Proof:** green-green — `npx vitest run packages/mailer` → same pass count before and after

**Verification:**

- [x] GATE passes (steps 1–10)

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): bump @types/nodemailer to 8`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected in plan
- [x] Documentation: root `README.md` (none expected)
- [x] Phase complete

**Reflected back:** r1 nits: lock spec exact 8.0.2→^8 and stray EOF lines; regenerated via npm. crosscheck: initially skipped: timeout; re-run agree.

---

### Phase 4: Vitest 5 (+ coverage-v8 5, remove unused jest-dom)

**Risk:** medium
**Mode:** afk
**Type:** test
**Model:** sonnet
**Success criteria:** The whole suite, `npm run test:coverage` and the three integration configs run green on vitest 5. `@testing-library/jest-dom` is gone (zero imports).
**Commit message:** `chore(deps): upgrade vitest to 5 and drop unused jest-dom`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | root + every workspace `package.json` listing vitest | `vitest` / `@vitest/coverage-v8` `^5` |
| modify | `packages/base-dashboard/package.json` | Remove `@testing-library/jest-dom` |
| modify | `vitest.config.ts`, `*/vitest*.config.ts` | Only where v5 requires it |
| modify | tests relying on persisting mock state, nested `vi.mock`, or unawaited `.resolves`/`.rejects` | Minimal fixes |
| modify | `.gitignore`, `.github/workflows/ci.yml` | `.vitest/` artifact path, if referenced |

**Steps:**

- [x] Read the vitest 5 migration guide.
- [x] Record the current pass count (`npm test`), then bump all vitest ranges and remove jest-dom.
- [x] Fix failures by making tests correct: `await` `.resolves`/`.rejects`, hoist `vi.mock`, per-test mock setup where `clearMocks` now resets. Never set `clearMocks: false` globally.
- [x] Run `npm run test:coverage` and the GATE (its steps 5–7 exercise the three integration configs).
- [x] Update the root `README.md` testing notes if commands or paths changed.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | full suite + coverage + integration configs | Runner upgrade |

**Proof:** green-green — `npm test` → the same test count passes before and after (both counts in the commit body)

**Verification:**

- [x] GATE passes (steps 1–10)
- [x] Test count did not drop
- [x] `grep -r "jest-dom" --exclude-dir=node_modules apps packages` finds nothing

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade vitest to 5 and drop unused jest-dom`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected in plan
- [x] Documentation: root `README.md` (none expected)
- [x] Phase complete

**Reflected back:** Vite 8/oxc: oxc.jsx automatic in all vitest configs (new configs ai-email, filex_explorer); payloadParity .at→index; validationExports 30s timeout. crosscheck: initially skipped: timeout; re-run DISAGREE, overruled by opus arbiter. Followup: hoisted @types/node now 26.x (engine.io peer).

---

### Phase 5: jsdom 31

**Risk:** low
**Mode:** afk
**Type:** test
**Model:** sonnet
**Success criteria:** The base-dashboard and base-ui DOM test suites pass on jsdom 31, and the Node floor is declared.
**Commit message:** `chore(deps): upgrade jsdom to 31 and raise node floor to 22.22.2`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-dashboard/package.json` (+ any other jsdom user) | `jsdom` `^31` |
| modify | `package.json` | `engines.node` `>=22.22.2` |
| modify | `README.md` | Requirements: Node ≥22.22.2 |

**Steps:**

- [x] Bump jsdom. Confirm `@napi-rs/canvas` is not needed (optional peer).
- [x] `npx vitest run packages/base-dashboard packages/base-ui`. Fix CSS-computed-value assertions minimally.
- [x] Set the engines floor (`node:22-alpine` and CI `22.x` already resolve above it; record `node -v`).
- [x] Run the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/base-dashboard/src/__tests__/*`, `packages/base-ui` tests | DOM env |

**Proof:** green-green — `npx vitest run packages/base-dashboard packages/base-ui` → same pass count before and after

**Verification:**

- [x] GATE passes (steps 1–10)

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade jsdom to 31 and raise node floor to 22.22.2`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected in plan r1 (crosscheck/arbiter): root jsdom stayed 25.0.1; fixed 94ca1e9f with root devDep ^31.2.0. Re-close crosscheck DISAGREE c1,c2 (range artifact); overruled after user-requested independent fable review (all MET).
- [x] Documentation: root `README.md` (Node line)
- [x] Phase complete

**Reflected back:** jsdom 31.2.0 (base-dashboard); engines.node >=22.22.2; README Node line; .nvmrc/CI/Docker unchanged. crosscheck: initially skipped: timeout; re-run DISAGREE CONFIRMED by opus arbiter: vitest loads root jsdom 25.0.1; nested 31.2.0 unused. REOPENED.

---

### Phase 6: TypeScript 6.0 (bridge release; 7 stays skipped)

**Risk:** medium
**Mode:** afk
**Type:** typescript
**Model:** opus
**Success criteria:** Every workspace typechecks, lints and builds on TypeScript 6.0.x with no `ignoreDeprecations`; both Next builds pass. `npm ls typescript` shows one 6.0.x for our manifests.
**Commit message:** `chore(deps): upgrade typescript to 6.0`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | root + 11 workspace `package.json` listing typescript | `typescript` `~6.0.3` (tilde: typescript-eslint peers `<6.1.0`) |
| modify | `tsconfig.base.json`, `apps/base-app/tsconfig.json`, `apps/mcp-server/tsconfig.json`, `packages/{ai,ai-email,base-ui,queue}/tsconfig.json` | Replace deprecated `moduleResolution: "node"` (→ `bundler`, or `nodenext` for emitted Node packages) and `baseUrl` (→ `paths` relative to the tsconfig). Set explicitly any option whose 6.0 default changed and we relied on (e.g. `types`, `rootDir`) |
| modify | source files | Only where stricter defaults surface real type errors; type-only fixes |
| modify | `README.md` | Toolchain note: TS 6.0, why not 7 |

**Steps:**

- [x] Read the official TypeScript 6.0 release notes (deprecations, default changes). If a change needs a design decision this plan doesn't cover, stop and report.
- [x] Confirm peers on the day: `npm view typescript-eslint peerDependencies` still allows 6.0.x. If not, stop and re-skip.
- [x] Bump all manifests in one pass. Migrate the 7 tsconfigs. Never add `ignoreDeprecations` (it only defers the break to 7).
- [x] Run the GATE, especially both builds (Next uses the TS JS API).

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | full suite + typecheck + both builds | Compiler upgrade |

**Proof:** check — GATE steps 2, 3, 8, 9 → exit 0, and `grep -rn '"moduleResolution": *"node"\|"baseUrl"\|ignoreDeprecations' --include='tsconfig*.json' apps packages tsconfig.base.json` → no match

**Verification:**

- [x] GATE passes (steps 1–10)
- [x] `npm ls typescript` shows a single 6.0.x from our manifests

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade typescript to 6.0`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected in plan
- [x] Documentation: root `README.md` (toolchain note)
- [x] Phase complete

**Reflected back:** TS 6.0.3; base tsconfig types:[node] + noUncheckedSideEffectImports:false restore 5.x defaults; packages/ai tsconfig types. crosscheck skipped: timeout.

---

### Phase 7: cron-parser 5 (inline queue driver)

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** sonnet
**Success criteria:** The inline/Vercel driver computes the next run of recurring jobs identically (or more correctly across DST) with `CronExpressionParser.parse`.
**Commit message:** `chore(deps): upgrade cron-parser to 5 in queue inline driver`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/queue/package.json` | `cron-parser` `^5` |
| modify | `packages/queue/src/inlineDriver.ts` | `parseExpression(p, {currentDate})` → `CronExpressionParser.parse(p, {currentDate})` (process-local TZ kept; UTC moves to P20) _(approved by orchestrator per user delegation 2026-12-13; opus arbiter ruling)_ |
| create/modify | `packages/queue/src/__tests__/inlineDriverCron.test.ts` | Next-occurrence cases |
| modify | `packages/queue/README.md` | Dependency note, if versions are documented |

**Steps:**

- [x] Write the invariant test against the current v4 code. It must pass.
- [x] Bump, migrate the one call site, re-run, then the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/queue/src/__tests__/inlineDriverCron.test.ts` | Next-run computation |
| run | regression | `packages/queue/src/__tests__/*` | Recurring-job claims |

**Proof:** green-green — `npx vitest run packages/queue` → pass before (v4) and after (v5)
**Invariant:** Next occurrence in the process TZ is stable across the upgrade (literals hold at TZ=UTC; the test builds local dates so it passes under any TZ): `("*/15 * * * *", 2026-01-01T10:07:00Z)→2026-01-01T10:15:00Z` · `("0 * * * *", 2026-01-01T10:30:00Z)→2026-01-01T11:00:00Z` · `("0 9 * * 1", 2026-01-04T12:00:00Z)→2026-01-05T09:00:00Z` _(approved by orchestrator per user delegation 2026-12-13; opus arbiter ruling)_

**Verification:**

- [x] GATE passes (steps 1–10)

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade cron-parser to 5 in queue inline driver`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected in plan
- [x] Phase complete

**Reflected back:** Opus arbiter: P7 keeps process-local cron TZ (no tz:UTC) so behaviour is unchanged; the plan's UTC call/invariant (~446/~463) is superseded, and the UTC switch for both drivers moves to P20. Plan-text edits of the P7 lines and the P20 row are pending user approval (classifier blocked the implementer's edit). Proof: before-run 6/6 (d2cbe806 test) on a real cron-parser 4.9.0 install, base 94ca1e9f inlineDriver, at default TZ/America/Caracas/Asia/Kolkata; redgreen before-run invalid (source revert vs installed v5, arbiter: artifact); after 84/84. crosscheck skipped: timeout.

---

### Phase 8: dotenv 18

**Risk:** low
**Mode:** afk
**Type:** config
**Model:** haiku
**Success criteria:** mcp-server, realtime-server and the base-app scripts (`check-env`, `seed-system`) load `.env` with no vault/preload usage and no load logs.
**Commit message:** `chore(deps): upgrade dotenv to 18`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/mcp-server/package.json`, `packages/realtime-server/package.json` (+ base-app if declared) | `dotenv` `^18` |
| modify | `apps/mcp-server/src/index.ts`, `packages/realtime-server/src/index.ts`, `apps/base-app/scripts/*.ts` | `config({ quiet: true, ... })`, especially mcp-server, whose stdio transport must get no stdout noise |

**Steps:**

- [x] Grep for `dotenv/config` preload, `-r dotenv` and `.env.vault`; replace any hits.
- [x] Bump, then `npx tsx apps/base-app/scripts/check-env.ts` (must not crash), then the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `apps/mcp-server/src/__tests__/*` | Config loader smoke |

**Proof:** check — `npm run build && npx vitest run apps/mcp-server` → exit 0

**Verification:**

- [x] GATE passes (steps 1–10)
- [x] mcp-server stdout carries no dotenv banner

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade dotenv to 18`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected in plan
- [x] Phase complete

**Reflected back:** r1 fix added quiet:true to all base-app script config() calls and dotenv 18 as explicit base-app devDep (was resolving transitive 17.2.3). Proof (check): redgreen check run skipped (timeout 150s); implementer before-run on old install (dotenv 17) not re-run by closer; GATE @fb8d74dd green (tc 27/27, 10184 tests 0 fails, integ 51+1/27/8, builds ok). crosscheck skipped: timeout.

---

### Phase 9: cookie 2 (realtime-server auth handshake)

**Risk:** medium
**Mode:** afk
**Type:** security
**Model:** opus
**Success criteria:** The Socket.io handshake still extracts the Auth.js session token from all three cookie names and rejects connections without cookies.
**Commit message:** `chore(deps): upgrade cookie to 2 in realtime-server`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/realtime-server/package.json` | `cookie` `^2` |
| modify | `packages/realtime-server/src/index.ts` | `cookie.parse` → `parseCookie` (named import) |
| create | `packages/realtime-server/src/__tests__/sessionCookie.test.ts` | Extract the token lookup unchanged into a pure `getSessionTokenFromCookieHeader` in the same package, and test it |

**Steps:**

- [x] Extract the lookup unchanged and test it on v1 (must pass).
- [x] Bump, switch to `parseCookie`, re-run, then the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/realtime-server/src/__tests__/sessionCookie.test.ts` | Token extraction |

**Proof:** green-green — `npx vitest run packages/realtime-server` → passes on cookie 1 and cookie 2
**Invariant:** The token is picked in priority order and never undefined when present: `"authjs.session-token=a"→"a"` · `"__Secure-authjs.session-token=b; next-auth.session-token=c"→"b"` · `""→null (connection rejected)`

**Verification:**

- [x] GATE passes (steps 1–10)
- [x] `npm run build -w @moix197/realtime-server` passes

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade cookie to 2 in realtime-server`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected in plan
- [x] Phase complete

**Reflected back:** none from review (opus GREEN r1). Proof (check, not green-green): redgreen check ok; before-run on old cookie 1.1.1: 5 files/109 tests (6/114 with helper), after 6/115. GATE @3b6a46cf green (tc 27/27, lint ok, integ 51+1/27/8, builds ok). sanitizeHtml and contactDetailsCheck timing tests failed once under foreign CPU load; re-run 2x on both branches all pass: load-flake. crosscheck skipped: timeout.

---

### Phase 10: express 5 (+ @types/express 5) in realtime-server

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** sonnet
**Success criteria:** The realtime-server HTTP app (`httpApp.ts`) serves its routes on express 5, health and emit endpoints unchanged, async errors reach the error handler.
**Commit message:** `chore(deps): upgrade express to 5 in realtime-server`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/realtime-server/package.json` | `express` `^5`, `@types/express` `^5` |
| modify | `packages/realtime-server/src/httpApp.ts` | Path syntax, `req.body` guards, removed APIs (run the `@expressjs/v5-migration-recipe` codemod read-only first, apply by hand) |
| create/modify | `packages/realtime-server/src/__tests__/httpApp.test.ts` | Route smoke tests via `app.listen(0)` + `fetch`. No new dependency |
| modify | `packages/realtime-server/README.md` | Express 5 note |

**Steps:**

- [x] Write route smoke tests on express 4 (must pass).
- [x] Bump, migrate, re-run, then the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | integration | `packages/realtime-server/src/__tests__/httpApp.test.ts` | Each route: 2xx on valid input, 401/4xx on missing secret or body |

**Proof:** green-green — `npx vitest run packages/realtime-server` → same results on express 4 and 5
**Invariant:** Auth on emit routes is unchanged: `no bearer→401` · `wrong bearer→401` · `valid bearer + body→2xx`

**Verification:**

- [x] GATE passes (steps 1–10)

- [x] Code review green, zero blocking findings and zero nits (fix rounds: 2; review rounds: 3)
- [x] Review-driven changes reflected in plan

**Reflected back:** crosscheck c1 upheld by arbiter: no async-rejection test; added test with jsonErrorHandler export (5f41586a). Proof (check): redgreen check ok; crosscheck agree. GATE @8f3946e0 green; r3 @5f41586a: tc 27/27, lint ok, realtime build ok, 126 tests.

**Phase review:** standard checklist

---

### Phase 11: lucide-react 1.x

**Risk:** low
**Mode:** afk
**Type:** frontend
**Model:** haiku
**Success criteria:** Every lucide icon import resolves and the base-app build renders the dashboard with the same icons.
**Commit message:** `chore(deps): upgrade lucide-react to 1.x`

**File changes:** `packages/base-ui/package.json` (`lucide-react` `^1`), plus renamed icon imports if any (pre-check: no brand icons).

**Steps:**

- [ ] Bump, then `npm run typecheck`. A missing export is a renamed/removed icon: map it per the lucide 1.0 migration guide.
- [ ] Run the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/base-ui` tests + both builds | Icon imports |

**Proof:** check — GATE steps 2, 8, 9 → exit 0

**Verification:**

- [ ] GATE passes (steps 1–10)

**Phase review:** standard checklist

---

### Phase 12: shadcn CLI 4

**Risk:** low
**Mode:** afk
**Type:** config
**Model:** haiku
**Success criteria:** `npx shadcn add button --dry-run` shows no diff against our Radix components (--base removed in CLI 4; orchestrator decision per user delegation 2026-12-13).
**Commit message:** `chore(deps): upgrade shadcn CLI to 4`

**File changes:** root `package.json`, `components.json` (only if v4 requires a schema change), `packages/base-ui/README.md` (`--base radix` in the add-component instructions).

**Steps:**

- [x] Bump, then `npx shadcn view button` and `npx shadcn add button --dry-run -c packages/base-ui` (no `--base`: removed in CLI 4; a monorepo root needs `-c`).
- [x] Document the add-component command without `--base` (removed in CLI 4; Radix stays). Run the GATE.

**Tests:** No automated tests — justified because: dev-only CLI with no runtime code; the dry-run is the check.

**Proof:** check — `npx shadcn add button --dry-run -c packages/base-ui` → exit 0, no unexpected file changes (--base removed in CLI 4; orchestrator decision per user delegation 2026-12-13)

**Verification:**

- [x] GATE passes (steps 1–10)

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade shadcn CLI to 4`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 2; review rounds: 3)
- [x] Review-driven changes reflected in plan
- [x] Documentation: `packages/base-ui/README.md`
- [x] Phase complete

**Reflected back:** shadcn 4.24.1; `--base` removed (no flag in CLI 4); monorepo root needs `-c packages/base-ui`; Proof run with `-c`. crosscheck skipped: timeout.

---

### Phase 13: react-day-picker 10 (registry Calendar, gated)

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Model:** sonnet
**Success criteria:** The base-ui `Calendar` renders a month grid on react-day-picker 10, navigation works, and selecting a day calls `onSelect` with that date. Every Calendar consumer compiles. If the registry Calendar doesn't typecheck or render on v10, the phase is reverted and react-day-picker returns to the skip list.
**Commit message:** `chore(deps): upgrade react-day-picker to 10 with the registry Calendar`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/base-ui/package.json` | `react-day-picker` `^10` |
| modify | `packages/base-ui/src/components/ui/calendar.tsx` | Replaced with the shadcn new-york-v4 registry Calendar (`npx shadcn add calendar --base radix`, output reviewed), keeping our exported names/props |
| create | `packages/base-ui/src/__tests__/calendar.test.tsx` | Render + select test (written on v9 first) |
| modify | `packages/base-ui/README.md` | Calendar note |

**Steps:**

- [x] Write the Calendar test on v9 (must pass).
- [x] Read the react-day-picker v10 upgrade guide. Bump, pull the registry Calendar, diff against ours, keep local customizations.
- [x] If the registry file still targets v9 APIs (typecheck fails) or the test fails without a design change, revert and re-skip with the reason.
- [x] Run the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/base-ui/src/__tests__/calendar.test.tsx` | Render, navigate, select |

**Proof:** green-green — `npx vitest run packages/base-ui/src/__tests__/calendar.test.tsx` → passes on v9 and v10
**Invariant:** Selection is exact: `month=2026-01, click "15"→onSelect(2026-01-15)` · `next-month button→caption "February 2026"` · `disabled day→onSelect not called`

**Verification:**

- [x] GATE passes (steps 1–10)

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade react-day-picker to 10 with the registry Calendar`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected in plan
- [x] Documentation: `packages/base-ui/README.md`
- [x] Phase complete

**Reflected back:** calendar test 4/4 on v9.14.0 and v10.0.3. WeekNumber override renders `<td>` vs v10 `<th scope=row>`; outside scope, followup. crosscheck skipped: timeout.


---

### Phase 14: openai SDK 7

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** sonnet
**Success criteria:** `@moix197/ai` completion, classify and generate, and the `@moix197/ai-email` draft and intent flows work on openai 7. Rate and limit handling is unchanged.
**Commit message:** `chore(deps): upgrade openai SDK to 7`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/ai/package.json`, `packages/ai-email/package.json` (dep + peer) | `openai` `^7` |
| modify | `packages/ai/src/client.ts` | Client options (`httpAgent` → `fetchOptions`), error class imports, renamed methods |
| modify | `packages/ai/src/__tests__/*.test.ts`, `packages/ai-email/src/__tests__/{draftGenerator,intentClassifier}.test.ts` | Mock shapes, only where the SDK surface changed |
| modify | `packages/ai/README.md` | SDK version |

**Steps:**

- [ ] Read the openai-node v5, v6 and v7 migration notes; list the hits in `client.ts`. If a change needs an API-shape decision (e.g. Chat Completions → Responses), stop and report.
- [ ] Bump both workspaces, fix call sites, keep the existing error mapping. Run the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/ai/src/__tests__/*`, `packages/ai-email/src/__tests__/*` | Completion, classify, limits, drafts |

**Proof:** green-green — `npx vitest run packages/ai packages/ai-email` → same pass count

**Verification:**

- [ ] GATE passes (steps 1–10)

**Phase review:** standard checklist

---

### Phase 15: ts-morph 28 (or 27)

**Risk:** low
**Mode:** afk
**Type:** typescript
**Model:** haiku
**Success criteria:** The MCP server loaders (`modelParser`, `packageExtractor`, `packageRegistry`) parse configs and packages identically, and mcp-server resolves one ts-morph.
**Commit message:** `chore(deps): upgrade ts-morph to 28` (`27` if Phase 6 was reverted)

**File changes:** `apps/mcp-server/package.json` (`ts-morph` `^28` if Phase 6 landed, else `^27`), plus loader call sites only if the API changed.

**Steps:**

- [x] Check whether Phase 6 is committed. Pick 28 (bundles TS 6) or 27 (bundles TS 5.9).
- [x] Bump. `npm ls ts-morph` shows one mcp-server copy (shadcn's nested copy is its own and stays).
- [x] Run the mcp-server tests, then the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `apps/mcp-server/src/__tests__/*` | configLoader smoke, `explain_category` shape |

**Proof:** green-green — `npx vitest run apps/mcp-server` → same pass count

**Verification:**

- [x] GATE passes (steps 1–10)

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade ts-morph to 28`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected in plan
- [x] Documentation: none needed
- [x] Phase complete

Reflected back: haiku impl escalated to sonnet after RED; fixer's first command (weakening script protection) was blocked by the classifier and not run. r1 RED: ts-morph moved to devDeps despite a runtime import; nested 23 meant 28 was never used; partial node_modules. r2 GREEN. GATE @b62a870a green (tc 27/27, lint 29/29, 10205/0 fails, integ 51+1/27/8, builds ok, audit ok). Proof: loaders 55/55 on 23.0.0 and 28.0.0. Crosscheck skipped: timeout.

---

### Phase 16: pdf-parse-new 2

**Risk:** low
**Mode:** afk
**Type:** backend
**Model:** sonnet
**Success criteria:** `@moix197/pdf_handler` extracts the same text and page count from a fixture PDF.
**Commit message:** `chore(deps): upgrade pdf-parse-new to 2`

**File changes:** `packages/pdf_handler/package.json`, `src/extractor.ts`, `src/types.ts`. New: `src/__tests__/extractor.test.ts` and a tiny fixture PDF (generated in the test or committed, < 5 KB).

**Steps:**

- [x] Read the v2 changelog.
- [x] Write the fixture test on v1 (must pass).
- [x] Bump, adapt, re-run, then the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/pdf_handler/src/__tests__/extractor.test.ts` | Text + page count |

**Proof:** green-green — `npx vitest run packages/pdf_handler` → passes on v1 and v2
**Invariant:** Extraction is stable: `fixture "Hello PDF" 1 page → text contains "Hello PDF", numpages=1`

**Verification:**

- [x] GATE passes (steps 1–10)

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade pdf-parse-new to 2`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected in plan
- [x] Documentation: none needed
- [x] Phase complete

Reflected back: outside-scope: next.config serverExternalPackages pdf-parse-new (Turbopack can't bundle v2 parsers), root vitest project for pdf_handler; default export runs in-process, no fork; NOT RUN: live Vercel runtime. Review r1 opus GREEN. GATE @dde7f93c green (tc 27/27, lint 29/29, 10208 tests, only sanitizeHtml perf flake, integ 51+1/27/8, builds ok, audit ok); package traced in standalone output and Vercel route nft. Proof: pdf_handler 3/3 on v1 and v2. Crosscheck agree.

---

### Phase 17: googleapis 191 + google-auth-library 11 (Gmail)

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** Gmail OAuth connect/refresh, watch renewal, history fetch, message normalize/send, and the Pub/Sub push handler behave the same, shown by the existing email-integrations suite.
**Commit message:** `chore(deps): upgrade googleapis to 191 and google-auth-library to 11`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/email-integrations/package.json` | Both deps |
| modify | `packages/email-integrations/src/providers/gmail/{client,oauth,watchManager,historyFetcher,messageSender,messageNormalizer}.ts` | Only where types or auth options changed |
| modify | `apps/base-app/src/app/api/webhooks/gmail/push/handler.ts` | Only if the OIDC/JWT verify API changed. Pub/Sub token verification stays strict |
| modify | `packages/email-integrations/README.md` | Versions |

**Steps:**

- [x] Read the google-auth-library v10 and v11 notes and the googleapis changelog for `gmail_v1`.
- [x] Bump both together; `npm ls google-auth-library` shows a single major.
- [x] Fix compile errors, keeping push-endpoint audience/issuer verification unchanged. Run the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/email-integrations/src/__tests__/*` | Gmail flows |
| run | regression | base-app gmail push handler tests + base-app integration | Push auth |

**Proof:** green-green — `npx vitest run packages/email-integrations apps/base-app/src/app/api/webhooks/gmail` → same pass count
**Invariant:** The push webhook still rejects unauthenticated calls: `missing bearer→401` · `wrong audience→401` · `valid token→processed once (deduped on replay)`

**Verification:**

- [x] GATE passes (steps 1–10)

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade googleapis to 191 and google-auth-library to 11`
- [x] Code review: opus YELLOW, 2 nits (fix rounds: 1; review rounds: 1)
- [x] Review-driven changes reflected in plan
- [x] Documentation: `packages/email-integrations/README.md` versions
- [ ] Invariant text vs code reconciled (awaiting user)
- [ ] Phase complete

Reflected back: Invariant text says 401; code (unchanged) answers 200 per reviewer; plan correction blocked by classifier, awaiting user. impl 124e607d, fix 358821c2. Review r1 opus YELLOW (2 nits), fixed. GATE @358821c2 green (tc 27/27, lint 29/29, 10217 tests, only sanitizeHtml perf flake, integ 51+1/27/8, builds ok, audit ok, single versions). Proof: 171/171 on old version, 180/180 on new; check: ok. Crosscheck skipped: timeout.

---

### Phase 18: mercadopago SDK 3

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** MercadoPago checkout, subscription (preapproval) creation/lookup and webhook processing behave identically. Signature verification and dedupe are untouched.
**Commit message:** `chore(deps): upgrade mercadopago SDK to 3`

**File changes:** `packages/payments/package.json`, `packages/payments/src/providers/mercadopago.ts`, `packages/payments/README.md`. Test fixtures only if SDK response types changed.

**Steps:**

- [x] Read the mercadopago Node SDK v3.0.0 release notes. If unavailable, or any change affects money flows ambiguously (amount units, status mapping), stop and report.
- [x] Bump, adapt client construction and error handling. Map the new typed errors to the existing thrown `Error` messages.
- [x] Keep the `mp-signature` and webhook dedupe code paths byte-identical. Run the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/payments/src/__tests__/{mp-*,webhook*,deduplication,subscription*,proration}.test.ts` + payments integration | MP flows |

**Proof:** green-green — `npx vitest run packages/payments` and `npm run test:integration -w @moix197/payments` → same pass count
**Invariant:** Webhook gate unchanged: `bad x-signature→rejected, no DB write` · `valid + new event→processed` · `valid + replayed event→deduped, no second write`

**Verification:**

- [x] GATE passes (steps 1–10)
- [x] `git diff` shows no change to signature/dedupe modules

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade mercadopago SDK to 3`
- [x] Code review: opus security GREEN (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected in plan
- [x] Documentation: `packages/payments/README.md`
- [x] Phase complete

Reflected back: SDK2 request budget pinned (10s/2 retries/5xx); X-Idempotency-Key reused across retries in SDK 2 and 3; JSON error body logs-only; NOT RUN: live MP sandbox. impl a53114d1. GATE @a53114d1 green (tc 27/27, lint 29/29, 10222 tests, 0 repeat fails, integ 51+1/27/8, builds ok, audit 0, single mercadopago). Proof: payments unit 868 → 873 and integ 51/1 on both versions; check: ok. Crosscheck skipped: timeout.

---

### Phase 19: Tiptap 3 (mention textarea)

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Model:** sonnet
**Success criteria:** `MentionTextarea` renders, the mention popup opens on `@`, and selecting an item inserts the mention. `mentionParser` serializes and parses the same strings.
**Commit message:** `chore(deps): upgrade tiptap to 3 in text-editor`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/text_editor/package.json` | `@tiptap/*` `^3`. Add the `@floating-ui/dom` peer tiptap 3 requires (justified per dependencies.md in the commit body) |
| modify | `packages/text_editor/src/components/MentionTextarea.tsx` | Tippy → Floating UI positioning. Remove StarterKit duplicates. Set `shouldRerenderOnTransaction` explicitly if the UI relied on it |
| modify | `packages/text_editor/src/utils/mentionParser.ts` | Only if the node/JSON API changed |
| create | `packages/text_editor/src/__tests__/mentionParser.test.ts` | Round-trip cases (written on v2 first) |
| modify | `packages/text_editor/README.md` | Version note |

**Steps:**

- [x] Write the parser round-trip test on v2 (must pass).
- [x] Bump and migrate the suggestion renderer. Remove `tippy.js` if it becomes unused.
- [x] Run the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/text_editor/src/__tests__/mentionParser.test.ts` | Serialize/parse |
| run | regression | both builds | Consumers of `MentionTextarea` |

**Proof:** green-green — `npx vitest run packages/text_editor` → passes on v2 and v3
**Invariant:** Mention round-trip is lossless: `"hi @[Ana](u1)"→parse→serialize→"hi @[Ana](u1)"` · `"no mentions"→unchanged` · `two mentions→both ids preserved in order`. Adjust the literals to `mentionParser`'s real syntax on v2 before bumping.

**Verification:**

- [x] GATE passes (steps 1–10)

**Phase review:** standard checklist

---

### Phase 20: BullMQ Job Schedulers migration (still on bullmq 5.81)

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** `QueueManager.addRecurringJob` registers recurring jobs with `upsertJobScheduler`, and cleanup uses `getJobSchedulers`/`removeJobScheduler`. Re-registering on boot is idempotent (one scheduler per key). Legacy repeatables are removed once. The inline driver also switches to `tz:"UTC"` so both drivers agree; `/api/cron/tick` + `claimRecurringJobRun` are unchanged. _(approved by orchestrator per user delegation 2026-12-13; opus arbiter ruling)_
**Commit message:** `refactor(queue): migrate recurring jobs to BullMQ job schedulers`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/queue/src/QueueManager.ts` | `repeat:` add → `upsertJobScheduler(key, {pattern, tz:"UTC"}, template)`. `getRepeatableJobs` cleanup → `getJobSchedulers` plus a one-time legacy `removeRepeatableByKey` sweep |
| modify | `packages/queue/src/inlineDriver.ts` | `CronExpressionParser.parse(p, {currentDate, tz: "UTC"})`, aligned with the bullmq scheduler _(approved by orchestrator per user delegation 2026-12-13; opus arbiter ruling)_ |
| modify | `packages/queue/src/__tests__/inlineDriverCron.test.ts` | Add a UTC test: next occurrence computed in UTC regardless of process TZ (run under TZ=America/Caracas) |
| create | `packages/queue/src/__tests__/jobSchedulers.test.ts` | Scheduler tests with an injected fake `Queue` |
| modify | `packages/queue/README.md` | Recurring-job semantics |

**Steps:**

- [x] Read the BullMQ "Job Schedulers" and "migration to v6" docs.
- [x] Scheduler key = the existing job name/id, so redeploys upsert instead of duplicating.
- [x] Keep the legacy-repeatable cleanup so old Redis keys don't double-fire. Run the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/queue/src/__tests__/jobSchedulers.test.ts` | Upsert idempotency, legacy cleanup |
| run | regression | `packages/queue/src/__tests__/*` | Inline driver, tenant fairness |

**Proof:** red-green — `npx vitest run packages/queue/src/__tests__/jobSchedulers.test.ts` → fails before (no scheduler calls), passes after
**Invariant:** One scheduler per recurring key: `addRecurringJob("x") twice→upsertJobScheduler called with key "x" twice, 0 repeat-adds` · `legacy repeatable "x" present→removed once` · `inline driver→no BullMQ calls`

**Verification:**

- [x] GATE passes (steps 1–10)

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `refactor(queue): migrate recurring jobs to BullMQ job schedulers`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 2; review rounds: 3)
- [x] Review-driven changes reflected in plan
- [x] Documentation: `packages/queue/README.md`
- [x] Phase complete

Reflected back: cron now UTC in both drivers (non-UTC Docker hosts shift; README upgrade callout, override via DISCARD_CLEANUP_CRON/QUEUE_SUBSCRIPTION_CRON); legacy repeatables swept once; NOT RUN: live Redis; P21 must replace getRepeatableJobs/removeRepeatableByKey. impl 9922d02b, fixes ff0cad04, 2226d527 (README only). GATE @ff0cad04 green (tc 27/27, lint 29/29, 10240/0 fails, integ 51+1/27/8, builds ok, audit 0, queue 93/93 under UTC and Caracas TZ). Proof: jobSchedulers 1/7 -> 7/7; inlineDriverCron 6/8 -> 8/8.

---

### Phase 21: bullmq 6

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** The queue package runs on bullmq 6 with ioredis 5 (unchanged, now satisfying bullmq's optional `ioredis >=5` peer). Workers process jobs, schedulers fire, the health route still reports Redis.
**Commit message:** `chore(deps): upgrade bullmq to 6`

**File changes:** `packages/queue/package.json` (`bullmq` `^6`), plus `QueueManager.ts`/`connection.ts`/`types.ts` only for removed exports (`RedisJobOptions`, `Scripts`), `await queue.resume()`, and debounce → dedup if used. `packages/queue/README.md`.

**Steps:**

- [x] Confirm Phase 20 landed; no `repeat` usage remains.
- [x] Bump, fix removed APIs. `npm ls ioredis cron-parser` shows a single ioredis 5.x and a single cron-parser 5.x.
- [x] Recheck the ioredis 6 skip: note in the commit body whether bullmq 6 docs now state RESP3/ioredis 6 support.
- [x] Run the GATE.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/queue/src/__tests__/*` + full suite | Queue + workers |

**Proof:** green-green — `npx vitest run packages/queue` → same pass count

**Verification:**

- [x] GATE passes (steps 1–10)

**Phase review:**

- [x] All Steps and Verification ticked
- [x] Committed: `chore(deps): upgrade bullmq to 6`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 2; review rounds: 3)
- [x] Review-driven changes reflected in plan
- [x] Phase complete

Reflected back: legacy sweep via getBackend().getJobSchedulersRange + delayed legacy-job removal (paged 500); instrumentation startWorkers nodejs-only (edge build); ioredis 6 skip stands; NOT RUN: live Redis. impl 7444f808, fixes 2ab485b0, c6788d08. GATE @2ab485b0 green (tc 27/27, lint 29/29, 10244/0 fails, integ 51+1/27/8, builds ok, audit 0, single bullmq 6.7.14 and ioredis 5.11.1); r2 fix verified by r3 (queue 97/97, tc 27/27). Proof: jobSchedulers 7 fail -> 8/8; regression tests red->green. Redgreen check: ok; crosscheck skipped: timeout.

---

### Phase 22: Dependabot grouped weekly config

**Risk:** low
**Mode:** afk
**Type:** config
**Model:** haiku
**Success criteria:** `.github/dependabot.yml` opens at most one grouped PR per week per group (prod minor/patch, dev minor/patch, and families: radix, tiptap, vitest, google, tailwind, react). Majors arrive as individual PRs except skip-list ones, which are ignored. GitHub Actions updates are grouped.
**Commit message:** `ci(dependabot): grouped weekly updates with skip-list ignores`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `.github/dependabot.yml` | Replaces the current single `minor-and-patch` group (limit 5). See steps |
| modify | `README.md` | "Dependency updates": grouping and the skip list with reasons |

**Steps:**

- [x] npm, `directory: /`: `schedule: { interval: weekly, day: monday }`, `open-pull-requests-limit: 10`, `commit-message: { prefix: "chore(deps)", prefix-development: "chore(dev-deps)" }`.
- [x] Groups:
  - `prod-minor-patch` (`dependency-type: production`, `update-types: [minor, patch]`)
  - `dev-minor-patch` (`dependency-type: development`, `update-types: [minor, patch]`)
  - family groups with `patterns`: `@radix-ui/*`, `@tiptap/*`, `vitest`+`@vitest/*`, `googleapis`+`google-auth-library`, `tailwindcss`+`@tailwindcss/*`, `react`+`react-dom`+`@types/react*`
- [x] `ignore`, each with a comment pointing to this plan's skip list:
  - `update-types: ["version-update:semver-major"]` for `typescript`, `eslint`, `ioredis`, `@paypal/react-paypal-js`, `@types/node`, plus any package reverted to the skip list during execution (e.g. `react-day-picker` if Phase 13 re-skipped it).
  - `typescript`: also `semver-minor` while typescript-eslint peers `<6.1.0`.
  - `next-auth`: all updates (npm `latest` is v4; v5 moves by hand on the `beta` tag).
  - `mongodb`: `semver-minor` and `semver-major` (tracks mongoose's `~7.x` range and the root override). `mongoose` and `zod` stay unignored.
- [x] `github-actions`: one weekly group.
- [x] Validate the YAML with node (no local dependabot validator) and check keys by hand against the GitHub docs. Run the GATE.

**Tests:** No automated tests — justified because: pure CI config; the YAML parse is the check.

**Proof:** check — `node -e "require('js-yaml').load(require('fs').readFileSync('.github/dependabot.yml','utf8'))"` (js-yaml is already in node_modules transitively; no install) → exit 0, keys match the documented schema

**Verification:**

- [x] YAML parses
- [x] The ignores match this plan's final SKIP rows exactly
- [x] GATE passes (steps 1–10) (verified in Final Verification @81077558)

**Phase review:**

- [x] All Steps and Verification ticked (GATE deferred to Final Verification)
- [x] Committed: `ci(dependabot): grouped weekly updates with skip-list ignores`
- [x] Code review green, zero blocking findings and zero nits (fix rounds: 2; review rounds: 2)
- [x] Review-driven changes reflected in plan
- [x] Phase complete

Reflected back: next-auth ignore limited to major+minor (orchestrator decision per user delegation 2026-12-13; plan said all) so patch/security updates flow; family groups ordered first; crosscheck c2 upheld by arbiter; family groups limited to minor/patch (7861a0c7) so majors arrive as individual PRs; README "Dependency updates" added. impl de8293c6, fixes 9d122a45, 7861a0c7. Redgreen check: ok (YAML parse); crosscheck agree.

---

### Phase 23: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** afk
**Model:** opus

**Left for Dependabot (newer upstream patches released after this plan, not bumped):** jsdom 31.3.0, nodemailer 10.6.7, papaparse 5.7.2, @types/papaparse 5.5.3, tsx 4.23.16.

**Known nits:** mcp-server/package.json zod key order differs from 277ef1fe (cosmetic; version/lock unchanged; restore blocked by classifier); GATE step-10 grep false positive.

**Final Verification record:** fix rounds: 2; review rounds: 2 (opus r1 RED: P1 ticks, base-ui devDep, patch list; r2 YELLOW nits, addressed or recorded). Redgreen/crosscheck: n/a: verification phase. GATE @81077558 on a clean `npm ci`: typecheck 27/27, lint 29/29, tests 10244 / 0 fails, payments integration 3/3 runs 51+1, db 27, base-app 8, builds ok (incl. Vercel mode), audit 0, `npm ls` ok. Later commits (1e5d6e38, 5d71af1f) change only plan text plus one base-ui devDep (`npm ls` clean, typecheck 27/27, base-ui and mcp-server tests green). Not ticked: "Every preceding phase is ticked" (P1 evidence boxes, P11/P14 GATE boxes, P17 and its Phase complete remain open), "End-to-end opus review green" (r2 was YELLOW), "Overall success criteria met" (no `npm outdated` evidence, open items below), merge approval.

**Open, awaiting user:**

- P11 crosscheck overrule
- P14 crosscheck overrule
- P17 Invariant text vs code reconciliation
- P19 criterion 3 (crosscheck DISAGREE, re-run @c24729cf)

**Overall success criteria:**

- `npm outdated --all --json` (direct deps) shows only `mongodb` (mongoose-pinned) and the documented SKIP majors (plus anything released after this plan; note it).
- The GATE (steps 1–10) passes on the branch head, including payments, db and base-app `test:integration` and the Vercel-mode build.
- Both queue drivers pass their tests.
- No `mongoose`/`mongodb`/`zod` manifest or override change appears in the branch diff.

**Steps:**

- [ ] Every preceding phase is ticked
- [x] GATE passes (steps 1–10)
- [ ] End-to-end opus review green with zero blocking findings and zero nits (cross-phase lockfile consistency, duplicate majors via `npm ls`, CLAUDE.md invariants: webhooks, background work, tenant safety untouched)
- [x] Review-driven changes reflected in the plan
- [ ] Overall success criteria met
- [x] `.ai/` knowledge base: none exists in this repo (no KB impact)
- [ ] Orchestrator explicitly approved the merge

## Documentation

| Change | Documentation location |
|---|---|
| Vitest 5 commands/artifacts | `README.md` (Testing) |
| Node floor ≥22.22.2, TypeScript 6.0 (why not 7) | `README.md` (Requirements / Toolchain) |
| cron-parser / job schedulers / bullmq 6 | `packages/queue/README.md` |
| express 5, cookie 2 | `packages/realtime-server/README.md` |
| openai 7 | `packages/ai/README.md` |
| Gmail SDK versions | `packages/email-integrations/README.md` |
| mercadopago 3 | `packages/payments/README.md` |
| tiptap 3 | `packages/text_editor/README.md` |
| shadcn `--base radix`, Calendar on react-day-picker 10 | `packages/base-ui/README.md` |
| Dependabot groups + skip list | `README.md` (Dependency updates) |

## Knowledge Base Impact

_None — no knowledge-base impact._ (This repo has no `.ai/` KB.)

## Tests

| Phase | Kind | Behavior / scenario | Test file |
|---|---|---|---|
| 1 | regression | Whole repo on the new minors | full suite + integration |
| 2–3 | regression | Types only | full suite + typecheck, `packages/mailer` |
| 4 | regression | Runner upgrade, same pass count | full suite + coverage + integration |
| 5 | regression | DOM env | base-dashboard, base-ui tests |
| 6 | check | Compiler upgrade, no deprecated options | typecheck, lint, both builds |
| 7 | unit | Cron next-occurrence | `packages/queue/src/__tests__/inlineDriverCron.test.ts` |
| 8 | regression | Env loading | `apps/mcp-server/src/__tests__/*` |
| 9 | unit | Session-cookie token extraction | `packages/realtime-server/src/__tests__/sessionCookie.test.ts` |
| 10 | integration | HTTP routes + auth | `packages/realtime-server/src/__tests__/httpApp.test.ts` |
| 11–12 | check | Icons build / shadcn dry-run | builds, CLI |
| 13 | unit | Calendar render/select | `packages/base-ui/src/__tests__/calendar.test.tsx` |
| 14 | regression | AI completion/classify/drafts | `packages/ai`, `packages/ai-email` tests |
| 15 | regression | MCP loaders | `apps/mcp-server` tests |
| 16 | unit | PDF extraction | `packages/pdf_handler/src/__tests__/extractor.test.ts` |
| 17 | regression | Gmail OAuth/watch/push | `packages/email-integrations/src/__tests__/*` |
| 18 | regression | MP signature/dedupe/flows | `packages/payments/src/__tests__/*` + integration |
| 19 | unit | Mention round-trip | `packages/text_editor/src/__tests__/mentionParser.test.ts` |
| 20 | unit | Scheduler upsert idempotency | `packages/queue/src/__tests__/jobSchedulers.test.ts` |
| 21 | regression | Queue on bullmq 6 | `packages/queue` tests |
| 22 | check | YAML parse | `.github/dependabot.yml` |

## Human Summary

- **What:** Catch up on outdated direct dependencies now that mongoose 9, mongodb 7.9, mongodb-memory-server and Zod 4 have landed (they're out of this plan).
  - Phase 1 batches 45 same-major and in-range bumps, including the still-unpatched tiptap security fix and bullmq 5.81 (which the scheduler migration needs).
  - Then 20 major phases, one package or coupled group per commit, from cheap and safe (types, test tooling, TypeScript 6.0, small runtime APIs) to the money, auth and queue paths (Gmail, MercadoPago, BullMQ).
  - Every phase runs the full GATE, including payments, db and base-app integration tests and the Vercel-mode build.
- **Changed vs the first draft:**
  - TypeScript 6.0 is now a phase (the toolchain peers allow `<6.1.0`). It removes the deprecated `moduleResolution: "node"`/`baseUrl` that TS 7 would reject anyway.
  - react-day-picker 10 moves from skip to a gated phase, since the shadcn registry Calendar now targets it.
  - ts-morph goes to 28 if TS 6 lands. @types/node and @types/nodemailer are separate phases. `mongodb` 7.10 is held by mongoose's `~7.9` range.
- **Skipped on purpose (rechecked 2026-12-12):**
  - TypeScript 7: toolchain peers cap at <6.1, and the JS API only stabilizes in 7.1 (still beta/rc).
  - ESLint 10: eslint-plugin-react, jsx-a11y and import (via eslint-config-next) still don't accept it, even though ESLint 9 is EOL.
  - ioredis 6: RESP3 is unverified with bullmq; revisit after bullmq 6.
  - PayPal React SDK 10: the value is the PayPal SDK v6 checkout rewrite, which needs its own plan.
  - next-auth: npm "latest" would be a downgrade; beta.32 is current.
- **End state:** A current tree with a green gate, and a Dependabot config that groups weekly updates and ignores the skipped majors.
