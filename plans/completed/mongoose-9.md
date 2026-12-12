# Plan: Upgrade to Mongoose 9 / MongoDB driver 7 (Dependabot #850, #854)

**Created:** 2026-12-12
**Branch:** `feat/mongoose-9` (worktree `H:/proyectos/web_template-wt/mongoose-9`, off `develop` @ `2da9f670`)
**Status:** in-progress (started 2026-12-12)

## Context

Dependabot critical alerts #850 / #854 (MongoDB driver SRV handling) are fixed only in `mongodb >= 7.8`. Mongoose 8 pins driver 6.x, so the fix requires Mongoose 9 (`mongoose@9.13.x` depends on `mongodb ~7.9`). The root `overrides.mongodb: "~6.22.0"` added for #848 (GHSA-77w5-j825-v4qm) is superseded by driver 7.9 and must be removed, or it will pin the vulnerable 6.x line.

Outcome: whole repo resolves exactly one `mongodb@7.9.x` / `bson@7.x`, `mongoose@9.13.x`; `npm audit` no longer reports #850/#854; behaviour, tenant scoping and both queue drivers (`bullmq`, `inline`) unchanged.

**Approach:** first land every forward-compatible change on Mongoose 8 (hooks without `next`, `returnDocument` instead of `new`), each proven green on the current version; then bump the dependency in one phase whose fallout is limited to types, test infra and the pipeline-update default.

## Risk: medium

## Breaking changes found (Mongoose 9 / driver 7) and their impact here

| # | Change | Hits in repo | Handled in |
|---|---|---|---|
| B1 | Pre-middleware `next` callback removed (async/sync hooks must return/throw) | 26 hooks with `next`: 24 in 20 `apps/base-app/src/data/models/*.model.ts` = 4 credential hooks (sync `pre("save")` + async `pre([updateOne,findOneAndUpdate,updateMany])` in each of `EmailIntegration` / `MerchantAccounts`) + 20 `pre("validate")` hooks in 18 files (18 async seqId hooks, 2 sync: `Expense.model.ts:82` parent check, `ShootSession.model.ts:194` aggregates); 2 in `packages/payments/src/__tests__/integration/` (`models.ts:263`, `mp-signature-rejection.test.ts:89`). `packages/db/utils/generatedModel.ts:198`, `AuditLog`, all `post` hooks already compliant. `Subscription.model.ts:132` has a commented-out `next` hook (dead text, ignored) | Phases 1, 2 |
| B2 | `new` / `returnOriginal` options deprecated in favour of `returnDocument` (v9 still maps them, with a deprecation warning, `lib/query.js:4055`) | 6 source hits in `packages/db` (`utils/seqId.ts:52`, `utils/rateLimitBuckets.ts:65`, `utils/recurringJobRuns.ts:45`, `utils/migrationRuns.ts:67`, `server/crud.ts:372,434`) + 2 test assertions (`utils/__tests__/rateLimitBuckets.test.ts:39`, `src/__tests__/incrementItemFieldInDb.test.ts:29`); no `returnOriginal` anywhere. Mongoose 8.24 already supports `returnDocument` | Phase 3 |
| B3 | Update pipelines (`updateOne(f, [ ... ])`) refused unless `updatePipeline: true`. Verified in `mongoose@9.13.4` `lib/query.js` `_update()` / `_findOneAndUpdate`: the `MongooseError` "Cannot pass an array to query updates unless the `updatePipeline` option is set." is thrown **synchronously when the query is built**, before any pre hook runs; with a per-query `{ updatePipeline: true }` opt-in the query is built and the credential pre hooks still run | No production use (searched `updateOne`/`updateMany`/`findOneAndUpdate` call sites; `rawUpdate` paths are typed as objects). `apps/base-app/src/__tests__/credentialUpdateEncryption.test.ts:103-119` build pipeline queries without a try → they would error outside the assertion | Phase 4 |
| B4 | Root override `mongodb ~6.22.0` + `packages/db` direct `mongodb ~6.22.0` would pin driver 6 / duplicate bson (ObjectId `instanceof` breakage across `import { ObjectId } from "mongodb"` in `packages/db/utils/helpers.ts`, `packages/db/server/crud.ts`, `packages/server-helpers/src/createLifecycle.ts`) | root `package.json`, `packages/db/package.json` | Phase 4 |
| B5 | `mongodb-memory-server@10` pulls driver 6 | `packages/test-utils/package.json` → `^12.0.0` (core 12.0.0 depends on `mongodb ^7.9.0`, Node >=20.19). **Its default mongod binary changes 7.0.24 → 8.3.16** (`resolveConfig.js` `DEFAULT_VERSION`), diverging from production `mongo:7.0.50` (`docker-compose.override.yml`) and forcing a new binary download. All memory-server users go through `packages/test-utils/src/db/setupTestDb.ts` (`MongoMemoryServer.create()`), incl. `apps/base-app/src/__tests__/industriesCrud.test.ts` in the **unit** suite | Phase 4 (A4) |
| B6 | TS: `create()`/`insertOne()` lose generic and take `Partial<RawDocType>`; `QueryFilter` stricter (ex-`FilterQuery`, not imported anywhere); `doc.id` typed `string` | unknown until typecheck; `Types` (59 files), `HydratedDocument` (4), `ClientSession` (3) imports | Phase 4 |
| B7 | `isValidObjectId(number)` / `new ObjectId(number)` now false/throw | `packages/db/server/crud.ts:561` (`mongoose.isValidObjectId`), inputs are strings | Phase 4 (verify only) |
| B8 | Driver 7: Node >= 20.19, server >= 4.2, removed `useNewUrlParser`/`useUnifiedTopology`, cursor default batchSize, `dropCollection` returns false | `.nvmrc` 22, docker `mongo:7.0.50`, `packages/db/utils/connection.ts` uses none of the removed options | Phase 4 (verify only) |
| B10 | TS: `Schema.pre` callback type is now `(this: T, opts?: Record<string, any>) => void \| Promise<void>` (`types/middlewares.d.ts:53`) | any missed `next()` call becomes a typecheck error on v9 (second safety net after the Phase 2 guard) | Phases 1, 2, 4 |
| B11 | `strictQuery` default stays `false` (`lib/schema.js:619`); `isNew`, `this.model`, `getUpdate`/`getFilter` in query middleware unchanged; `vi.mock("mongoose")` in `packages/db/utils/__tests__/connection.test.ts` mocks only `connect`/`connection` (version-independent) | none | — |
| B9 | Not used here (verified by research): `isAsync` hooks, `schema.path().caster`, `new Model(doc, true)`, `useDb({noListener})`, index `background`, UUID schema type, `doValidate`, callbacks on `.exec`/`doc.updateOne`, `FilterQuery`, `rawResult` | — | none |

