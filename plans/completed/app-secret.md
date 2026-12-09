# Plan: One `APP_SECRET` from which every internal secret is derived

**Created:** 2026-12-09
**Branch:** `feat/app-secret`
**Status:** completed (2026-12-09)
**Depends on:** hard: none (first in the poc-factory order); soft: none

## Context

A new deployment today needs up to eight hand-generated internal secrets: `AUTH_SECRET`/`NEXTAUTH_SECRET`, `WS_SECRET`, `CRON_SECRET`, `HEALTH_SECRET`, `PAYMENT_ENCRYPTION_KEY/_SALT` and `EMAIL_INTEGRATION_STATE_SECRET`. Each is read straight from `process.env`, in about 30 places.

The poc-factory target for a Vercel deployment is six values: `DB_CONN_STRING` (Mongo URI), `DB_NAME`, `APP_SECRET`, `SYSTEM_OWNER_EMAIL`, `SMTP_URL`, `CRON_SECRET`. `CRON_SECRET` stays explicit on Vercel because Vercel Cron only sends `Authorization: Bearer <CRON_SECRET>` when it is a project env var. Any random value works; it does not need to equal the derived one. Supabase storage keys are added only when an enabled industry uses files.

This plan adds one `APP_SECRET`. Every internal secret is derived from it with HKDF-SHA256 (Node `crypto.hkdfSync`, one label per purpose), but **only when that secret's own env var is unset**.

- One server-side accessor replaces the scattered reads.
- `packages/realtime-server` cannot import workspace packages, so it gets an identical dependency-free copy. Both copies are pinned by the same known-answer vector (KAT), asserted in each package's tests.
- A guarded `secrets:print` command prints the derived values.
- A startup report logs when a derived encryption key is in use or when `APP_SECRET` is rejected.
- The compose `WS_SECRET` guard is relaxed so `APP_SECRET` alone is enough.
- README docs cover all of the above.

**Dependencies on other poc-factory PRDs:** this is the first plan and has no prerequisites. `first-boot-setup`, `env-check` and `local-run` come after it.

**Explicitly not done here:**
- Env schema validation belongs to `env-check`. That includes the Vercel warning "`VERCEL` set and `CRON_SECRET` unset → scheduled jobs will not run".
- Bootstrap belongs to `first-boot-setup`.
- Docker Mongo, Mailpit and volumes belong to `local-run`.
- The feature-aware caller of the derived-key warning (billing/payments/gmail per industry) comes from `poc-workspaces`.
- `env-check` creates the `DERIVED_SECRETS_AVAILABLE` flag (`apps/base-app/src/config/env/flags.ts`) as `true`, because this plan merges first. This plan does not touch it.

### Verified code facts (develop, this worktree)

| Secret | Read sites today | Behavior when unset |
|---|---|---|
| Session | See "Session precedence per read site" below | `customApiHandler` throws per request; `encodeSessionToken` throws; Auth.js errors |
| `WS_SECRET` | `realtime-server/src/index.ts:50` (`requireWsSecret`: trims, min 32, exit 1); `helpers/src/realtimeBroadcast.ts:74`; `helpers/src/realtimeDisconnect.ts:12,41`; `app/api/realtime/sessions/route.ts:35` | realtime server refuses to boot; app broadcasts are disabled; sessions route returns 401 |
| `CRON_SECRET` | `app/api/cron/tick/route.ts:25` (`timingSafeEqual`) | 401 (fail closed) |
| `HEALTH_SECRET` | `lib/healthAuth.ts:14` (`timingSafeEqual` from `@moix197/helpers`) | 401 (fail closed) |
| `PAYMENT_ENCRYPTION_KEY/_SALT` | `data/models/MerchantAccounts.model.ts` (4 sites); `data/models/EmailIntegration.model.ts` (5 sites); `lib/mongooseCredentialHooks.ts:60`; `lib/gmailBridgeTokens.ts:18` (salt suffixed `_pwa_bridge`) | throws "Missing encryption keys" when either half is missing |
| `EMAIL_INTEGRATION_STATE_SECRET` | `email/connect/gmail/route.ts:27` (jwt sign); `email/callback/gmail/route.ts:95` → `gmailOAuthState.ts:82` (jwt verify) | connect throws; callback throws |
| `EMAIL_ENCRYPTION_KEY/_SALT`, `EmailIntegrationsConfig.stateSecret` | `config/setupEmailIntegrations.ts:13-15` | **dead config**: no consumer reads these fields. Not derived and not touched (see Out of scope) |

**Session precedence per read site (today → after).** "AUTH→NEXTAUTH" means `AUTH_SECRET ?? NEXTAUTH_SECRET`.

| Site | Today | After | Differs only when |
|---|---|---|---|
| Auth.js route handler (`buildAuthOptions.ts`), Next proxy (`auth.config.ts`); both pass no `secret`, so Auth.js reads env | Auth.js's own env order (to be confirmed as AUTH→NEXTAUTH, Phase 1a step 1) | explicit `secret: getSessionSecret()`: AUTH→NEXTAUTH→derived | never (same order); derived only when both unset |
| `web_auth/src/server/token.ts` fallback (PWA bridge mint `pwaBridgeLogin.ts`, any `getAuthToken` without `secret`) | AUTH→NEXTAUTH | AUTH→NEXTAUTH→derived | never |
| `app/api/auth/verify-otp/route.ts:74` (mints the OTP session) | AUTH→NEXTAUTH | same accessor | never |
| `setupAuth.ts:13` (→ `getVerifiedSessionUser`), `customApiHandler.ts:168`, `billingAdmin.ts:32`, the 7 routes `acceptinvite`, `admin/queue-history`, `admin/queue/[action]`, `admin/queue`, `admin/user-activity`, `email/callback/gmail:33`, `payments/merchant-accounts/connect` | NEXTAUTH only | AUTH→NEXTAUTH→derived | `AUTH_SECRET` is set |

**Why the last row's change is safe.** Every session cookie is minted with AUTH→NEXTAUTH: by Auth.js, by OTP and by the PWA bridge.

