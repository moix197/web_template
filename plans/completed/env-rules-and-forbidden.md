# Plan: Feature-aware env rules, derived-key startup warning, and 403 for role refusals

**Created:** 2026-12-11
**Branch:** `feat/env-rules` (off `develop` @ `443219cf`)
**Status:** completed (2026-12-11)

## Context

The startup env check (`apps/base-app/src/config/env/`) does not know which industry features a deployment enables. Three gaps follow from that:

- An unknown key in `ENABLED_INDUSTRIES` only surfaces as a cryptic throw while a module loads.
- Gmail or AI email can be enabled for an industry while left unconfigured, and nothing at boot says so.
- A self-hosted deployment where no industry uses realtime still runs the socket client by default, with no hint to turn it off.

`warnIfDerivedKeyUsedByEnabledFeatures` (`config/env/rules/features.ts`) was written for this but is dead code. It also reads `process.env` indirectly: `deploymentHasFeature` → `listActiveIndustries` → `getEnabledIndustries`.

Separately, `requireUserWithRole` and `requireDeletePermission` (`packages/web_auth/src/server/guard.ts`) refuse a role or permission with a plain `Error`. `apiHandler` answers that as **500**; it should be **403**. The 401 `session_invalid` path (`SessionRejectedError`) must stay byte-identical, because client sign-out (`isSessionInvalidResponse`, `@moix197/helpers/src/sessionInvalid.ts`) requires 401 + `code: "session_invalid"`.

Intended outcome:

1. An `ENABLED_INDUSTRIES` env rule.
2. Feature-gated env rules for gmail, aiEmail, files and realtime, driven by a pure `env → features` lookup.
3. The feature-aware derived-key warning wired at startup.
4. A branded `ForbiddenError` (403, `code: "forbidden"`) at the five refusal sites. `apiHandler` maps it app-wide with no next-server change.

### Assumptions (AFK)

1. **Feature rules only warn.** `ENV_CHECK=strict` never throws because of them. They add warnings on deployments that enable a feature without configuring it, which is the intent of scope item 2. "Existing deployments unchanged" therefore means: no new errors or throws, no runtime behaviour change, and no existing env issue removed or reworded.

2. **Feature rules are additive only.** They never suppress, gate or rewrite an existing rule's issues, and no existing rule file changes behaviour. A feature rule emits an issue only when the feature is enabled (for realtime: disabled) **and** no existing rule reports the same variable names.
   - `feature-gmail` fires only when the existing `gmail` capability rule is not "in use": no `GMAIL_*`, `EMAIL_ENCRYPTION_*` or `EMAIL_INTEGRATION_STATE_SECRET` is set.
   - `feature-ai-email` fires only when neither `AI_LLM_API_KEY` nor `AI_LLM_BASE_URL` is set.
   - Partial configurations stay with the existing `gmail` and `ai-email` rules, which are unchanged.

3. **files gets no rule, on purpose.**
   - When files is on, every missing variable is already reported by existing rules: `storage` (`storage-supabase` / `storage-local`, any mode) and `vercel-mode` (`vercel-storage`). A files rule would only duplicate those names.
   - When files is off, the only possible action would be suppressing `storage-local`, which Assumption 2 forbids.
   - The `FEATURE_ENV_RULES` table records `files` as "covered by `storage` / `vercel-mode`; no rule".
   - A test pins this: with files enabled or disabled, the feature rules emit no issue on any storage variable name.

4. **realtime gets a single hint.** `feature-realtime` fires when all of these hold:
   - the feature set is non-null and lacks `realtime`;
   - the mode is self-hosted;
   - `NEXT_PUBLIC_REALTIME_DRIVER` is not `none` (unset or any explicit value).

   It emits one warning on `[NEXT_PUBLIC_REALTIME_DRIVER]`: "realtime is off for every enabled industry; set it to none".
   - It is skipped on Vercel, where `vercel-mode` already reports that name.
   - `self-hosted-realtime` reports different names (`WS_SECRET`, `REALTIME_URL`, `NEXT_PUBLIC_REALTIME_WS_URL`) and stays unchanged.
   - Every registry industry today resolves all 6 features (no `features` key in `weddings`, `gyms` or `system`), so no current deployment sees the hint.

5. **The feature lookup is pure.** `deploymentFeaturesFromEnv(env)` in `apps/base-app/src/lib/industryFeatures.ts` uses `parseEnabledIndustries(env.ENABLED_INDUSTRIES, industryRegistry.keys)` and `resolveFeatures`, with no `process.env` and no DB.
   - It returns `null` when `ENABLED_INDUSTRIES` is invalid. The `ENABLED_INDUSTRIES` rule reports that case, and every feature rule returns `[]`.
   - `deploymentFeatures()` and the new function share one private helper, so they cannot disagree.
   - `EnvContext` gains `features: ReadonlySet<IndustryFeature> | null`, computed in `validateEnv`. Rule tests use an `opts.features` override instead of registry mocks.

6. **Feature keys:** gmail → `"gmail"`, aiEmail → `"aiEmail"`, files → `"files"`, realtime → `"realtime"`. All four are in `INDUSTRY_FEATURES` (`industries/_core/features.ts`), so none needs ad-hoc enablement.

