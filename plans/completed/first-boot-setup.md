# Plan: First-boot setup (automatic system bootstrap, DB-resolved system ids, migration runner)

**Created:** 2026-12-09
**Branch:** `feat/first-boot-setup` (worktree `../web_template-wt/first-boot-setup`, base `develop`)
**Status:** completed (2026-12-10)
**Depends on:** hard: `app-secret` (merge order only; no code dependency); soft: `env-check` (`flags.ts`), `local-run` (healthy Mongo), `industry-features` (shares `tenants.ts` and `customApiHandler.ts`; rebase)

## Context

Today a fresh database is unusable until someone runs `npm run seed:system` from a
machine that can reach the database, then copies the created system tenant id and
FREE plan id into `SYSTEM_TENANT_ID` / `SYSTEM_DEFAULT_PLAN_ID` and redeploys (README
L4167). `seed-system.ts` checks, then creates (not race-safe), and nothing else can
create the system tenant.

Outcome: a fresh database becomes usable on the first request with only
`SYSTEM_OWNER_EMAIL` set. The app:

- creates the system tenant, the owner user and membership, and the FREE / PREMIUMT
  plans exactly once, even when several serverless instances cold-start together;
- resolves both system ids from the database and caches them in memory;
- runs ordered, claimed-once migrations.

An explicitly set `SYSTEM_TENANT_ID` / `SYSTEM_DEFAULT_PLAN_ID` keeps working unchanged.

**Plan dependencies:**

- **`app-secret`:** comes first in order only; there is no code dependency. Bootstrap
  uses no derived secret. The only file both PRDs touch is `customApiHandler.ts`, in
  different functions: this PRD changes the returned request function, `app-secret`
  changes `withAuthDefaults`. Rebase if both are in flight.
- **`env-check`:** it owns the env schema and `apps/base-app/src/config/env/flags.ts`
  (`SYSTEM_IDS_REQUIRED`). Phase 2a handles both branches:
  - `flags.ts` exists (env-check merged): flip the flag to `false`, plus its test case.
  - `flags.ts` does not exist: nothing to do. env-check's plan then creates it as
    `false` when it sees this PRD merged (env-check plan, flags table).
- **`poc-scaffold`:** builds on it (the system owner and workspace creation work on a fresh database). Its demo seed does not call `ensureSystemBootstrap()`.
- **`industry-features`:** its billing-off work edits the same `subscriptions` `afterNew` action in `data/config/tenants.ts` (Phase 2b here) and `customApiHandler.ts` (Phase 1 here, a different function). Rebase if both are in flight.
- **Not here:** Docker Mongo and mail (`local-run`), industries.

### Verified facts (develop @ dda48925)

**Readers of the ids (non-test code)**

- `lib/systemTenant.ts` `requireSystemTenantId()`: sync, throws unless the value is 24-hex.
- Callers of `requireSystemTenantId()`, all inside routes wrapped by `customApiHandler`
  or called from one:
  - `api/admin/{billing/audit-log,queue,queue/[action],queue-history,user-activity}`
  - `api/global/data/systemCategories.ts`
  - `api/payments/merchant-accounts/connect` and `api/payments/subscription`
  - `api/subscriptions/cancel-scheduled`
  - `api/webhooks/[provider]`
  - `lib/billingAdmin.ts`
- Other readers:
  - `config/setupRateLimit.ts:18`: sync; called from `instrumentation.ts` and from
    `ensureConfigSetup`.
  - `config/setupWorkers.ts:235`.
  - `data/config/tenants.ts:94,97,117`: values read at module load inside the
    `afterNew` subscription action.
  - `packages/payments/src/helpers/tenantStatus.ts:62` `tenantStatusForPlan`: sync,
    reads `SYSTEM_DEFAULT_PLAN_ID` (not in the brief).
- Scripts: `scripts/find-unpaid-active-subscriptions.ts` reads `SYSTEM_TENANT_ID` and
  stays env-only. It is an ops script; operators pass the id, which `seed:system` prints.
  `seed-system.ts` is rewritten in Phase 1. The other scripts do not read the ids.
- `.github/workflows/deploy-{production,staging}.yml` (L171-172 / L155-156): the ids are
  **not** Docker build args, despite the brief. The SSH step writes them into the
  server's runtime `.env` (`cat > .env <<'ENV_EOF'`); the Dockerfile has no `SYSTEM_*` ARG.
  - Set secrets give legacy mode, unchanged.
  - An unset secret writes `SYSTEM_TENANT_ID=` (an empty string), so the getters treat
    empty or blank as unset.
  - **No workflow change is required.**
  - Pre-existing mismatch (out of scope): the workflow writes `SYSTEM_OWNER_IMAGE`,
    but the code reads `SYSTEM_USER_IMAGE`.

**Routes that bypass `customApiHandler`:** `auth/[...nextauth]`, `cron/tick`, `health*`,
`realtime/sessions`, `webhooks/gmail/push`.

- None of them reads the ids.
- NextAuth creates users, and the cron tick starts inline workers.
- No page, layout or server component touches the DB.

**Hook rules**

- `ruleFunctions` in `packages/server-helpers/addValuesFromConfig.ts` are sync and run
  on every hook run. `modifiedValues` run after `staticValues`.
- `fromDbValues.dynamicData` reads `output[path]` first (`applyFromDbLookup`).
- An empty value throws `needs "planId"`; it never queries `{ _id: undefined }`.

**Indexes**

- mongoose is 8.24.12, and `autoIndex` defaults to true. Nothing in the repo disables
  it, so every compiled model builds its schema indexes in the background. **No index
  unit is needed.**
- The gap is ordering: a unique-index claim is race-safe only once its index exists,
  so bootstrap awaits `Model.init()` (with a timeout) for each model it writes.

**Unique indexes**

- Existing: `users.account`, `userTenants {userId, tenantId}`,
  `plans {ownerType, tenantId, code}`, `tenants.slug`.
- There is **no** uniqueness on `tenants.isSystem`; Phase 1 adds a partial unique index.

**Helpers to reuse**

