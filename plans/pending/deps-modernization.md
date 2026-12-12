# Plan: Dependency modernization (non-Mongo)

**Created:** 2026-12-12
**Branch:** `chore/deps-modernization` (base: `develop`)
**Status:** pending

## Context

`npm outdated --all --json` on `develop` @ `2da9f670` (Node 22, npm workspaces) lists **63 outdated direct dependencies** (after excluding `mongoose`, `mongodb` and `@moix197/*`): **33 patch/minor** and **30 major**. `next-auth` is flagged as major only because npm's `latest` tag (4.24.15) is *older* than our `5.0.0-beta.32`, so it is not actually outdated. `mongoose` and `mongodb` have their own plan, and this plan must not touch them, their `overrides` entries, or their ranges.

Goals:
1. Pick up security fixes and keep the patch/minor drift at zero, in one batch.
2. Take majors one at a time, ordered by value and risk, each as its own revertable commit.
3. Record which majors we deliberately skip and why.
4. Stop drift from coming back, using a grouped weekly Dependabot config.

Follows `.claude/rules/dependencies.md`:
- No new packages except where a major requires a peer (noted per phase).
- No `.npmrc`, `--ignore-scripts` or lockfile-integrity changes.
- If an install fails because of those protections, stop and report.
- Every install is `npm install <pkg>@<ver> -w <workspace>`, so `package-lock.json` stays authoritative.

### Inventory: patch/minor (Phase 1, all in one batch)