7. **Unknown `ENABLED_INDUSTRIES` key: error in production, warning elsewhere** (`errorIfBreaksToday`). This meets the rollout rule because the key already breaks startup today:
   - `instrumentation.ts` → `startWorkers` → `config/setupWorkers.ts` imports `@/data/config/configs`.
   - That loads `data/config/tenants.ts`, which calls `industriesWithFeature(...)` at module evaluation.
   - That reaches `getEnabledIndustries()`, which throws.

   The issue message lists the known registry keys and never echoes the env value.

8. **Derived-key wiring: never two warnings, never a lost one.** `reportAppSecretStatus(env, log)` has one non-test caller in the repo (`instrumentation.ts`). Today it warns generically whenever the payment pair is derived.
   - It gains an optional third parameter `opts?: { derivedKeyWarning?: boolean }`. The default `true` is exactly today's behaviour for any caller that omits it.
   - The boot sequence becomes:
     ```ts
     const warned = warnIfDerivedKeyUsedByEnabledFeatures(process.env);
     reportAppSecretStatus(process.env, console, { derivedKeyWarning: !warned });
     ```
   - The resulting boot output:

     | Case | Output |
     |---|---|
     | Pair derived, a derived-key feature enabled | 1 feature-named warning (today: 1 generic) |
     | Pair derived, no derived-key feature enabled | 1 generic warning (as today; nothing lost) |
     | `ENABLED_INDUSTRIES` invalid | the feature path passes `undefined`, giving 1 generic warning; the report skips its own |
     | Explicit pair | none (as today) |
     | `APP_SECRET` rejected | the pair is not derived (`isPaymentPairDerived` false), so the feature path is silent and the report logs only the error (as today) |

   - `runEnvCheck()` also defaults to `process.env`, so all three see the same env.
   - `warnIfDerivedKeyUsedByEnabledFeatures(env, log)` and `featuresUsingEncryptionKey(env = process.env)` keep backward-compatible signatures and become env-pure through `deploymentFeaturesFromEnv(env)`.

9. **`ForbiddenError`** lives in `packages/web_auth/src/server/forbiddenError.ts`.
   - It carries the same `Symbol.for("@moix197/next-server/publicHttpError")` brand, `expose: true`, `statusCode: 403` and `code: "forbidden"`.
   - It has **no `translationKey`**, so the existing English messages stay verbatim. They already reach users today: `newWorkspacePage.test.tsx` shows the refusal message on the client.
   - The brand const moves to `packages/web_auth/src/server/publicHttpErrorBrand.ts`, shared with `sessionUser.ts` (2 uses, so DRY applies). There is still no runtime import of next-server.
   - It is used only at the 5 refusal sites: guard.ts L116, L146, L192, L383 and L399.
   - L154 (missing industry), L220 (workspace not found), L223 (not logged in) and L226 (misconfiguration) stay plain `Error`.
   - Only the class is exported from `packages/web_auth/index.ts`. There is no `isForbiddenError` or code-constant export, since nothing would consume it; tests use `instanceof`.

10. **Non-apiHandler callers of `requireUserWithRole` need no change.**
    - Callers checked: `proxy.ts`, `lib/billingAdmin.ts`, `lib/routeContext.ts`, `queue-management/page.tsx` (a client fetch that reads `message`), `getData/fetchers.ts`, `update/updateItem.ts`, `authMiddleware.ts` and `billingAdminCore.ts`. None matches on refusal strings or catches and rethrows by message.
    - The tests that use those strings (`adminBillingRoutes`, `adminWorkspacesRoute`, `authMiddleware`, `newWorkspacePage`) mock plain errors and keep passing.
    - `realtime-server/sessionRecheck.ts` treats every non-OK status alike (`!resp.ok`), so 500 → 403 does not affect it.

11. **The worktree phase stays as Phase 0.** The orchestrator asked to merge or drop it if the format spec allows. The spec does not: `plan-sequential` "Format-specific rules" 1 says "Phase 0 is always worktree creation … No exceptions". It is the spec-mandated infra step, needs no vertical slice, and `/execute-prd` runs it automatically. Here it only verifies the existing worktree.

12. **No `.env*`, lockfile or dependency changes.** Each phase updates the README for what it changes.

### Env vars touched or read

