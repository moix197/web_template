# Plan: Typed env schema validated at startup (`env-check`)

**Created:** 2026-12-09
**Branch:** `feat/env-check`
**Status:** completed (2026-12-10)
**Depends on:** hard: `app-secret` (flag semantics, `isUsableAppSecret`); soft: `first-boot-setup` (`SYSTEM_IDS_REQUIRED` flip), `local-run` (`SMTP_URL` transport)

## Context

~107 distinct `process.env.*` names are read across `apps/` and `packages/` with no schema. Missing or malformed values surface late: `setupAuth` passes `process.env.NEXTAUTH_SECRET!`, `[...nextauth]/route.ts` passes `GOOGLE_CLIENT_ID!`, `requireSystemTenantId()` throws per request, `DB_CONN_STRING as string` fails on first query. The only startup check today is `checkClientIpConfiguration()` in `apps/base-app/src/instrumentation.ts`. For POC-on-Vercel ("new deployment needs only `DB_CONN_STRING` (Mongo URI), `DB_NAME`, `APP_SECRET`, `SYSTEM_OWNER_EMAIL`, `SMTP_URL`, `CRON_SECRET`") one readable startup report of everything missing/invalid makes that claim checkable.

Outcome: one hand-written typed schema (no new dependency, no zod) in `apps/base-app/src/config/env/`, run first thing in `register()`. In production a missing REQUIRED variable fails startup with the FULL list; conditional ones warn; values are never printed. `next build` and the secret-less CI Vercel build never fail because of it. Existing `process.env` reads are NOT rewritten (explicit env always wins; running deployments behave identically).

## Risk: medium

A misclassified "required" variable would take a working deployment down at its next deploy. Mitigated by the rollout rule below, plan-fixed tables, and the `ENV_CHECK=warn|off` escape hatch.

## Rollout rule (backward compatibility, binding for every rule in this PRD)

**A rule may be severity ERROR only if the variable's absence/invalidity ALREADY breaks startup or sign-in today.** Everything else is WARN (upgrading warns to errors is a later, deliberate change). This is the governing rule for this PRD and for every extension rule. The initial set is these five ERROR rules; an extension rule (e.g. `poc-workspaces`) may declare severity `error` through the `errorIfBreaksToday` helper only when its condition already breaks startup or sign-in today:

1. `DB_CONN_STRING` missing or not `mongodb://` / `mongodb+srv://` (no DB connection at all).
2. `DB_NAME` missing (`getDatabaseConfig()` throws on first DB use).
3. Session secret group missing (token signing; sign-in impossible).
4. `SYSTEM_TENANT_ID` / `SYSTEM_DEFAULT_PLAN_ID` set but not 24-hex (`setupDurableRateLimitStore` already throws at startup for the tenant id).
5. No mail transport AND no Google sign-in configured (magic link/OTP is then the only sign-in path and it needs mail). Satisfiable by `SMTP_URL` alone OR by SES (`AWS_SES_ACCESS_KEY_ID` + `AWS_SES_SECRET_ACCESS_KEY` + `AWS_SES_REGION`; `EMAIL_FROM` is not part of this check, its absence is a separate warn).

"Error" only fails startup in `strict` mode (default when `NODE_ENV=production`); in `warn`/`off` nothing throws.

## Deterministic flags (no code-inspection heuristics)

New file `apps/base-app/src/config/env/flags.ts` (created by Phase 1):

| Constant | Meaning | Value when this PRD merges | Owner of the flip |
|---|---|---|---|
| `SYSTEM_IDS_REQUIRED` | `true`: unset `SYSTEM_TENANT_ID`/`SYSTEM_DEFAULT_PLAN_ID` is a WARN; `false`: unset is silent (bootstrap resolver present). Malformed value is an ERROR either way (rule 4) | `true` | `first-boot-setup` flips it to `false` in its own commit (one line + its test case). **If `first-boot-setup` is already merged when this plan executes** (a fact: check `plans/completed/` and `git log develop`), Phase 1 creates it as `false` |
| `DERIVED_SECRETS_AVAILABLE` | `true`: a secret requirement is satisfied by its own var OR `APP_SECRET`; `false`: own var only | `true` (PRD order guarantees `app-secret` merged first) | `app-secret` owns the semantics. **If `app-secret` is not merged at execution time** (order violated: stop and report) the constant is created `false` and `app-secret` flips it to `true` |