| Package | Current | Target | Kind | Workspaces |
|---|---|---|---|---|
| @aws-sdk/client-sesv2 | 3.1185.0 | 3.1189.0 | runtime | mailer |
| @radix-ui/react-{avatar,checkbox,collapsible,dialog,dropdown-menu,label,popover,radio-group,scroll-area,select,separator,slot,switch,tabs,tooltip,visually-hidden} (16 pkgs) | various 1.x/2.x | latest 1.x/2.x | runtime | base-ui |
| @supabase/supabase-js | 2.87.1 | 2.120.0 | runtime | file_explorer |
| @tailwindcss/postcss, tailwindcss | 4.1.17 | 4.3.5 | runtime | root, base-app, ui pkgs |
| @testing-library/react | 16.3.2 | 16.3.3 | dev | base-dashboard |
| @tiptap/* (react, starter-kit, extension-mention, suggestion) | 2.27.1/2.27.2 | ≥2.27.3 (latest 2.x) | runtime | text_editor. **Security:** GHSA-cp6q-959q-f8rh fixed in 2.27.3 |
| autoprefixer | 10.4.22 | 10.7.1 | runtime | base-app |
| cors | 2.8.5 | 2.8.6 | runtime | realtime-server |
| date-fns | 4.1.0 | 4.4.0 | runtime | base-ui |
| nodemailer | 10.6.4 | 10.6.6 | runtime | mailer (+ root override) |
| papaparse | 5.5.3 | 5.7.1 | runtime | base-app |
| postcss | 8.5.23/8.5.34 | 8.5.35 | runtime/dev | many |
| react, react-dom | 19.2.4 | 19.3.1 | runtime | root (exact pin + override), all `*` consumers |
| react-icons | 5.5.0 | 5.7.0 | runtime | root |
| sonner | 2.0.7 | 2.0.8 | runtime | base-ui, notifications |
| tailwind-merge | 3.4.0 | 3.7.3 | runtime | base-ui |
| tsx | 4.21.0 | 4.23.15 | dev | mcp-server, realtime-server |
| vitest, @vitest/coverage-v8 | 4.1.12 | latest 4.x | dev | many (already ≥4.1.11, so GHSA-82fw-gwwq-j7x9 is fixed) |

### Inventory: majors (30)

| Package | Cur → Latest | Kind | Footprint | Breaking summary | Effort | Verdict |
|---|---|---|---|---|---|---|
| @types/node | 20 → 26 | dev | root, mcp-server, pdf_handler | Types track the runtime. 26 exposes APIs that don't exist on Node 22 | XS | **Do `^22` only** (P2) |
| @types/nodemailer | 6 → 8 | dev | mailer | DefinitelyTyped catching up with runtime nodemailer 10 | XS | Do (P2) |
| vitest + @vitest/coverage-v8 | 4.1 → 5.1 | dev | all | `clearMocks` defaults to true. `vi.mock`/`vi.hoisted` must be top-level. Unawaited `.resolves`/`.rejects` fails the test. Artifacts go to `.vitest/`. Stricter coverage globs. No config lookup in parent dirs. Node ^22.12 | M | Do (P3): the test runner's future, and its mocker security line |
| @testing-library/jest-dom | 6 → 8 | dev | base-dashboard | v8 requires vitest 5 | XS | **Remove instead**: 0 imports in the repo (P3) |
| jsdom | 25 → 31 | dev | base-dashboard, base-ui test env | v30 needs Node ≥22.22.2. v31 swaps the CSS engine, uses `@napi-rs/canvas` as an optional peer, and fires `load` only on the window | S | Do (P4) |
| cron-parser | 4.9 → 5.10 | runtime | queue `inlineDriver.ts` (1 call) | `parseExpression()` becomes `CronExpressionParser.parse()`. `utc` option removed (use `tz`) | XS | Do (P5): DST/parsing fixes on the Vercel cron path |
| dotenv | 16/17 → 18 | runtime | mcp-server, realtime-server, base-app scripts | `.env.vault` and preload removed. v17+ logs on load unless `quiet: true` | XS | Do (P6) |
| cookie | 1.1 → 2.0 | runtime | realtime-server `index.ts` (1 call) | `parse` becomes `parseCookie`. ESM-only (realtime-server is already `"type": "module"`). Node ≥22 | XS | Do (P7) |
| express + @types/express | 4.22 → 5.3 | runtime + dev | realtime-server `httpApp.ts` | Path syntax (`/*` becomes `/*splat`, optional params use `{}`). `req.query` read-only. `req.body` undefined unless parsed. Async rejections reach error handlers. `res.json(obj,status)` and `app.del` removed | S | Do (P8): express 4 is in maintenance |
| lucide-react | 0.555 → 1.x | runtime | base-ui + 17 files | Brand icons removed (grep found none in use). UMD build dropped | S | Do (P9) |
| shadcn (CLI) | 3 → 4 | dev | root | Presets, `--base`. Base UI is the default for *new* components (we must pass `--base radix`) | XS | Do (P10) |
| openai | 4.104 → 7.x | runtime + peer | ai (`client.ts`), ai-email (peer) | v5: uses fetch with 0 deps. `httpAgent` replaced by `fetchOptions`. Named path params. `del` becomes `delete`. `openai/shims` removed. v6/v7 breaking changes UNVERIFIED (the phase reads the release notes first) | M | Do (P11) |
| ts-morph | 23 → 28 | runtime | mcp-server loaders | 28 bundles TS 6. 27 bundles TS 5.9, which matches our toolchain | S | **Do 27 only** (P12) |
| pdf-parse-new | 1.4 → 2.1 | runtime | pdf_handler `extractor.ts` | v2 API UNVERIFIED (the phase reads the changelog and runs a sample PDF) | S | Do (P13) |
| googleapis + google-auth-library | 144 → 191 / 9 → 11 | runtime | email-integrations Gmail (7 files) + base-app gmail push handler | gal v10 reworked the transport and removed `Transporter`/`additionalOptions`. v11 and googleapis 191 need Node ≥22. googleapis embeds gal, so bump both together | M | Do (P14): OAuth/Gmail path, opus |
| mercadopago | 2.11 → 3.7 | runtime | payments `providers/mercadopago.ts` | 3.0 breaking list UNVERIFIED. 3.3 added typed errors, retry and auto-pagination | M | Do (P15): payments path, opus, gated on reading the notes |
| @tiptap/* | 2.27 → 3.x | runtime | text_editor (`MentionTextarea.tsx`, `mentionParser.ts`) | Tippy replaced by Floating UI (new `@floating-ui/dom` peer). StarterKit now bundles Link/Underline/ListKeymap. `shouldRerenderOnTransaction` defaults to false. `setContent` signature changed | M | Do (P16) |
| bullmq | 5.65 → 6.7 | runtime | queue `QueueManager.ts` | Legacy `repeat`/`getRepeatableJobs`/`removeRepeatable` removed (we use them at `QueueManager.ts:329,363`), replaced by Job Schedulers. Debounce replaced by dedup. `Queue.resume()` is async | L | Do as two phases (P17 scheduler migration on v5, then P18 bump) |
| typescript | 5.9 → 7.0 | dev | all | Go-native compiler with no stable JS API until 7.1. typescript-eslint and eslint-config-next 16.5.1 peer `<6.1.0`. Next build uses the TS JS API | XL | **SKIP** |
| eslint | 9 → 10 | dev | base-app (+ all `lint` scripts) | ESLint 9 has been EOL since 2026-08-06, but eslint-plugin-react, jsx-a11y and import (via eslint-config-next) don't declare ESLint 10 peers | M | **SKIP (revisit)** |
| ioredis | 5.8 → 6.1 | runtime | queue, health route | RESP3 by default. bullmq not verified on RESP3 / ioredis 6. Little benefit | S | **SKIP** |
| @paypal/react-paypal-js | 8.9 → 10.6 | runtime | base-ui `PayPalButton`, 28 `PayPalScriptProvider`/`PayPalButtons` uses | v10 targets PayPal JS SDK v6 (`/sdk-v6`, session hooks), which rewrites the checkout flow | L | **SKIP** |
| react-day-picker | 9 → 10 | runtime | base-ui shadcn Calendar | v9-deprecated props removed. The shadcn Calendar relies on CSS APIs that v10 removed, and no v10-compatible registry Calendar is confirmed | M | **SKIP** |
| mongodb-memory-server | 10 → 12 | runtime (test-utils) | test-utils + 3 integration configs | Bundles driver 7.9 and mongod 8.3, so it is coupled to the Mongo plan | S | **SKIP here** (owned by the mongoose/mongodb plan) |
| next-auth | 5.0.0-beta.32 → "4.24.15" | runtime | auth, base-app | npm `latest` is the v4 line, so this would be a downgrade | — | **SKIP** (not outdated) |
| (@types/node 26, ts-morph 28, jest-dom 8) | — | — | — | Covered above: take the intermediate target or remove | — | partial skip |

## Risk: medium

Each phase is small, but three of them touch money, auth or queue paths (P14 Gmail OAuth, P15 MercadoPago, P17–P18 BullMQ).

## Dependencies & Risks

- **Sequential and lockfile-serialized.** Every phase rewrites `package-lock.json`, so no two phases run in parallel.
- **Mongo exclusion.** Never run a bare `npm update`, and never edit the `mongoose`/`mongodb` `overrides`. A `git diff package.json '**/package.json'` that touches them fails the phase.
- **Overrides.** Root `overrides` pins `react`/`react-dom` 19.2.4 and `nodemailer ^10.6.4`. P1 must update the override together with the pin.
- **Node floor.** jsdom 31 needs Node ≥22.22.2 and vitest 5 needs ^22.12. `.nvmrc` is `22` and CI uses `22.x` (latest 22). P4 sets `engines.node` to `>=22.22.2` and the Dockerfile base image accordingly.
- **Both queue drivers.** P5, P17 and P18 must keep `bullmq` and `inline` drivers working, plus `/api/cron/tick` with `claimRecurringJobRun` (CLAUDE.md "Background work").
- **Webhook invariants.** P15 must keep MercadoPago `x-signature` verification and `claimWebhookEvent` dedupe unchanged (`mp-signature.test.ts`, `webhook*.test.ts`).
- **UNVERIFIED changelogs** (openai v6/v7, mercadopago 3.0, pdf-parse-new 2, googleapis 144→191). The first step of each of those phases is to read the official release notes. If a breaking change needs a design decision this plan doesn't cover, the phase stops and reports. It does not improvise.
- **No e2e suite.** The project check gate is `npm run typecheck` + `npm test` + `npm run build` (CLAUDE.md Testing), plus `npm run lint` and `npm audit --omit=dev --audit-level=high` (the CI gates).
- **Rollback.** Each phase is one commit. If a phase can't be made green, revert it and move its package to the skip list with the reason.