| Var | Read by (this plan) | Change |
|---|---|---|
| `ENABLED_INDUSTRIES` | new `enabled-industries` rule; `deploymentFeaturesFromEnv` | new rule (error in prod on an unknown key); source of the feature lookup |
| `NODE_ENV` | `validateEnv` (production flag), `errorIfBreaksToday` | none (read) |
| `VERCEL` | `getEnvMode` | none (read; `feature-realtime` is self-hosted only) |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `feature-gmail` via `missingGmail` / `gmailInUse` | new warning when gmail is on and nothing is configured |
| `GMAIL_REDIRECT_URI`, `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUBSUB_AUDIENCE`, `GMAIL_PUBSUB_SERVICE_ACCOUNT` | `feature-gmail` | same as above |
| `EMAIL_INTEGRATION_STATE_SECRET`, `EMAIL_ENCRYPTION_KEY`, `EMAIL_ENCRYPTION_SALT` | `feature-gmail` (`secretOk`, derivable from `APP_SECRET`) | same as above |
| `APP_SECRET` | `secretOk`; derived-key warning | none (read) |
| `AI_LLM_API_KEY`, `AI_LLM_BASE_URL` | `feature-ai-email` | new warning when aiEmail is on and neither is set |
| `AI_LLM_CLASSIFICATION_MODEL`, `AI_LLM_DRAFT_MODEL` | not checked (optional; defaults in `setupAiEmail`) | none |
| `STORAGE_ENVIROMENT` (sic), `UPLOADS_ROOT_PATH`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | existing `storage` / `vercel-mode` only (files has no feature rule) | none |
| `NEXT_PUBLIC_REALTIME_DRIVER` | new `feature-realtime` hint | new warning when realtime is off for every enabled industry on self-hosted and the driver ≠ `none` |
| `WS_SECRET`, `REALTIME_URL`, `NEXT_PUBLIC_REALTIME_WS_URL` | existing `self-hosted-realtime` only | none |
| `PAYMENT_ENCRYPTION_KEY`, `PAYMENT_ENCRYPTION_SALT` | derived-key warning (`isPaymentPairDerived`) | the warning names enabled features when any are enabled; otherwise generic, as today |
| `ENV_CHECK`, `NEXT_PHASE`, `NEXT_RUNTIME` | `runEnvCheck` / `instrumentation.ts` | none (read; the new call is nodejs + non-build only) |

## Risk: medium

Phase 1 changes the auth error contract for every `apiHandler` route (500 → 403). The env phases only add warnings, plus one production error for a configuration that already crashes at boot.

## Dependencies & Risks

- **401 regression.** If refusals ever answered 401 `session_invalid`, every permission denial would sign the user out. Phase 1 adds explicit regression tests: `ForbiddenError` never satisfies `isSessionInvalidResponse`, and `SessionRejectedError` still resolves to 401 + `session_invalid`.
- **Brand key.** It must equal next-server's `PUBLIC_HTTP_ERROR_BRAND_KEY`. A test asserts `isPublicHttpError(new ForbiddenError(...))` against the real next-server export (test-only import).
- **Registry load.** `validateEnv` now loads the industry registry (industry configs). That already happens at server start, and `featureEnvRules.test.ts` already loads it. Rule tests use `opts.features`.
- **Fixture baseline (Phases 3a/3b).** `makeEnv()` must stay issue-free under the default, where every feature is enabled.
  - 3a adds `AI_LLM_API_KEY` + `AI_LLM_BASE_URL`.
  - 3b adds a complete Gmail block with explicit ≥32-char `EMAIL_*` secrets, so tests that drop `APP_SECRET` gain no gmail warnings.
  - Any existing assertion changed by the fixture is listed in that phase's commit body.
- **Order.** 3a introduces `deploymentFeaturesFromEnv` and `ctx.features`, which 3b and 4 use. Phases 1 and 2 are independent.
- **Cross-package changes:** `packages/web_auth` (Phase 1) and `packages/helpers` (`appSecrets.ts`, Phase 4).

## Phases

### Phase 0: Create worktree

This phase is mandated by the spec (Assumption 11). The worktree already exists at `H:/proyectos/web_template-wt/env-rules` on `feat/env-rules`: verify it, do not recreate it.

**Steps:**

- [x] (If missing) `git worktree add ../web_template-wt/env-rules -b feat/env-rules develop`, then `npm ci`
- [x] Verify the worktree is active and on `feat/env-rules` (`git worktree list`)

---

### Phase 1: Role refusals answer 403 `forbidden` (401 session path unchanged)

**Risk:** high
**Mode:** afk
**Type:** security
**Model:** opus
**Success criteria:**
- A signed-in user who lacks the required system role, workspace role, permission or delete permission gets **HTTP 403 `{ err: true, message: <unchanged English text>, code: "forbidden" }`** from any `apiHandler` route, instead of 500.
- A rejected session still gets 401 `code: "session_invalid"`, and the client signs out.
- A 403 never triggers sign-out.

**Commit message:** `feat(auth): branded ForbiddenError (403) for role and permission refusals`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/web_auth/src/server/publicHttpErrorBrand.ts` | `export const PUBLIC_HTTP_ERROR_BRAND = Symbol.for("@moix197/next-server/publicHttpError")`, with a comment on why next-server is not imported |
| modify | `packages/web_auth/src/server/sessionUser.ts` | import the brand from the new file (drop the local const); nothing else changes |
| create | `packages/web_auth/src/server/forbiddenError.ts` | `ForbiddenError`: brand, `expose: true`, `statusCode: 403`, `code: "forbidden"`, no `translationKey`, `name: "ForbiddenError"`, `constructor(message)` |
| modify | `packages/web_auth/src/server/guard.ts` | L116, L146, L192, L383, L399 → `throw new ForbiddenError(<same message>)`; L154/L220/L223/L226 untouched |
| modify | `packages/web_auth/index.ts` | export `ForbiddenError` |
| modify | `packages/web_auth/README.md`, `packages/next-server/README.md` | document 403 `forbidden` next to the 401 contract (~L65; ~L82 "Used by" list) |

**Steps:**

- [x] Extract the brand to `publicHttpErrorBrand.ts` and use it in `sessionUser.ts`
- [x] Add `forbiddenError.ts` and swap the 5 refusal throws in `guard.ts` (messages byte-identical)
- [x] Export from `index.ts`
- [x] Write the tests below (RED on the pre-change code)
- [x] Update both READMEs

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/web_auth/src/__tests__/forbiddenError.test.ts` | `isPublicHttpError` true (real `@moix197/next-server` export, test-only); `resolveErrorStatus` → 403; `sanitizeDbError` → `{ err: true, message, code: "forbidden" }`, message untranslated; `isSessionInvalidResponse(403, body)` false; `SessionRejectedError` still → 401 + `session_invalid` and `isSessionInvalidResponse(401, body)` true |
| modify | unit | `packages/web_auth/src/__tests__/guard.test.ts` | each of the 5 refusal sites rejects with `instanceof ForbiddenError` (`statusCode` 403, same message regex); missing industry (L154) and not-logged-in (L223) are not `instanceof ForbiddenError` |
| run | unit-regression | `packages/web_auth/src/__tests__/{sessionUser,authMiddleware,permissionWildcards,membershipCheck}.test.ts` | session 401 path, middleware passthrough |
| run | unit-regression | `packages/next-server/src/__tests__/{apiHandler,resolveErrorStatus,sanitizeDbError,middleware.compose}.test.ts` | error mapping unchanged |
| run | unit-regression | `apps/base-app/src/__tests__/{adminBillingRoutes,adminWorkspacesRoute}.test.ts`, `newWorkspacePage.test.tsx` | plain-error mocks still pass |