Rules receive both through `EnvContext.flags`, so tests pass either value without module mocking; each has table cases for both values.

## Dependencies & Risks

- **Order:** after `app-secret` (see flags). `first-boot-setup` and `local-run` may land before or after; either order is correct.
- **`SMTP_URL`** may not be read by code yet (`local-run` owns the transport). The schema only treats it as a valid transport.
- **Consumed by `poc-workspaces`:** exposes `defineEnvRule` + `envRules`; that PRD adds feature-conditional rules (e.g. "files enabled -> Supabase keys") in its own `config/env/rules/features.ts` plus one array entry in `schema.ts`, leaving every existing rule unchanged.
- `NEXT_PUBLIC_*` are inlined at build time; missing ones only ever WARN.
- Vercel: `register()` runs once per cold instance; a failing check fails that instance with the report in function logs. Build never calls validation.
- Agents cannot edit `.env*.example`; the variable list for the owner is at the end of Phase 3.
- No new npm dependency.

## Variable inventory and classification

Mode: `vercel` = `VERCEL` set, else `self-hosted` (Docker). Prod = `NODE_ENV=production`. Secret-ok = own var OR (`DERIVED_SECRETS_AVAILABLE` and `isUsableAppSecret(APP_SECRET)`, from `@moix197/helpers/src/server/appSecrets`, so an `APP_SECRET` that `app-secret` rejects does not count; test fixtures use a usable value). **E** = ERROR (only the five rollout-rule rules), **W** = warn, `-` = nothing. Outside prod, everything is W.

### Required always

| Variable(s) | Read site | Sev |
|---|---|---|
| `DB_CONN_STRING` (valid mongo scheme) | `packages/db/utils/connection.ts:63` | E |
| `DB_NAME` | `packages/db/config.ts:1` | E |
| `AUTH_SECRET` or `NEXTAUTH_SECRET` or (`APP_SECRET`, Secret-ok); explicit value shorter than 16 chars -> W | `web_auth/src/server/token.ts:8`, `setupAuth.ts:13` | E (missing) |
| Mail transport: `SMTP_URL` or SES triple | `setupMailer.ts` | E if no Google sign-in configured (rule 5), else W (invites and lapse emails need mail) |
| `EMAIL_FROM` | `setupMailer.ts:9` | W |
| `NEXTAUTH_URL` or `AUTH_URL` or `NEXT_PUBLIC_APP_URL` | `send-magic-link/route.ts:82` (has fallbacks), `sameOriginRequest.ts:19-21` | W |
| `PAYMENT_ENCRYPTION_KEY` + `_SALT` pair: satisfied when BOTH are explicitly set, or BOTH are unset and `DERIVED_SECRETS_AVAILABLE` and `isUsableAppSecret(APP_SECRET)`; a half-set pair is never satisfied and warns "half-set key/salt pair: encryption will fail" (mirrors `app-secret` pair rule) | `MerchantAccounts.model.ts`, `mongooseCredentialHooks.ts:60` (used only with merchant accounts) | W |

Google sign-in "configured" = both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` set. Decision for Google-only with no mail: the coordinator suggested ERROR; the rollout rule overrides because such a deployment signs in today. It is a WARN naming invites/lapse emails, flagged for a later upgrade.

### Required in a mode (all W)

| Mode / switch | Variable(s) | Rule |
|---|---|---|
| `vercel` | `QUEUE_DRIVER` | should be `inline` |
| `vercel` | `CRON_SECRET` (own var only; never Secret-ok, because `app-secret` does not derive it on Vercel) | WARN "scheduled jobs will not run"; Vercel Cron only sends an explicit project env var |
| `vercel` | `NEXT_PUBLIC_REALTIME_DRIVER` | should be `none` |
| `vercel` | `STORAGE_ENVIROMENT` | should be `supabase` (`setupFileExplorer.ts:14` throws at setup otherwise; `poc-workspaces` may upgrade) |
| self-hosted, `QUEUE_DRIVER` not `inline` | `REDIS_URL` or `REDIS_HOST`; `ENABLE_QUEUE_WORKERS=true` | W each ("default host used" / "no background jobs run") |
| self-hosted, realtime not `none` | `WS_SECRET` (Secret-ok; explicit value min 32, `realtime-server/security.ts`), `REALTIME_URL`, `NEXT_PUBLIC_REALTIME_WS_URL` | W |
| `STORAGE_ENVIROMENT=supabase` | `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (required by `setupFileExplorer.ts:27-37`); anon key optional there, not checked | W |
| storage local | `UPLOADS_ROOT_PATH` | W (`readStoredFile.ts:40`, no fallback) |
| any | `SYSTEM_TENANT_ID`, `SYSTEM_DEFAULT_PLAN_ID` unset | W if `SYSTEM_IDS_REQUIRED`, else silent; malformed: E (rule 4) |