- `findOrCreateDocument` (`packages/db/utils/crud.ts`): insert, then re-read the
  winner on E11000.
- `findUserByEmail` / `findOrCreateUserByEmail` (`lib/userAccountResolver.ts`):
  normalise with trim and lowercase, adopt a single legacy mixed-case row, throw
  `AmbiguousAccountError` when several rows match. Wired in `lib/userAccounts.ts` over
  `getDataFromDb` / `addItemToDb`.
- `isDuplicateKeyError`; the claim shape of `claimRecurringJobRun`; the globalThis
  memo-and-reset pattern from `setupWorkers` / `connection.ts`.

**System role:** `users.role` (`token.role`, `web_auth/src/server/guard.ts:103`).

- `"owner"` is the platform admin.
- `"banned"` is `BANNED_SYSTEM_ROLE` (`sessionUser.ts:51`).
- Self-signup creates rows with no owner role.

**No real migration exists:** `montth` appears nowhere in the code or configs.

### Owner-elevation check: every path that creates or links a `users` row

| Path | Code | Mailbox proven before the row exists? |
|---|---|---|
| Magic link | Credentials provider `email-login` → `authorizeMagicLink` (`web_auth/src/server/magicLinkToken.ts`): SHA-256 token match, single-use delete, TTL. Only then does the `signIn` callback call `findOrCreateByEmail` (`buildAuthOptions.ts:236`) | yes |
| OTP | `api/auth/verify-otp` → `verifyOtpCode` checks the code (attempt-limited, consumed) before `findOrCreateUser` (`lib/verifyOtp.ts:74`) | yes |
| Google | same `signIn` callback, **restricted to `@gmail.com`** (`buildAuthOptions.ts:201-204`). Google owns gmail.com addresses. `profile.email_verified` is **not** checked explicitly | yes in effect (gmail-only); no explicit check |
| Generic create `/api/create` category `users` | `data/config/users.ts` `access.*.create: ["owner"]`, create form `values: []` | only a system owner can create |
| `/api/bulkCreate` | `SKIPPED_CATEGORIES` includes `users` | not possible |
| Invites (`generateWorkspaceInvite`, `acceptinvite`) | create or update `userTenants` with `display.email`; they never create a `users` row. Acceptance requires a signed-in user (above) | n/a |
| PWA bridge (`auth/pwa-bridge/*`) | reads existing users (`checkIfItemExistsOnDb`) and never creates | n/a |
| Legacy account adoption | `findUserByEmail` → `adoptLegacyUser` rewrites a single case-variant `account` to its normalised form during a sign-in above; ambiguous matches are refused | inherits the sign-in proof |
| Scripts | `normalize-user-accounts.ts` only reports; `seed-system.ts` is replaced by bootstrap | n/a |

**Result:** every row that can exist for an address was created after someone proved
control of that mailbox, or by a system owner. So promoting an existing **non-banned**
row whose normalised account equals `normalizeEmail(SYSTEM_OWNER_EMAIL)` is safe.

The plan never promotes on any other basis. It never re-elevates once an owner
membership exists, and it never promotes a banned row.

Flagged, out of scope: Google sign-in should also require
`profile.email_verified === true` as defence in depth. It is a one-line auth
hardening change and belongs to a separate auth PR.

## Risk: high

Bootstrap and concurrency work on the request path of every API route, plus a
privileged-role write.

## Dependencies & Risks

- **Request-path cost:** after the first success, the check is one in-memory boolean,
  with zero DB queries. Failure handling and the cold-start budget are in Phase 1.
- **Two `isSystem: true` tenants in an existing DB:** the new partial index cannot
  build. `Tenant.init()` rejects, and bootstrap fails with a message that names the
  cause. This is not expected on real deployments; it is documented in the README.
- **A regular tenant already owns slug `system` on a DB without a system tenant:**
  E11000 on `slug_1`, and the winner re-read finds nothing. Bootstrap fails with
  `set SYSTEM_TENANT_SLUG`.
- **Docker BullMQ workers** start after the boot-time bootstrap. If Mongo is
  unreachable at boot, `setupWorkers` skips with today's warning until the first successful request bootstrap (via onSystemBootstrapSuccess).
  `local-run` adds a healthy Mongo dependency; noted, not fixed.
- **Migrations and other instances:** an instance that finds a migration held under a
  live lease keeps serving, so migrations must be backward-compatible
  (expand/contract).
- **One bad migration takes every deployment down at once:** under
  "one push updates every client deployment", a failing migration returns 503 on all of
  them. This is fail-closed by design. The mitigations are the idempotency rules,
  health visibility and manual recovery (Phase 3).
- **Fixtures:** `preConversionConfigs.json`, `typedConfigsShape.test.ts` and the
  `rbacReadMatrix` snapshot may capture the `tenants` `afterNew` action. Phase 2b
  updates any fixture that captures it.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

**Steps:**

- [ ] Run `git worktree add ../web_template-wt/first-boot-setup -b feat/first-boot-setup develop`
- [ ] Verify the worktree is active and on the correct branch (`git worktree list`)

---

### Phase 1: Race-safe automatic bootstrap on first request

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:**

- On an empty database with only `SYSTEM_OWNER_EMAIL` set (ids unset), the first
  request creates exactly one of each: system tenant, owner user, active owner
  membership, FREE plan and PREMIUMT plan. The request can hit any `customApiHandler`
  route, the NextAuth route or the cron tick.
- N concurrent first boots converge on that same single set.
- With `SYSTEM_OWNER_EMAIL` missing on a fresh DB, requests return 503 and the log
  names the variable to set.
- With `SYSTEM_TENANT_ID` set to an id that is not a system tenant, requests return
  503 with a clear log message. Nothing is created.
- `npm run seed:system` runs the same bootstrap and prints both ids.