**Proof:** red-green: `npx vitest run packages/web_auth/src/__tests__/forbiddenError.test.ts packages/web_auth/src/__tests__/guard.test.ts` fails before the change (no `ForbiddenError`, plain `Error`) and passes after.

**Invariant:** a role or permission refusal is 403 `forbidden` and never a session invalidation; session rejection is unchanged.

| Case | Status | `code` | Other |
|---|---|---|---|
| System-role refusal | 403 | "forbidden" | message "You don't have the required system permissions."; `isSessionInvalidResponse` false |
| `SessionRejectedError` | 401 | "session_invalid" | `isSessionInvalidResponse` true |
| Missing industry (L154) | 500 (`resolveErrorStatus`) | none | unchanged plain `Error` |

**Verification:**

- [x] Phase tests and the listed regressions pass: `npm test`
- [x] Check gate: `npm run typecheck`, `npm test` and `npm run build` all exit 0
- [x] `git grep -n "new Error(\"You don't have" packages/web_auth/src/server/guard.ts` returns no matches

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(auth): branded ForbiddenError (403) for role and permission refusals`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected back into this plan file (reflected back: none)
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 2: `ENABLED_INDUSTRIES` env rule

**Risk:** low
**Mode:** afk
**Type:** backend
**Model:** sonnet
**Success criteria:**
- A boot with `ENABLED_INDUSTRIES=weddings,nope` prints a value-free env report that names `ENABLED_INDUSTRIES` and lists the known keys.
- In production (`ENV_CHECK` strict by default) the env check fails up front with that name, instead of crashing later inside a config module import.
- Outside production it is a warning.
- Unset, empty and valid values produce no issue.

**Commit message:** `feat(env): validate ENABLED_INDUSTRIES at startup`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/config/env/rules/industries.ts` | `enabledIndustriesRule` (id `enabled-industries`): try `parseEnabledIndustries(env.ENABLED_INDUSTRIES, industryRegistry.keys)`. On throw, emit one issue `{ names: ["ENABLED_INDUSTRIES"], severity: errorIfBreaksToday(ctx), message: "unknown industry key; known: <registry keys>" }` that never echoes the value. A comment cites Assumption 7. Exports `industryRules` |
| modify | `apps/base-app/src/config/env/schema.ts` | append `...industryRules` to `envRules` |
| modify | `README.md` | "Startup env validation" (~L4199) lists the rule; "Extending" (~L4230) drops `ENABLED_INDUSTRIES` from "Later (not implemented)"; the L440 bullet and the env table (~L4421) mention the startup check |
| modify | `docs/new-poc.md` | L66: an unknown key is reported by the startup env check |

**Steps:**

- [x] Confirm the Assumption 7 chain (`setupWorkers.ts` → `configs` → `tenants.ts` → `industriesWithFeature` at module load). If it does not hold, use `severity: "warn"` and record that in this plan
- [x] Add the rule file and register it
- [x] Write the tests and update the docs

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/env/industryRules.test.ts` | the invariant cases via `validateEnv(makeEnv({...}), { rules: industryRules })`; `formatEnvReport` output contains `ERROR ENABLED_INDUSTRIES` and not `nope` |
| run | unit-regression | `apps/base-app/src/__tests__/env/{schema,report,instrumentation}.test.ts`, `apps/base-app/src/__tests__/enabledIndustries.test.ts` | baseline still issue-free; report format |

**Proof:** red-green: `npx vitest run apps/base-app/src/__tests__/env/industryRules.test.ts` fails before the change (no module) and passes after.

**Invariant:** an unknown key is exactly one `ENABLED_INDUSTRIES` issue, and an error only in production.

| `ENABLED_INDUSTRIES` | `NODE_ENV` | Expected |
|---|---|---|
| unset | production | `[]` |
| `" weddings , gyms "` | production | `[]` |
| `"weddings,nope"` | production | 1 issue `{ rule: "enabled-industries", severity: "error", names: ["ENABLED_INDUSTRIES"] }` |
| `"weddings,nope"` | development | 1 issue, `severity: "warn"` |

**Verification:**

- [x] `npm test` passes and the check gate (typecheck + test + build) exits 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(env): validate ENABLED_INDUSTRIES at startup`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected back into this plan file (reflected back: none)
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 3a: Env-pure feature lookup + AI email feature rule

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** sonnet
**Success criteria:**
- A boot where an enabled industry has `aiEmail` and neither AI variable is set prints a new `feature-ai-email` warning naming `AI_LLM_API_KEY, AI_LLM_BASE_URL`.
- With `ENABLED_INDUSTRIES=system` (no workspace industry, so no features) the warning is absent.
- With exactly one AI variable set, only the existing `ai-email` warning appears.
- Every existing issue is unchanged.