## Assumptions (non-interactive; conservative picks)

- **A1** Keep Mongoose 9's default `updatePipeline: false` (no `mongoose.set`). Safe: no production code issues pipeline updates, and Mongoose refuses a default pipeline query before any hook runs (B3), so nothing reaches the DB unencrypted. The credential hooks' pipeline guard stays: it is still the only barrier for a caller that opts in per query with `{ updatePipeline: true }`. Test update (Phase 4): (a) default → building `model.updateOne(f, pipeline)` throws `/updatePipeline/` synchronously (assert with `expect(() => …).toThrow`); (b) `{ updatePipeline: true }` + each of the 3 credential pipelines → `exec()` rejects with "Pipeline updates cannot write credentials" (guard still proven); (c) `{ updatePipeline: true }` + `[{ $set: { status: "connected" } }]` → error (no DB) does not contain "credentials".
- **A2** Migrate `new: true` → `returnDocument: "after"` (and `new: false` → `"before"`) now, on Mongoose 8, rather than rely on the deprecated alias.
- **A3** Root `overrides.mongoose` bumped to `^9.13.4` (kept, not removed, to retain the single-copy guarantee); root `overrides.mongodb` kept at `~7.9.0` to prevent `packages/test-utils` `mongodb-memory-server` ^12.0.0 from resolving `mongodb@7.10.0` or higher; `packages/db` direct dep `mongodb` → `~7.9.0`. If `npm ls mongodb` still shows a 6.x copy after install, re-add the override as `~7.9.0` (record in plan) instead of 6.22.
- **A4** `mongodb-memory-server` → `^12.0.0`, with the mongod binary **pinned to `7.0.24`** in `setupTestDb.ts` (`MongoMemoryServer.create({ binary: { version: "7.0.24" } })`): matches the binary every suite uses today and production's 7.0 line, and avoids a new download. If MMS 12 refuses 7.0.24 on this platform, use the newest 7.0.x it accepts and record it here.
- **A5** `apps/base-app` phantom dependency on `mongoose` left as-is (out of scope).
- **A6** Hook error messages and `seqId` generation logic stay byte-identical; only the control flow (`next()` → return, `next(err)` → `throw`) changes.
- **A7** Production MongoDB (Atlas / docker `mongo:7.0`) is >= 4.2; no MONGODB-AWS / CR auth in use.
- **A8** `toCallbackError` (`apps/base-app/src/lib/mongooseCredentialHooks.ts`) is renamed `toError` (same body) since nothing feeds `next` any more; its 2 importers updated.
- **A9** Phase 3 is tagged opus: the option change touches recurring-job claims and rate-limit buckets (concurrency primitives shared by both queue drivers).