### Required when a capability is used (trigger = any of its vars set; always W)

| Capability | Trigger | Needs |
|---|---|---|
| Google sign-in | `GOOGLE_CLIENT_ID` or `_SECRET` | both |
| Gmail | any `GMAIL_*`, `EMAIL_INTEGRATION_STATE_SECRET`, `EMAIL_ENCRYPTION_*` | `GMAIL_CLIENT_ID`/`GOOGLE_CLIENT_ID`, `GMAIL_CLIENT_SECRET`/`GOOGLE_CLIENT_SECRET`, `GMAIL_REDIRECT_URI`, `GMAIL_PUBSUB_TOPIC`, `_AUDIENCE`, `_SERVICE_ACCOUNT`; Secret-ok: `EMAIL_INTEGRATION_STATE_SECRET`, `EMAIL_ENCRYPTION_KEY` + `_SALT` |
| AI email | `AI_LLM_API_KEY` or `AI_LLM_BASE_URL` | both |
| Payment webhooks | prod, none of `NEXT_PUBLIC_APP_URL` / `WEBHOOK_BASE_URL` / `PAYMENTS_PUBLIC_BASE_URL` | one (fallback is `http://localhost:3000`, `payments/helpers.ts:59`) |
| Health | n/a | `HEALTH_SECRET` optional |
| Realtime server process | n/a | keeps its own checks; out of scope |

### Tuning knobs (typed + defaulted; invalid -> W naming the variable, never the value)

| Cluster | Variables |
|---|---|
| Queue | `QUEUE_CONCURRENCY_{SUBSCRIPTION,EMAIL,SCHEDULED}`, `QUEUE_MAX_RETRIES`, `QUEUE_BACKOFF_DELAY`, `QUEUE_SUBSCRIPTION_CRON`, `CRON_TICK_WINDOW_MINUTES`, `REDIS_PORT`, `QUEUE_DRIVER` (enum) |
| Rate limit | `RATE_LIMIT_ENABLED`, `RATE_LIMIT_TRUSTED_PROXY`, `RATE_LIMIT_REQUIRE_CLIENT_IP`, `RATE_LIMIT_NO_IP_*`, `MAGIC_LINK_RATE_LIMIT_*` (`checkClientIpConfiguration` untouched) |
| Auth/session | `AUTH_SESSION_MAX_AGE_SECONDS`, `AUTH_ROLE_REFRESH_SECONDS`, `AUTH_LEGACY_ACCOUNT_CHECK` |
| AI | `AI_LLM_*` limits/timeouts/models, `AI_RATE_LIMIT_*`, `AI_MAX_*`, `AI_CONFIDENCE_THRESHOLD`, `AI_EMAIL_CLASSIFY_MAX_BODY_CHARS` |
| DB | `DB_MAX_POOL_SIZE`, `DB_SERVER_SELECTION_TIMEOUT_MS`, `DB_MAX_QUERY_LIMIT`, `DB_STRICT_TENANT_WRITES` |
| Billing | `TRIAL_DURATION_DAYS`, `TRIAL_WARNING_INTERVALS`, `SUBSCRIPTION_UNPAID_*`, `PAYMENT_WEBHOOK_RETRY_WINDOW_HOURS` |
| Misc | `API_JSON_MAX_BYTES`, `UPLOAD_MAX_BYTES`, `AUDIT_LOG_RETENTION_DAYS`, `DISCARD_*`, `OBSERVABILITY_*`, `CIRCUIT_BREAKER_*`, `REALTIME_SESSION_RECHECK_MS`, `LOG_LEVEL`, `MIDDLEWARE_ENABLED`, `DEBUG_WS`, `PORT`, `WS_PORT`, `MCP_TRANSPORT` |
| Not validated here | seed/bootstrap-only (`SYSTEM_OWNER_*`, `SYSTEM_TENANT_NAME/_SLUG`, `SYSTEM_USER_IMAGE`, `NEXT_PUBLIC_SYSTEM_TENANT_SLUG`: `first-boot-setup`); platform (`NODE_ENV`, `NEXT_RUNTIME`, `NEXT_PHASE`, `VERCEL`: mode inputs only) |