- Only `AUTH_SECRET` set: these sites throw or return `null` today, so they are broken. Afterwards they decode the cookies the app mints.
- Both set and equal: the result is identical.
- Both set and different: these sites reject every valid cookie today, because they decode with the wrong secret. Afterwards they use the minting secret.

No cookie that verifies today stops verifying. Phase 1a step 1 is the gate: if Auth.js turns out to read `NEXTAUTH_SECRET` first, the executor stops and reports, because the argument above would no longer hold.

**Accessor home (decided).** The accessor lives in `packages/helpers/src/server/appSecrets.ts`.

- It is **not** re-exported from `packages/helpers/index.ts` or from any other barrel. Code imports it by deep path `@moix197/helpers/src/server/appSecrets`, an established pattern; for example, `@moix197/helpers/src/objectId` has 24 importers.
- `@moix197/server-helpers` cannot host it, because it depends on `@moix197/auth` and `@moix197/helpers`, which would create a cycle.
- No new dependency is added. In particular there is no `server-only` package: vitest and `tsx` scripts could not resolve it. The barrel modules `realtimeBroadcast`/`realtimeDisconnect` also import the accessor, and a `server-only` marker would break the client bundles that load the helpers barrel.

Server-only protection is instead:
- (a) a test that fails if any `"use client"` file or any `index.ts` barrel imports or re-exports `server/appSecrets`;
- (b) a runtime guard: every getter returns `undefined` when `typeof window !== "undefined"`;
- (c) the accessor reads only non-`NEXT_PUBLIC_` env, which Next never inlines into client bundles.

## Risk: high

A wrong fallback order or a changed byte silently invalidates sessions or makes stored merchant or Gmail credentials undecryptable. This is guarded by the per-site precedence table, the continuity Invariants, the legacy-ciphertext fixture and the KAT.

## Dependencies & Risks

- **Auth.js env order** must be confirmed in `node_modules/next-auth/lib/env.js` (Phase 1a step 1). See the precedence table.
- **`proxy.ts` runs Auth.js with an explicit `secret`.** Next 16 proxy runs on the Node.js runtime, where `hkdfSync` is available. Phase 1a proves this with `npm run build` and the Vercel build. If either build reports an Edge `crypto` error, stop and report.
- **Changing `APP_SECRET` on a live deployment rotates every derived secret:**
  - sessions are lost;
  - the app and the realtime server disagree until both restart;
  - credentials encrypted under a derived payment key become undecryptable.

  The README states the rule: never change `APP_SECRET`; migrating means keeping the same `APP_SECRET` and the same database. The startup report points at this rule.
- **Unit order:** Phase 1a creates the full accessor. Phases 1b, 2 and 3 only wire it and are independent of each other.
- No new npm dependency, and no `.npmrc` or lockfile change.

## Derivation spec (fixed by this plan; both copies implement exactly this)

**Inputs and output.** `ikm` is the UTF-8 bytes of `APP_SECRET.trim()`; `salt` is UTF-8 `"app-secret-v1"`; `info` is the UTF-8 label; length is 32 bytes. The output is **lowercase hex, 64 chars**.

**Usable `APP_SECRET`.** After `trim()`, the value must be at least 32 characters long **and** contain at least 8 distinct characters. If `APP_SECRET` is set but unusable:
- it counts as unset for derivation (fail closed);
- the accessor logs **one** clear error per process: `"[secrets] APP_SECRET is set but rejected (needs >=32 chars and >=8 distinct characters); derived secrets are disabled"`. The log never contains the value;
- `reportAppSecretStatus()` (Phase 2) repeats it at startup, so the operator sees why derived secrets are missing.

**An explicit value wins.** A var that is non-empty after trim is returned **verbatim**: no trim, no transform. An empty or whitespace-only value counts as unset. Compose passes a missing `NEXTAUTH_SECRET: ${NEXTAUTH_SECRET}` as `""`.

**`PAYMENT_ENCRYPTION_KEY` and `_SALT` resolve as a pair:**
- both explicit → both returned verbatim;
- both unset → both derived;
- exactly one set → `undefined`, which is today's "Missing encryption keys" throw. An explicit half is never mixed with a derived half.

**`CRON_SECRET` on Vercel.** When `env.VERCEL` is truthy and `CRON_SECRET` is unset, the accessor returns `undefined` and does not derive. The tick endpoint keeps rejecting (fail closed), matching what Vercel Cron can actually send. `env-check` later reports this as the warning "scheduled jobs will not run". Off Vercel, `CRON_SECRET` is derived as normal, for Docker tick callers and tests.

**No caching of env reads.** Every getter reads `process.env` at call time. The only module state is the "already logged the unusable-APP_SECRET error" flag.

**Known-answer vector.** All values are for `APP_SECRET = "0123456789abcdef0123456789abcdef"` (V).

| Accessor | Env var(s) checked first | HKDF label | KAT value |
|---|---|---|---|
| `getSessionSecret()` | `AUTH_SECRET`, then `NEXTAUTH_SECRET` | `auth-session` | `1dc7ea87376b6b43218861ed0195714a0a8e08434bf2356595c0630b94b8d696` |
| `getInternalSecret("WS_SECRET")` | `WS_SECRET` | `ws` | `c6ccad410b921b46fabc6657eac58ea1a4e18818318268f52154171729d0dae7` |
| `getInternalSecret("CRON_SECRET")` | `CRON_SECRET` (never derived when `VERCEL` is set) | `cron` | `2fea85418cfef59c1500d4a1b9a6a35bcb1138e0f18f19a5eabd2dd1b2527795` |
| `getInternalSecret("HEALTH_SECRET")` | `HEALTH_SECRET` | `health` | `171cc949ce671b062f41401e7eb00e80815ecc05f714f9ae4f557fe88359a47c` |
| `getPaymentEncryptionKeys().key` | pair | `payment-encryption-key` | `49bb6f366f9a537fac3e3e23602d788a784d9127c15c3f5bdae20b833a737fc4` |
| `getPaymentEncryptionKeys().salt` | pair | `payment-encryption-salt` | `f03e630cc3d2f4378da06cf27db65c8f196bdea1ae05134cdd5e3e69ee602ee7` |
| `getInternalSecret("EMAIL_INTEGRATION_STATE_SECRET")` | `EMAIL_INTEGRATION_STATE_SECRET` | `email-integration-state` | `2d6b46e136cf25b1acaab8eb1a35eb25308cbcfa74760eeb36cde14241b49593` |