**Commit message:** `feat(bootstrap): race-safe automatic system bootstrap on first request`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/db/utils/systemIds.ts` | `setResolvedSystemIds({ tenantId, defaultPlanId? })` validates with `isObjectIdString`; `getSystemTenantId()` / `getSystemDefaultPlanId()` return the trimmed env value if non-empty, else the cache, else `undefined`; `resetResolvedSystemIds()` for tests. Cache on `globalThis`. Server-only |
| modify | `packages/db/server.ts` | export the four functions |
| modify | `apps/base-app/src/data/models/Tenants.model.ts` | `TenantSchema.index({ isSystem: 1 }, { unique: true, partialFilterExpression: { isSystem: true } })` (index only; config and validation untouched) |
| create | `apps/base-app/src/lib/systemBootstrap.ts` | `runSystemBootstrap(deps)` (core, un-memoised) and `ensureSystemBootstrap()` (gate). Steps below, each function ≤30 lines |
| modify | `apps/base-app/src/lib/customApiHandler.ts` | returned handler: `await ensureSystemBootstrap()` **before** `ensureConfigSetup()`; on rejection, 503 `{ err: true, message: "Server is not initialized" }` |
| modify | `apps/base-app/src/app/api/auth/[...nextauth]/route.ts` | wrap `GET` / `POST`: same gate, same 503 |
| modify | `apps/base-app/src/app/api/cron/tick/route.ts` | after the `CRON_SECRET` check: gate, then `ensureWorkersReady()`; failure → 500 JSON like the existing worker-setup failure (detail only after auth) |
| modify | `apps/base-app/src/instrumentation.ts` | non-build nodejs: `await ensureSystemBootstrap().catch(logError)` before `setupDurableRateLimitStore()` / `setupWorkers()` (Docker: workers start with the id) |
| modify | `apps/base-app/scripts/seed-system.ts` | call `runSystemBootstrap`, print the ids; required vars are only `SYSTEM_OWNER_EMAIL` and `DB_NAME` |
| create | `apps/base-app/vitest.integration.config.ts` | `mergeConfig` with `vitest.config.ts` aliases; include `src/__tests__/integration/**`; `hookTimeout: 60_000` (the payments pattern) |
| modify | `apps/base-app/vitest.config.ts` | `exclude: ["src/__tests__/integration/**"]` |
| modify | `apps/base-app/package.json` | `"test:integration"` script; devDependency `"@moix197/test-utils": "*"` (internal workspace package, no external dependency) |
| modify | `README.md` | "System seed" (~L4076-4120) and "Serverless deployment" (~L4151-4215): automatic bootstrap, owner rules, failure messages, `seed:system` optional |

**Steps:**

- [x] **Gate `ensureSystemBootstrap()`** (per instance; all state on
      `globalThis.__systemBootstrap`):
  - **Fast path.** `state.done === true` → return immediately. No await on DB, no query.
  - **Single in-flight promise.** Concurrent first requests in one instance share
    `state.inflight`. It is cleared when it settles.
  - **Retry with backoff.**
    - On rejection, record `failedAt` and `attempt`.
    - While `now < failedAt + min(1s × 2^(attempt-1), 60s)`, reject immediately
      with the last error. No DB work, so a broken config cannot hammer Mongo.
    - After the backoff window, the next request retries. A failure is never cached
      forever.
    - Success sets `done = true` and resets `attempt`.
  - **Build phase.** `NEXT_PHASE === "phase-production-build"` → resolve without work.
  - **Takes no input.** The function takes no arguments and reads only `process.env`
    and the DB. No request value, header, body or param reaches it. An unauthenticated
    caller can only trigger this idempotent, env-defined bootstrap, which is a no-op
    after the first success.
  - **Time budget.**
    - A `BOOTSTRAP_TIMEOUT_MS = 8000` constant (not an env var) caps everything
      after `connectToDatabase()`: `Model.init()` index waits plus the writes. That is
      below this repo's 60 s cron `maxDuration` and Vercel's default function limit.
    - Expiry rejects with `bootstrap timed out` and enters backoff. Background index
      builds are not cancelled, so the next attempt usually completes.
    - Worst-case extra latency on a cold start is 8 s plus the DB connect, which every
      request already pays.
    - Typical cost, stated in the README as an expectation, not a test:
      - already-bootstrapped DB: about 1 `init` round per model plus 2–4 `findOne`s;
      - fresh DB: plus about 10 writes.
- [x] **Core `runSystemBootstrap(deps)`** (DI:
      `{ models, findOrCreate, userAccountDeps, setUserRole, env, now }`):
  1. **Legacy mode** (`SYSTEM_TENANT_ID` non-empty).
     - Malformed id → throw (as today).
     - `findOne({ _id, isSystem: true })` misses → throw
       `"[Bootstrap] SYSTEM_TENANT_ID=<id> is not a system tenant in database <DB_NAME>; fix the id or unset it"`.
       **Never create.**
     - Plan id: if `SYSTEM_DEFAULT_PLAN_ID` is set, verify a plan with that `_id` and
       the system `tenantId` exists, else throw a similar message. If it is unset,
       look up FREE under the tenant; not found → leave unresolved and warn, which
       matches today's `null` from `tenantStatusForPlan`.
     - Cache the ids and return. **No writes**, and no `Model.init()` waits on
       `Tenant` / `User` / `UserTenant` / `Plan`.
  2. **Fresh or auto mode**, after
     `await withTimeout(Promise.all([Tenant, User, UserTenant, Plan].map((m) => m.init())))`:
     - `resolveSystemTenant`: `findOne({ isSystem: true })`.
       - If none and `SYSTEM_OWNER_EMAIL` is blank → throw
         `"[Bootstrap] SYSTEM_OWNER_EMAIL is required to create the system tenant on a fresh database"`
         **before any write**.
       - Otherwise `findOrCreate(Tenant, { isSystem: true }, values)`, with values
         from `seed-system.ts`. Name and slug come from `SYSTEM_TENANT_NAME` /
         `SYSTEM_TENANT_SLUG`; defaults `System` / `system`.
     - `ensureSystemOwner(tenantId)`:
       - **No re-elevation.** If the system tenant has any membership with
         `role: "owner"` (any status), do nothing.
         - Warn when that owner's email differs from the normalised
           `SYSTEM_OWNER_EMAIL`, i.e. the env changed after first boot.
         - No transfer and no second owner. Changing the owner is a manual, documented
           operation.
       - **Blank owner email.** If `SYSTEM_OWNER_EMAIL` is blank and an owner exists,
         skip silently. If it is blank and no owner exists, throw the same "required"
         message.
       - **Existing row.** Call `findUserByEmail(email)`, which handles trim,
         lowercase, legacy-case adoption and ambiguity. `AmbiguousAccountError` →
         throw `"[Bootstrap] SYSTEM_OWNER_EMAIL matches several accounts; resolve with scripts/normalize-user-accounts.ts"`
         with no writes.
       - **Banned row.** If the found row has `role === "banned"` → throw
         `"[Bootstrap] SYSTEM_OWNER_EMAIL belongs to a banned user; unban it or change SYSTEM_OWNER_EMAIL"`.
         No promotion, no membership. Fails closed, like the missing-email case.
       - **Promotion.** If a non-banned row is found, `setUserRole(userId, "owner")`
         when its role differs. This uses `updateItemFromDb`, and **only that row**,
         matched by normalised `account`. That covers an owner who signed in with
         gmail before the first wrapped request; see the elevation check above for why
         it is safe.
       - **New row.** If no row exists, use `findOrCreateUserByEmail` with
         `{ role: "owner", accountType: "email", name, image }`.
       - Then `findOrCreate(UserTenant, { userId, tenantId }, { role: "owner", status: "active", display })`.
       - Name defaults to the email's local part. Image is set only from
         `SYSTEM_USER_IMAGE`; default `""` if the schema requires it.
     - `ensureSystemPlans(tenantId)`: `findOrCreate(Plan, { ownerType: "system", tenantId, code }, values)`
       for FREE and PREMIUMT, with values from `seed-system.ts`. The model pre-save
       assigns `seqId`; a race loser only burns a seqId.
     - `setResolvedSystemIds({ tenantId, defaultPlanId })`, honouring an explicit
       `SYSTEM_DEFAULT_PLAN_ID`.
- [x] **Validation.** Writes go through the db helpers (`findOrCreateDocument`, `addItemToDb`, `updateItemFromDb`). Values are server constants. Call `validateValuesFromDataModelAndReturnOnlyValidOnes` on each payload **if** it keeps every seeded field. If it strips non-form fields (e.g. `isSystem`, `role`), skip it and add a one-line comment giving that reason. The implementer checks which applies; the reviewer confirms.
- [x] **Entry points.** Wire the four entry points. `ensureConfigSetup` runs after the gate.
- [x] **Client errors.** Responses never contain env values, ids or the error detail. The detail is logged with the `[Bootstrap]` prefix and holds no secrets.
- [x] **Finish.** Tests, README, then the gate.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | integration (mongodb-memory-server) | `apps/base-app/src/__tests__/integration/systemBootstrap.test.ts` | Invariant rows 1–3, 8 and 9 against real unique indexes; a second run creates nothing; legacy row 7: snapshot of every collection's documents before and after → equal |
| create | unit (DI mocks) | `apps/base-app/src/__tests__/systemBootstrap.test.ts` | rows 4–6 and 10; missing owner email → exact message, `findOrCreate` / `setUserRole` NOT called; ambiguous accounts → throws, no writes; `init` exceeds the timeout → rejects `bootstrap timed out`, no writes |
| create | unit | `apps/base-app/src/__tests__/systemBootstrapGate.test.ts` | gate (fake timers): 5 concurrent calls → core once; after success, 100 calls → core 0 more times and the DB mock never touched; failure → immediate rejections inside the backoff window (core not called), retry after it, backoff doubles and caps at 60 s; build phase → core never called |
| create | unit | `packages/db/src/__tests__/systemIds.test.ts` | env wins over cache; `""` and `"  "` count as unset; the setter rejects a non-ObjectId |
| create | route | `apps/base-app/src/__tests__/customApiHandlerBootstrap.test.ts` | gate rejection → 503 with a generic body and the handler NOT called; the body contains no env value; success → handler called once |
| run | regression | full suite | `customApiHandler` is cross-cutting: `npm test` |

**Proof:** red-green: `npx vitest run apps/base-app/src/__tests__/systemBootstrap.test.ts apps/base-app/src/__tests__/systemBootstrapGate.test.ts apps/base-app/src/__tests__/customApiHandlerBootstrap.test.ts packages/db/src/__tests__/systemIds.test.ts` and `npm run test:integration -w web_template` fail before (modules missing) and pass after.

**Invariant:** concurrent first boots create one system set; only `SYSTEM_OWNER_EMAIL`'s non-banned row can become owner, and only while no owner membership exists; legacy mode writes nothing and never creates.

| # | Given | Expected |
|---|---|---|
| 1 | empty DB, `SYSTEM_OWNER_EMAIL=a@x.com`, ×8 parallel | tenants{isSystem}=1, users{role:"owner"}=1, userTenants{role:"owner"}=1, plans FREE=1, PREMIUMT=1; all 8 return the same ids |
| 2 | existing `a@x.com` with `role:"user"`, env `"  A@X.com "` | same `_id`, role `"owner"`, users count unchanged |
| 3 | existing legacy row `account:"A@x.com"` (single), env `a@x.com` | that row is adopted (account normalised) and promoted; no new user |
| 4 | existing `a@x.com` with `role:"banned"` | throws the "banned" message; role stays `"banned"`; no membership; no tenant writes after the check |
| 5 | system tenant with an owner membership for `b@x.com`, env `a@x.com` (changed after first boot) | 0 writes; `b@x.com` still the only owner; no `a@x.com` user created; one warning |
| 6 | fresh DB, `SYSTEM_OWNER_EMAIL` unset | throws the "required" message; 0 writes |
| 7 | legacy: `SYSTEM_TENANT_ID` = the existing system tenant, populated DB | every document of every collection unchanged (only the `isSystem` partial index may be added by autoIndex, as for any schema index) |
| 8 | legacy: `SYSTEM_TENANT_ID` = a valid ObjectId not in the DB | throws "is not a system tenant"; tenants count unchanged (no second system tenant) |
| 9 | legacy: `SYSTEM_DEFAULT_PLAN_ID` = an id not in the DB | throws "is not a system plan"; 0 writes |
| 10 | `SYSTEM_TENANT_ID=""` (empty secret from the workflow `.env`) | treated as unset → auto mode |

**Verification:**

- [x] Proof commands pass; `npm test` passes
- [x] `npx turbo run typecheck --continue --force`, `npm run lint`, `npm run build` and the Vercel build (`VERCEL=1 QUEUE_DRIVER=inline NEXT_PUBLIC_REALTIME_DRIVER=none STORAGE_ENVIROMENT=supabase npx turbo run build --filter=web_template --force`) pass; the build never touches the DB

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(bootstrap): race-safe automatic system bootstrap on first request`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected back into this plan file (Counter.init awaited; non-owner system membership never upgraded, one warning per boot plus README manual fix; `@moix197/test-utils` left undeclared because the lockfile is frozen)
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 2a: Platform routes, rate limits and workers run without ids in env

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** With `SYSTEM_TENANT_ID` / `SYSTEM_DEFAULT_PLAN_ID` unset, after
bootstrap:

- system-pinned routes work: admin, `global/data`, payments, subscriptions, webhooks;
- durable rate limits register their Mongo store;
- the inline workers and the recurring-run claim start: the cron tick returns
  `registered > 0`.

With the env vars set, behaviour is unchanged.

**Commit message:** `feat(bootstrap): resolve the system tenant id from the database in app readers`

**Split reason:** the original Phase 2 touched about 11 files across 4 packages
(app, payments, server-helpers, helpers). 2a is app-only (3 readers + an optional flag + README).

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/lib/systemTenant.ts` | `requireSystemTenantId()` reads `getSystemTenantId()`. Still sync and still throws unless the value is 24-hex. New message: `"Server misconfiguration: system tenant id unresolved (SYSTEM_TENANT_ID unset and bootstrap has not completed)."` |
| modify | `apps/base-app/src/config/setupRateLimit.ts` | reads `getSystemTenantId()`; same warn and throw semantics |
| modify | `apps/base-app/src/config/setupWorkers.ts` | L235 reads `getSystemTenantId()`; update the doc comment and the `ensureWorkersReady` rejection text |
| modify (conditional) | `apps/base-app/src/config/env/flags.ts` | only if it exists (env-check merged): `SYSTEM_IDS_REQUIRED = false`, plus its case in env-check's test. If absent, nothing to do; record which branch applied in the commit body |
| modify | `README.md` | ~L1527-1530, ~L2837, ~L3056: `SYSTEM_TENANT_ID` is optional; resolution order is env (non-empty), then DB |

**Steps:**

- [x] Switch the three readers. Do not touch the call sites of
      `requireSystemTenantId()`: they all run inside `customApiHandler`, after the gate.
- [x] Apply the `flags.ts` branch.
- [x] Grep check: `rg "process\.env\.SYSTEM_TENANT_ID" apps/base-app/src --glob '!**/__tests__/**'`
      should match nothing except comments and `tenants.ts`, which 2b handles.
- [x] Tests, README, then the gate.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/systemTenantResolution.test.ts` | `requireSystemTenantId` uses the cache when env is unset or empty and throws when neither is set; `setupDurableRateLimitStore` passes the cached tenantId to the store-setter mock, and does not register when unresolved; `setupWorkers` (inline) passes the cached id to `claimRecurringJobRun` (mock) |
| run | regression | `apps/base-app/src/__tests__/{adminBillingRoutes,cancelScheduledRoute,paymentRoutes,getBulkData}.test.ts` + full `npm test` | env-stubbed paths unchanged |

**Proof:** red-green: `npx vitest run apps/base-app/src/__tests__/systemTenantResolution.test.ts`.
The new cases fail before and pass after; the regression suites stay green.

**Invariant:** env wins, then the cache; neither means fail closed.

| Env | Cache | Result |
|---|---|---|
| `E` | `C` | `requireSystemTenantId() → E` |
| unset or `""` | `C` | `C`; the store is registered with `C` |
| unset | empty | `requireSystemTenantId` throws; the store is not registered (warn) |

**Verification:**

- [x] Proof and `npm test` pass; the grep check passes
- [x] typecheck, lint, `npm run build` and the Vercel build pass

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(bootstrap): resolve the system tenant id from the database in app readers`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected back into this plan file (stale SYSTEM_TENANT_ID comments reworded; accepted: vitest alias for @moix197/email-integrations/config, direct db/utils/systemIds import, blank env counts as unset, flags.ts absent)
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 2b: Workspace creation and plan status use the resolved ids

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** With the env ids unset:

- creating a workspace gives a trial subscription on the FREE plan, with
  `tenantId` = the system tenant and the plan's entitlements, limits and price copied;
- `tenantStatusForPlan` treats the resolved FREE plan as the default (`paused`).

No `SYSTEM_*` value is read at module load anywhere. With the env vars set,
behaviour is unchanged.

**Commit message:** `feat(bootstrap): workspace trial and plan status use the resolved default plan`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/types/config/configHookTypes.ts` | add `"systemTenantId" \| "systemDefaultPlanId"` to the no-param `ModifiedValue` member |
| modify | `packages/server-helpers/addValuesFromConfig.ts` | two sync rules: `systemTenantId: () => getSystemTenantId()` and `systemDefaultPlanId: () => getSystemDefaultPlanId()`, from `@moix197/db/server` (already a dependency) |
| modify | `apps/base-app/src/data/config/tenants.ts` | `afterNew` subscriptions action: drop `tenantId` / `planId` from `staticValues`; add `modifiedValues` `{ name: "tenantId", rule: "systemTenantId" }` and `{ name: "planId", rule: "systemDefaultPlanId" }`; plans lookup `data: { _id: env }` → `dynamicData: [{ key: "_id", value: "planId" }]` |
| modify | `packages/payments/src/helpers/tenantStatus.ts` | `tenantStatusForPlan` reads `getSystemDefaultPlanId()` |
| modify (if needed) | `apps/base-app/src/__tests__/fixtures/preConversionConfigs.json` / snapshots | only where a test captures this action |
| modify | `packages/server-helpers/README.md`, `packages/db/README.md` | new rules; `getSystemTenantId` / `getSystemDefaultPlanId` / `setResolvedSystemIds` API |

**Steps:**

- [x] Add the types and rules; rewire `tenants.ts`. Confirm `applyFromDbLookup` resolves `planId` from `output`, and throws `needs "planId"` when it is unresolved. That is fail closed: the hook never looks up an undefined `_id`.
- [x] Switch `tenantStatusForPlan`.
- [x] Grep check: `rg "process\.env\.SYSTEM_(TENANT_ID|DEFAULT_PLAN_ID)" apps/base-app/src packages --glob '!**/__tests__/**'` lists only `packages/db/utils/systemIds.ts`. `scripts/find-unpaid-active-subscriptions.ts` is outside `src` and intentionally env-only.
- [x] Tests, READMEs, then the gate.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| modify | unit | `packages/server-helpers/src/__tests__/engineValueBuilders.test.ts` | new rules: cache set → output `tenantId` / `planId` set and the `plans` lookup is called with `{ _id: <cached> }`; cache empty and env unset → throws `needs "planId"` and the lookup is NOT called; env set → env wins |
| create | unit | `packages/payments/src/__tests__/tenantStatusForPlan.test.ts` (or extend the existing test that covers it) | resolved default plan only in the cache → `paused` for it and `active` for another; nothing resolved → `null` |
| create | unit | `apps/base-app/src/__tests__/tenantsAfterNewConfig.test.ts` | with env unset, the subscriptions action has no `tenantId` / `planId` literal and declares both rules plus `dynamicData` `_id ← planId` (guards against module-load reads coming back) |

**Proof:** red-green: `npx vitest run packages/server-helpers/src/__tests__/engineValueBuilders.test.ts packages/payments/src/__tests__/tenantStatusForPlan.test.ts apps/base-app/src/__tests__/tenantsAfterNewConfig.test.ts`.
The new cases fail before and pass after; existing cases stay green.

**Invariant:** the trial subscription and plan status always use the resolved default
plan, or fail closed.

| Env | Cache | Result |
|---|---|---|
| plan `P` | plan `C` | lookup `{ _id: P }`; `tenantStatusForPlan(P) → "paused"` |
| unset | plan `C` | lookup `{ _id: C }`; `tenantStatusForPlan(C) → "paused"`; `tenantStatusForPlan(other) → "active"` |
| unset | empty | `afterNew` throws `needs "planId"` with no lookup; `tenantStatusForPlan → null` |

**Verification:**

- [x] Proof and `npm test` pass; the grep check passes
- [x] typecheck, lint, `npm run build` and the Vercel build pass

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(bootstrap): workspace trial and plan status use the resolved default plan`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected back into this plan file (none; accepted: configHookRules pin +2, preConversionConfigs fixture, payments README for tenantStatusForPlan)
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 3: Claimed-once migration runner, health visibility, recovery docs

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:**

- A migration appended to `apps/base-app/src/migrations/index.ts` runs exactly once per
  database, on whichever instance bootstraps first. This holds under Docker and Vercel
  and under both queue drivers.
- Concurrent instances never run it twice. A crashed run (expired lease) or a failed
  run is retried.
- Later migrations never run before an earlier one completes.
- `GET /api/health/detailed` (behind `HEALTH_SECRET`) reports
  `migrations: { status: "ok" | "pending" | "failed", id? }`. The public `/api/health`
  is unchanged and shows nothing about migrations.
- The registry ships empty; no real migration exists.

**Commit message:** `feat(bootstrap): ordered claimed-once database migration runner`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/types/statusTypes.ts` | `MigrationRunStatusValues = ["running", "completed", "failed"] as const`, plus the type and `isMigrationCompleted()` |
| create | `packages/db/utils/migrationRuns.ts` | `type Migration = { id: string; up: () => Promise<void> }`; `runPendingMigrations({ tenantId, migrations, runModel, now?, leaseMs? })`; `getMigrationsStatus({ tenantId, migrations, runModel })` (one read: the first id that is not completed, with its status). Exported from `server.ts` |
| create | `apps/base-app/src/data/models/MigrationRun.model.ts` | infra model per CLAUDE.md: `tenantId` (ObjectId, required, always the system tenant), `migrationId`, `status`, `leaseUntil`, `completedAt?`, `error?`. Unique `{ tenantId: 1, migrationId: 1 }`. **No TTL**: these rows are permanent history, and a TTL would re-run migrations |
| create | `apps/base-app/src/migrations/index.ts` | `export const migrations: readonly Migration[] = []`, with a header stating the rules (below) |
| modify | `apps/base-app/src/lib/systemBootstrap.ts` | after the ids are cached (both modes): `await withTimeout(MigrationRun.init())`, then `runPendingMigrations({ tenantId, migrations, runModel: MigrationRun })` |
| modify | `apps/base-app/src/app/api/health/detailed/route.ts` | after `rejectUnauthorizedHealthRequest`: add `migrations` from `getMigrationsStatus`; status `degraded` when pending or failed |
| modify | `packages/db/README.md`, `README.md` | runner API; a new "Database migrations" section with the rules and recovery |

**Steps:**

- [x] **Validate the list.** Ids must be non-empty and unique, else throw (a programming error).
- [x] **Claim each migration in order.** Upsert:
      ```
      findOneAndUpdate(
        { tenantId, migrationId, $or: [{ status: "failed" }, { status: "running", leaseUntil: { $lt: now } }] },
        { $set: { status: "running", leaseUntil: now + leaseMs } },
        { upsert: true },
      )
      ```
  - **On E11000** (`isDuplicateKeyError`), the row is completed or held:
    - completed → move to the next migration;
    - held under a live lease → **stop** (later migrations do not run), log at info,
      and return.
  - `leaseMs` defaults to 5 min, longer than the 60 s `maxDuration`.
  - The runner uses no queue, so it is independent of the queue driver.
  - The raw `findOneAndUpdate` sits inside `@moix197/db`, like `claimRecurringJobRun`:
    that is the db layer, not app code.
- [x] **Run the claimed migration.**
  - Success: `up()`, then `$set { status: "completed", completedAt }`.
  - Throw: `$set { status: "failed", error: message.slice(0, 500) }`, then rethrow.
    `ensureSystemBootstrap` rejects, requests get 503, and the gate's backoff retries
    later. The ids are already cached, but `done` stays false. **The runner grows no
    further.**
- [x] **Migration rules** (in the file header and README):
  - every `up` is idempotent and safe to re-run after a partial run (use `$set` or
    conditional filters, never blind `$inc` or inserts without a unique key);
  - backward-compatible with the previous release (expand/contract);
  - finishes well inside one serverless invocation (batch large backfills over several
    migrations, or move them to a queue job);
  - append-only; ids `YYYY-MM-DD-slug`; never edit a shipped migration.
- [x] **Manual recovery** (README):
  1. Read `GET /api/health/detailed` with `HEALTH_SECRET` and the `[Migrations]` log
     line to get the id and the error.
  2. Fix the code and redeploy. The `failed` row is reclaimed automatically.
  3. Emergency skip: `db.migrationruns.updateOne({ migrationId: "<id>" }, { $set: { status: "completed", completedAt: new Date() } })`.
  4. Stuck `running` row after a crash: wait for the lease (5 min) or delete that row.
- [x] Tests, READMEs, then the gate.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | integration (mongodb-memory-server) | `packages/db/src/__tests__/integration/migrationRuns.test.ts` | test-local model with the same unique index; no-op example migration `2026-01-01-example` with an `up` spy; Invariant rows; second sequential run → 0 calls; `failed` row → rerun once |
| create | unit | `packages/db/src/__tests__/migrationRuns.test.ts` | duplicate or empty ids → throws and the model is NOT called; `up` throws → row `failed`, error rethrown, later `up` NOT called; `getMigrationsStatus` → ok / pending / failed with the id |
| modify | unit | `apps/base-app/src/__tests__/systemBootstrap.test.ts` | runner called with the resolved tenant id after `setResolvedSystemIds` (both modes); runner rejection → core rejects |
| create | route | `apps/base-app/src/__tests__/healthDetailedMigrations.test.ts` | no or wrong bearer → 401 and the status mock NOT called; authorised + failed → `migrations: { status: "failed", id }`, overall `degraded` |

**Proof:** red-green: `npx vitest run packages/db/src/__tests__/migrationRuns.test.ts apps/base-app/src/__tests__/systemBootstrap.test.ts apps/base-app/src/__tests__/healthDetailedMigrations.test.ts` and `npm run test:integration -w @moix197/db`.
The new cases fail before and pass after; the existing db integration tests stay green.

**Invariant:** each migration's `up` runs exactly once per database, never before its
predecessor completes, and its status is visible only to authenticated health.

| Given | Expected |
|---|---|
| ×8 parallel, fresh | `up` calls = 1; row `completed` |
| m1 `running` with a live lease | m2 `up` calls = 0 |
| m1 `running` with an expired lease | m1 `up` calls = 1; status `completed` |
| anonymous `/api/health/detailed` | 401, no migration data |

**Verification:**

- [x] Proof passes; `npm test` and `npm run test:integration -w web_template` (Phase 1 suite) pass
- [x] typecheck, lint, `npm run build` and the Vercel build pass

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(bootstrap): ordered claimed-once database migration runner`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 2; review rounds: 3)
- [x] Review-driven changes reflected back into this plan file (README lease recovery: a stuck row needs a restart/redeploy after the 5 min lease expires or the row is deleted; no auto-reclaim)
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 4: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** afk
**Model:** opus

**Overall success criteria:**

- A fresh DB with only `SYSTEM_OWNER_EMAIL` set (no ids) is usable on the first
  request. Admin and system routes, durable rate limits, inline workers and workspace
  creation (trial on FREE) all work.
- Explicit env ids behave as before. Legacy mode leaves existing documents untouched,
  and wrong ids fail clearly.
- Bootstrap is concurrency-safe and elevates only a non-banned `SYSTEM_OWNER_EMAIL`
  row while no owner exists. It adds no endpoint, and after the first success it costs
  zero DB queries per request.
- Migrations run once per DB under both queue drivers, and their status is visible
  only through authenticated health.

**Steps:**

- [x] Every preceding phase's Steps / Verification / Phase review checkboxes are ticked
- [x] Gate:
  - `npx turbo run typecheck --continue --force`
  - `npm test`
  - `npm run lint`
  - `npm run build`
  - the Vercel build command
  - `npm run test:integration -w web_template`
  - `npm run test:integration -w @moix197/db`
  - `npm run test:integration -w @moix197/payments` (regression: payments reads the default plan id)
- [ ] Scripted smoke (there is no e2e suite): run `npm run seed:system -w web_template` against a throwaway local DB with only `SYSTEM_OWNER_EMAIL` and `DB_*` set; it prints both ids. A second run prints the same ids and creates nothing. (NOT RUN: no throwaway DB)
- [x] End-to-end code review (opus) **green with zero blocking findings and zero nits**. It checks:
  - cross-unit regressions;
  - CLAUDE.md invariants: tenant safety, infra-model conventions, both queue drivers, thin routes, db helpers in app code;
  - no secrets or ids in client responses;
  - the owner-elevation table above is still true.
- [x] Any changes from the final review reflected back into this plan file
- [x] Overall success criteria met
- [x] `.ai/` knowledge base: none exists in this repo (no KB impact)
- [x] Orchestrator (user) explicitly approved the merge

## Environment variables (owner edits `.env*.example`; agents cannot)

| Variable | Files | Change |
|---|---|---|
| `SYSTEM_OWNER_EMAIL` | `apps/base-app/.env.example`, `apps/base-app/.env.vercel.example`, `.env.docker.example` | **required on a fresh database**: "only this email becomes system owner, once, on first request; changing it later does not transfer ownership" |
| `SYSTEM_TENANT_ID`, `SYSTEM_DEFAULT_PLAN_ID` | same three | keep and mark **optional**: "leave empty to resolve from the DB; set to pin; a wrong id stops the app with a clear error". Nothing is removed; the workflows keep writing them (empty is fine) |
| `SYSTEM_OWNER_NAME`, `SYSTEM_TENANT_NAME`, `SYSTEM_TENANT_SLUG`, `SYSTEM_USER_IMAGE` | same three | optional; defaults are the email local part, `System`, `system` and unset |

No new variables (the bootstrap timeout and the migration lease are code constants).

## Out of scope / later

- Env schema and startup validation (`env-check`); Docker Mongo and its healthcheck (`local-run`); demo seeds (`poc-scaffold`).
- Google sign-in `profile.email_verified === true` check (auth hardening, separate PR).
- Workflow `SYSTEM_OWNER_IMAGE` vs code `SYSTEM_USER_IMAGE` name mismatch.
- Periodic retries of BullMQ worker startup; late start after first successful bootstrap is now in scope.
- An ownership transfer command for when `SYSTEM_OWNER_EMAIL` changes.
- Reserving the `system` slug in workspace creation; moving `scripts/find-unpaid-active-subscriptions.ts` off env.
- Disabling `autoIndex` in production plus an explicit `syncIndexes` step.
- A real data migration (none found).

## Documentation

| Change | Documentation location |
|---|---|
| Automatic bootstrap; owner rules (no transfer, banned, ambiguous); legacy checks; failure messages; per-request cost; `seed:system` optional | `README.md` "System seed" (~L4076) and "Serverless deployment" (~L4151-4215) |
| Optional `SYSTEM_TENANT_ID` / `SYSTEM_DEFAULT_PLAN_ID` and the resolution order | `README.md` ~L1527-1530, ~L2837, ~L3056 |
| `getSystemTenantId` / `getSystemDefaultPlanId` / `setResolvedSystemIds`; `runPendingMigrations` / `getMigrationsStatus` / `Migration` | `packages/db/README.md` |
| `systemTenantId` / `systemDefaultPlanId` hook rules | `packages/server-helpers/README.md` |
| Migration rules, health field, manual recovery | `README.md` new "Database migrations" section + the header of `apps/base-app/src/migrations/index.ts` |

## Knowledge Base Impact

_None — no knowledge-base impact._ (This repo has no `.ai/` directory.)

## Tests

| Phase | Kind | Behavior / scenario | Test file |
|---|---|---|---|
| 1 | integration | ×8 bootstrap; promotion; legacy untouched; wrong legacy ids | `apps/base-app/src/__tests__/integration/systemBootstrap.test.ts` |
| 1 | unit | banned, owner changed, missing email, ambiguous, timeout | `apps/base-app/src/__tests__/systemBootstrap.test.ts` |
| 1 | unit | fast path, single flight, backoff, build skip | `apps/base-app/src/__tests__/systemBootstrapGate.test.ts` |
| 1 | route | 503 is generic and the handler is not called | `apps/base-app/src/__tests__/customApiHandlerBootstrap.test.ts` |
| 1 | unit | env wins; empty counts as unset | `packages/db/src/__tests__/systemIds.test.ts` |
| 2a | unit | `requireSystemTenantId`, rate-limit store and workers use the cache | `apps/base-app/src/__tests__/systemTenantResolution.test.ts` |
| 2a | regression | env-stubbed route suites | `adminBillingRoutes`, `cancelScheduledRoute`, `paymentRoutes`, `getBulkData` tests |
| 2b | unit | hook rules + dynamic plan lookup, fail closed | `packages/server-helpers/src/__tests__/engineValueBuilders.test.ts` |
| 2b | unit | default-plan status from the cache | `packages/payments/src/__tests__/tenantStatusForPlan.test.ts` |
| 2b | unit | no module-load env reads | `apps/base-app/src/__tests__/tenantsAfterNewConfig.test.ts` |
| 3 | integration | claimed once, lease, ordering, failed rerun | `packages/db/src/__tests__/integration/migrationRuns.test.ts` |
| 3 | unit | id validation, failure stops later migrations, status read | `packages/db/src/__tests__/migrationRuns.test.ts` |
| 3 | route | authenticated-only migration status | `apps/base-app/src/__tests__/healthDetailedMigrations.test.ts` |

## Human Summary

**What / why:** remove the manual "seed, copy two ids into env, redeploy" step. The app
sets itself up on the first request with only `SYSTEM_OWNER_EMAIL`, and runs small
one-time data migrations automatically.

**Phase 1: automatic setup that is safe when many instances start at once.**

- Concurrency safety comes from unique indexes (including a new "only one system
  tenant" index) plus insert-or-read-the-winner.
- After the first success each instance just checks a flag in memory. Failures retry
  with backoff, so they are never cached forever.
- Only the configured email can become platform owner, only while no owner exists, and
  never if that user is banned. Every way a user row can exist requires proof of the
  mailbox, which is what makes promoting a pre-existing row safe.
- With ids set (existing deployments), it only verifies them; a wrong id stops the app
  instead of creating a second system.

**Phase 2a / 2b: every place that needed the ids reads the resolved values.** 2a covers
the app routes, rate limits and workers. 2b covers workspace creation and plan status,
which used to read env at module load. They are split to keep each commit to one area.
Env values, when set, still win.

**Phase 3: a tiny migration runner.**

- Ordered and claimed once per database with a lease.
- A broken migration fails loudly (503) on every deployment that runs it. That is why
  migrations must be idempotent and backward-compatible.
- Status shows on the authenticated health endpoint, and the README has the recovery
  steps.

**Trade-offs:**

- Fail-closed bootstrap and migrations versus availability.
- An 8 s cap on bootstrap work during a cold start.
- No index unit, because mongoose builds indexes by default.
- No ownership transfer.