## URL variables: decision

Chosen: **Out of scope / later.** The overlapping URLs (`NEXT_PUBLIC_APP_URL`, `BASE_URL`, `NEXTAUTH_URL`, `AUTH_URL`, `WEBHOOK_BASE_URL`, `PAYMENTS_PUBLIC_BASE_URL`, `NEXT_PUBLIC_API_URL`, `REALTIME_URL`) are read at ~30 sites in 6 packages with different localhost fallbacks and the `NEXT_PUBLIC_*` ones are inlined at build time, so deriving them from one runtime URL is not small or low-risk (a wrong derivation silently breaks magic links, payment webhooks, same-origin checks). This PRD only validates that one exists and warns on differing origins. A follow-up can add `APP_URL` with old names as fallbacks.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

**Steps:**

- [ ] Run `git worktree add ../web_template-wt/env-check -b feat/env-check develop`
- [ ] Verify worktree is active and on the correct branch (`git worktree list`)

---

### Phase 1: Schema core + core cluster validated at startup

**Risk:** medium
**Mode:** afk
**Type:** typescript
**Model:** sonnet
**Success criteria:** Starting the app in production with a stripped env (no `DB_CONN_STRING`, `DB_NAME`, session secret, mail) fails at startup with ONE report listing all of them (names only); the README's documented production env starts with zero errors; `next build` and the secret-less Vercel-mode build are unaffected; `npm run env:check` prints the same report and exits 1/0.
**Commit message:** `feat(env): typed env schema with startup validation of core variables`

**API (fixed so `poc-workspaces` can extend it):**

```ts
type EnvMap = Readonly<Record<string, string | undefined>>;
type EnvMode = "vercel" | "self-hosted";
interface EnvContext { env: EnvMap; mode: EnvMode; production: boolean;
                       flags: { systemIdsRequired: boolean; derivedSecretsAvailable: boolean } }
type Severity = "error" | "warn";
interface EnvIssue { rule: string; severity: Severity; names: readonly string[]; message: string }
interface EnvRule { id: string; check(ctx: EnvContext): readonly EnvIssue[] } // pure; [] = satisfied/not applicable
const defineEnvRule = (rule: EnvRule): EnvRule => rule;
const envRules: EnvRule[];                                   // poc-workspaces adds its rules via schema.ts
function validateEnv(env: EnvMap, opts?: { rules?: readonly EnvRule[]; flags?: EnvContext["flags"] }): EnvReport; // pure
function formatEnvReport(report: EnvReport): string;         // names + reasons only
function runEnvCheck(env?: EnvMap): void;
```

Helpers (in `schema.ts`): `isSet` (trimmed non-empty), `anySet`, `secretOk(ctx, name)`, `prodError(ctx)` (error in prod else warn; the one way to declare an ERROR: used by the five initial rules, and exported as `errorIfBreaksToday` alias for extension rules, whose justification must cite the governing rule). Messages never include values.