**Commit message:** `feat(env): env-pure feature lookup and AI email feature rule`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/lib/industryFeatures.ts` | private `featuresOfEnabled(enabled: ReadonlySet<string>)`, used by `deploymentFeatures()` (same result); new export `deploymentFeaturesFromEnv(env: Readonly<Record<string, string \| undefined>>): ReadonlySet<IndustryFeature> \| null` that parses via `parseEnabledIndustries`, returns `null` on throw and never reads `process.env` |
| modify | `apps/base-app/src/config/env/ruleKit.ts` | `EnvContext.features: ReadonlySet<IndustryFeature> \| null` (type-only import from `industries/_core/features`) |
| modify | `apps/base-app/src/config/env/schema.ts` | `validateEnv(env, { rules, flags, features })`: `features` defaults to `deploymentFeaturesFromEnv(env)`; append `...featureRules` to `envRules` |
| modify | `apps/base-app/src/config/env/rules/features.ts` | `FEATURE_ENV_RULES` table (`{ id, feature, check(ctx) }`) with `feature-ai-email`, which returns `[]` when `ctx.features` is `null`, lacks `aiEmail`, or either AI variable is set; export `featureRules` |
| modify | `apps/base-app/src/__tests__/env/fixtures.ts` | `makeEnv` baseline gains `AI_LLM_API_KEY` + `AI_LLM_BASE_URL` |
| modify | `README.md` | "Startup env validation": feature-gated rules, `deploymentFeaturesFromEnv`, the additive-only rule |

**Steps:**

- [x] Add `deploymentFeaturesFromEnv` and the shared helper; `deploymentFeatures()` behaviour unchanged
- [x] Extend `EnvContext` / `validateEnv` and add `FEATURE_ENV_RULES` with `feature-ai-email`
- [x] Update the fixture. In `schema.test.ts` the `{}` count becomes `[env] 4 error(s), 11 warning(s)` (+1 `feature-ai-email`). List any other changed assertion in the commit body
- [x] Update the README

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/env/featureRules.test.ts` | aiEmail invariant cases via `validateEnv(env, { rules: featureRules, features })` |
| modify | unit | `apps/base-app/src/__tests__/industryFeatures.test.ts` | `deploymentFeaturesFromEnv` cases (registry mocked as in `featureEnvRules.test.ts`); ignores `process.env` (stub `ENABLED_INDUSTRIES=poc_a`, pass `{}` → all 6) |
| modify | unit | `apps/base-app/src/__tests__/env/schema.test.ts` | `{}` count 11 warnings; baseline issue-free |
| run | unit-regression | `apps/base-app/src/__tests__/env/{capabilityRules,modeRules,knobRules,report,instrumentation}.test.ts`, `apps/base-app/src/__tests__/{featureGate,featureRouteInventory,industryConsumers,disabledIndustry,activeIndustriesSource,featureEnvRules}.test.ts` | existing rules and `deploymentFeatures` callers unchanged |

**Proof:** red-green: `npx vitest run apps/base-app/src/__tests__/env/featureRules.test.ts apps/base-app/src/__tests__/industryFeatures.test.ts` fails before the change and passes after.

**Invariant:** `feature-ai-email` warns only when aiEmail is enabled and neither AI variable is set; the lookup is pure.

| Input | Expected |
|---|---|
| features `{aiEmail}`, env `{}` | 1 warn `feature-ai-email`, names `["AI_LLM_API_KEY","AI_LLM_BASE_URL"]` |
| features `{aiEmail}`, env `{ AI_LLM_API_KEY: "k" }` | `[]` from `featureRules` |
| features `{}` or `null`, env `{}` | `[]` |
| `deploymentFeaturesFromEnv({ ENABLED_INDUSTRIES: "poc_a" })` (mock registry: billing/payments/gmail off) | `{aiEmail, files, realtime}` |
| `deploymentFeaturesFromEnv({ ENABLED_INDUSTRIES: "nope" })` | `null` |
| `deploymentFeaturesFromEnv({})` | all 6 |

**Verification:**