## Dependencies & Risks

- Phase order is load-bearing: Phases 1–3 must be green on Mongoose 8 before Phase 4 bumps. Phase 4 then only fails on genuine v9 deltas.
- Hook breakage risk: in Mongoose 9 a hook's first parameter is an options object, not a callback; a missed conversion makes `next()` throw `TypeError` (every save/update of that model fails) or, in a branch that never calls it, silently skips nothing but hides the bug. Mitigated by the static guard test (Phase 2) that fails on any `.pre(...function (next` in source.
- Credential encryption hooks are security-sensitive (encryption-at-rest of payment/email credentials) → opus.
- `findOneAndUpdate` option rename touches rate limiting and recurring-job claims (concurrency primitives used by both queue drivers) → same semantics required; existing claim/rate-limit tests are the proof.
- Lockfile churn: `npm install` regenerates `package-lock.json`; do not weaken `.npmrc` / `--ignore-scripts` settings (`.claude/rules/dependencies.md`). If install fails due to protections, stop and report.
- No e2e suite exists (CLAUDE.md Testing): proof = typecheck + `npm test` + `npm run build` + the three `test:integration` suites (mongodb-memory-server, real Mongo semantics). `.github/workflows/ci.yml` does not run `test:integration`, so executors run them locally every phase that lists them.
- Coverage gaps found in review (closed by new tests in this plan): no test exercised the seqId `pre("validate")` hooks or the credential `pre("save")` hooks; `apps/base-app` integration covers only `systemBootstrap`; `tenantWriteGuard` / `tenantScopedWrites` tests are mock-based (no real driver); `recurringJobRuns` and `getNextSeqId` have no real-Mongo test.
- `credentialUpdateEncryption.test.ts` relies on `model.collection.opts.bufferCommands = false` so `exec()` fails after the pre hooks; `mongoose@9.13.4` `lib/collection.js:286` still honours it.

## Phases

### Phase 0: Create worktree

Already done by the orchestrator: `H:/proyectos/web_template-wt/mongoose-9` on `feat/mongoose-9` off `develop` @ `2da9f670`, `npm ci` run. `/execute-prd` only verifies.

**Steps:**

- [x] Verify `git worktree list` shows the worktree on `feat/mongoose-9`; if missing, `git worktree add ../web_template-wt/mongoose-9 -b feat/mongoose-9 2da9f670` then `npm ci`

---

### Phase 1: Credential hooks without `next` (EmailIntegration, MerchantAccounts)

**Risk:** medium
**Mode:** afk
**Type:** security
**Model:** opus
**Success criteria:** Saving or updating an EmailIntegration / MerchantAccount still encrypts credentials, still refuses credential-touching pipeline updates with the same error, and still surfaces encryption failures as a rejected save/update with the same message — with hooks that no longer take `next` (works on Mongoose 8 and 9).
**Commit message:** `refactor(models): credential hooks throw instead of calling next`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/models/EmailIntegration.model.ts` | `pre("save", function (next))` (:63) → `function ()`, `return next(toCallbackError(error))` → `throw toError(error)`, trailing `next()` removed; `pre([updateOne,findOneAndUpdate,updateMany], async function (next))` (:94-96) → `async function ()`, both `return next(toCallbackError(error))` (:100, :147) → `throw toError(error)`, every `return next()` → `return` |
| modify | `apps/base-app/src/data/models/MerchantAccounts.model.ts` | same two hooks (:59, :94-96; error sites :86, :100, :225) |
| modify | `apps/base-app/src/lib/mongooseCredentialHooks.ts` | rename `toCallbackError` → `toError` (A8), doc comment "Normalises a thrown value to an `Error`"; header comment drops "`next(error)`" |
| modify | `apps/base-app/src/__tests__/credentialUpdateEncryption.test.ts` | add case: update `{ $set: { tenantId, credentials: {secret:"plain"} } }` with `PAYMENT_ENCRYPTION_KEY`/`SALT`/`APP_SECRET` all stubbed `""` → `exec()` rejects with "Missing encryption keys in environment variables" |
| create | `apps/base-app/src/__tests__/credentialSaveEncryption.test.ts` | `pre("save")` hooks of both models, same no-DB technique as the update test (`bufferCommands = false`, inspect the doc after the failed `save()`; fixtures satisfy required fields so validation passes) |

**Steps:**

- [x] Write the two new test files/cases first and run them on the unchanged hooks (must pass: they pin current behaviour)
- [x] Convert the 4 hooks; keep every log line, error message and branch order identical (A6)
- [x] `post([find, findOne, findOneAndUpdate])` decrypt hooks untouched (already no `next`)
- [x] Rename `toCallbackError` → `toError` and update its 2 importers

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/credentialSaveEncryption.test.ts` | save encrypts credentials with tenant key; save with no keys rejects with original message |
| modify | unit | `apps/base-app/src/__tests__/credentialUpdateEncryption.test.ts` | + missing-keys update rejects; existing: encrypt on update, refuse credential pipelines, no double-encrypt, APP_SECRET-derived keys |
| run | e2e-regression | full suite (`npm test`) | cross-cutting models |