**`runEnvCheck`:**
- `NEXT_PHASE === "phase-production-build"` -> return (build never validates; nothing validated at module load).
- `ENV_CHECK`: `strict` (default in production; unknown value -> default plus a warn), `warn` (default otherwise: log, never throw), `off` (skip).
- strict + any error -> one `console.error(report)` then `throw new Error("[env] N error(s): <names>")`; warnings via `console.warn`.
- Vercel "startup" = `register()` on each cold instance, first statement of the `nodejs` branch (before `setupMailer`).

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/config/env/flags.ts` | the two constants (flags table) |
| create | `apps/base-app/src/config/env/schema.ts` | types, helpers, `defineEnvRule`, `envRules`, `validateEnv`, `getEnvMode` |
| create | `apps/base-app/src/config/env/report.ts` | `formatEnvReport`, `runEnvCheck` |
| create | `apps/base-app/src/config/env/rules/core.ts` | the "Required always" rules + `vercel` mode rules |
| modify | `apps/base-app/src/instrumentation.ts` | `runEnvCheck()` as first statement of the nodejs branch |
| create | `apps/base-app/scripts/check-env.ts` | loads env like `seed-system.ts`, prints report, exit 1 on errors |
| modify | `apps/base-app/package.json` | `"env:check": "tsx scripts/check-env.ts"` |

**Steps:**

- [x] Write failing tests first (table below), then implement.
- [x] Create `flags.ts` with the values the flags table dictates (check merge status of `first-boot-setup`/`app-secret` in `plans/completed/` + `git log develop`; record chosen values in commit body).
- [x] Implement schema, report, core rules; register in `envRules`; wire `instrumentation.ts` (keep `checkClientIpConfiguration` untouched).
- [x] Add `check-env.ts` + script.
- [x] Confirm default `npm run build` and Vercel-mode build pass with no secrets.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/env/schema.test.ts` | `validateEnv` table cases (Invariant), `makeEnv(overrides?)` baseline factory, README-env fixture |
| create | unit | `apps/base-app/src/__tests__/env/report.test.ts` | strict throws once with full list; warn never throws; build phase and `off` skip; unknown `ENV_CHECK`; no secret in any logged string |
| create | unit | `apps/base-app/src/__tests__/env/instrumentation.test.ts` | `register()` (all `./config/*` imports mocked) throws before `setupMailer` on invalid prod env; proceeds when valid |

**Proof:** red-green — `npx vitest run apps/base-app/src/__tests__/env/schema.test.ts apps/base-app/src/__tests__/env/report.test.ts apps/base-app/src/__tests__/env/instrumentation.test.ts` -> fail before (modules missing), pass after.
**Invariant:** one pure, complete, value-free report; ERROR only under the governing rule (initial set: the five rollout rules). Fixed cases (`makeEnv` = valid self-hosted prod baseline; `readmeProdEnv` = the README "Environment Variables" block: `DB_CONN_STRING`, `DB_NAME`, `GOOGLE_CLIENT_ID/_SECRET`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `AWS_SES_*`, `EMAIL_FROM`, `ENABLE_QUEUE_WORKERS`, `REDIS_HOST/_PORT`, `QUEUE_*`, `PAYMENT_ENCRYPTION_*`, `SYSTEM_TENANT_ID`, `UPLOADS_ROOT_PATH`):
- `{}`, production -> exactly 4 errors (`DB_CONN_STRING`, `DB_NAME`, session-secret group, mail transport) in ONE report; plus warns for auth URL, `PAYMENT_ENCRYPTION_*`, `EMAIL_FROM`.
- **`readmeProdEnv` + production -> 0 errors; `runEnvCheck` in strict does not throw.**
- Mail: `SMTP_URL` only (no SES, no Google) -> no mail issue. SES triple only (no `SMTP_URL`, no Google, no `EMAIL_FROM`) -> no error (warn `EMAIL_FROM` only). Neither, no Google -> error. Neither, with `GOOGLE_CLIENT_ID`+`_SECRET` -> warn only. SES missing `AWS_SES_REGION`, no Google -> error.
- Secrets: baseline with only `APP_SECRET` (no `NEXTAUTH_SECRET`/`AUTH_SECRET`): `derivedSecretsAvailable=true` -> 0 secret errors; `false` -> error on session group. `NEXTAUTH_SECRET` set, `APP_SECRET` unset -> none under either flag value.
- Payment pair: both set -> none; both unset + usable `APP_SECRET` + flag true -> none; both unset + flag false or no/unusable `APP_SECRET` -> warn; only `PAYMENT_ENCRYPTION_KEY` (or only `_SALT`) set, with or without `APP_SECRET`, any flag value -> warn "half-set key/salt pair: encryption will fail".
- `DB_NAME="   "` -> error; `DB_CONN_STRING="http://x"` -> error.
- `VERCEL=1`, baseline, `QUEUE_DRIVER` unset -> WARN only (never error); `CRON_SECRET` unset with `APP_SECRET` set and flag true -> warn "scheduled jobs will not run" (own var only on Vercel); `CRON_SECRET` set -> none.
- `NODE_ENV=development`, `{}` -> same issues, all `warn`; `runEnvCheck` does not throw.
- `AUTH_SECRET="s3cr3t-value-123"` + `DB_NAME` missing -> report lacks `s3cr3t-value-123`.

**Verification:**