- [x] `npm test` passes and the check gate exits 0
- [x] `git diff develop -- apps/base-app/src/config/env/rules/{core,modes,capabilities,knobs,systemIds}.ts` is empty (additive only)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(env): env-pure feature lookup and AI email feature rule`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected back into this plan file (reflected back: capabilityRules.test.ts ai-email case clears AI_LLM_BASE_URL (fixture sets both AI vars); assertions unchanged)
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 3b: Gmail and realtime feature rules (files documented as covered)

**Risk:** low
**Mode:** afk
**Type:** backend
**Model:** sonnet
**Success criteria:**
- A boot where an enabled industry has `gmail` and no Gmail variable is set prints a new `feature-gmail` warning naming the missing variables.
- A self-hosted boot where no enabled industry has `realtime` and the driver is not `none` prints one `feature-realtime` hint on `NEXT_PUBLIC_REALTIME_DRIVER`.
- Partial Gmail configs, files/storage output and every existing realtime issue are unchanged.

**Commit message:** `feat(env): gmail and realtime feature env rules`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/config/env/rules/capabilities.ts` | export `missingGmail` and a new `gmailInUse(env)`, extracted from the `gmail` rule's `used` check; the rule uses it, with unchanged behaviour |
| modify | `apps/base-app/src/config/env/rules/features.ts` | `FEATURE_ENV_RULES` gains `feature-gmail` (feature on and `!gmailInUse` → 1 warn with `missingGmail(ctx)` names) and `feature-realtime` (Assumption 4); a `files` entry comment reads "covered by `storage` / `vercel-mode`; no rule" (Assumption 3) |
| modify | `apps/base-app/src/__tests__/env/fixtures.ts` | `makeEnv` baseline gains a complete Gmail block: `GMAIL_CLIENT_ID/SECRET`, `GMAIL_REDIRECT_URI`, the 3 `GMAIL_PUBSUB_*`, and explicit ≥32-char `EMAIL_INTEGRATION_STATE_SECRET` / `EMAIL_ENCRYPTION_KEY` / `EMAIL_ENCRYPTION_SALT` |
| modify | `README.md` | "Startup env validation": the gmail/realtime rules and why files has none; "Extending": remove "Later (not implemented)" |

**Steps:**

- [x] Extract `gmailInUse` and export `missingGmail` (a pure refactor of the existing rule)
- [x] Add `feature-gmail` and `feature-realtime`; document `files`
- [x] Update the fixture. In `schema.test.ts` the `{}` count becomes `[env] 4 error(s), 12 warning(s)` (+1 `feature-gmail`; `{}` has all features, so no realtime hint). List any other changed assertion in the commit body
- [x] Update the README

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| modify | unit | `apps/base-app/src/__tests__/env/featureRules.test.ts` | gmail, realtime and files invariant cases (full `envRules` with a `features` override, to prove no duplicate names) |
| modify | unit | `apps/base-app/src/__tests__/env/schema.test.ts` | `{}` count 12 warnings; baseline issue-free |
| run | unit-regression | `apps/base-app/src/__tests__/env/{capabilityRules,modeRules,report,instrumentation}.test.ts` | existing gmail, storage and realtime output unchanged |

**Proof:** red-green: `npx vitest run apps/base-app/src/__tests__/env/featureRules.test.ts` fails before the change and passes after.

**Invariant:** feature rules only add issues, on names no existing rule reports in that case, and never remove an existing issue.

| Input | Expected |
|---|---|
| features `{gmail}`, env `{}` | exactly 1 `feature-gmail` warn; names include `GMAIL_REDIRECT_URI` |
| features `{gmail}`, env `{ GMAIL_REDIRECT_URI: "x" }` | 0 `feature-gmail` (the existing `gmail` rule reports) |
| self-hosted, features `{}`, driver unset, `WS_SECRET`/URLs unset | the 3 existing `self-hosted-realtime` issues **plus** 1 `feature-realtime` on `["NEXT_PUBLIC_REALTIME_DRIVER"]` |
| `VERCEL=1`, features `{}`, driver unset | 0 `feature-realtime` (`vercel-realtime-driver` reports it) |
| features `{}` vs all 6, `UPLOADS_ROOT_PATH` unset | identical storage issues (1 `storage-local`); no feature-rule issue on a storage name |
| features `null` | 0 feature-rule issues |

**Verification:**

- [x] `npm test` passes and the check gate exits 0
- [x] `git diff develop -- apps/base-app/src/config/env/rules/{core,modes,knobs,systemIds}.ts` is empty, and the `capabilities.ts` diff is the extraction only

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(env): gmail and realtime feature env rules`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected back into this plan file (reflected back: features.ts comment wrapping for line length)
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 4: Wire the feature-aware derived-key warning at startup

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** on a Node.js, non-build boot:
- With only `APP_SECRET` set (derived pair) and all industries enabled, the log shows exactly one `[secrets] ... derived from APP_SECRET (used by billing, payments, gmail)` warning.
- Derived pair with no derived-key feature enabled: the generic warning, as today.
- Explicit pair: no warning.
- Rejected `APP_SECRET`: only the error.
- `next build` and the edge runtime log nothing.

**Commit message:** `feat(env): wire feature-aware derived-key warning at startup`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/helpers/src/server/appSecrets.ts` | `reportAppSecretStatus(env, log, opts?: { derivedKeyWarning?: boolean })`; the default `true` is today's behaviour |
| modify | `apps/base-app/src/config/env/rules/features.ts` | `featuresUsingEncryptionKey(env = process.env)` uses `deploymentFeaturesFromEnv(env)` and returns `null` when that is invalid; `warnIfDerivedKeyUsedByEnabledFeatures(env, log)` keeps its signature and passes `undefined` on `null`, otherwise the list |
| modify | `apps/base-app/src/instrumentation.ts` | in the non-build block: dynamic-import `./config/env/rules/features`; `const warned = warnIfDerivedKeyUsedByEnabledFeatures(process.env)`; `reportAppSecretStatus(process.env, console, { derivedKeyWarning: !warned })` |
| modify | `README.md` (L447), `packages/helpers/README.md` (L67-68) | the warning is wired; document the option and the boot sequence |