These values were computed when writing this plan with `crypto.hkdfSync("sha256", ikm, "app-secret-v1", label, 32)`. Tests assert them as literals; they are not recomputed by the code under test.

**The 64-hex output fits every consumer's existing constraint:**

| Consumer | Existing constraint | 64 lowercase hex chars |
|---|---|---|
| Auth.js JWE (`encode`/`getToken`, salt = cookie name) | any non-empty string; Auth.js runs its own HKDF over it | ✓ 256-bit input |
| `WS_SECRET`: realtime `requireWsSecret`; `web_auth/src/server/realtimeSessions.ts:17`; `x-ws-secret` header | ≥ 32 chars after trim; header-safe | ✓ 64 chars, no whitespace, ASCII |
| `CRON_SECRET` / `HEALTH_SECRET` | `Bearer ${secret}` compared with `timingSafeEqual`; header-safe | ✓ (compare code unchanged) |
| `PAYMENT_ENCRYPTION_KEY` | `pbkdf2Sync(masterKey, …, 100000, 32, "sha256")` accepts any string and always yields a 32-byte AES key | ✓ |
| `PAYMENT_ENCRYPTION_SALT` | concatenated as `${salt}_${tenantId}` and `${salt}_pwa_bridge` | ✓ hex contains no `_`, so the concatenation stays unambiguous |
| `EMAIL_INTEGRATION_STATE_SECRET` | `jsonwebtoken` HS256 sign/verify with a string secret, no minimum length | ✓ 256-bit |

**Accessor surface.** Everything lives in `packages/helpers/src/server/appSecrets.ts`. The file header names its twin `packages/realtime-server/src/appSecret.ts`.
- `deriveAppSecret(appSecret, label)`
- `isUsableAppSecret(raw)`
- `getSessionSecret(env = process.env)`
- `getInternalSecret(name: "WS_SECRET" | "CRON_SECRET" | "HEALTH_SECRET" | "EMAIL_INTEGRATION_STATE_SECRET", env?)`
- `getPaymentEncryptionKeys(env?): { key: string; salt: string } | undefined`
- `describeSecretSources(env?): Array<{ name: string; source: "explicit" | "derived" | "missing"; value?: string }>`. `value` is set only for derived entries.
- Phase 2 adds `warnIfDerivedEncryptionKeyInUse` and `reportAppSecretStatus`.

## Unit split (and why)

There are four implementation units plus Final Verification.

**Phase 1a (session) and Phase 1b (cron, health, Gmail state, `secrets:print`).** These were one unit in the first draft. It touched 19 files across 3 packages plus the root manifests, which is more than one review can hold, so it was split.

**Phase 1a is still 15 files across 3 packages (`helpers`, `web_auth`, `base-app`).** This is a stated exception:
- The session secret must switch at every read site in one commit, or the per-site precedence invariant would be violated in between.
- 8 of the 15 files are the identical one-line change `secret: process.env.NEXTAUTH_SECRET!` → `getSessionSecret()`, so they review as one pattern.

**Phase 2 (payment keys and the startup report)** touches 6 files across 2 packages; no split is needed. Moving the Gmail state secret into Phase 1b kept it small. Dropping the dead `setupEmailIntegrations.ts` fields removed one more file.

**Phase 3 (WS)** touches 6 files across 3 packages plus `docker-compose.yml`. This is a stated exception: the sender (app) and receiver (realtime server) must switch in the same commit. Otherwise one intermediate state boots the realtime server with a derived secret while the app sends none, or the reverse.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

**Steps:**

- [x] Run `git worktree add ../web_template-wt/app-secret -b feat/app-secret develop`
- [x] Verify worktree is active and on the correct branch (`git worktree list`)

---

### Phase 1a: Accessor + session secret from `APP_SECRET` at every read site

**Risk:** high
**Mode:** afk
**Type:** security
**Model:** opus

**Success criteria:**
- With only `APP_SECRET` set (no `AUTH_SECRET`/`NEXTAUTH_SECRET`):
  - a user signs in by OTP;
  - the PWA bridge mints a session;
  - the minted cookie is accepted by `getAuthToken`, by an auth-protected `customApiHandler` route and by a `requireUserWithRole` legacy route.
- With `NEXTAUTH_SECRET` or `AUTH_SECRET` set, every cookie minted before the change still verifies, at every site.

**Commit message:** `feat(secrets): add APP_SECRET accessor and derive the session secret`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/helpers/src/server/appSecrets.ts` | the full Derivation spec (all getters, pair rule, Vercel cron rule, unusable-secret error, `window` guard, twin header). Not exported from any barrel |
| modify | `packages/web_auth/src/server/token.ts` | `resolveAuthSecret`: `secret ?? getSessionSecret()` |
| modify | `packages/web_auth/src/server/auth.config.ts`, `packages/web_auth/src/server/buildAuthOptions.ts` | explicit `secret: getSessionSecret()` (`undefined` when none, so Auth.js keeps its missing-secret error) |
| modify | `apps/base-app/src/config/setupAuth.ts`, `src/lib/customApiHandler.ts`, `src/lib/billingAdmin.ts`, `src/app/api/auth/verify-otp/route.ts` | use `getSessionSecret()`; `customApiHandler` keeps its build-phase skip, and its throw text becomes "no session secret (AUTH_SECRET/NEXTAUTH_SECRET/APP_SECRET)" |
| modify | the 7 routes in the precedence table | `secret: process.env.NEXTAUTH_SECRET!` → `secret: getSessionSecret()` |
| modify | `packages/helpers/README.md`, `packages/web_auth/README.md` | accessor API and deep-import path; session resolution order |

**Steps:**

- [x] Read `node_modules/next-auth/lib/env.js` and confirm the Auth.js order is `AUTH_SECRET` then `NEXTAUTH_SECRET`. If it is not, stop and report.
- [x] Implement `appSecrets.ts` exactly per the Derivation spec. Never log values.
- [x] Wire every session read site in the precedence table.
- [x] Write tests, then update docs.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/helpers/src/__tests__/appSecrets.test.ts` | the full 7-label KAT, usability rule, the single unusable-secret error (logged once, value absent), explicit-wins verbatim, empty-is-unset, pair half-set cases, Vercel cron rule, `window` guard, and a guard that fails if any `"use client"` file or any `index.ts` imports or re-exports `server/appSecrets` |
| create | integration | `packages/web_auth/src/__tests__/sessionSecret.test.ts` | continuity Invariant cases; APP_SECRET-only `encodeSessionToken` → `getAuthToken` round-trip; nothing set → `encodeSessionToken` throws |
| modify | integration | `apps/base-app/src/__tests__/customApiHandler.test.ts` | APP_SECRET-only route receives the derived secret; `AUTH_SECRET`-only no longer throws; nothing set → still throws |
| modify | integration | `apps/base-app/src/__tests__/verifyOtpRoute.test.ts` | APP_SECRET-only OTP issues a session; with explicit `AUTH_SECRET`, the issued cookie decodes with `"a"` |
| run | regression | `apps/base-app/src/__tests__/pwaBridgeSession.test.ts`, `pwaBridgeCompleteRoute.test.ts`, `getBulkData.test.ts`, `packages/web_auth/src/__tests__/bridgeSessionToken.test.ts`, `magicLinkToken.test.ts` | PWA bridge, magic link and the session-dependent routes are unchanged |