- [x] Unit tests above pass; `npm test`
- [x] `npx turbo run typecheck --continue --force`, `npm run lint` pass
- [x] Scripted: `env -i PATH="$PATH" NODE_ENV=production npx tsx apps/base-app/scripts/check-env.ts` -> exit 1, one report listing the 4 error names, no values
- [x] Scripted: same command with a baseline env -> exit 0
- [x] `npm run build` and `VERCEL=1 QUEUE_DRIVER=inline NEXT_PUBLIC_REALTIME_DRIVER=none STORAGE_ENVIROMENT=supabase npx turbo run build --filter=web_template --force` pass with no secrets

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(env): typed env schema with startup validation of core variables`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected back into this plan file (flags created as SYSTEM_IDS_REQUIRED=false, DERIVED_SECRETS_AVAILABLE=true per merge status; ruleKit.ts holds shared types to avoid import cycle)
- [x] Tests written and passing
- [x] Documentation updated (`apps/base-app/README.md`: `env:check`, `ENV_CHECK`, `config/env/`, how to add a rule)
- [x] Phase marked complete

---

### Phase 2: Mode, capability and system-id rules

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** sonnet
**Success criteria:** The remaining inventory rules report: a Docker env with realtime on and no `WS_SECRET`, or `STORAGE_ENVIROMENT=supabase` without its keys, shows warnings; half-configured Google/Gmail/AI/payment-URL capabilities warn; a malformed `SYSTEM_TENANT_ID` fails strict startup (it already throws today); unset system ids behave per `SYSTEM_IDS_REQUIRED`; differing app-URL origins warn. No new rule except malformed system ids can fail startup.
**Commit message:** `feat(env): validate self-hosted, storage, capability and system-id rules`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/config/env/rules/modes.ts` | self-hosted queue/Redis/workers, realtime + `WS_SECRET`, storage (Supabase, `UPLOADS_ROOT_PATH`) |
| create | `apps/base-app/src/config/env/rules/capabilities.ts` | Google, Gmail, AI, payment-webhook URL, URL-origin mismatch |
| create | `apps/base-app/src/config/env/rules/systemIds.ts` | 24-hex rule honoring `systemIdsRequired` |
| modify | `apps/base-app/src/config/env/schema.ts` | `envRules` includes the new rule sets |

**Steps:**

- [x] Write table-driven failing tests first, then rules.
- [x] Severity is fixed `warn` for modes/capabilities (never `prodError`); only the malformed-id rule uses `prodError`.
- [x] URL-origin check uses `new URL`; unparseable -> warn naming the variable only.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/env/modeRules.test.ts` | self-hosted/storage/realtime cases |
| create | unit | `apps/base-app/src/__tests__/env/capabilityRules.test.ts` | capability, URL-origin, system-id cases (both flag values) |

**Proof:** red-green — `npx vitest run apps/base-app/src/__tests__/env/modeRules.test.ts apps/base-app/src/__tests__/env/capabilityRules.test.ts` -> fail before, pass after. Phase 1 suite re-run confirms `readmeProdEnv` still yields 0 errors.
**Invariant:** conditional rules fire only on their trigger and are never errors (except malformed ids). Fixed cases:
- self-hosted prod, realtime driver unset, `WS_SECRET` unset: `derivedSecretsAvailable=true` + `APP_SECRET` set -> none; `false` -> warn `WS_SECRET`; `WS_SECRET` 31 chars -> warn; 32 -> none; `NEXT_PUBLIC_REALTIME_DRIVER=none` -> none.
- `STORAGE_ENVIROMENT=supabase` + only `NEXT_PUBLIC_SUPABASE_URL` -> warn naming `SUPABASE_SERVICE_ROLE_KEY` only (anon key not checked); `STORAGE_ENVIROMENT` unset -> no Supabase issue, warn `UPLOADS_ROOT_PATH` if unset.
- `GOOGLE_CLIENT_ID` alone -> warn `GOOGLE_CLIENT_SECRET`; `AI_LLM_API_KEY` without `AI_LLM_BASE_URL` -> warn; `GMAIL_CLIENT_ID` alone -> warn listing missing `GMAIL_*`; severity `warn` even in production.
- `SYSTEM_TENANT_ID="abc"` -> error in production (both flag values), warn otherwise; unset: `systemIdsRequired=true` -> warn, `false` -> silent; 24-hex -> none.
- `NEXT_PUBLIC_APP_URL=https://a.com` + `NEXTAUTH_URL=https://b.com` -> warn naming both; same origin different path -> none; `NEXTAUTH_URL="not a url"` -> warn naming it, report lacks the string.