**Proof:** green-green — `npx vitest run apps/base-app/src/__tests__/credentialUpdateEncryption.test.ts apps/base-app/src/__tests__/credentialSaveEncryption.test.ts` → pass on the pre-change hooks and after.
**Invariant:** a hook error rejects the operation with the original message and successful writes stay encrypted: save `{ tenantId: T, credentials: {secret:"plain"} }` with keys `"k"×64`/`"s"×32` → `doc.credentials` decrypts (tenant T) to `{secret:"plain"}` · save or update with all key env vars `""` → rejects with `"Missing encryption keys in environment variables"` · pipeline `[{ $set: { credentials: {secret:"plain"} } }]` → rejects with message containing `"Pipeline updates cannot write credentials"`.

**Verification:**

- [x] Tests above pass; `npm test`, `npm run typecheck` pass
- [x] `grep -nE "next\(|function \(next|toCallbackError" apps/base-app/src/data/models/{EmailIntegration,MerchantAccounts}.model.ts apps/base-app/src/lib/mongooseCredentialHooks.ts` → no hits

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `refactor(models): credential hooks throw instead of calling next`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (none for this phase)
- [x] Phase marked complete

---

### Phase 2: seqId / validation hooks without `next` + guard test

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** sonnet
**Success criteria:** Creating any seqId-bearing record (task, project, invoice, contact, …) still gets the next sequential `seqId` per tenant and category, and a seqId failure still rejects the create with `Failed to generate seqId for <x>: <msg>`; a guard test fails CI if any `.pre(` hook in source declares `next`.
**Commit message:** `refactor(models): async pre-validate hooks without next for mongoose 9`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/data/models/{Addon,AppliedAddon,AppliedDeliverable,AppliedExpense,AppliedPlan,Contact,Deliverable,Expense,FilterPreset,Interest,Invoice,Notification,Plans,Project,ShootSession,Task,UserPreferences,Weddings}.model.ts` | `async function (next) { try { …; next(); } catch (e) { next(new Error(msg)) } }` → `async function () { try { … } catch (e) { throw new Error(msg) } }`; sync hooks (Expense, ShootSession second hook) → drop param and trailing `next()`. Includes the 4 `.pre<HydratedDocument<…>>(` generics in Contact, Expense, Invoice, Plans |
| modify | `packages/payments/src/__tests__/integration/models.ts` | test model hook (~:263) same conversion |
| modify | `packages/payments/src/__tests__/integration/mp-signature-rejection.test.ts` | test hook (~:89) same conversion |
| create | `apps/base-app/src/__tests__/mongooseHooksNoNext.test.ts` | static guard: walks every `*.ts`/`*.tsx` under `apps/*/src` and `packages/*` (skipping `node_modules`, `dist`, `.next`); strips `/* */` and `//` comments first (so `Subscription.model.ts:132`'s commented hook is ignored); fails listing file:line for any `.pre(` / `.pre<…>(` whose handler's first param is named `next` (single- or multi-line declarations, e.g. the array form at `EmailIntegration.model.ts:94-96`) |
| create | `apps/base-app/src/__tests__/seqIdValidateHooks.test.ts` | unit, no DB: `vi.mock("@moix197/db")` with `getNextSeqId: vi.fn()`; runs `doc.validate()` on `Task` (plain async hook), `Expense` (generic `.pre<HydratedDocument<…>>` + sync parent check) and `ShootSession` (sync aggregates hook) |

18 model files exceed the ~8-file guideline; justified because it is one mechanical, identical transform reviewed by pattern, and splitting would leave the guard test unable to go green.

**Steps:**

- [x] Write `seqIdValidateHooks.test.ts` first and run it on the unchanged hooks (must pass)
- [x] Convert the 20 hooks in 18 model files + 2 payments test hooks; error message strings unchanged (A6). Sync hooks: `return next(new Error(m))` → `throw new Error(m)`, drop trailing `next()`
- [x] Write the guard test (regex on source text, `node:fs` + `node:path`, no Mongoose internals)
- [x] Confirm the guard test fails on the pre-change tree (`git stash` the model edits) and passes after

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/mongooseHooksNoNext.test.ts` | no `next` in any pre hook (red on old code) |
| create | unit | `apps/base-app/src/__tests__/seqIdValidateHooks.test.ts` | seqId assignment / preservation / error wrapping; sync validate hooks still reject and still compute |
| run | integration | `npm run test:integration -w packages/payments` | payments test models (converted hooks) on real Mongo |
| run | e2e-regression | full suite (`npm test`) | all models |

**Proof:** red-green — `npx vitest run apps/base-app/src/__tests__/mongooseHooksNoNext.test.ts` → fails before (lists the 20 base-app + 2 payments hooks left after Phase 1), passes after; green-green — `npx vitest run apps/base-app/src/__tests__/seqIdValidateHooks.test.ts` and `npm run test:integration -w packages/payments` pass before and after.
**Invariant:** validate hooks behave as before: new Task, `tenantId` set, no seqId, `getNextSeqId` resolves 5 → `seqId === 5` and called once with `category: "tasks"` · new Task with `seqId: 9` → stays 9, `getNextSeqId` not called · `getNextSeqId` rejects `new Error("boom")` → `validate()` rejects with `"Failed to generate seqId for task: boom"` · Expense with `parentModel` set and no `parent_id` → rejects with `"Both parentModel and parent_id are required together."`.

**Verification:**

- [x] `npm test`, `npm run typecheck`, `npm run test:integration -w packages/payments` pass
- [x] Guard test red on pre-change tree, green after

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `refactor(models): async pre-validate hooks without next for mongoose 9`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (none for this phase)
- [x] Phase marked complete

---

### Phase 3: `returnDocument` instead of `new` in `@moix197/db`

**Risk:** medium
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** seqId counters, rate-limit buckets, recurring-job claims, migration runs and `crud.ts` updates return the same document (post-update where `new: true`, pre-update where `new: false`) using the non-deprecated `returnDocument` option; claim-once and rate-limit behaviour unchanged for both queue drivers.
**Commit message:** `refactor(db): use returnDocument instead of deprecated new option`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/db/utils/seqId.ts` | `new: true` (:52) → `returnDocument: "after"` |
| modify | `packages/db/utils/rateLimitBuckets.ts` | `new: true` (:65) → `returnDocument: "after"` |
| modify | `packages/db/utils/recurringJobRuns.ts` | `new: false` (:45) → `returnDocument: "before"` |
| modify | `packages/db/utils/migrationRuns.ts` | `new: false` (:67) → `returnDocument: "before"` |
| modify | `packages/db/server/crud.ts` | :372 `new: false` → `"before"`; :434 `new: true` → `"after"` |
| modify | `packages/db/utils/__tests__/rateLimitBuckets.test.ts` (:39), `packages/db/src/__tests__/incrementItemFieldInDb.test.ts` (:29) | assertions expect `returnDocument: "after"` |
| create | `packages/db/src/__tests__/integration/returnDocument.integration.test.ts` | real Mongo (`setupTestDb`): `getNextSeqId`, `claimRecurringJobRun`, `findOneAndUpdateInDb`, `incrementItemFieldInDb` return values (test-local models with a `tenantId` path; `vi.mock` of `../../utils/connection` as in `generatedModel.integration.test.ts`) |

**Steps:**

- [x] Write `returnDocument.integration.test.ts` first; run on the unchanged code (must pass)
- [x] `grep -rnE "\bnew:\s*(true|false)|returnOriginal" packages apps --include=*.ts` (ignore `node_modules`) and convert every Mongoose call site (map `true`→`"after"`, `false`→`"before"`); ignore non-Mongoose objects
- [x] Update the 2 unit assertions to `expect.objectContaining({ returnDocument: "after" })`
- [x] Re-grep → zero Mongoose `new:` option hits

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| modify | unit | `packages/db/utils/__tests__/rateLimitBuckets.test.ts` | bucket upsert options |
| modify | unit | `packages/db/src/__tests__/incrementItemFieldInDb.test.ts` | increment options |
| create | integration | `packages/db/src/__tests__/integration/returnDocument.integration.test.ts` | pre/post-update return per call site on real Mongo |
| run | integration | `npm run test:integration -w packages/db` (incl. existing `rateLimitBuckets` / `migrationRuns` integration) | real-Mongo return shape |
| run | e2e-regression | full suite (`npm test`), incl. `packages/queue` (inline + bullmq) and `recurringJobRuns.test.ts` | claim-once per occurrence |

**Proof:** red-green — `npx vitest run packages/db/utils/__tests__/rateLimitBuckets.test.ts packages/db/src/__tests__/incrementItemFieldInDb.test.ts` → updated assertions fail before the source change, pass after; green-green — `npm run test:integration -w packages/db` (incl. the new file) passes before and after.
**Invariant:** each call returns the same document as before: counter `{tenantId: T, category: "tasks", seq: 4}` → `getNextSeqId` returns 5; no counter → returns 1 · `claimRecurringJobRun` key `"k"`, occurrence `2026-01-01T00:00Z` → `true`; same again → `false`; occurrence `2026-01-02T00:00Z` → `true` · `findOneAndUpdateInDb` on `{status: "a"}` setting `status: "b"` → returns doc with `status: "a"` · `incrementItemFieldInDb` `attempts: 0`, amount 1 → returns doc with `attempts: 1`.

**Verification:**

- [x] `npm test`, `npm run typecheck`, `npm run test:integration -w packages/db` pass

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `refactor(db): use returnDocument instead of deprecated new option`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Review-driven changes reflected back into this plan file: outside-scope packages/db/utils/types.ts: FindOneAndUpdateOptions `new?` -> `returnDocument?` (reviewer approved; no callers pass `new`)
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/db/README.md` if it documents the option)
- [x] Phase marked complete

---

### Phase 4: Bump to mongoose 9.13 / mongodb 7.9 and fix fallout

**Risk:** high
**Mode:** afk
**Type:** backend
**Model:** opus
**Success criteria:** `npm ls mongodb mongoose bson` shows a single `mongodb@7.9.x`, `mongoose@9.13.x`, `bson@7.x`; `npm audit` no longer lists #850/#854 (or GHSA-77w5-j825-v4qm); typecheck, unit, build and all three integration suites pass; app behaviour, tenant scoping and both queue drivers unchanged.
**Commit message:** `fix(deps): upgrade to mongoose 9 / mongodb 7.9 (Dependabot #850, #854)`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `package.json` | `overrides.mongoose` → `^9.13.4`; `overrides.mongodb` kept at `~7.9.0` (MMS-core ^7.9.0 would otherwise nest 7.10.0) |
| modify | `packages/db/package.json` | `mongoose` → `^9.13.4`, `mongodb` → `~7.9.0` |
| modify | `packages/server-helpers/package.json` | `mongoose` → `^9.13.4` |
| modify | `packages/test-utils/package.json` | `mongoose` → `^9.13.4`, `mongodb-memory-server` → `^12.0.0` |
| modify | `packages/test-utils/src/db/setupTestDb.ts` | `MongoMemoryServer.create({ binary: { version: "7.0.24" } })` (A4) |
| modify | `packages/test-utils/README.md` | pinned mongod version and why |
| modify | `package-lock.json` | regenerated by `npm install` |
| create | `packages/db/src/__tests__/integration/driver7Compat.integration.test.ts` | written and run green on Mongoose 8 **before** the bump: tenant-scoped writes through `@moix197/db` crud on a real driver, single-bson `ObjectId` |
| modify | `apps/base-app/src/__tests__/credentialUpdateEncryption.test.ts` | pipeline cases per A1 (a)/(b)/(c) |
| modify | `packages/db/utils/__tests__/connection.test.ts` | not expected (mock is version-independent, B11); only if it breaks |
| modify | TS call sites flagged by `npm run typecheck` (B6) | minimal typing fixes; no behaviour change, no `any` |
| modify | `README.md` (root) | requirements: Node >= 20.19, MongoDB server >= 4.2, Mongoose 9 hook style (no `next`) |
| modify | `packages/db/README.md` | Mongoose 9 note; `returnDocument` |

If typecheck fallout touches > 8 files or > 2 packages beyond the above: stash the bump, land the typing fixes first as **Phase 3b** (`refactor(types): mongoose-9-compatible typings`, sonnet, green-green on Mongoose 8, written so they compile on both versions), then redo Phase 4. Record the split here.

**Steps:**

- [x] On Mongoose 8, write `driver7Compat.integration.test.ts` and run `npm run test:integration -w packages/db` → green (baseline)
- [x] Edit the four `package.json` files; run `npm install` (no flag changes to `.npmrc` / scripts protections)
- [x] `npm ls mongodb mongoose bson mongodb-memory-server` → single 7.9.x / 9.13.x / 7.x; if a 6.x copy remains, add `overrides.mongodb: "~7.9.0"` and record it in A3
- [x] Pin the memory-server binary in `setupTestDb.ts` (A4)
- [x] `npm run typecheck`; fix B6/B10 errors minimally (prefer correct types over casts; casts only with a one-line why)
- [x] Update `credentialUpdateEncryption.test.ts` pipeline cases per A1: (a) default build throws synchronously, matched on `/updatePipeline/`; (b) `{ updatePipeline: true }` + the 3 credential pipelines → "Pipeline updates cannot write credentials"; (c) `{ updatePipeline: true }` + non-credential pipeline → error not containing "credentials"
- [x] Verify B7 (`isValidObjectId` only receives strings at `packages/db/server/crud.ts:561`) and B8 (`packages/db/utils/connection.ts` has no removed options) — no change expected
- [x] Run `npm test`, all three `test:integration` suites, `npm run build`, `npm audit`
- [x] Update root `README.md`, `packages/db/README.md`, `packages/test-utils/README.md`

File count exceeds the 3–4-file guideline; justified because a dependency flip is atomic (lockfile, overrides, typing fallout and the tests that change behaviour under v9 must land in one green commit).

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | integration | `packages/db/src/__tests__/integration/driver7Compat.integration.test.ts` | tenant-scoped writes and single bson on the real driver, green on v8 and v9 |
| modify | unit | `apps/base-app/src/__tests__/credentialUpdateEncryption.test.ts` | default pipeline refused before hooks; opted-in credential pipelines still refused by the hook |
| run | unit | `apps/base-app/src/__tests__/mongooseHooksNoNext.test.ts`, `seqIdValidateHooks.test.ts`, `credentialSaveEncryption.test.ts` | Phase 1/2 behaviour on v9 |
| run | integration | `npm run test:integration -w packages/db`, `-w packages/payments`, `-w apps/base-app` | real Mongo (memory-server 12, mongod 7.0.24) under driver 7: generated models, indexes, rate limits, migration runs, `returnDocument` call sites, payments lifecycles, system bootstrap |
| run | e2e-regression | full suite (`npm test`), incl. `packages/queue` (inline + bullmq) and `industriesCrud.test.ts` (memory server) | everything |

**Proof:** green-green — `npm run test:integration -w packages/db` (incl. `driver7Compat.integration.test.ts`) passes on v8 before the bump and on v9 after; check — `npm ls mongodb` → only `mongodb@7.9.x`; `npm audit --json` → no advisory for #850/#854/GHSA-77w5-j825-v4qm; `npm run typecheck && npm test && npm run build` → exit 0; three `test:integration` suites → exit 0.
**Invariant:** tenant scoping and identity intact under driver 7: docs `{tenantId: A, status: "x"}` and `{tenantId: B, status: "x"}`, `updateManyInDb` with filter `{ tenantId: A }` setting `status: "y"` → A's doc `"y"`, B's doc still `"x"` · `updateItemFromDb` on B's `_id` with tenant A in the filter → B's doc unchanged · `new (mongodb).ObjectId() instanceof mongoose.Types.ObjectId` → `true` · default `model.updateOne(f, [{ $set: { status: "connected" } }])` → throws `/updatePipeline/`.

**Verification:**

- [x] All commands in Proof pass
- [x] `git diff --stat` limited to the files above + typing fixes

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `fix(deps): upgrade to mongoose 9 / mongodb 7.9 (Dependabot #850, #854)`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected back into this plan file: ARBITER kept lockfile minimal (no dedupe); setupTestDb JSDoc fixed
- [x] Tests for this phase written and passing
- [x] Documentation updated (root README, `packages/db/README.md`, `packages/test-utils/README.md`)
- [x] Phase marked complete

---

### Phase 5: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** afk
**Model:** opus

**Overall success criteria:**

- Single `mongodb@7.9.x` / `mongoose@9.13.x` in the tree; `mongodb` 6.22 override gone; #850/#854 resolved in `npm audit`
- No pre hook takes `next`; seqId, credential encryption, rate limiting, recurring claims behave as before
- Tenant scoping intact; `inline` and `bullmq` queue drivers green

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] `npm run typecheck && npm test && npm run build` and all three `test:integration` suites pass (no e2e suite exists)
- [x] `npm ls mongodb mongoose bson` → single 7.9.x / 9.13.x / 7.x; `npm audit` → #850/#854/GHSA-77w5-j825-v4qm absent; root `overrides.mongodb` gone (or `~7.9.0` per A3)
- [x] End-to-end code review (opus) **green with zero blocking findings and zero nits** — cross-unit regressions and CLAUDE.md invariants checked
- [x] Any changes made in response to the final review reflected back into this plan file
- [x] Overall success criteria met
- [x] `.ai/` knowledge base: none in this repo (no KB impact)
- [ ] Orchestrator (user) explicitly approved the merge

**Phase review:**

- [x] All Steps checkboxes above ticked in the plan file
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Review-driven changes reflected back into this plan file
- [x] Tests pass and documentation updated (by prior phases)
- [x] Phase marked complete

## Documentation

| Change | Documentation location |
|---|---|
| Node >= 20.19, MongoDB >= 4.2, Mongoose 9 hook style | `README.md` (root) — Phase 4 |
| `returnDocument`, Mongoose 9 note | `packages/db/README.md` — Phase 4 |
| memory-server 12, mongod pinned to 7.0.24 | `packages/test-utils/README.md` — Phase 4 |

## Knowledge Base Impact

_None — no knowledge-base impact._ (Repo has no `.ai/`; architecture lives in the timioo MCP, unaffected.)

## Tests

| Phase | Kind | Behavior / scenario | Test file |
|---|---|---|---|
| Phase 1 | unit | credential encryption on update / missing keys / pipeline refusal unchanged | `apps/base-app/src/__tests__/credentialUpdateEncryption.test.ts` |
| Phase 1 | unit | credential encryption on save / missing keys | `apps/base-app/src/__tests__/credentialSaveEncryption.test.ts` |
| Phase 2 | unit | no pre hook declares `next` | `apps/base-app/src/__tests__/mongooseHooksNoNext.test.ts` |
| Phase 2 | unit | seqId assign / preserve / error wrap; sync validate hooks | `apps/base-app/src/__tests__/seqIdValidateHooks.test.ts` |
| Phase 2 | integration | payments test models with converted hooks | `packages/payments` `test:integration` |
| Phase 3 | unit | `returnDocument` options | `packages/db/utils/__tests__/rateLimitBuckets.test.ts`, `packages/db/src/__tests__/incrementItemFieldInDb.test.ts` |
| Phase 3 | integration | seqId counter, recurring claim-once, pre/post-update returns | `packages/db/src/__tests__/integration/returnDocument.integration.test.ts` |
| Phase 4 | integration | tenant-scoped writes + single bson on driver 7 | `packages/db/src/__tests__/integration/driver7Compat.integration.test.ts` |
| Phase 4 | unit | pipeline refused by default; opted-in credential pipeline refused by hook | `apps/base-app/src/__tests__/credentialUpdateEncryption.test.ts` |
| Phase 4 | integration | all real-Mongo paths on driver 7 | three `test:integration` suites |
| Phase 4 | e2e-regression | full suite | `npm test` |

## Human Summary

- **What/why:** Dependabot's critical MongoDB SRV alerts need driver 7.8+, which only Mongoose 9 supports. We upgrade Mongoose 8 → 9.13 and the driver 6.22 → 7.9, and drop the temporary 6.22 override.
- **How:** Phases 1–3 make the code Mongoose-9-ready while still on Mongoose 8 (hooks stop using `next`, `new: true` becomes `returnDocument: "after"`), each proven by existing tests plus a guard test. Phase 4 flips the versions, regenerates the lockfile, fixes type fallout and the one test affected by Mongoose 9 refusing pipeline updates by default.
- **End result:** same behaviour, clean audit, one MongoDB driver copy.
- **Trade-offs:** we keep Mongoose 9's stricter "no pipeline updates" default (nothing in production uses them); we keep the mongoose override (bumped) for single-copy safety; test MongoDB stays pinned to 7.0 (matches production) instead of the memory server's new 8.3 default. New tests pin seqId, credential-save and tenant-scoping behaviour that had no coverage before.