**Steps:**

- [x] Add the helpers option (backward compatible)
- [x] Make `features.ts` env-pure with the same signatures
- [x] Wire `instrumentation.ts` in the order above
- [x] Write the tests and update the READMEs

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| modify | unit | `apps/base-app/src/__tests__/instrumentationAppSecretCheck.test.ts` | nodejs: `warnIfDerivedKeyUsedByEnabledFeatures` called once with `process.env`, then `reportAppSecretStatus` called once with `{ derivedKeyWarning: false }` when the mock returns true and `{ derivedKeyWarning: true }` when it returns false; build/edge: neither called |
| modify | unit | `apps/base-app/src/__tests__/featureEnvRules.test.ts` | env-pure: with `process.env.ENABLED_INDUSTRIES="poc_a"` stubbed but `{ ...DERIVED }` passed, it still warns with all 3; `ENABLED_INDUSTRIES: "poc_a"` in the env arg → no warning; `"nope"` → generic warning (no "used by") |
| modify | unit | `packages/helpers/src/__tests__/appSecrets.test.ts` | `derivedKeyWarning: false` → no warn, rejected-secret error still logged; option omitted → unchanged |
| run | unit-regression | `apps/base-app/src/__tests__/env/instrumentation.test.ts`, `apps/base-app/src/__tests__/{instrumentationLateWorkers,instrumentationClientIpCheck}.test.ts` | env check still first; order otherwise unchanged |

**Proof:** red-green: `npx vitest run apps/base-app/src/__tests__/instrumentationAppSecretCheck.test.ts apps/base-app/src/__tests__/featureEnvRules.test.ts packages/helpers/src/__tests__/appSecrets.test.ts` fails before the change and passes after.

**Invariant:** the boot logs exactly one derived-key warning whenever today's boot logs one, and none otherwise; it names features only when an enabled feature uses the pair.

| Env (combined boot sequence, `log` spies) | Expected |
|---|---|
| `{ APP_SECRET }`, all industries | 1 warning containing "billing, payments, gmail" |
| `{ APP_SECRET, ENABLED_INDUSTRIES: "poc_a" }` (mock registry) | 1 warning without "used by" |
| `{ APP_SECRET, ENABLED_INDUSTRIES: "nope" }` | 1 warning without "used by" |
| `{ APP_SECRET, PAYMENT_ENCRYPTION_KEY, PAYMENT_ENCRYPTION_SALT }` | 0 warnings |

**Verification:**