## Phases

### Phase 0: Create worktree

**Steps:**

- [ ] Run `git worktree add ../web_template-wt/deps-modernization -b chore/deps-modernization develop`, then `npm ci` in it
- [ ] Verify worktree is active and on the correct branch (`git worktree list`)

---

### Phase 1: Patch/minor batch (33 packages)

**Risk:** low
**Mode:** afk
**Type:** config
**Model:** sonnet
**Success criteria:** `npm outdated --all --json` (minus Mongo) shows no remaining patch/minor drift for direct deps. The app builds, and all tests, typecheck and lint pass. Lockfile tiptap resolves to ≥2.27.3.
**Commit message:** `chore(deps): bump all patch/minor direct dependencies`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `package.json` | react/react-dom exact pin + overrides set to 19.3.1. `nodemailer` override to ^10.6.6. Tailwind/postcss/react-icons/vitest ranges raised |
| modify | `apps/*/package.json`, `packages/*/package.json` | Ranges raised to the new minimums listed in the inventory |
| modify | `package-lock.json` | regenerated by npm |

**Steps:**

- [ ] For each inventory row, run `npm install <pkg>@^<target> -w <workspace>`. For root, omit `-w`. For react/react-dom, edit the exact pin and override to `19.3.1` together, then run `npm install`.
- [ ] Do not touch mongoose/mongodb ranges or overrides, and don't run bare `npm update`.
- [ ] Re-run `npm outdated --all --json` and confirm every remaining entry is a major or Mongo.
- [ ] Run `npm ls @tiptap/core react react-dom` and confirm there's a single version, with tiptap ≥2.27.3.
- [ ] Run the gate (typecheck, lint, test, build) and `npm audit --omit=dev --audit-level=high`.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | full suite (`npm test`) | Cross-cutting: every workspace depends on something in this batch |

**Proof:** check — `npm run typecheck && npm run lint && npm test && npm run build` → exit 0, and `npm outdated --all --json` has no direct non-Mongo entry where `current` and `latest` share a major
**Invariant:** _n/a (no logic change)_

**Verification:**

- [ ] Gate passes
- [ ] `npm audit --omit=dev --audit-level=high` passes
- [ ] Diff touches no mongoose/mongodb line

**Phase review:**

- [ ] Steps/Verification ticked
- [ ] Committed: `chore(deps): bump all patch/minor direct dependencies`
- [ ] Code review green, zero findings
- [ ] Review-driven changes reflected in plan
- [ ] Documentation: root `README.md` (none expected)
- [ ] Phase complete

---

### Phase 2: Type-only majors (@types/node ^22, @types/nodemailer 8)

**Risk:** low
**Mode:** afk
**Type:** typescript
**Model:** haiku
**Success criteria:** Typecheck passes against Node 22 types everywhere. No workspace resolves `@types/node` 18/20 directly.
**Commit message:** `chore(deps): align @types/node to ^22 and bump @types/nodemailer to 8`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/package.json`, `apps/mcp-server/package.json`, `packages/pdf_handler/package.json` | `@types/node` `^22` |
| modify | `packages/mailer/package.json` | `@types/nodemailer` `^8` |
| modify | `package-lock.json` | regen |

**Steps:**

- [ ] Run `npm install -D @types/node@^22 -w <each>` and `npm install -D @types/nodemailer@^8 -w @moix197/mailer`.
- [ ] Fix any type errors in `packages/mailer` caused by the new nodemailer typings. These are type-only fixes; don't change behavior.
- [ ] Run the gate.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/mailer/src/__tests__/*` + full suite | Mailer transport types |

**Proof:** check — `npm run typecheck && npm test` → exit 0

**Verification:**

- [ ] Gate passes
- [ ] `npm ls @types/node` shows no 18.x/20.x from our own manifests

**Phase review:** same checklist as Phase 1 (commit `chore(deps): align @types/node to ^22 and bump @types/nodemailer to 8`)

---

### Phase 3: Vitest 5 (+ coverage-v8 5, remove unused jest-dom)