**Proof:** red-green. Run `npx vitest run packages/helpers/src/__tests__/appSecrets.test.ts packages/web_auth/src/__tests__/sessionSecret.test.ts apps/base-app/src/__tests__/customApiHandler.test.ts apps/base-app/src/__tests__/verifyOtpRoute.test.ts`. Expected: the APP_SECRET-only and AUTH-only cases fail on the pre-change code; the explicit-secret continuity cases pass both before and after; everything passes after.

**Invariant:** An explicit session secret is used byte-for-byte, with the same order at every site; derivation happens only when both vars are unset or empty. Cases (V = KAT secret):

| Env | Expected |
|---|---|
| `NEXTAUTH_SECRET="n"`, `APP_SECRET=V` | cookie minted before the change with `"n"` still decodes at `getAuthToken`, `customApiHandler` and `requireUserWithRole`; `getSessionSecret()` = `"n"` |
| `AUTH_SECRET="a"`, `APP_SECRET=V` | cookie minted with `"a"` (OTP / PWA bridge path) decodes; `getSessionSecret()` = `"a"` |
| `AUTH_SECRET="a"`, `NEXTAUTH_SECRET="n"` | `"a"` at every site (matches the minting secret) |
| `AUTH_SECRET=""`, `NEXTAUTH_SECRET=""`, `APP_SECRET=V` | `1dc7ea87…d696` |
| nothing set | `undefined` (fail closed) |
| `APP_SECRET="a"×64` or `"changemechangemechangemechangeme"` | `undefined`, plus exactly one error log that does not contain the value |

**Verification:**

- [x] Proof tests pass; `npm test` passes.
- [x] Gate: `npx turbo run typecheck --continue --force`, `npm test`, `npm run lint`, `npm run build`, and `VERCEL=1 QUEUE_DRIVER=inline NEXT_PUBLIC_REALTIME_DRIVER=none STORAGE_ENVIROMENT=supabase npx turbo run build --filter=web_template --force`. The two builds prove that the proxy and Auth.js bundles accept `crypto`.
- [x] `grep -rnE "process\.env\.(NEXTAUTH_SECRET|AUTH_SECRET)" apps/base-app/src packages/web_auth/src` returns only test files.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(secrets): add APP_SECRET accessor and derive the session secret`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 4; review rounds: 5)
- [x] Review-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 1b: Cron, health and Gmail OAuth state from `APP_SECRET`; guarded `secrets:print`

**Risk:** high
**Mode:** afk
**Type:** security
**Model:** opus

**Success criteria:**
- **Off Vercel, with only `APP_SECRET` set:**
  - `/api/cron/tick` accepts `Bearer <derived CRON_SECRET>`;
  - `/api/health/detailed` accepts `Bearer <derived HEALTH_SECRET>`;
  - Gmail connect → callback state round-trips.
- **With `VERCEL=1` and no `CRON_SECRET`:** the tick rejects every request and the runner is not called.
- **`npm run secrets:print -- --i-understand-this-prints-secrets`** in a terminal prints `NAME=value` for derived secrets and `NAME=(explicit, not printed)` for explicit ones.
- **`secrets:print` refusals:**
  - without the flag → exit 2;
  - stdout is not a TTY and `--force` is absent → exit 2;
  - `APP_SECRET` is set but unusable → exit 1.

**Commit message:** `feat(secrets): derive cron, health and Gmail state secrets; add secrets:print`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/cron/tick/route.ts`, `src/lib/healthAuth.ts` | `getInternalSecret("CRON_SECRET" \| "HEALTH_SECRET")`; the `timingSafeEqual` compares are unchanged |
| modify | `apps/base-app/src/app/api/email/connect/gmail/route.ts`, `src/app/api/email/callback/gmail/route.ts` (line 95) | `getInternalSecret("EMAIL_INTEGRATION_STATE_SECRET")` |
| create | `apps/base-app/src/lib/printSecrets.ts` | pure `checkPrintSecretsGuards({ argv, isTTY })` returns a refusal code and message or ok; `formatSecretsReport(describeSecretSources())` returns lines. No logger import, no I/O |
| create | `apps/base-app/scripts/print-secrets.ts` | thin wrapper: loads `.env` like `seed-system.ts`, applies the guards, writes only through `process.stdout.write`/`process.stderr.write` (never `console` or the app logger), and prints a reminder banner on stderr: "do not paste into tickets, chats or logs" |
| modify | `apps/base-app/package.json`, `package.json` | `secrets:print` script (`tsx scripts/print-secrets.ts`; the root forwards to the workspace). It is never an HTTP route |
| modify | `README.md` ("Environment Variables", "Serverless deployment" L4182) | `APP_SECRET`, derivation table, "never change `APP_SECRET`", `secrets:print` usage and warning, and that Vercel needs an explicit `CRON_SECRET` (any random value) |