**Verification:**

- [x] Phase tests + `npm test`; `npx turbo run typecheck --continue --force`; `npm run lint`
- [x] Scripted: `env -i PATH="$PATH" NODE_ENV=production STORAGE_ENVIROMENT=supabase npx tsx apps/base-app/scripts/check-env.ts` -> report warns on the Supabase service key
- [x] Vercel-mode secret-less build passes

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(env): validate self-hosted, storage, capability and system-id rules`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected back into this plan file (exact warning lists asserted for empty prod/dev env; default realtime-on path covered by explicit tests; realtime-url rule kept per the "Required in a mode" table)
- [x] Tests written and passing
- [x] Documentation updated (Phase 3)
- [x] Phase marked complete

---

### Phase 3: Knob typing + docs

**Risk:** low
**Mode:** afk
**Type:** mixed
**Model:** sonnet <!-- contains a code unit (knob table + rule + drift-guard test), so not haiku -->
**Success criteria:** A malformed knob (`QUEUE_MAX_RETRIES=abc`, `RATE_LIMIT_ENABLED=maybe`) appears in the startup report as a warning naming the variable; the root README env section documents classification, the rollout rule, defaults, `ENV_CHECK`, `env:check`; the owner has the variable list for `.env*.example`.
**Commit message:** `feat(env): flag malformed tuning knobs and document env validation`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/config/env/rules/knobs.ts` | table `{ name, kind: "int"\|"bool"\|"cron"\|"enum", default, min?, values? }` + one rule; defaults mirror current code (documentation only; reads not rewritten) |
| modify | `apps/base-app/src/config/env/schema.ts` | add rule |
| modify | `README.md` ("Environment Variables", ~L3939) | classification tables, rollout rule, `ENV_CHECK`, `npm run env:check`, build-vs-startup, derived-secret note, URL decision |

**Steps:**