**Risk:** medium
**Mode:** afk
**Type:** test
**Model:** sonnet
**Success criteria:** The whole suite runs green on vitest 5, as do `npm run test:coverage` and the integration configs. `@testing-library/jest-dom` is gone (it had zero imports).
**Commit message:** `chore(deps): upgrade vitest to 5 and drop unused jest-dom`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | root + every workspace `package.json` listing vitest | `vitest` / `@vitest/coverage-v8` `^5` |
| modify | `packages/base-dashboard/package.json` | Remove `@testing-library/jest-dom` |
| modify | `vitest.config.ts`, `*/vitest*.config.ts` | Only where v5 requires it (no parent-dir config lookup, stricter coverage globs) |
| modify | tests that relied on mock state persisting, nested `vi.mock`, or unawaited `.resolves`/`.rejects` | Minimal fixes |
| modify | `.gitignore`, `.github/workflows/ci.yml` | `.vitest/` artifact path, if referenced |

**Steps:**

- [ ] Read the vitest 5 migration guide.
- [ ] Bump all vitest ranges in one command per workspace, and remove jest-dom.
- [ ] Run `npm test`. Fix failures by making tests correct: add `await` before `.resolves`/`.rejects`, hoist `vi.mock`, and set up mocks per test where `clearMocks` now resets them. Do not set `clearMocks: false` globally.
- [ ] Run `npm run test:coverage` and each `vitest.integration.config.ts` that exists.
- [ ] Update the root `README.md` testing notes if commands or paths changed.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | full suite + `npm run test:coverage` | Runner upgrade |

**Proof:** green-green — `npm test` → the same test count passes before and after (record both counts in the commit body)

**Verification:**

- [ ] Gate passes
- [ ] Test count did not drop
- [ ] `grep -r "jest-dom"` finds no remaining references

**Phase review:** standard checklist (commit `chore(deps): upgrade vitest to 5 and drop unused jest-dom`)

---

### Phase 4: jsdom 31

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
| modify | `Dockerfile*` | Pin the base image to a Node ≥22.22.2 tag, if it's currently pinned lower |

**Steps:**