**Steps:**

- [x] Wire cron, health and Gmail state.
- [x] Add `printSecrets.ts`, the script and the npm scripts.
- [x] Write tests, then update the README.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | integration | `apps/base-app/src/__tests__/cronTickRoute.test.ts` | derived bearer passes (runner mocked); wrong bearer → 401; nothing set → 401; `VERCEL=1` with only `APP_SECRET` → 401 and the runner is **not** called; explicit `CRON_SECRET` on Vercel → accepted |
| modify | integration | `apps/base-app/src/__tests__/healthAuth.test.ts` | derived accepted; explicit wins; nothing set → 401 |
| modify | integration | `apps/base-app/src/__tests__/gmailCallbackBridge.test.ts` | state signed with the derived secret verifies; explicit-secret state signed before the change still verifies; nothing set → throws |
| create | unit | `apps/base-app/src/__tests__/printSecrets.test.ts` | guard and format cases (Invariant); output never contains explicit values |
| run | regression | `apps/base-app/src/__tests__/gmailOAuthState.test.ts` | OAuth state decode is unchanged |

**Proof:** red-green. Run `npx vitest run apps/base-app/src/__tests__/cronTickRoute.test.ts apps/base-app/src/__tests__/healthAuth.test.ts apps/base-app/src/__tests__/gmailCallbackBridge.test.ts apps/base-app/src/__tests__/printSecrets.test.ts`. Expected: the derived and print cases fail before and pass after.

Also a check: `APP_SECRET=0123456789abcdef0123456789abcdef npm run secrets:print -- --i-understand-this-prints-secrets --force | grep CRON_SECRET` prints `CRON_SECRET=2fea85418cfef59c1500d4a1b9a6a35bcb1138e0f18f19a5eabd2dd1b2527795`.

**Invariant:** Bearer and state secrets fail closed exactly as today unless explicit or derivable, and `secrets:print` never prints without explicit consent. Cases:

| Input | Expected |
|---|---|
| `VERCEL=1`, `APP_SECRET=V`, `CRON_SECRET` unset | `getInternalSecret("CRON_SECRET")` → `undefined`; tick → 401 |
| `APP_SECRET=V`, no `VERCEL` | cron → `2fea8541…7795`; health → `171cc949…a47c`; state → `2d6b46e1…9593` |
| `EMAIL_INTEGRATION_STATE_SECRET="s"`, `APP_SECRET=V` | `"s"` |
| guards: `{ argv: [], isTTY: true }` | refuse, exit 2 |
| guards: `{ argv: ["--i-understand-this-prints-secrets"], isTTY: false }` | refuse, exit 2 |
| guards: same flag plus `--force`, `isTTY: false` | ok |
| format: `CRON_SECRET="x"` explicit | the line is `CRON_SECRET=(explicit, not printed)`, and `"x"` appears nowhere in the output |

**Verification:**