- [x] Failing table test first.
- [x] Knob defaults copied from the real read sites (grep each name); knob issues always `warn`.
- [x] Update README; fix now-wrong "required" claims in that section.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/env/knobRules.test.ts` | knob cases + every table name is read somewhere in `apps/`/`packages/` (drift guard, fs grep) |

**Proof:** red-green — `npx vitest run apps/base-app/src/__tests__/env/knobRules.test.ts` -> fail before, pass after (Phase 1/2 suites re-run green).
**Invariant:** malformed knob = warning only, unset = silent. Fixed cases: `QUEUE_MAX_RETRIES=abc` -> warn, report lacks `abc` · unset -> none · `=0` -> none (min 0) · `RATE_LIMIT_ENABLED=maybe` -> warn · `=false` -> none · `QUEUE_DRIVER=bogus` -> warn.

**Verification:**

- [x] Test + `npm test`, typecheck, lint pass
- [x] `npm run build` and Vercel-mode build pass
- [x] README tables match the code (spot check against `rules/*.ts`)

**Variables for the owner's `.env*.example` (agents may not edit them):**
- Add: `ENV_CHECK` (`strict|warn|off`, optional), `APP_SECRET` (`app-secret`), `SMTP_URL` (`local-run`), `NEXT_PUBLIC_APP_URL` as canonical app URL.
- Mark required: `DB_CONN_STRING`, `DB_NAME`, `APP_SECRET` (or `AUTH_SECRET`/`NEXTAUTH_SECRET`), `SMTP_URL` or SES set (unless Google sign-in only).
- Mark conditional: `NEXTAUTH_URL`/`NEXT_PUBLIC_APP_URL`, `WS_SECRET` (realtime), `CRON_SECRET` (explicit on Vercel, any random value) + `QUEUE_DRIVER=inline` (Vercel), Supabase keys (`STORAGE_ENVIROMENT=supabase`), `UPLOADS_ROOT_PATH` (local), `SYSTEM_TENANT_ID`/`SYSTEM_DEFAULT_PLAN_ID` (optional once `first-boot-setup` lands), `GMAIL_*`, `AI_LLM_*`, `GOOGLE_CLIENT_*`.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(env): flag malformed tuning knobs and document env validation`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected back into this plan file (drift guard matches real reads with word boundaries, comments and mcp-server env docs excluded; README notes RATE_LIMIT_NO_IP_* is excluded (read via noIpSiteWideLimit); knob kinds number and intList added; feature-gated and ENABLED_INDUSTRIES rules deferred to poc-workspaces per arbiter)
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 4: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** afk
**Model:** opus

**Overall success criteria:**

- Production start with missing required vars fails with one full, value-free report; only errors permitted by the governing rule (initial five) can fail startup; everything else warns; `next build` and the secret-less Vercel-mode build pass.
- The README's documented production env passes strict with zero errors.
- `poc-workspaces` can append rules via `defineEnvRule` + `envRules` with one array entry in `schema.ts` and no change to existing rules (throwaway test rule in review).
- Existing deployments unchanged: no existing `process.env` read rewritten; Docker ghcr build args untouched.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] `npx turbo run typecheck --continue --force`, `npm test`, `npm run lint`, `npm run build` and the Vercel-mode build pass
- [x] Scripted: stripped env via `npm run env:check` -> exit 1 + report; baseline -> exit 0
- [x] End-to-end code review (opus) **green with zero blocking findings and zero nits**: no value leakage, build never validates, rollout rule honored by every rule, both values of both flags, CLAUDE.md invariants
- [x] Review-driven changes reflected back into this plan file (r1 yellow 1 nit: apps/base-app/README.md listed malformed system ids with plan-phase wording, fixed ec4f781f; r2 green. Gate @1c2988b1 after merging develop 354a7c56: tc 27/27, lint ok, 457/7978, payments 51/1, base-app integ 8/8, build + Vercel ok)
- [x] Overall success criteria met
- [x] `.ai/` absent in this repo: no KB sync needed
- [x] Orchestrator (user) explicitly approved the merge (pre-authorized by the POC factory brief; merge into develop done by the orchestrator)

## Documentation

| Change | Documentation location |
|---|---|
| Classification tables, rollout rule, `ENV_CHECK`, `env:check`, build vs startup, URL decision | `README.md` ("Environment Variables") |
| `env:check`, `config/env/` layout, how to add a rule, flags ownership | `apps/base-app/README.md` |

## Knowledge Base Impact

_None — no knowledge-base impact._ (No `.ai/` in this repo.)

## Tests

| Phase | Kind | Behavior / scenario | Test file |
|---|---|---|---|
| Phase 1 | unit | pure validation, one full report, no leakage, README env = 0 errors, mail/secret cases | `apps/base-app/src/__tests__/env/schema.test.ts` |
| Phase 1 | unit | strict/warn/off, build-phase skip | `apps/base-app/src/__tests__/env/report.test.ts` |
| Phase 1 | unit | `register()` fails before setup on invalid env | `apps/base-app/src/__tests__/env/instrumentation.test.ts` |
| Phase 1 | script | stripped env -> exit 1 + report; baseline -> exit 0 | `npm run env:check` |
| Phase 2 | unit | mode, storage, realtime rules | `apps/base-app/src/__tests__/env/modeRules.test.ts` |
| Phase 2 | unit | capability, URL-origin, system-id rules | `apps/base-app/src/__tests__/env/capabilityRules.test.ts` |
| Phase 3 | unit | knob typing + drift guard | `apps/base-app/src/__tests__/env/knobRules.test.ts` |

## Out of scope / later

- Collapsing URL variables into `APP_URL` (decision above).
- Upgrading warns to errors (Vercel `QUEUE_DRIVER`/`CRON_SECRET`, Google-only no mail, auth URL).
- Rewriting existing `process.env` reads to a typed accessor.
- Realtime-server standalone process keeps its own checks.
- Feature-gated rules (`poc-workspaces`); `.env*.example` edits (owner).

## Human Summary

Adds a small hand-written env validator that runs first in Next's `register()`. In production only conditions that already break startup today can stop it; initially five (Mongo URI, DB name, session secret, malformed system ids, no way to sign in because no mail and no Google); everything else warns, so no existing deployment is newly blocked. Values are never printed; builds never run it. Phase 1 delivers the framework, core checks and `npm run env:check`; Phase 2 adds mode/capability/system-id rules; Phase 3 flags malformed tuning values and documents it. Two plain constants in `flags.ts` (owned by `first-boot-setup` and `app-secret`) make the dependency on those PRDs deterministic. URL consolidation is deferred as too risky.