- [ ] Bump jsdom and check `@napi-rs/canvas` is not needed (it's optional).
- [ ] Run `npx vitest run packages/base-dashboard packages/base-ui` and fix CSS-computed-value assertions minimally.
- [ ] Set the engines floor and verify `node -v` in CI resolves ≥22.22.2.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/base-dashboard/src/__tests__/*`, `packages/base-ui` tests | DOM env |

**Proof:** green-green — `npx vitest run packages/base-dashboard packages/base-ui` → the same pass count before and after

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 5: cron-parser 5 (inline queue driver)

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
| modify | `packages/queue/src/inlineDriver.ts` | `parseExpression(p, {currentDate, utc})` becomes `CronExpressionParser.parse(p, {currentDate, tz: "UTC"})` |
| create/modify | `packages/queue/src/__tests__/inlineDriverCron.test.ts` | Next-occurrence cases |
| modify | `packages/queue/README.md` | Note on the dependency (if versions are documented) |

**Steps:**

- [ ] Write the invariant test against the current v4 code. It must pass, which proves the expected values.
- [ ] Bump, migrate the one call site, and re-run.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/queue/src/__tests__/inlineDriverCron.test.ts` | Next-run computation |
| run | regression | `packages/queue/src/__tests__/*` | Recurring-job claims |

**Proof:** green-green — `npx vitest run packages/queue` → pass before (v4) and after (v5)
**Invariant:** Next occurrence in UTC is stable across the upgrade: `("*/15 * * * *", 2026-01-01T10:07:00Z)→2026-01-01T10:15:00Z` · `("0 * * * *", 2026-01-01T10:30:00Z)→2026-01-01T11:00:00Z` · `("0 9 * * 1", 2026-01-04T12:00:00Z)→2026-01-05T09:00:00Z`

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 6: dotenv 18

**Risk:** low
**Mode:** afk
**Type:** config
**Model:** haiku
**Success criteria:** mcp-server, realtime-server and the base-app scripts (`check-env`, `seed-system`) load `.env` with no vault/preload usage and no noisy load logs.
**Commit message:** `chore(deps): upgrade dotenv to 18`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/mcp-server/package.json`, `packages/realtime-server/package.json` (+ base-app if declared) | `dotenv` `^18` |
| modify | `apps/mcp-server/src/index.ts`, `packages/realtime-server/src/index.ts`, `apps/base-app/scripts/*.ts` | `config({ quiet: true, ... })` where output matters, especially mcp-server, whose stdio transport must not get stdout noise |

**Steps:**

- [ ] Grep for `dotenv/config` preload, `-r dotenv`, and `.env.vault`, and replace any hits.
- [ ] Bump, then run `npx tsx apps/base-app/scripts/check-env.ts` (it must not crash) and build mcp-server and realtime-server.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `apps/mcp-server/src/__tests__/*` | Config loader smoke |

**Proof:** check — `npm run build && npx vitest run apps/mcp-server` → exit 0

**Verification:**

- [ ] Gate passes
- [ ] mcp-server stdout carries no dotenv banner

**Phase review:** standard checklist

---

### Phase 7: cookie 2 (realtime-server auth handshake)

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
| modify | `packages/realtime-server/src/index.ts` | `cookie.parse` becomes `parseCookie` (named import) |
| create | `packages/realtime-server/src/__tests__/sessionCookie.test.ts` | Extract the token lookup into a small pure function (`getSessionTokenFromCookieHeader`) in the same package, and test it |

**Steps:**

- [ ] Extract the existing token lookup unchanged and test it against v1 (it must pass).
- [ ] Bump and switch to `parseCookie`, then re-run.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/realtime-server/src/__tests__/sessionCookie.test.ts` | Token extraction |

**Proof:** green-green — `npx vitest run packages/realtime-server` → passes on cookie 1 and cookie 2
**Invariant:** The token is picked in priority order and is never undefined when present: `"authjs.session-token=a"→"a"` · `"__Secure-authjs.session-token=b; next-auth.session-token=c"→"b"` · `""→null (connection rejected)`

**Verification:**

- [ ] Gate passes
- [ ] `npm run build -w @moix197/realtime-server` passes

**Phase review:** standard checklist

---

### Phase 8: express 5 (+ @types/express 5) in realtime-server

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** sonnet
**Success criteria:** The realtime-server HTTP app (`httpApp.ts`) serves its existing routes on express 5, with health and emit endpoints unchanged, and async errors reach the error handler.
**Commit message:** `chore(deps): upgrade express to 5 in realtime-server`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/realtime-server/package.json` | `express` `^5`, `@types/express` `^5` |
| modify | `packages/realtime-server/src/httpApp.ts` | Path syntax, `req.body` guards, removed APIs (run `npx codemod@latest @expressjs/v5-migration-recipe` read-only first, then apply by hand) |
| create/modify | `packages/realtime-server/src/__tests__/httpApp.test.ts` | Route smoke tests via `supertest`-free `app.listen(0)` + `fetch`. No new dependency |
| modify | `packages/realtime-server/README.md` | Express 5 note |

**Steps:**

- [ ] Write route smoke tests against express 4 (they must pass).
- [ ] Bump, migrate, and re-run.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | integration | `packages/realtime-server/src/__tests__/httpApp.test.ts` | Each route: 2xx on valid input, 401/4xx on missing secret or body |

**Proof:** green-green — `npx vitest run packages/realtime-server` → same results on express 4 and 5
**Invariant:** Auth on emit routes is unchanged: `no bearer→401` · `wrong bearer→401` · `valid bearer + body→2xx`

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 9: lucide-react 1.x

**Risk:** low
**Mode:** afk
**Type:** frontend
**Model:** haiku
**Success criteria:** Every lucide icon import resolves. The base-app build renders the dashboard with the same icons.
**Commit message:** `chore(deps): upgrade lucide-react to 1.x`

**File changes:** `packages/base-ui/package.json` (`lucide-react` `^1`), plus any renamed icon imports (a pre-check found no brand icons).

**Steps:**

- [ ] Bump, then run `npm run typecheck`. Any missing export is a renamed or removed icon: map it per the lucide 1.0 migration guide.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/base-ui` tests + build | Icon imports |

**Proof:** check — `npm run typecheck && npm run build` → exit 0

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 10: shadcn CLI 4

**Risk:** low
**Mode:** afk
**Type:** config
**Model:** haiku
**Success criteria:** `npx shadcn@4 add <existing-component> --dry-run --base radix` shows no diff against our Radix components.
**Commit message:** `chore(deps): upgrade shadcn CLI to 4`

**File changes:** root `package.json`, `components.json` (only if v4 requires a schema change), and `packages/base-ui/README.md` (add `--base radix` to the add-component instructions).

**Steps:**

- [ ] Bump, then run `npx shadcn view button` and `npx shadcn add button --dry-run --base radix`.
- [ ] Document that `--base radix` is required.

**Tests:** No automated tests. Justified because this is a dev-only CLI with no runtime code; the dry-run command is the check.

**Proof:** check — `npx shadcn add button --dry-run --base radix` → exit 0, no unexpected file changes

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 11: openai SDK 7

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
| modify | `packages/ai/src/client.ts` | Client options (`httpAgent` becomes `fetchOptions`), error class imports, renamed methods |
| modify | `packages/ai/src/__tests__/*.test.ts`, `packages/ai-email/src/__tests__/{draftGenerator,intentClassifier}.test.ts` | Mock shapes, only where the SDK surface changed |
| modify | `packages/ai/README.md` | SDK version |

**Steps:**

- [ ] Read the openai-node v5, v6 and v7 migration notes and list the hits in `client.ts`. If a change needs an API-shape decision (for example, moving from Chat Completions to the Responses API), stop and report rather than migrating it.
- [ ] Bump both workspaces, fix call sites, and keep the existing error mapping.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/ai/src/__tests__/*`, `packages/ai-email/src/__tests__/*` | Completion, classify, limits, drafts |

**Proof:** green-green — `npx vitest run packages/ai packages/ai-email` → same pass count

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 12: ts-morph 27 (TS 5.9 aligned)

**Risk:** low
**Mode:** afk
**Type:** typescript
**Model:** haiku
**Success criteria:** The MCP server loaders (`modelParser`, `packageExtractor`, `packageRegistry`) parse configs and packages identically, and only one `ts-morph` resolves.
**Commit message:** `chore(deps): upgrade ts-morph to 27`

**File changes:** `apps/mcp-server/package.json` (`ts-morph` `^27`). Also `packages/validation` if it declares ts-morph. Plus loader call sites, only if the API changed.

**Steps:**

- [ ] Bump. Check that `npm ls ts-morph` shows a single 27.x.
- [ ] Run the mcp-server tests.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `apps/mcp-server/src/__tests__/*` | configLoader smoke, `explain_category` shape |

**Proof:** green-green — `npx vitest run apps/mcp-server` → same pass count

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 13: pdf-parse-new 2

**Risk:** low
**Mode:** afk
**Type:** backend
**Model:** sonnet
**Success criteria:** `@moix197/pdf_handler` extracts the same text and page count from a fixture PDF.
**Commit message:** `chore(deps): upgrade pdf-parse-new to 2`

**File changes:** `packages/pdf_handler/package.json`, `src/extractor.ts`, `src/types.ts`. New: `src/__tests__/extractor.test.ts` and a tiny fixture PDF, generated in the test or committed (< 5 KB).

**Steps:**

- [ ] Read the v2 changelog.
- [ ] Write the fixture test on v1 (it must pass).
- [ ] Bump, adapt, and re-run.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/pdf_handler/src/__tests__/extractor.test.ts` | Text + page count |

**Proof:** green-green — `npx vitest run packages/pdf_handler` → passes on v1 and v2
**Invariant:** Extraction is stable: `fixture "Hello PDF" 1 page → text contains "Hello PDF", numpages=1`

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 14: googleapis 191 + google-auth-library 11 (Gmail)

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** Gmail OAuth connect/refresh, watch renewal, history fetch, message normalize/send, and the Pub/Sub push handler all behave the same, shown by the existing email-integrations suite.
**Commit message:** `chore(deps): upgrade googleapis to 191 and google-auth-library to 11`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/email-integrations/package.json` | Both deps |
| modify | `packages/email-integrations/src/providers/gmail/{client,oauth,watchManager,historyFetcher,messageSender,messageNormalizer}.ts` | Only where types or auth options changed (gal v10 removed `Transporter`/`additionalOptions`) |
| modify | `apps/base-app/src/app/api/webhooks/gmail/push/handler.ts` | Only if the OIDC/JWT verify API changed. Pub/Sub token verification must stay strict |
| modify | `packages/email-integrations/README.md` | Versions |

**Steps:**

- [ ] Read the google-auth-library v10 and v11 release notes and the googleapis changelog for the `gmail_v1` surface.
- [ ] Bump both packages together and check `npm ls google-auth-library` shows a single major.
- [ ] Fix compile errors, keeping push-endpoint audience/issuer verification unchanged.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/email-integrations/src/__tests__/*` (oauth, webhookHandler, historyFetcher, messageSender, renewExpiringWatches, emailIngestWorker) | Gmail flows |
| run | regression | base-app gmail push handler tests, if present | Push auth |

**Proof:** green-green — `npx vitest run packages/email-integrations apps/base-app/src/app/api/webhooks/gmail` → same pass count
**Invariant:** The push webhook still rejects unauthenticated calls: `missing bearer→401` · `wrong audience→401` · `valid token→processed once (deduped on replay)`

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 15: mercadopago SDK 3

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** MercadoPago checkout, subscription (preapproval) creation/lookup and webhook processing behave identically. Signature verification and dedupe are untouched.
**Commit message:** `chore(deps): upgrade mercadopago SDK to 3`

**File changes:** `packages/payments/package.json`, `packages/payments/src/providers/mercadopago.ts`, `packages/payments/README.md`. Test fixtures change only if SDK response types changed.

**Steps:**

- [ ] Read the mercadopago Node SDK v3.0.0 release notes on GitHub. If they are unavailable or any change affects money flows ambiguously (amount units, status mapping), stop and report.
- [ ] Bump, then adapt client construction and error handling. Map the new typed errors to the existing thrown `Error` messages.
- [ ] Keep `mp-signature` and `claimWebhookEvent` code paths byte-identical.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/payments/src/__tests__/{mp-*,webhook*,deduplication,subscription*,proration}.test.ts` + integration config | MP flows |

**Proof:** green-green — `npx vitest run packages/payments` and `npx vitest run -c packages/payments/vitest.integration.config.ts` → same pass count
**Invariant:** Webhook gate unchanged: `bad x-signature→rejected, no DB write` · `valid + new event→processed` · `valid + replayed event→deduped, no second write`

**Verification:**

- [ ] Gate passes
- [ ] `git diff` shows no change to signature/dedupe modules

**Phase review:** standard checklist

---

### Phase 16: Tiptap 3 (mention textarea)

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Model:** sonnet
**Success criteria:** `MentionTextarea` renders, the mention suggestion popup opens on `@`, and selecting an item inserts the mention. `mentionParser` serializes and parses the same strings.
**Commit message:** `chore(deps): upgrade tiptap to 3 in text-editor`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/text_editor/package.json` | `@tiptap/*` `^3`. Add the `@floating-ui/dom` peer, which tiptap 3 requires (no other new deps) |
| modify | `packages/text_editor/src/components/MentionTextarea.tsx` | Tippy replaced by Floating UI positioning. Remove StarterKit duplicates. Set `shouldRerenderOnTransaction` explicitly if UI relied on it |
| modify | `packages/text_editor/src/utils/mentionParser.ts` | Only if node/JSON API changed |
| create | `packages/text_editor/src/__tests__/mentionParser.test.ts` | Round-trip cases (written on v2 first) |
| modify | `packages/text_editor/README.md` | Version note |

**Steps:**

- [ ] Write the parser round-trip test on v2 (it must pass).
- [ ] Bump and migrate the suggestion renderer.
- [ ] Remove `tippy.js` if it becomes unused.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/text_editor/src/__tests__/mentionParser.test.ts` | Serialize/parse |
| run | regression | full build | Consumers of `MentionTextarea` |

**Proof:** green-green — `npx vitest run packages/text_editor` → passes on v2 and v3
**Invariant:** Mention round-trip is lossless: `"hi @[Ana](u1)"→parse→serialize→"hi @[Ana](u1)"` · `"no mentions"→unchanged` · `two mentions→both ids preserved in order`. The fixture format must match `mentionParser`'s real syntax; adjust the literals to it on v2 before bumping.

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 17: BullMQ Job Schedulers migration (still on bullmq 5)

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** `QueueManager.addRecurringJob` registers recurring jobs with `upsertJobScheduler`, and cleanup uses `getJobSchedulers`/`removeJobScheduler`. Re-registering on boot is idempotent (one scheduler per key). Legacy repeatables are removed once. The inline driver and `/api/cron/tick` + `claimRecurringJobRun` are unchanged.
**Commit message:** `refactor(queue): migrate recurring jobs to BullMQ job schedulers`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/queue/src/QueueManager.ts` | `repeat:` add becomes `upsertJobScheduler(key, {pattern, tz:"UTC"}, template)`. The `getRepeatableJobs` cleanup becomes `getJobSchedulers` plus a one-time legacy `removeRepeatableByKey` sweep |
| modify | `packages/queue/src/__tests__/*` | Scheduler tests with an injected fake `Queue` |
| modify | `packages/queue/README.md` | Recurring-job semantics |

**Steps:**

- [ ] Read the BullMQ "Job Schedulers" and "migration to v6" docs.
- [ ] Implement with scheduler key = the existing job name/id, so redeploys upsert instead of duplicating.
- [ ] Keep the legacy-repeatable cleanup during the transition so old Redis keys don't double-fire.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/queue/src/__tests__/jobSchedulers.test.ts` | Upsert idempotency, legacy cleanup |
| run | regression | `packages/queue/src/__tests__/*` | Inline driver, tenant fairness |

**Proof:** red-green — `npx vitest run packages/queue/src/__tests__/jobSchedulers.test.ts` → fails before (no scheduler calls), passes after
**Invariant:** One scheduler per recurring key: `addRecurringJob("x") twice→upsertJobScheduler called with key "x" twice, 0 repeat-adds` · `legacy repeatable "x" present→removed once` · `inline driver→no BullMQ calls`

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 18: bullmq 6

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** The queue package runs on bullmq 6 with ioredis 5 (unchanged). Workers process jobs, schedulers fire, and the health route still reports Redis.
**Commit message:** `chore(deps): upgrade bullmq to 6`

**File changes:** `packages/queue/package.json` (`bullmq` `^6`), plus `QueueManager.ts`/`connection.ts`/`types.ts` only for removed exports (`RedisJobOptions`, `Scripts`), `await queue.resume()`, and debounce→dedup if used. Also `packages/queue/README.md`.

**Steps:**

- [ ] Confirm Phase 17 has landed; no `repeat` usage may remain.
- [ ] Bump, then fix removed APIs. Check `npm ls ioredis` shows a single 5.x.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `packages/queue/src/__tests__/*` + full suite | Queue + workers |

**Proof:** green-green — `npx vitest run packages/queue` → same pass count

**Verification:**

- [ ] Gate passes

**Phase review:** standard checklist

---

### Phase 19: Dependabot grouped weekly config

**Risk:** low
**Mode:** afk
**Type:** config
**Model:** haiku
**Success criteria:** `.github/dependabot.yml` opens at most one grouped PR per week per group: prod minor/patch, dev minor/patch, and known families (radix, tiptap, vitest, google, tailwind, react). Majors arrive as individual PRs except those in the skip list, which are ignored for `semver-major`. GitHub Actions updates are grouped.
**Commit message:** `ci(dependabot): grouped weekly updates with skip-list ignores`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `.github/dependabot.yml` | See steps |
| modify | `README.md` | "Dependency updates" note: grouping and the skip list with reasons |

**Steps:**

- [ ] For npm `directory: /`, set `schedule: weekly`, `day: monday`, `open-pull-requests-limit: 10`, and `commit-message: { prefix: "chore(deps)", prefix-development: "chore(dev-deps)" }`.
- [ ] Add groups:
  - `prod-minor-patch` (`dependency-type: production`, `update-types: [minor, patch]`)
  - `dev-minor-patch` (`dependency-type: development`)
  - family groups with `patterns`: `@radix-ui/*`, `@tiptap/*`, `vitest|@vitest/*`, `googleapis|google-auth-library`, `tailwindcss|@tailwindcss/*`, `react|react-dom|@types/react*`
- [ ] Add `ignore` with `update-types: ["version-update:semver-major"]` for `typescript`, `eslint`, `ioredis`, `@paypal/react-paypal-js`, `react-day-picker`, `next-auth`, and `@types/node` (keep it on the runtime major). Add a comment pointing to this plan's skip list. Do not ignore mongoose, mongodb or mongodb-memory-server; their plan owns them.
- [ ] Group `github-actions` into one weekly group.
- [ ] Validate the YAML. There is no local dependabot validator, so parse it with node and check the schema keys by hand against the GitHub docs.

**Tests:** No automated tests. Justified because this is pure CI config; the YAML parse is the check.

**Proof:** check — `node -e "require('js-yaml').load(require('fs').readFileSync('.github/dependabot.yml','utf8'))"` (js-yaml is already in node_modules transitively; no install) → exit 0, and the keys match the documented schema

**Verification:**

- [ ] YAML parses
- [ ] The skip-list ignores match this plan's SKIP rows exactly

**Phase review:** standard checklist

---

### Phase 20: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** afk
**Model:** opus

**Overall success criteria:**

- `npm outdated --all --json` shows only Mongo-plan packages and the documented SKIP majors (plus anything released after this plan; note it).
- `npm run typecheck && npm run lint && npm test && npm run build` all pass.
- `npm audit --omit=dev --audit-level=high` passes.
- Both queue drivers still pass their tests.
- No `mongoose`/`mongodb` manifest or override change appears in the branch diff.

**Steps:**

- [ ] Every preceding phase is ticked
- [ ] Project check gate passes, plus `npm audit --omit=dev --audit-level=high`
- [ ] End-to-end opus review is green with zero findings (cross-phase lockfile consistency, duplicate majors via `npm ls`, CLAUDE.md invariants: webhooks, background work, tenant safety untouched)
- [ ] Review-driven changes reflected in the plan
- [ ] Overall success criteria met
- [ ] `.ai/` knowledge base: none exists in this repo (no KB impact)
- [ ] Orchestrator explicitly approved the merge

## Documentation

| Change | Documentation location |
|---|---|
| Vitest 5 commands/artifacts | `README.md` (Testing) |
| Node floor ≥22.22.2 | `README.md` (Requirements) |
| cron-parser / job schedulers / bullmq 6 | `packages/queue/README.md` |
| express 5, cookie 2 | `packages/realtime-server/README.md` |
| openai 7 | `packages/ai/README.md` |
| Gmail SDK versions | `packages/email-integrations/README.md` |
| mercadopago 3 | `packages/payments/README.md` |
| tiptap 3 | `packages/text_editor/README.md` |
| shadcn `--base radix` | `packages/base-ui/README.md` |
| Dependabot groups + skip list | `README.md` (Dependency updates) |

## Knowledge Base Impact

_None — no knowledge-base impact._ (This repo has no `.ai/` KB.)

## Tests

| Phase | Kind | Behavior / scenario | Test file |
|---|---|---|---|
| 1 | regression | Whole repo on the new minors | full suite |
| 2 | regression | Types-only | full suite + typecheck |
| 3 | regression | Runner upgrade, same pass count | full suite + coverage |
| 4 | regression | DOM env | base-dashboard, base-ui tests |
| 5 | unit | Cron next-occurrence | `packages/queue/src/__tests__/inlineDriverCron.test.ts` |
| 6 | regression | Env loading | `apps/mcp-server/src/__tests__/*` |
| 7 | unit | Session-cookie token extraction | `packages/realtime-server/src/__tests__/sessionCookie.test.ts` |
| 8 | integration | HTTP routes + auth | `packages/realtime-server/src/__tests__/httpApp.test.ts` |
| 9–10 | check | Icons build / shadcn dry-run | build, CLI |
| 11 | regression | AI completion/classify/drafts | `packages/ai`, `packages/ai-email` tests |
| 12 | regression | MCP loaders | `apps/mcp-server` tests |
| 13 | unit | PDF extraction | `packages/pdf_handler/src/__tests__/extractor.test.ts` |
| 14 | regression | Gmail OAuth/watch/push | `packages/email-integrations/src/__tests__/*` |
| 15 | regression | MP signature/dedupe/flows | `packages/payments/src/__tests__/*` + integration |
| 16 | unit | Mention round-trip | `packages/text_editor/src/__tests__/mentionParser.test.ts` |
| 17 | unit | Scheduler upsert idempotency | `packages/queue/src/__tests__/jobSchedulers.test.ts` |
| 18 | regression | Queue on bullmq 6 | `packages/queue` tests |
| 19 | check | YAML parse | `.github/dependabot.yml` |

## Human Summary

- **What:** Catch up on 63 outdated direct dependencies outside the Mongo stack.
  - All 33 patch/minor bumps land in one batch, which also takes the tiptap security patch.
  - 18 major phases follow, one package (or coupled pair) per commit, ordered from cheap/safe (types, test tooling, tiny runtime APIs) to the money, auth and queue paths (Gmail, MercadoPago, BullMQ).
- **Skipped on purpose:**
  - TypeScript 7: the toolchain peers cap at <6.1, and there's no stable JS API yet.
  - ESLint 10: the Next plugin peers aren't ready (ESLint 9 is EOL, so revisit).
  - ioredis 6: RESP3 risk on the queue, for little gain.
  - PayPal React SDK 10: it's a checkout rewrite onto SDK v6.
  - react-day-picker 10: it breaks the shadcn Calendar.
  - mongodb-memory-server 12: belongs to the Mongo plan.
  - next-auth: npm "latest" would be a downgrade.
  - Partial: @types/node stops at 22 (the runtime), ts-morph at 27 (TS 5.9), and jest-dom is removed rather than upgraded.
- **Trade-offs:**
  - BullMQ is split in two phases: migrate to Job Schedulers on v5 first, then bump to v6. This avoids double-firing jobs across deploys.
  - Phases whose changelogs we couldn't verify (openai, MercadoPago, pdf-parse-new, googleapis) start by reading the notes, and stop rather than guess.
- **End state:**
  - A current dependency tree with a green gate.
  - A Dependabot config that groups weekly updates and ignores the skipped majors, so drift stays small.