- [x] Proof tests pass; `npm test` passes.
- [x] Gate: `npx turbo run typecheck --continue --force`, `npm test`, `npm run lint`.
- [x] `grep -rnE "process\.env\.(CRON_SECRET|HEALTH_SECRET|EMAIL_INTEGRATION_STATE_SECRET)" apps/base-app/src` returns only tests and `config/setupEmailIntegrations.ts` (dead config, out of scope).
- [x] `grep -rn "printSecrets" apps/base-app/src/app` returns nothing (it is not reachable over HTTP).

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(secrets): derive cron, health and Gmail state secrets; add secrets:print`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 2; review rounds: 3)
- [x] Review-driven changes reflected back into this plan file — review-driven: envResources.ts APP_SECRET entry + NEXTAUTH_SECRET required:false; `ENV_DOC_PENDING_EXAMPLE` exempts APP_SECRET from the env-doc test until the owner adds it to `.env.example` (guard test forces removal); README "Internal secrets" group; cron compare uses helpers `timingSafeEqual`.
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 2: Payment credential keys from `APP_SECRET` + startup report

**Risk:** high
**Mode:** afk
**Type:** security
**Model:** opus

**Success criteria:**
- With only `APP_SECRET` set:
  - saving a merchant account or an email integration encrypts its credentials, and reading it back decrypts them;
  - PWA bridge Gmail tokens park and unpark.
- A credential encrypted before this change with explicit `PAYMENT_ENCRYPTION_KEY/_SALT` still decrypts.
- With half a pair set, encryption throws exactly as today.
- At startup (not during `next build`):
  - the server logs one warning when the payment pair is derived;
  - it logs one error when `APP_SECRET` is set but rejected.

**Commit message:** `feat(secrets): derive payment encryption keys from APP_SECRET and report at startup`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/server/appSecrets.ts` | adds `warnIfDerivedEncryptionKeyInUse(featureNames?: readonly string[], env?, log = console.warn): boolean`: `undefined` → warn whenever the pair is derived (today's simple wiring); `[]` → no warning; non-empty → the warning names the features. The message says "pin with `npm run secrets:print`; never change APP_SECRET" and contains no values. Also adds `reportAppSecretStatus(env?, log?)`, which emits the unusable-secret error and the derived-key warning |
| modify | `apps/base-app/src/data/models/MerchantAccounts.model.ts`, `src/data/models/EmailIntegration.model.ts`, `src/lib/mongooseCredentialHooks.ts`, `src/lib/gmailBridgeTokens.ts` | every `PAYMENT_ENCRYPTION_KEY/_SALT` read → `getPaymentEncryptionKeys()`; the same "Missing encryption keys" throw on `undefined`; the `_pwa_bridge` salt suffix is unchanged |
| modify | `apps/base-app/src/instrumentation.ts` | `reportAppSecretStatus()` next to `checkClientIpConfiguration`, outside `phase-production-build` |
| modify | `README.md` ("Payment Integration"), `packages/helpers/README.md` | pair rule, warning, never-rotate rule |

**Steps:**

- [x] Add the warning and status functions.
- [x] Replace all 11 payment-key reads.
- [x] Wire `instrumentation.ts`.
- [x] Write tests, then update docs.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | integration | `apps/base-app/src/__tests__/derivedEncryptionKeys.test.ts` | the legacy fixture (Invariant); APP_SECRET-only round-trip through `mongooseCredentialHooks` encrypt → model decrypt; each half-set case throws and the DB write mock is **not** called |
| modify | integration | `apps/base-app/src/__tests__/gmailBridgeTokens.test.ts` | APP_SECRET-only park/unpark; tokens parked with explicit keys before the change still unpark |
| modify | integration | `apps/base-app/src/__tests__/credentialUpdateEncryption.test.ts` | an APP_SECRET-only update encrypts |
| modify | unit | `packages/helpers/src/__tests__/appSecrets.test.ts` | `warnIfDerivedEncryptionKeyInUse` / `reportAppSecretStatus` cases |
| create | integration | `apps/base-app/src/__tests__/instrumentationAppSecretCheck.test.ts` | `register()` calls `reportAppSecretStatus` at runtime and not during the build phase (mirrors `instrumentationClientIpCheck.test.ts`) |
| run | regression | `apps/base-app/src/__tests__/merchantAccountHooks.test.ts`, `packages/payments/src/__tests__/integration/mp-signature-rejection.test.ts` | existing encryption behavior |

**Proof:** red-green. Run `npx vitest run apps/base-app/src/__tests__/derivedEncryptionKeys.test.ts apps/base-app/src/__tests__/gmailBridgeTokens.test.ts apps/base-app/src/__tests__/credentialUpdateEncryption.test.ts apps/base-app/src/__tests__/instrumentationAppSecretCheck.test.ts packages/helpers/src/__tests__/appSecrets.test.ts`. Expected: the APP_SECRET-only and report cases fail before and pass after; the legacy-fixture and half-set cases pass both before and after.

**Invariant:** Existing ciphertexts stay decryptable, and a key pair is never half-derived; every half-set combination behaves as today.

The fixture is fixed by this plan:
- tenant `64b000000000000000000001`
- key `legacy-master-key`
- salt `legacy-salt`
- ciphertext `000102030405060708090a0b:f6406e8422088195aee8faa8d5e46b0a:88975e88c82031310427689baab9846941c3683193`

| KEY | SALT | APP_SECRET | `getPaymentEncryptionKeys()` | Encrypt / decrypt |
|---|---|---|---|---|
| `legacy-master-key` | `legacy-salt` | V | `{ key: "legacy-master-key", salt: "legacy-salt" }` | fixture → `{"accessToken":"tok"}` |
| unset | unset | V | `{ key: 49bb6f36…7fc4, salt: f03e630c…2ee7 }` | round-trip ok; fixture → `{}` |
| `k` | unset | V | `undefined` | throws "Missing encryption keys" (as today) |
| unset | `s` | V | `undefined` | throws (as today) |
| `k` | unset | unset | `undefined` | throws (as today) |
| unset | `s` | unset | `undefined` | throws (as today) |
| unset | unset | unset or unusable | `undefined` | throws (as today) |

`warnIfDerivedEncryptionKeyInUse` cases:
- derived pair, `undefined` → `true`
- derived pair, `[]` → `false`
- explicit pair, `["billing"]` → `false`

**Verification:**

- [x] Proof tests pass; `npm test` passes.
- [x] Gate: `npx turbo run typecheck --continue --force`, `npm test`, `npm run lint`, `npm run build`.
- [x] `grep -rn "process.env.PAYMENT_ENCRYPTION" apps/base-app/src` returns only test files.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(secrets): derive payment encryption keys from APP_SECRET and report at startup`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected back into this plan file — review-driven: MCP `envResources.ts` marks `PAYMENT_ENCRYPTION_KEY/_SALT` optional as a pair (derived from APP_SECRET when both unset) and lists them under APP_SECRET.
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 3: Realtime server and app agree on a derived `WS_SECRET`; compose accepts `APP_SECRET`

**Risk:** medium
**Mode:** afk
**Type:** security
**Model:** opus

**Success criteria:**
- With only `APP_SECRET` set:
  - the realtime server boots;
  - the app's broadcasts, disconnects and `/api/realtime/sessions` all use the same derived `WS_SECRET`.
- `docker compose config` succeeds with `APP_SECRET` set and `WS_SECRET` unset.
- With neither set, the realtime server still refuses to start.
- An explicit `WS_SECRET` behaves exactly as today: trimmed, at least 32 characters, never overridden.

**Commit message:** `feat(realtime): derive WS_SECRET from APP_SECRET in app and realtime server`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/realtime-server/src/appSecret.ts` | dependency-free copy of `deriveAppSecret` + `isUsableAppSecret`. Its header comment reads: "TWIN of `packages/helpers/src/server/appSecrets.ts`; any change must be made in both; pinned by identical KAT tests in both packages". Also `resolveWsSecret(env)`: explicit `WS_SECRET` → `requireWsSecret` (an explicit weak value still throws, with no fallback); unset + usable `APP_SECRET` → derived `ws`; set-but-unusable `APP_SECRET` → throws with the rejection reason (no value); otherwise throws |
| modify | `packages/realtime-server/src/index.ts` | `WS_SECRET = resolveWsSecret(process.env)` inside the existing fail-closed `try` |
| modify | `packages/helpers/src/realtimeBroadcast.ts`, `packages/helpers/src/realtimeDisconnect.ts`, `apps/base-app/src/app/api/realtime/sessions/route.ts` | `getInternalSecret("WS_SECRET")`; the constant-time compare in `isRealtimeServerAuthorized` is unchanged |
| modify | `docker-compose.yml` | realtime: `WS_SECRET: ${WS_SECRET:-}` and `APP_SECRET: ${APP_SECRET:-}`; the fail-closed check moves to server boot. app: `APP_SECRET: ${APP_SECRET:-}`. No other compose edits (those belong to `local-run`) |
| modify | `packages/realtime-server/README.md`, `README.md` ("Docker Deployment") | `WS_SECRET` is optional when `APP_SECRET` is set; both containers need the same `APP_SECRET` |

**Steps:**

- [x] Add the realtime twin and its KAT test.
- [x] Wire realtime `index.ts`, the helpers broadcast/disconnect modules and the sessions route.
- [x] Relax the compose guard.
- [x] Write tests, then update docs.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/realtime-server/src/__tests__/appSecret.test.ts` | the **same full 7-label KAT literals** as `packages/helpers/src/__tests__/appSecrets.test.ts`, the usability rule, and the `resolveWsSecret` cases (Invariant). Drift between the twins fails CI in whichever package changed |
| modify | integration | `packages/helpers/src/__tests__/realtimeBroadcast.test.ts`, `packages/helpers/src/__tests__/realtimeDisconnect.test.ts` | APP_SECRET-only sends `x-ws-secret: c6ccad41…dae7`; neither set → no fetch; explicit is unchanged |
| modify | integration | `apps/base-app/src/__tests__/realtimeSessionsRoute.test.ts` | derived accepted; nothing set → 401 |
| run | regression | `packages/realtime-server/src/__tests__/security.test.ts`, `httpApp.test.ts`, `apps/base-app/src/__tests__/realtimeDisconnectHooks.test.ts` | `requireWsSecret` semantics are unchanged |

**Proof:** red-green. Run `npx vitest run packages/realtime-server/src/__tests__/appSecret.test.ts packages/helpers/src/__tests__/appSecrets.test.ts packages/helpers/src/__tests__/realtimeBroadcast.test.ts packages/helpers/src/__tests__/realtimeDisconnect.test.ts apps/base-app/src/__tests__/realtimeSessionsRoute.test.ts`. Expected: the new cases fail before and pass after.

Also a check: `APP_SECRET=0123456789abcdef0123456789abcdef docker compose config --quiet` exits 0. If Docker is unavailable to the agent, report that and instead run `npx tsx -e` against `resolveWsSecret`, expecting `c6ccad41…dae7`.

**Invariant:** The app and the realtime server derive the same `WS_SECRET`, and an explicit one is never overridden. Cases:

| Env | Expected |
|---|---|
| `WS_SECRET="  " + "x"×40 + "  "`, `APP_SECRET=V` | `"x"×40` |
| `WS_SECRET` unset, `APP_SECRET=V` | `c6ccad410b921b46fabc6657eac58ea1a4e18818318268f52154171729d0dae7` in **both** copies |
| `WS_SECRET="short"`, `APP_SECRET=V` | throws |
| `WS_SECRET` unset, `APP_SECRET="a"×64` | throws with a message that names the rejection and does not contain the value |
| neither set | throws |

**Verification:**

- [x] Proof tests pass; `npm test` passes.
- [x] Gate: `npx turbo run typecheck --continue --force`, `npm test`, `npm run lint`, `npm run build` (includes the realtime-server `tsc` build with `rootDir: src`).
- [x] `grep -rn "process.env.WS_SECRET" apps/base-app/src packages/helpers/src` returns only test files.

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(realtime): derive WS_SECRET from APP_SECRET in app and realtime server`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected back into this plan file — none needed. NOT RUN: `docker compose config` (Docker not installed on the run machine); `resolveWsSecret` checked via `npx tsx` with only APP_SECRET set.
- [x] Tests for this phase written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 4: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** afk
**Model:** opus

**Overall success criteria:**

- An off-Vercel deployment with only `APP_SECRET` (plus the non-secret vars it already needed):
  - signs users in;
  - encrypts and decrypts credentials;
  - completes Gmail OAuth;
  - accepts cron and health bearers;
  - runs realtime.
- A Vercel deployment needs only `DB_CONN_STRING` (Mongo URI), `DB_NAME`, `APP_SECRET`, `SYSTEM_OWNER_EMAIL`, `SMTP_URL`, `CRON_SECRET` for the secret-related part.
- Every existing deployment with explicit secrets behaves byte-for-byte the same:
  - the legacy ciphertext fixture decrypts;
  - explicit-secret session, OTP, PWA bridge and Gmail-state continuity tests pass.
- `secrets:print` is guarded and is not an HTTP route. The README documents the never-change rule and the Vercel `CRON_SECRET` requirement.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file.
- [x] Gate: `npx turbo run typecheck --continue --force`, `npm test`, `npm run lint`, `npm run build`, and the Vercel build command from the brief. No e2e suite exists.
- [x] `grep -rnE "process\.env\.(AUTH_SECRET|NEXTAUTH_SECRET|WS_SECRET|CRON_SECRET|HEALTH_SECRET|PAYMENT_ENCRYPTION_(KEY|SALT)|EMAIL_INTEGRATION_STATE_SECRET)" apps packages --include=*.ts` matches only: the two twin files, realtime `index.ts`, tests, `apps/mcp-server` docs and `config/setupEmailIntegrations.ts` (dead config).
- [x] The KAT literal blocks are identical in `packages/helpers/src/__tests__/appSecrets.test.ts` and `packages/realtime-server/src/__tests__/appSecret.test.ts`.
- [x] End-to-end code review (opus) is **green with zero blocking findings and zero nits**. It checks:
  - secret values are never logged;
  - the accessor is not imported from a client file or re-exported from a barrel;
  - fail-closed paths are preserved;
  - the `timingSafeEqual` bearer compares are intact;
  - per-site session precedence matches the table.
- [x] Any changes made in response to the final review reflected back into this plan file.
- [x] Overall success criteria met. (proven by unit/route tests; NOT RUN: `docker compose config` and any live Docker boot — Docker not installed on the run machine)
- [x] `.ai/` knowledge base: none in this repo (no KB impact).
- [x] Orchestrator (user) explicitly approved the merge.

## Documentation

| Change | Documentation location |
|---|---|
| `APP_SECRET`, derivation table, explicit-wins and pair rules, "never change `APP_SECRET`", `secrets:print` (guarded; never paste output into tickets or chats) | `README.md`, "Environment Variables" (Phase 1b) |
| Vercel needs an explicit `CRON_SECRET` (any random value); `env-check` will warn when it is missing | `README.md`, "Serverless deployment" L4182 row (Phase 1b) |
| Accessor API, deep-import path, server-only rules | `packages/helpers/README.md` (Phases 1a, 2) |
| Session secret resolution order; Auth.js configs pass `secret` | `packages/web_auth/README.md` (Phase 1a) |
| Payment pair rule and startup warning | `README.md`, "Payment Integration" (Phase 2) |
| `WS_SECRET` optional with `APP_SECRET`; twin pinned by KAT | `packages/realtime-server/README.md`, `README.md` "Docker Deployment" (Phase 3) |
| `APP_SECRET` env resource | `apps/mcp-server/src/resources/envResources.ts` (Phase 1b) |

**Env example files (the owner must edit these; agents cannot):**

- **`.env.example`, `.env.docker.example`, `.env.vercel.example`:** add `APP_SECRET=` with the comment "required unless every internal secret below is set; `openssl rand -hex 32`; ≥32 chars, ≥8 distinct; NEVER change on a live deployment".
- **Same three files:** mark `AUTH_SECRET`/`NEXTAUTH_SECRET`, `WS_SECRET`, `HEALTH_SECRET`, `PAYMENT_ENCRYPTION_KEY/_SALT` and `EMAIL_INTEGRATION_STATE_SECRET` as "optional: derived from APP_SECRET when unset; keep them set on existing deployments". `CRON_SECRET` is optional off Vercel.
- **`.env.vercel.example`:** `CRON_SECRET` is **required** ("any random value, e.g. `openssl rand -hex 32`; Vercel Cron sends it").
- **Do not add** `EMAIL_ENCRYPTION_KEY/_SALT` (dead config).

## Out of scope / later

- `EMAIL_ENCRYPTION_KEY/_SALT` and `EmailIntegrationsConfig.encryptionKey/encryptionSalt/stateSecret` are **dead config**: they are read in `config/setupEmailIntegrations.ts` and consumed nowhere. They are not derived here. Delete them in a later cleanup.
- Env schema validation, including the "`VERCEL` set and `CRON_SECRET` unset → scheduled jobs will not run" warning, belongs to `env-check`.
- The feature-aware caller of `warnIfDerivedEncryptionKeyInUse` (billing/payments/gmail per industry) belongs to `poc-workspaces`.
- Rotating `APP_SECRET` or re-encrypting existing data is not supported. It is documented as "never change".

## Knowledge Base Impact

_None — no knowledge-base impact (this repo has no `.ai/`)._

## Tests

| Phase | Kind | Behavior / scenario | Test file |
|---|---|---|---|
| 1a | unit | 7-label KAT, usability with a single error, explicit-wins, pair half-set, Vercel cron rule, `window` guard, no client or barrel import | `packages/helpers/src/__tests__/appSecrets.test.ts` |
| 1a | integration | session continuity (explicit `NEXTAUTH`/`AUTH` cookies still decode); APP_SECRET-only round-trip | `packages/web_auth/src/__tests__/sessionSecret.test.ts` |
| 1a | integration | auth-protected route with APP_SECRET-only / AUTH-only / nothing set | `apps/base-app/src/__tests__/customApiHandler.test.ts` |
| 1a | integration | OTP sign-in with APP_SECRET only and with explicit `AUTH_SECRET` | `apps/base-app/src/__tests__/verifyOtpRoute.test.ts` |
| 1a | regression | PWA bridge, magic link, session-dependent routes | `pwaBridgeSession.test.ts`, `pwaBridgeCompleteRoute.test.ts`, `getBulkData.test.ts`, `bridgeSessionToken.test.ts`, `magicLinkToken.test.ts` |
| 1b | integration | cron derived bearer / 401 / Vercel fail-closed / runner not called | `apps/base-app/src/__tests__/cronTickRoute.test.ts` |
| 1b | integration | health derived bearer | `apps/base-app/src/__tests__/healthAuth.test.ts` |
| 1b | integration | Gmail state derived plus explicit continuity | `apps/base-app/src/__tests__/gmailCallbackBridge.test.ts` |
| 1b | unit | `secrets:print` guards and format | `apps/base-app/src/__tests__/printSecrets.test.ts` |
| 1b | script | guarded print outputs the KAT `CRON_SECRET` | `npm run secrets:print -- --i-understand-this-prints-secrets --force` |
| 2 | integration | legacy ciphertext; derived round-trip; every half-set combination | `apps/base-app/src/__tests__/derivedEncryptionKeys.test.ts` |
| 2 | integration | PWA bridge tokens, credential update | `gmailBridgeTokens.test.ts`, `credentialUpdateEncryption.test.ts` |
| 2 | integration | startup report wired outside the build phase | `apps/base-app/src/__tests__/instrumentationAppSecretCheck.test.ts` |
| 2 | regression | merchant hooks, MP signature | `merchantAccountHooks.test.ts`, `mp-signature-rejection.test.ts` |
| 3 | unit | twin KAT (same literals) + `resolveWsSecret` | `packages/realtime-server/src/__tests__/appSecret.test.ts` |
| 3 | integration | broadcast/disconnect send the derived header; sessions route | `realtimeBroadcast.test.ts`, `realtimeDisconnect.test.ts`, `realtimeSessionsRoute.test.ts` |
| 3 | script | compose accepts `APP_SECRET` without `WS_SECRET` | `docker compose config --quiet` |

## Human Summary

- **What and why:** one `APP_SECRET` replaces up to eight hand-made internal secrets. Each one is computed from `APP_SECRET` unless you set it yourself. Explicitly set values always win, so existing servers, sessions, sign-in links and stored encrypted credentials are untouched.
- **Phase 1a:** builds the single secret reader and switches login sessions to it everywhere, in one consistent order.
- **Phase 1b:** switches the cron, health and Gmail sign-in-state secrets, and adds `npm run secrets:print`. The command prints secrets only with an explicit flag in a real terminal.
- **Phase 2:** switches the keys that encrypt stored payment and Gmail credentials. It adds a startup warning when those keys are computed, because changing `APP_SECRET` would then make the stored credentials unreadable.
- **Phase 3:** the separate realtime server gets an identical copy of the derivation, checked against the same fixed test values in both places. `docker compose` no longer demands `WS_SECRET`.
- **Trade-offs:**
  - Never change `APP_SECRET` on a live deployment.
  - On Vercel, `CRON_SECRET` must still be set, because Vercel itself sends it.
  - A weak `APP_SECRET` is refused, with a clear error, rather than used.
  - The unused email-encryption settings are left alone, to be deleted later.