- [x] `npm test` passes and the check gate exits 0
- [x] `git grep -n "reportAppSecretStatus(" -- '*.ts' ':!**/__tests__/**'` shows only the definition and `instrumentation.ts` (no other caller depends on the option)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(env): wire feature-aware derived-key warning at startup`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected back into this plan file (reflected back: isPaymentPairDerived returns false without logging when APP_SECRET rejected (avoids double rejection log); instrumentationLateWorkers.test.ts gains features mock)
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 5: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** afk
**Model:** opus
**Proof:** check: `npm run typecheck && npm test && npm run build` exits 0
**Invariant:** omitted (verification phase)
**Verification:** the Steps below
**Commit message:** `chore: final verification fixes` (only if the review requires changes)

**Overall success criteria:**

- Permission refusals on `apiHandler` routes return 403 `forbidden` with unchanged messages. Session rejections still return 401 `session_invalid` and sign the client out.
- The startup env report covers `ENABLED_INDUSTRIES` and the gmail, aiEmail and realtime feature rules, with files documented as covered. It uses a pure env lookup and never echoes values.
- No existing env issue is removed or reworded. The only new error is an unknown `ENABLED_INDUSTRIES` key in production.
- A boot logs exactly one derived-key warning whenever it logs one today.
- No `.env*`, lockfile or dependency changes: `git diff develop --stat -- package-lock.json '**/package.json' '.env*'` is empty.

**Steps:**

- [x] Every preceding phase's Steps, Verification and Phase review checkboxes are ticked in the plan file
- [x] Check gate (CLAUDE.md Testing: `npm run typecheck` + `npm test` + `npm run build`) passes; there is no e2e suite
- [x] End-to-end code review (opus) **green with zero blocking findings and zero nits**, covering:
  - the 401 contract
  - brand key equals `PUBLIC_HTTP_ERROR_BRAND_KEY`
  - no `process.env` read in the feature lookup
  - no env value in issue messages
  - existing rule files untouched apart from the `capabilities.ts` extraction
  - CLAUDE.md invariants
- [x] Any changes made in response to the final review reflected back into this plan file (final review r1: 6 missed Phase 3a ticks fixed in 05d91039; r2 green)
- [x] Overall success criteria met
- [x] `.ai/` knowledge base: none in this repo (no KB impact)
- [ ] Orchestrator (user) explicitly approved the merge

## Documentation

| Change | Documentation location |
|---|---|
| `ForbiddenError` (403 `forbidden`), refusal sites | `packages/web_auth/README.md` (~L65) |
| 403 producer listed next to `SessionRejectedError` | `packages/next-server/README.md` (~L82) |
| `ENABLED_INDUSTRIES` startup rule | `README.md` L440, "Startup env validation" (~L4199), env table (~L4421); `docs/new-poc.md` L66 |
| Feature-gated env rules, `deploymentFeaturesFromEnv`, additive-only rule, files rationale | `README.md` "Startup env validation" / "Extending" (~L4230) |
| Derived-key warning wired; `reportAppSecretStatus` option and boot sequence | `README.md` L447; `packages/helpers/README.md` L67-68 |

## Knowledge Base Impact

_None. There is no `.ai/` knowledge base in this repo; the timioo MCP reads code directly._

## Tests

| Phase | Kind | Behavior / scenario | Test file |
|---|---|---|---|
| Phase 1 | unit | `ForbiddenError` → 403 `forbidden` via the real next-server mapping; never `session_invalid`; `SessionRejectedError` still 401 | `packages/web_auth/src/__tests__/forbiddenError.test.ts` |
| Phase 1 | unit | the 5 refusal sites throw `ForbiddenError`; L154/L223 unchanged | `packages/web_auth/src/__tests__/guard.test.ts` |
| Phase 1 | unit-regression | session, middleware, error mapping, app routes | `packages/web_auth/src/__tests__/{sessionUser,authMiddleware,permissionWildcards,membershipCheck}.test.ts`, `packages/next-server/src/__tests__/{apiHandler,resolveErrorStatus,sanitizeDbError,middleware.compose}.test.ts`, `apps/base-app/src/__tests__/{adminBillingRoutes,adminWorkspacesRoute}.test.ts`, `newWorkspacePage.test.tsx` |
| Phase 2 | unit | unknown key → error in prod, warn otherwise; no value echoed | `apps/base-app/src/__tests__/env/industryRules.test.ts` |
| Phase 2 | unit-regression | baseline, report and instrumentation unchanged | `apps/base-app/src/__tests__/env/{schema,report,instrumentation}.test.ts`, `enabledIndustries.test.ts` |
| Phase 3a | unit | `feature-ai-email` + dedupe; `deploymentFeaturesFromEnv` pure, `null` on invalid | `apps/base-app/src/__tests__/env/featureRules.test.ts`, `industryFeatures.test.ts` |
| Phase 3a | unit | `{}` count 11 warnings; baseline clean | `apps/base-app/src/__tests__/env/schema.test.ts` |
| Phase 3a | unit-regression | existing rules and feature gate unchanged | `apps/base-app/src/__tests__/env/{capabilityRules,modeRules,knobRules,report,instrumentation}.test.ts`, `{featureGate,featureRouteInventory,industryConsumers,disabledIndustry,activeIndustriesSource,featureEnvRules}.test.ts` |
| Phase 3b | unit | `feature-gmail`, `feature-realtime` hint, files not duplicated, nothing suppressed | `apps/base-app/src/__tests__/env/featureRules.test.ts` |
| Phase 3b | unit | `{}` count 12 warnings | `apps/base-app/src/__tests__/env/schema.test.ts` |
| Phase 3b | unit-regression | gmail, storage and realtime output unchanged | `apps/base-app/src/__tests__/env/{capabilityRules,modeRules,report,instrumentation}.test.ts` |
| Phase 4 | unit | boot sequence (feature warning, then the report with the opt-out); env-pure warning; helpers option | `apps/base-app/src/__tests__/instrumentationAppSecretCheck.test.ts`, `featureEnvRules.test.ts`, `packages/helpers/src/__tests__/appSecrets.test.ts` |
| Phase 4 | unit-regression | instrumentation order | `apps/base-app/src/__tests__/env/instrumentation.test.ts`, `{instrumentationLateWorkers,instrumentationClientIpCheck}.test.ts` |

There is no e2e suite (CLAUDE.md Testing); every behavior is proven by vitest unit tests with DI or a mocked registry.

## Human Summary

- **What:**
  - Permission denials return a proper 403 instead of a 500, and the 401 "you're signed out" contract is untouched.
  - The startup env check learns which features the deployment enables. It reports a bad `ENABLED_INDUSTRIES` value, warns when Gmail or AI email is enabled but unconfigured, and hints when realtime is unused but its client driver is still on. Existing env warnings are never removed or reworded.
  - The derived-encryption-key warning names the features that depend on the key, still exactly once per boot.
- **How the phases connect:**
  1. 403 errors (independent, security).
  2. The `ENABLED_INDUSTRIES` rule.
  3. 3a adds a pure "env → enabled features" lookup and the AI rule; 3b adds the Gmail and realtime rules. Files is already fully covered by existing rules, so it gets none.
  4. The derived-key warning uses the same lookup at boot.
  5. Full verification.
- **Trade-offs:**
  - Feature rules only warn.
  - An unknown `ENABLED_INDUSTRIES` key now fails fast; it already crashed config loading at boot.
  - Deployments that enable Gmail or AI email without configuring them will see new warnings, which is intended.
  - The derived-key report gets an opt-out flag, so a boot never prints two derived-key warnings and never loses one.
