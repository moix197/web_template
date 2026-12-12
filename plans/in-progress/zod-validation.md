# Plan: Zod-backed validation (rule registry, per-config schemas, route body schemas)

**Created:** 2026-12-12
**Branch:** feat/zod-validation
**Status:** in-progress (started 2026-12-12)

## Context

`@moix197/validation` validates every config-driven write (server create/update/bulkCreate, lifecycle hooks, workers, seeds) and every `BasicForm` submit. It does this with a hand-written rule table: `validationsPerField` in `packages/validation/src/utils/formSubmission.ts` maps each rule name to a chain of leaf validators. There is no schema layer and no inferred types.

API routes guard their JSON bodies with hand-written checks (`typeof` / `isObjectIdString`) and `ctx.body as X` casts. Verified while planning: the routes in scope already reject non-string or non-ObjectId values before they reach a DB filter. This includes `auth/verify-otp`, whose checks live in `apps/base-app/src/lib/verifyOtp.ts`. So the body-schema phases are **behaviour-preserving consolidations**: they declare each body once as a Zod schema, drop the casts, and pin current behaviour with characterization tests. They do not close open holes.

Goal, in the user's order:

1. Re-implement each rule name as a Zod schema in one registry inside `@moix197/validation`. Configs keep string rule names (`validation: "text"`).
2. Generate a per-config Zod object schema from the config's fields, with type inference.
3. Keep the public API, the whitelist behaviour and the `{ err, name, result }` shape unchanged. Old-vs-new parity tests per rule come **before** switching.
4. Add Zod body schemas to API routes that validate ad hoc today.
5. (Optional) move the env kit onto Zod; retire the legacy bare-string rule format.

Research catalog (rule semantics, quirks, consumers): `plans/.research/zod-validation/rules.md`. Execution agents read it before each rule phase. The points that drive the design:

- **Engine semantics to preserve.**
  - `bulkValidate` iterates the rules, not the payload.
  - `required: false` + an empty value skips the field. `required: true` only means "run the chain"; it never checks presence.
  - Every validator in a chain runs, and each failing response object is pushed to `result[]` in chain order. Callers show `result[0].message`.
  - Unknown rule names and empty chains fail closed with `Missing validation rules for type "<x>"` (plus a `console.error`).
  - The select overlay (field `type` + array `options`) replaces the rule chain.
  - Messages are hard-coded English literals, and tests assert some of them.
- **Server path** (`validateValuesFromDataModelAndReturnOnlyValidOnes`) is a whitelist plus all-or-throw:
  - Unknown keys are silently stripped, and only provided fields are validated.
  - Dates are converted (tenant timezone) before validation; richText is sanitised after.
  - The "case C" quirk stays: top-level invalid + array sections valid silently drops the top level and returns the arrays.
  - Callers inject it as `validateValues` (server-helpers `createLifecycle`, queue `writeJobHistory`, observability `writeUserActivity`), so its signature must not change.
- **Client and server consumers.** `packages/forms` puts this package in client bundles: `BasicForm` → `validateFormAndLaunchActions`, plus per-keystroke leaf validators in `InputText` / `InputTextArea` / `InputMultiSelectSearchable` / `SimpleToggle`. Today `packages/validation/src` imports only `@moix197/helpers` (root, `src/configHelpers/readFormFields`, `src/sanitizeHtml`, `src/types/config/configFieldTypes`) and its own files. It must stay free of server-only imports (`@moix197/server-helpers`, `@moix197/db`, `mongoose`, any `*/server` path, `node:*`). Phase 2a adds a test guard for this.
- **Dependency direction.** `@moix197/helpers` owns `VALIDATION_RULE_NAMES` / `ValidationRuleName` / `FieldDef` and must not import `@moix197/validation` (today only comments mention it). The registry lives in validation and is checked against the helpers union.

### Decisions (taken while the user was unavailable; conservative defaults, see "Open questions")

| # | Decision | Rationale |
|---|---|---|
| D1 | **Strict parity.** Every rule reproduces today's output for every input, quirks included: loose typing (`text` passes numbers/`undefined`), the full error list in chain order, exact English messages, and legacy validators that **throw** (`letters`, `lettersAllowEmptyString`, `apiCredential`, `target`, `redeem`, `vesting`, `launch` rethrow the same `TypeError` from inside the check). Always-failing `paymentMethods`, all-or-throw and the case-C silent drop are kept too. | Existing configs and industries must behave exactly as today. Tightening happens in follow-ups, one rule at a time. |
| D2 | **Rule schemas use `zod/mini`.** Each rule is `z.unknown()` plus one check (`.check((ctx) => ...)`) that pushes one custom issue per failing legacy chain step. Route body schemas and env checks (server-only, in `apps/base-app`) use classic `zod`. | The registry reaches client bundles via `BasicForm`. Parity forces custom checks over `z.unknown()`, so classic's chainable API adds weight and no value. `zod/mini` is tree-shakable. Both entry points come from the same `zod@4.6.7` package, so there is no new dependency. The bundle delta is measured in Phase 1 (baseline) and Phase 2a (after). |
| D3 | **Dispatch adapter, one rule group at a time.** `validate()` keeps its signature and output. A rule name present in the registry runs the Zod schema, and its issues map to `result[]` (`{ err: true, message }` per issue, in order). Other names fall back to the legacy chain. Phase 5 removes the fallback once every name is ported. | Each rule phase is a vertical slice: live create/update/form-submit paths for that group go through Zod in the same phase that proves parity. |
| D4 | **Parity first, then switch, inside every rule phase.** Each phase has a table of `input → literal expected result[]` (or `throws TypeError`). The literals are run against the legacy chain first and must pass. Only then is the group registered (the live switch), and the same table is re-run against the Zod path. The harness asserts both columns against the same literal. A completeness test checks that every `VALIDATION_RULE_NAMES` entry is in the registry or in `NOT_YET_PORTED`, and that each registered name has a parity table. The allowlist is `[]` after Phase 5. | Satisfies "parity before switching" per rule. Literal expectations outlive any later legacy removal. |
| D5 | **`RuleContext` for non-1:1 rules** (introduced in Phase 3): `{ now: () => Date; env: () => { supabaseUrl?: string; imageBaseUrl?: string } }`. The default reproduces today's behaviour: `new Date()` at call time and `process.env.NEXT_PUBLIC_*` read at call time. Tests inject a fixed clock and env. | Time- and env-dependent rules become deterministic in tests without changing production behaviour. |
| D6 | **Route bodies: a per-route helper, not a `routeConfig.bodySchema` hook.** `parseRequestBody(schema, body, toError)` lives in `apps/base-app/src/lib/parseRequestBody.ts`. `toError(issue)` maps the **first** issue (by path) to the route's current `UserFacingError` options, and the helper returns the typed output. Routes whose current failure is a returned `{ err: true, message }` literal (`payments/capture`, `payments/subscription`) use `schema.safeParse` and return the same literal. | (a) `@moix197/next-server` is deliberately dependency-free (`RouteConfig` inlines types to avoid deps); a hook would force zod into it. (b) A hook would leave `ctx.body: unknown`, so handlers still cast, unless `RouteConfig` became generic through `customApiHandler` / `withCtxArity`. (c) Per-route error mapping keeps today's keys, args and status codes. (d) Parsing inside the handler runs after auth, so unauthenticated callers still get 401 first. |
| D7 | **Body schemas are characterizations.** Each schema lists every key the handler reads (default `z.object` strip mode) and reproduces today's acceptance exactly: the same coalescing (`id \|\| _id \|\| itemId`), the same tolerance (non-string `jobId` → `undefined`), the same check order and the same error per failing key. `tenantIdFrom` resolvers keep reading raw `ctx.body` (they already type-guard). Server tenant precedence is unchanged. Parsed bodies are never spread into queries. | Typed bodies with zero response drift. |
| D8 | **Out of scope.** The `InputText` per-keystroke map (where `text` means letters-only) is unchanged. Known bugs are recorded as Follow-ups, not fixed. | User invariant: behave exactly as today. |
| D9 | **Type inference uses declared intended types.** `RuleValueTypes` is an interface keyed by every `ValidationRuleName` (a missing key is a compile error), mapping each rule to its intended value type (`text` → `string`, `boolean` → `boolean \| "true" \| "false"`, ...). `InferCategoryValues<TConfig, TForm>` maps fields: dot names nest, `required: false` becomes optional, static select options become a literal union. Runtime stays looser for parity rules. This is documented, with one documented assertion at the generator boundary covered by `expectTypeOf` tests. | Useful types now. Making the runtime match the types is a follow-up. |
| D10 | **`validationsPerField` stays exported** (public API, goal 3). After Phase 5 the engine no longer reads it, and it is marked `@deprecated` in JSDoc. It also remains the parity oracle. Removing it is a follow-up. | Public API unchanged. |

### Rules not reproducible 1:1 as a pure static schema (strategy per rule)

| Rule / behaviour | Why not 1:1 | Strategy (Phase) |
|---|---|---|
| `launch` | Unsatisfiable (length-8 vs ISO length-10) + `Date.now()`; throws on nullish | Literal port of the chain inside one check using `ctx.now()`. Parity rows include the throw and "never passes" cases (3) |
| `end` | Time-dependent `new Date(v) > now` | Check with `ctx.now()`; tests use a fixed clock (3) |
| `vesting` | Reads sibling key `value.value`, time-dependent, unsatisfiable when active, throws on nullish | Literal port inside one check with `ctx.now()` (5) |
| `paymentMethods` | Empty chain, so it always fails through the engine's "missing rules" path | Registry entry `null` (sentinel). The adapter emits the exact `Missing validation rules for type "paymentMethods"` result and keeps the `console.error` (5) |
| `object` | Recursive depth/key/size checks, per-field `maxDepth`/`allowArrays`, key-interpolated messages | Factory `objectRule({ maxDepth, allowArrays })` wrapping a recursive check (port of `validateSafeObject`). First error only, same messages (4) |
| `fileObject` | URL allowlist reads `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_IMAGE_BASE_URL` at call time | `ctx.env()` called per parse, never at module load (4) |
| `richText` (server) | Sanitising mutates the value after validation | Validation-only rule. Sanitising stays a server-path post-step after a successful parse (4, 6) |
| `date` (server) | `convertStringDatesToDateObjects` turns strings into `Date` before validation, using the tenant timezone, for any `type: "date"` field | Rule validates as today. Conversion stays a pre-parse step, unchanged (3, 6) |
| select / multiselect overlay | Depends on field `type` + `options` (incl. runtime `resolveOptions`), not on the rule name | Factories `selectRule(options)` / `multiSelectRule(options)`, chosen by the adapter exactly where `validate()` chooses today. The boolean-option bug is reproduced (5) |
| Throwing validators | Exceptions, not `{err}` | Rethrown from inside the check. Phase 2a's first test proves Zod 4.6.7 propagates them (2a, 2b, 3, 5) |
| Loose typing | `text`, `name`, `relativeURL` accept non-strings / `undefined` | `z.unknown()` + checks that coerce exactly like the legacy `regex.test(String(v))` (2a, 2b) |
| Error output | All chain errors collected, first shown, fixed English, `object` interpolates key/depth | Custom issue `message` literals. The adapter maps issues 1:1 to `result[]`, compared with `toEqual` on whole response objects (2a) |

## Risk: high

The change sits under every write path and every form submit, and Phases 7–9 touch auth, invite and payment route boundaries.

## Dependencies & Risks

- **Dependency change (Phase 1, `hil`).** Add `zod@^4.6.7` to `packages/validation` and to `apps/base-app` (`web_template`). Justification per `.claude/rules/dependencies.md`:
  - **Why it is worth it.** Zod is the schema library the user asked for. Rebuilding schema parsing and type inference by hand is exactly what that rule says not to do.
  - **Reuse first.** Zod is already in the repo: `apps/mcp-server` depends on it, and the lockfile resolves a single hoisted `node_modules/zod@4.6.7`. No package of ours provides schemas.
  - **Maintenance.** Zod v4 is actively maintained, with frequent releases. The repo already took the 4.6.7 security fix (GHSA-mrhx-c7xc-m3w5, commit `800f68cf`).
  - **Transitive dependencies.** Zero. Zod has no runtime dependencies; Phase 1 confirms with `npm view zod@4.6.7 dependencies` → empty.
  - **Exact name and version.** The package is `zod` (no scope, not a look-alike such as `zod-js` / `zodd`). The range `^4.6.7` resolves to the same 4.6.7 already hoisted, so no new tarball is downloaded and only the workspace `dependencies` entries in `package-lock.json` change.
  - **Why both workspaces.** `@moix197/validation` imports `zod/mini` (registry). `apps/base-app` imports `zod` (route body schemas, env checks). Each workspace must declare what it imports.
  - **Why the root `overrides` entry is not enough.** `overrides` only forces the version of zod *when something already depends on it*; it declares no dependency. Importing zod from `packages/validation` or `apps/base-app` without declaring it would be a phantom dependency that works only because `apps/mcp-server` happens to hoist it. It would break if mcp-server dropped or moved zod, under `turbo prune` / Docker pruned installs that keep only declared dependencies, or with any non-hoisting installer.
  - **Install protections.** Unchanged. No `--ignore-scripts` or `.npmrc` changes; lockfile integrity is kept. Implementation agents may not edit dependencies or the lockfile. The user approves and runs the install.
- **Parity drift.** A rule could differ on some untested input. Mitigation: D4 tables must cover, for every rule, `""`, `"   "`, `undefined`, `null`, `[]`, `0`, `5`, `true`, `false`, `{}`, a passing string and a failing string. Comparison is `toEqual` on whole result objects. Full `npm test` runs every phase (≈14 importer test files, including the create/update/bulkCreate route tests).
- **Client bundle growth.** Measured with esbuild (Phase 1 baseline, Phase 2a after). If the gzip delta is over 8 kB, Phase 2a stops and reports (needs-user).
- **Throw propagation.** Zod v4 must propagate exceptions thrown inside checks. Phase 2a's first test proves this; the phase stops if it fails.
- **Server-only imports in the client graph.** Phase 2a adds `packages/validation/src/__tests__/clientSafeImports.test.ts`. It scans every non-test `.ts` under `packages/validation/src` and `packages/validation/index.ts`, and fails on imports matching `@moix197/(server-helpers|db)`, `mongoose`, `/server(['"/]|$)` or `^node:`. It runs in every later phase as part of `npm test`.
- **Order-sensitive.**
  - Rule phases run in order: 2a → 2b → 3 → 4 → 5 → 6.
  - Inside each rule phase: parity against legacy, then switch.
  - Phase 6 requires `NOT_YET_PORTED = []` and no fallback (done in Phase 5).
  - Route phases 7–9 depend only on Phase 1, but run after 6 to keep the run sequential.
- **Security-sensitive routes** (auth, invites, delete, payments, admin queue): opus. Characterization tests are written **before** each route edit and must pass on the pre-change code (green-green proof).
- **MCP server.** `apps/mcp-server/src/loaders/packageRegistry.ts` indexes this package's exports. Final Verification runs `npx vitest run apps/mcp-server` (from the root; the turbo form is broken, pre-existing, see Follow-ups).

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

The worktree already exists at `H:/proyectos/web_template-wt/zod-validation` on `feat/zod-validation` (created for planning). `/execute-prd` verifies it instead of re-creating it.

**Steps:**

- [x] Run `git worktree add ../web_template-wt/zod-validation -b feat/zod-validation develop` (skip if `git worktree list` already shows it), then `npm ci` inside it
- [x] Verify worktree is active and on the correct branch (`git worktree list`)

---

### Phase 1: Approve and install zod for validation + base-app; record bundle baseline

**Risk:** low
**Mode:** hil
**Type:** config
**Model:** haiku
**Success criteria:** `zod` is a declared dependency of `@moix197/validation` and `web_template`; `npm ls zod` shows exactly one `zod@4.6.7`; `npm ci` and typecheck are clean; the client-bundle baseline for `@moix197/validation` is recorded in this plan.
**Commit message:** `chore(deps): declare zod in @moix197/validation and base-app`
**Proof:** manual (hil) — `npm ls zod` → exactly one `zod@4.6.7`; `npm ci` + `npm run typecheck` exit 0.
**Invariant:** lockfile diff touches only the two workspace `dependencies` blocks; no new `node_modules/*` package entries; `.npmrc` and install protections untouched.

Infra-only phase, the single allowed one. Adding a dependency is a gate that agents may not perform, and the phase has no runtime surface.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/validation/package.json` | `"zod": "^4.6.7"` in `dependencies` |
| modify | `apps/base-app/package.json` | `"zod": "^4.6.7"` in `dependencies` |
| modify | `package-lock.json` | workspace `dependencies` entries only (no new package entries) |

**Steps:**

- [x] User reviews the justification in "Dependencies & Risks" and approves
- [x] `npm view zod@4.6.7 dependencies` → empty (zero transitive dependencies)
- [x] User runs `npm install zod@^4.6.7 -w @moix197/validation -w web_template`
- [x] `npm ls zod` → one `zod@4.6.7` (deduped). The lockfile diff touches only the two workspace `dependencies` blocks.
- [x] Record the baseline with output in a scratch dir outside the repo: `npx esbuild packages/validation/index.ts --bundle --minify --format=esm --platform=browser --outfile=<scratch>/validation.client.js`, then the gzip byte count. If the barrel fails to bundle, use the narrowest entry that bundles and record that exact command. **Baseline command + bytes:** the plain barrel fails (`@moix197/helpers` pulls `node:crypto`/`crypto`), so workspace packages and react are external and zod stays bundled: `npx esbuild packages/validation/index.ts --bundle --minify --format=esm --platform=browser --external:@moix197/* --external:react --outfile=<scratch>/validation.client.js`, then `gzip -9 -c <scratch>/validation.client.js | wc -c` → **5140 bytes** (2026-12-12, at `de02a2b8`). Later phases re-run this exact command; never add `--external:zod`.

No automated tests: justified because this is pure dependency declaration with no behaviour (`npm ci` + typecheck cover it).

**Verification:**

- [x] `npm ci` exit 0; `npm run typecheck` exit 0
- [x] Baseline recorded above

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `chore(deps): declare zod in @moix197/validation and base-app`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Any review-driven changes reflected back into this plan file
- [x] No-tests justification accepted
- [x] Documentation updated (n/a)
- [x] Phase marked complete

---

### Phase 2a: Registry + adapter; text-family rules validated by Zod

**Risk:** high
**Mode:** afk
**Type:** typescript
**Model:** opus
**Success criteria:** Creating or updating an item, or submitting a `BasicForm`, with fields that use `text`, `textAllowEmptyString`, `logo`, `accountName`, `title`, `content`, `tiers`, `vault`, `type`, `teamId` or `vaultId` runs through Zod with identical `result[]` and messages. The client-safety guard and the registry completeness test are in place.
**Commit message:** `feat(validation): zod rule registry with text-family rules`

Opus: this phase sets the pattern every later rule phase copies (mini check API, issue mapping, throw propagation, adapter placement inside the existing select/object branching).

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/validation/src/rules/registry.ts` | `ruleRegistry: Partial<Record<ValidationRuleName, RuleSchemaFactory \| null>>` (`zod/mini`) + `getRuleSchema(name)` |
| create | `packages/validation/src/rules/issuesToResult.ts` | `safeParse` issues → `{ err: true, message }[]` (order kept) |
| create | `packages/validation/src/rules/textRules.ts` | the 11 rules above; each pushes one issue per failing legacy step (`emptyString` then `ampleText`), same literals |
| modify | `packages/validation/src/utils/formSubmission.ts` | `validate()`: registry hit → Zod path (only in the plain-rule branch, after the object/select branches); else legacy chain |
| create | `packages/validation/src/__tests__/parity/parityHarness.ts` | `expectLegacy(rule, rows)` / `expectZod(rule, rows)` over literal `expected` |
| create | `packages/validation/src/__tests__/parity/textRules.parity.test.ts` | D4 input set × 11 rules, plus a zod/mini throw-propagation test |
| create | `packages/validation/src/__tests__/ruleRegistryCompleteness.test.ts` | registry ∪ `NOT_YET_PORTED` == `VALIDATION_RULE_NAMES`; each registered name has a parity table |
| create | `packages/validation/src/__tests__/clientSafeImports.test.ts` | server-only import guard (see Dependencies & Risks) |
| create | `packages/validation/README.md` | overview, registry, parity policy, client-safety rule, existing API list (unchanged) |

Nine files, over the ~8 guide. Accepted: the README and two small guard tests are low-review-cost, and splitting them off would leave a phase without its safety net.

**Steps:**

- [x] Read `plans/.research/zod-validation/rules.md` §2–4 and the legacy validators for this group
- [x] Gate test: a `zod/mini` check that throws `TypeError` propagates out of `safeParse`. If not, stop and report (D1 depends on it)
- [x] Write the parity tables and run them **against legacy only**; they must pass before any dispatch change
- [x] Implement `registry.ts`, `issuesToResult.ts`, `textRules.ts` (no `any`, no unchecked casts; registry keyed by `ValidationRuleName`)
- [x] Switch `validate()` dispatch for registered names; re-run the same tables against the Zod path
- [x] Add the completeness test (`NOT_YET_PORTED` = every name not in this group) and `clientSafeImports.test.ts`
- [x] Bundle check: re-run the Phase 1 command and record the delta here: `8067 B gz (+2927 B vs 5140 B baseline; Phase 1 command)`. Stop if over 8 kB gz (needs-user). Write the README.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/validation/src/__tests__/parity/textRules.parity.test.ts` | 11 rules, both paths, throw propagation |
| create | unit | `packages/validation/src/__tests__/ruleRegistryCompleteness.test.ts` | registry completeness |
| create | unit | `packages/validation/src/__tests__/clientSafeImports.test.ts` | no server-only imports |
| run | regression | full `npm test` | the 8 existing validation test files, create/update/bulkCreate route tests, forms tests |

No e2e suite exists (CLAUDE.md Testing: e2e deferred). The route-level vitest tests in `apps/base-app/src/__tests__` are the end-to-end proof and run unchanged.

**Proof:** red-green — `npx vitest run packages/validation/src/__tests__/parity/textRules.parity.test.ts packages/validation/src/__tests__/ruleRegistryCompleteness.test.ts packages/validation/src/__tests__/clientSafeImports.test.ts` → fails before (modules missing), passes after; full `npm test` green.
**Invariant:** the Zod path returns exactly the legacy `result[]`: `text` `""` → `[{err:true,message:"value is empty"}]` · `text` `"<b>"` → `[{err:true,message:"HTML tags and backticks are not allowed"}]` · `text` `5` → `[]` · `textAllowEmptyString` `""` → `[]`.

**Verification:**

- [x] `npm test`, `npm run typecheck`, `npx turbo run lint --filter=@moix197/validation` exit 0
- [x] `npx turbo run build --filter=web_template` exit 0
- [x] Bundle delta recorded and ≤ 8 kB gz

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(validation): zod rule registry with text-family rules`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Any review-driven changes reflected back into this plan file (deviations accepted by reviewer: chainRule reuses legacy leaf validators (exact parity incl. throws); types moved to rules/ruleSchema.ts to avoid an import cycle; table data in parity/textRules.table.ts)
- [x] Tests written and passing
- [x] Documentation updated (`packages/validation/README.md`)
- [x] Phase marked complete

---

### Phase 2b: Identifier and contact rules validated by Zod

**Risk:** medium
**Mode:** afk
**Type:** typescript
**Model:** sonnet
**Success criteria:** Writes and form submits with `email`, `name`, `relativeURL`, `letters`, `lettersAllowEmptyString`, `apiCredential`, `objectId` and `status` run through Zod with identical results, including the `TypeError` thrown today by `letters` / `lettersAllowEmptyString` / `apiCredential` on non-strings.
**Commit message:** `feat(validation): port identifier and contact rules to zod`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/validation/src/rules/identifierRules.ts` | the 8 rules (custom email regex, not `z.email()`; ObjectId = 24 hex or falsy as today) |
| modify | `packages/validation/src/rules/registry.ts` | register group |
| create | `packages/validation/src/__tests__/parity/identifierRules.parity.test.ts` | D4 input set + rule-specific rows |
| modify | `packages/validation/src/__tests__/ruleRegistryCompleteness.test.ts` | shrink `NOT_YET_PORTED` |
| modify | `packages/validation/README.md` | rule list |

**Steps:**

- [x] Parity tables pass against legacy first
- [x] Implement and register; same tables pass against Zod
- [x] Update the README

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/validation/src/__tests__/parity/identifierRules.parity.test.ts` | 8 rules, both paths |
| run | regression | full `npm test` | `validators.test.ts`, route tests (invites, merchant accounts) |

**Proof:** red-green — `npx vitest run packages/validation/src/__tests__/parity/identifierRules.parity.test.ts packages/validation/src/__tests__/ruleRegistryCompleteness.test.ts` → the Zod column fails before (not registered), passes after.
**Invariant:** every chain error in order, throws kept: `letters` `""` → `[{err:true,message:"value is empty"},{err:true,message:"Only letters, spaces, hyphens, and apostrophes are allowed"}]` · `letters` `true` → throws `TypeError` · `objectId` `undefined` → `[]` · `email` `"a@b"` → `[{err:true,message:"please enter a valid email"}]`.

**Verification:**

- [x] `npm test`, `npm run typecheck`, lint (validation) exit 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(validation): port identifier and contact rules to zod`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Any review-driven changes reflected back into this plan file
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 3: Number, boolean and date rules validated by Zod

**Risk:** medium
**Mode:** afk
**Type:** typescript
**Model:** sonnet
**Success criteria:** Writes and form submits with `number`, `price`, `discount`, `totalAmount`, `amount`, `integer`, `parts`, `initialAmount`, `availableAmount`, `toBuyAmount`, `lockedAmount`, `boolean`, `date`, `end` and `launch` go through Zod with identical results. Time-dependent rules are deterministic under an injected clock (`RuleContext`, D5).
**Commit message:** `feat(validation): port number, boolean and date rules to zod`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/validation/src/rules/ruleContext.ts` | `RuleContext` + `defaultRuleContext` (D5) |
| create | `packages/validation/src/rules/numberRules.ts` | number family (no `z.coerce`; values never converted; `integer` accepts decimals as today) |
| create | `packages/validation/src/rules/dateRules.ts` | `boolean`, `date`, `end` (`ctx.now()`), `launch` (literal chain incl. throw and never-passes) |
| modify | `packages/validation/src/rules/registry.ts` | factories take `RuleContext`; register group |
| create | `packages/validation/src/__tests__/parity/numberDateRules.parity.test.ts` | tables; `vi.useFakeTimers()` for the legacy column, injected `now` for Zod |
| modify | `packages/validation/src/__tests__/ruleRegistryCompleteness.test.ts` | shrink allowlist |
| modify | `packages/validation/README.md` | rules + `RuleContext` |

**Steps:**

- [x] Parity tables pass against legacy first (fake timers)
- [x] Add `RuleContext`, implement, register; same tables pass against Zod
- [x] Leave `convertStringDatesToDateObjects` untouched (server pre-step); update the README

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/validation/src/__tests__/parity/numberDateRules.parity.test.ts` | 15 rules, fixed clock |
| run | regression | full `npm test` | `convertStringDatesToDateObjects.test.ts`, `validateBoolean.test.ts`, route tests |

**Proof:** red-green — `npx vitest run packages/validation/src/__tests__/parity/numberDateRules.parity.test.ts` → the Zod column fails before, passes after.
**Invariant:** numeric strings stay strings, and `""` handling differs by rule: `number` `""` → `[]` · `price` `""` → `[{err:true,message:"value is empty"}]` · `number` `"-1"` → `[{err:true,message:"only numbers and decimal point are allowed"}]` · `end` with `now = 2026-01-01T00:00:00Z`, value `"2025-12-31"` → `[{err:true,message:"the date cannot be set prior to today, please update and try again"}]`.

**Verification:**

- [x] `npm test`, `npm run typecheck`, lint (validation) exit 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(validation): port number, boolean and date rules to zod`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Any review-driven changes reflected back into this plan file
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 4: Structured rules (object, fileObject, mentionsArray, richText) validated by Zod

**Risk:** high
**Mode:** afk
**Type:** typescript
**Model:** opus
**Success criteria:** Fields using `object` (with per-field `maxDepth` / `allowArrays`), `fileObject`, `mentionsArray` and `richText` are validated by Zod with identical messages. This includes the key/depth-interpolated `object` messages and the env-dependent file URL allowlist. richText sanitising on write is unchanged.
**Commit message:** `feat(validation): port structured rules to zod`

Opus: security-relevant (prototype-pollution and Mongo-operator key blocking, file URL allowlist).

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/validation/src/rules/structuredRules.ts` | `objectRule({maxDepth, allowArrays})` (recursive port of `validateSafeObject`, first error only), `fileObject` (`ctx.env()` per parse), `mentionsArray`, `richText` (validation only) |
| modify | `packages/validation/src/rules/registry.ts` | register; factories receive per-field params |
| modify | `packages/validation/src/utils/formSubmission.ts` | `object` branch passes `maxDepth` / `allowArrays` to the factory |
| create | `packages/validation/src/__tests__/parity/structuredRules.parity.test.ts` | rows incl. `$where`, `__proto__` (via `JSON.parse`), `constructor`, depth 4, >10 KB, arrays on/off, env stubbed after import via `vi.stubEnv` |
| modify | `packages/validation/src/__tests__/ruleRegistryCompleteness.test.ts` | shrink allowlist |
| modify | `packages/validation/README.md` | structured rules, env note |

**Steps:**

- [x] Parity tables pass against legacy first
- [x] Implement, register; the same tables pass against Zod
- [x] Add a test proving `fileObject` reads env at parse time (stub after import); update the README

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/validation/src/__tests__/parity/structuredRules.parity.test.ts` | 4 rules + object params |
| run | regression | full `npm test` | `fileObjectUrl.test.ts`, `richTextSanitize.test.ts`, `formSubmission.test.ts` (object limits), route tests |

**Proof:** red-green — `npx vitest run packages/validation/src/__tests__/parity/structuredRules.parity.test.ts` → the Zod column fails before, passes after.
**Invariant:** unsafe objects are rejected with the legacy first message: `{ $where: 1 }` → `[{err:true,message:'Invalid key "$where": MongoDB operators not allowed'}]` · `{ a: [1] }` with `allowArrays:true` → `[]` · `fileObject` `null` → `[]` · `fileObject` `{fileId:"f",name:"n",url:"http://x"}` with no storage env → one error (https-only literal from legacy).

**Verification:**

- [x] `npm test`, `npm run typecheck`, lint (validation) exit 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(validation): port structured rules to zod`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Any review-driven changes reflected back into this plan file
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 5: Select overlay and legacy rules on Zod; legacy fallback removed

**Risk:** medium
**Mode:** afk
**Type:** typescript
**Model:** sonnet
**Success criteria:**
- `select` / `searchableSelect` / `multiSearchableSelect` fields (static or resolver-supplied options) and the legacy names `paymentMethods`, `target`, `redeem` and `vesting` are validated through the registry with identical output, including `"Invalid option selected"`, the boolean-option quirk and the always-failing `paymentMethods`.
- `NOT_YET_PORTED` is `[]`. The engine no longer reads `validationsPerField` (it remains exported, `@deprecated`, D10).
- The registry `satisfies Record<ValidationRuleName, RuleSchemaFactory | null>` (compile-time completeness).

**Commit message:** `feat(validation): port select overlay and legacy rules to zod`

(Former Phase 6b, "retire legacy chain table", was merged in here. Once `validationsPerField` stays exported (D10), only the fallback removal and the `satisfies` remained, which is too thin for a separate review.)

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/validation/src/rules/selectRules.ts` | `selectRule(options)`, `multiSelectRule(options)` |
| create | `packages/validation/src/rules/legacyRules.ts` | `target`, `redeem`, `vesting` (literal ports, `ctx.now()`), `paymentMethods: null` sentinel |
| modify | `packages/validation/src/rules/registry.ts` | register; `satisfies` full record; sentinel handling |
| modify | `packages/validation/src/utils/formSubmission.ts` | overlay branches use factories; remove legacy-chain fallback; `@deprecated` JSDoc on `validationsPerField` |
| create | `packages/validation/src/__tests__/parity/selectLegacyRules.parity.test.ts` | rows incl. resolver options, string-options fallback, boolean options |
| modify | `packages/validation/src/__tests__/ruleRegistryCompleteness.test.ts` | allowlist removed |
| modify | `packages/helpers/src/types/config/configFieldTypes.ts` | comment only: names are checked against the registry |
| modify | `packages/validation/README.md` | overlay + legacy rules; `validationsPerField` deprecated |

**Steps:**

- [x] Parity tables pass against legacy first
- [x] Implement, register; the same tables pass against Zod
- [x] Remove the fallback branch; `satisfies` the full record. The unknown-name fail-closed path (`Missing validation rules for type "<x>"`) stays, with a test.
- [x] Update the README and the helpers comment

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/validation/src/__tests__/parity/selectLegacyRules.parity.test.ts` | overlay + 4 legacy rules + unknown name fail-closed |
| run | regression | full `npm test` | `createSelectValidator.test.ts`, `selectOptionsEnforcement.test.ts`, `generateWorkspaceInvite.test.ts`, route tests |

**Proof:** red-green — `npx vitest run packages/validation/src/__tests__/parity/selectLegacyRules.parity.test.ts packages/validation/src/__tests__/ruleRegistryCompleteness.test.ts` → fails before, passes after.
**Invariant:** the overlay matches the legacy whitelist exactly: options `["a","b"]`, value `"c"` → `[{err:true,message:"Invalid option selected"}]` · options `[{value:true,name:"Yes"}]`, value `true` → `[{err:true,message:"Invalid option selected"}]` (bug reproduced) · `paymentMethods` any value → `[{err:true,message:'Missing validation rules for type "paymentMethods"'}]` · rule `"nope"` → `[{err:true,message:'Missing validation rules for type "nope"'}]`.

**Verification:**

- [x] `npm test`, `npm run typecheck`, `npm run lint` exit 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(validation): port select overlay and legacy rules to zod`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Any review-driven changes reflected back into this plan file
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 6: Per-config Zod schema with type inference drives the server write path

**Risk:** high
**Mode:** afk
**Type:** typescript
**Model:** opus
**Success criteria:**
- `buildCategorySchema(config, { valueType, ctx })` returns a Zod object for a config's form: top-level fields with dot names nested, plus array sections with `_id` / `isActive` injection.
- `InferCategoryValues<typeof cfg, "create">` gives the typed values.
- `validateValuesFromDataModelAndReturnOnlyValidOnes` uses the schema internally. Unchanged: its signature, the whitelist, all-or-throw, the case-C drop, date pre-conversion, richText post-sanitising and the error text. All create/update/bulkCreate/hook callers behave as before.

**Commit message:** `feat(validation): generate per-config zod schemas for server writes`

Opus: cross-package boundary (injected `validateValues` in server-helpers, queue and observability) and the tenant write whitelist.

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/validation/src/schema/ruleValueTypes.ts` | `RuleValueTypes` interface (D9) |
| create | `packages/validation/src/schema/inferCategoryValues.ts` | type-level mapping (dot paths nested, `required:false` optional, option literal unions) |
| create | `packages/validation/src/schema/buildCategorySchema.ts` | generator (uses `readFormsDef`, registry, overlay factories); one documented assertion to `InferCategoryValues` |
| modify | `packages/validation/src/utils/validations.ts` | whitelist + per-section `safeParse` via the generated schema; `buildErrorMessageFromArray` fed the same `FieldValidationError[]` |
| create | `packages/validation/src/__tests__/buildCategorySchema.test.ts` | server-path matrix on literal fixture configs modelled on real ones (not imported from base-app) |
| create | `packages/validation/src/__tests__/inferCategoryValues.test.ts` | `expectTypeOf` inference |
| modify | `packages/validation/README.md` | `buildCategorySchema`, `InferCategoryValues` |

**Steps:**

- [x] Write the matrix tests against the current implementation first; they must pass on legacy internals
- [x] Implement the generator and types; switch the internals; the same tests pass
- [x] Keep the `validateValues` signature (incl. defaulted `valueType="update"`) compatible with the injection sites; no caller edits
- [x] Build output only from whitelisted keys (as `pickAllowed` does today); never spread the payload; `tenantId` is accepted only where it is whitelisted today
- [x] Export `buildCategorySchema` and `InferCategoryValues` from the barrel; update the README

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `packages/validation/src/__tests__/buildCategorySchema.test.ts` | generator + decision matrix A–D, dot names, sections, `isActive` toggle, date tz, richText sanitise |
| create | unit | `packages/validation/src/__tests__/inferCategoryValues.test.ts` | inferred types |
| run | regression | full `npm test` | `formSubmission.test.ts` whitelist matrix, `createLifecycle.test.ts`, queue/observability tests, all base-app route tests |

**Proof:** red-green — `npx vitest run packages/validation/src/__tests__/buildCategorySchema.test.ts packages/validation/src/__tests__/inferCategoryValues.test.ts` → fails before (generator missing; matrix cases already green on legacy via the barrel function), passes after; full `npm test` green.
**Invariant:** whitelist + all-or-throw unchanged. Config: fields `[{name:"title",validation:"text"}]`, section `items:[{name:"qty",validation:"number"}]`.

| Input | Result |
|---|---|
| `{title:"x",evil:1}` | `{title:"x"}` |
| `{title:""}` | throws; message contains `value is empty` |
| `{title:"", items:[{_id:"<24hex>",qty:"2"}]}` | `{items:[{_id:"<24hex>",qty:"2"}]}` (case-C drop) |
| `{evil:1}` | throws `No valid fields provided for update.` |

**Verification:**

- [x] `npm test`, `npm run typecheck`, `npm run lint` exit 0
- [x] `npm run build` and the Vercel build `VERCEL=1 QUEUE_DRIVER=inline NEXT_PUBLIC_REALTIME_DRIVER=none STORAGE_ENVIROMENT=supabase npx turbo run build --filter=web_template --force` exit 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(validation): generate per-config zod schemas for server writes`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Any review-driven changes reflected back into this plan file (fieldRule.ts extracted for internal reuse across validate/generateSchema; schema structure simplified per r1 nits)
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 7: Body schemas for the magic-link auth routes

**Risk:** high
**Mode:** afk
**Type:** security
**Model:** opus
**Success criteria:** `POST /api/auth/send-magic-link` and `POST /api/auth/verify-otp` read their bodies through Zod schemas via `parseRequestBody`. Every current response, error key and status for missing, non-string or operator-object fields is unchanged, and no DB access happens on a malformed body. Only one documented deviation: a JSON `null` body, a 500 `TypeError` today (destructuring `null`), becomes the field's 400 error.
**Commit message:** `feat(auth): zod body schemas for magic-link routes`

**Body inventory (verified in code):**

| Route | Key | Today | Schema (D7) |
|---|---|---|---|
| send-magic-link | `email` | `!rawEmail \|\| typeof !== "string"` → `UserFacingError({ key: "errors.emailRequired" })` (status default 400); then normalize + regex + length → `errors.invalidEmailFormat` | `z.string().min(1)` → `errors.emailRequired`; normalize/regex check stays in the handler, unchanged |
| send-magic-link | `callbackUrl` | `isSafeRelativePath(callbackUrl) ? callbackUrl : ""` (any type tolerated) | `z.unknown().optional()`; guard unchanged |
| verify-otp | `email` | `lib/verifyOtp.ts:133`: `!email \|\| typeof !== "string"` → `errors.emailRequired` 400 | `z.string().min(1)` → `errors.emailRequired` 400 |
| verify-otp | `otpCode` | `lib/verifyOtp.ts:140`: `!otpCode \|\| typeof !== "string"` → `errors.otpCodeRequired` 400 | `z.string().min(1)` → `errors.otpCodeRequired` 400 |

Order: email is checked before otpCode (schema key order = first issue). In verify-otp the parse runs **after** the session-secret check (500 `errors.serverConfigError` keeps precedence) and replaces nothing in `verifyOtpCode`: its own guards stay as defence in depth.

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/lib/parseRequestBody.ts` | `parseRequestBody(schema, body, toError: (issue) => UserFacingErrorOptions)`: first issue → `throw new UserFacingError(toError(issue))`; returns `z.output<S>` (classic `zod`) |
| modify | `apps/base-app/src/app/api/auth/send-magic-link/route.ts` | schema per inventory |
| modify | `apps/base-app/src/app/api/auth/verify-otp/route.ts` | schema per inventory, placed after the secret check |
| create | `apps/base-app/src/__tests__/parseRequestBody.test.ts` | helper unit tests |
| modify | `apps/base-app/src/__tests__/sendMagicLinkRoute.test.ts` | characterization rows (below) |
| modify | `apps/base-app/src/__tests__/verifyOtpRoute.test.ts` | characterization rows (below) |

**Steps:**

- [x] Add the characterization rows to both route tests and run them on the **pre-change** code; they must pass (null-body rows excepted, see deviation)
- [x] Implement the helper + schemas; the same rows pass; null-body rows now assert 400
- [x] Root `README.md`: API conventions, body schemas via `parseRequestBody` (D6/D7)

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| create | unit | `apps/base-app/src/__tests__/parseRequestBody.test.ts` | ok → typed output; failure → `UserFacingError` with mapped key/status, first issue wins |
| modify | integration (vitest route) | `apps/base-app/src/__tests__/sendMagicLinkRoute.test.ts` | `{email:{$ne:""}}` / `{}` → `errors.emailRequired`, `addItemToDb` not called; valid email → same success |
| modify | integration (vitest route) | `apps/base-app/src/__tests__/verifyOtpRoute.test.ts` | `{email:"a@b.co",otpCode:{$gt:""}}` → `errors.otpCodeRequired` 400, no token lookup |
| run | regression | `magicLinkRateLimit.test.ts`, `verifyOtp.test.ts`, full `npm test` | |

**Proof:** green-green (characterization) — `npx vitest run apps/base-app/src/__tests__/sendMagicLinkRoute.test.ts apps/base-app/src/__tests__/verifyOtpRoute.test.ts` → passes before and after (except the documented null-body rows); red-green for `apps/base-app/src/__tests__/parseRequestBody.test.ts` (helper missing before).
**Invariant:** responses unchanged, no DB access on malformed input: send-magic-link `{email:{$ne:""}}` → 400 `errors.emailRequired`, no write · verify-otp `{otpCode:"123456"}` → 400 `errors.emailRequired` · verify-otp `{email:"a@b.co",otpCode:{$gt:""}}` → 400 `errors.otpCodeRequired`, no lookup · send-magic-link body `null` → 400 `errors.emailRequired` (was 500).

**Verification:**

- [x] `npm test`, `npm run typecheck`, `npm run lint` exit 0
- [x] `npm run build` + the Vercel build exit 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(auth): zod body schemas for magic-link routes`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Any review-driven changes reflected back into this plan file
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 8: Body schemas for invite, delete and subscription-cancel routes

**Risk:** high
**Mode:** afk
**Type:** security
**Model:** opus
**Success criteria:** `acceptinvite` (replacing `parseAcceptInviteBody`), `delete` and `subscriptions/cancel-scheduled` read bodies through Zod schemas and drop their `ctx.body as X` / `as Record` casts in handlers. Every response is unchanged. `tenantIdFrom` resolvers and server-tenant precedence are untouched.
**Commit message:** `feat(api): zod body schemas for invite, delete and cancel routes`

**Body inventory (verified in code):**

| Route | Key | Today | Schema (D7) |
|---|---|---|---|
| acceptinvite | `token` | non-empty string else `errors.invalidId` 400 (`body ?? {}` tolerated) | `z.string().min(1)` |
| acceptinvite | `tenantId` | `isObjectIdString` else `errors.invalidId` 400 | `z.string().refine(isObjectIdString)`; both keys → `errors.invalidId` 400; `null` body → same 400 (`.nullish()` wrapper → `{}`) |
| delete | `category` | used for `assertWorkspaceWritable` (runs **first**) and config lookup; `permissionsFrom: "body.category"` already 400s when absent | `z.unknown()` passthrough to the same calls (no tightening; order kept) |
| delete | `id` / `_id` / `itemId` | `body.id \|\| body._id \|\| body.itemId`, then `isObjectIdString` else `errors.itemIdRequired` 400 | three `z.unknown().optional()` + coalesce in the handler, then the same check (or a schema transform reproducing `\|\|`) |
| delete | `activeTenant._id` | `tenantIdFrom` + `resolveTenantId(body.activeTenant, userTenant)` | `z.unknown().optional()`; resolver unchanged |
| cancel-scheduled | `subscriptionId` | `isObjectIdString(body?.subscriptionId)` else `errors.invalidId` 400 | `z.string().refine(isObjectIdString)` → `errors.invalidId` 400 |
| cancel-scheduled | `activeTenant._id` | `tenantIdFrom` only | not read by the handler; not in the schema |

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/acceptinvite/route.ts` | schema replaces `parseAcceptInviteBody` |
| modify | `apps/base-app/src/app/api/delete/route.ts` | schema; `assertWorkspaceWritable` still before the id check |
| modify | `apps/base-app/src/app/api/subscriptions/cancel-scheduled/route.ts` | schema |
| modify | `apps/base-app/src/__tests__/acceptInvite.test.ts` | characterization rows |
| modify | `apps/base-app/src/__tests__/cancelScheduledRoute.test.ts` | characterization rows |
| modify | `apps/base-app/src/__tests__/scopedItemWrites.test.ts` (imports the delete route) | characterization rows; if it doesn't fit, create `apps/base-app/src/__tests__/deleteRouteBody.test.ts` instead |

**Steps:**

- [x] Characterization rows first, green on the pre-change code
- [x] Implement the schemas; the same rows pass; handlers use parsed output only
- [x] Update the root README note

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| modify | integration (vitest route) | `apps/base-app/src/__tests__/acceptInvite.test.ts` | `{token:{},tenantId:"<24hex>"}`, `{token:"t",tenantId:"zz"}`, `null` → 400 `errors.invalidId` |
| modify | integration (vitest route) | `apps/base-app/src/__tests__/cancelScheduledRoute.test.ts` | `{subscriptionId:{$ne:null}}` → 400 `errors.invalidId`, no DB read |
| modify | integration (vitest route) | `apps/base-app/src/__tests__/scopedItemWrites.test.ts` | `{category:"x", id:{$ne:null}}` → 400 `errors.itemIdRequired`, no delete; `{_id:"<24hex>"}` coalescing |
| run | regression | `cancelScheduledTenantWrites.test.ts`, full `npm test` | |

**Proof:** green-green (characterization) — `npx vitest run apps/base-app/src/__tests__/acceptInvite.test.ts apps/base-app/src/__tests__/cancelScheduledRoute.test.ts apps/base-app/src/__tests__/scopedItemWrites.test.ts` → passes before and after.
**Invariant:** same responses, objects never reach filters: acceptinvite `{token:"t",tenantId:"zz"}` → 400 `errors.invalidId` · cancel-scheduled `{subscriptionId:{$ne:null}}` → 400 `errors.invalidId`, `getDataFromDb` not called · delete `{category:"c", id:"", _id:"<24hex>"}` → proceeds with `_id` (coalescing kept).

**Verification:**

- [x] `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` + the Vercel build exit 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(api): zod body schemas for invite, delete and cancel routes`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Any review-driven changes reflected back into this plan file
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 9: Body schemas for payment capture/subscription and admin queue actions

**Risk:** high
**Mode:** afk
**Type:** security
**Model:** opus
**Success criteria:** `payments/capture`, `payments/subscription` and `admin/queue/[action]` read bodies through Zod schemas with every response unchanged. No provider call or DB write happens on malformed input (as today).
**Commit message:** `feat(api): zod body schemas for payment and admin queue routes`

`admin/billing/actions/[action]` is **excluded**. Its body is validated per action inside `@moix197/payments` (`billingAdminActions.ts`: `requireObjectId`, `requireOneOf`, `parseManualPayment`, `reason`). Moving that to Zod would add zod to a third workspace and is cross-package (Follow-up).

**Body inventory (verified in code):**

| Route | Key | Today | Schema (D7) |
|---|---|---|---|
| capture | `orderId` | `typeof !== "string" \|\| !orderId` → **returns** `{ err: true, message: "orderId is required" }` | `z.string().min(1)` via `safeParse`; failure returns the same literal |
| capture | `activeTenant._id` | `tenantIdFrom` only | not in the handler schema |
| subscription | `newPlanId` | `!isObjectIdString` → returns `{ err: true, message: "A valid plan and merchant account id are required" }` | `z.string().refine(isObjectIdString)` |
| subscription | `merchantAccountId` | optional; if present must be ObjectId, else the same literal | `z.string().refine(isObjectIdString).optional()` (`undefined` only; `null` fails as today) |
| subscription | `activeTenant._id` | fallback in `String(ctx.tenantId ?? body.activeTenant._id)` + `tenantIdFrom` | `activeTenant: z.object({ _id: z.unknown() }).optional()`; fallback expression kept exactly (Follow-up to remove it) |
| admin/queue/[action] | path `action` | allowlist → `errors.invalidQueueAction` (args) 400, checked **before** the body | unchanged |
| admin/queue/[action] | body (invalid JSON) | `req.json().catch(() => ({}))` | unchanged |
| admin/queue/[action] | `confirm` | `!== true` → `errors.confirmationRequired` 400 | `z.literal(true)` → same key |
| admin/queue/[action] | `queueName` | non-string → `""` → allowlist → `errors.invalidQueueName` (args) 400 | `z.unknown()` + same allowlist check (keeps args) |
| admin/queue/[action] | `jobId` | non-string → `undefined` (tolerated); missing for retry/remove → `errors.jobIdRequired` 400 | `z.unknown().transform(v => typeof v === "string" ? v : undefined)` |

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/payments/capture/route.ts` | schema (`safeParse`, same literal) |
| modify | `apps/base-app/src/app/api/payments/subscription/route.ts` | schema (`safeParse`, same literal) |
| modify | `apps/base-app/src/app/api/admin/queue/[action]/route.ts` | schema; check order kept (action → confirm → queueName → jobId) |
| modify | `apps/base-app/src/__tests__/paymentRoutes.test.ts` | characterization rows for capture + subscription |
| create | `apps/base-app/src/__tests__/adminQueueActionRoute.test.ts` | characterization rows (no route test exists today) |

**Steps:**

- [x] Characterization rows first, green on the pre-change code
- [x] Implement the schemas; the same rows pass
- [x] Update the root README note

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| modify | integration (vitest route) | `apps/base-app/src/__tests__/paymentRoutes.test.ts` | capture `{orderId:{}}` → literal, provider not called; subscription `{newPlanId:"x"}` / `{newPlanId:"<24hex>",merchantAccountId:null}` → literal, no DB read |
| create | integration (vitest route) | `apps/base-app/src/__tests__/adminQueueActionRoute.test.ts` | confirm missing, bad queueName, non-string jobId on retry → keys above; `QueueManager` mocks not called |
| run | regression | full `npm test` | |

**Proof:** green-green (characterization) — `npx vitest run apps/base-app/src/__tests__/paymentRoutes.test.ts apps/base-app/src/__tests__/adminQueueActionRoute.test.ts` → passes before and after.
**Invariant:** no provider call or write on malformed input, same responses: capture `{orderId:{}}` → `{err:true,message:"orderId is required"}`, `capturePayment` not called · queue `retry` with `{confirm:true,queueName:"<valid>",jobId:5}` → 400 `errors.jobIdRequired` · queue `{confirm:"true"}` → 400 `errors.confirmationRequired`.

**Verification:**

- [x] `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` + the Vercel build exit 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `feat(api): zod body schemas for payment and admin queue routes`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 0; review rounds: 1)
- [x] Any review-driven changes reflected back into this plan file
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 10 (optional): Retire the legacy bare-string rule format

**Risk:** low
**Mode:** afk
**Type:** typescript
**Model:** haiku
**Success criteria:** `ValidationRules` is `Record<string, FieldValidationRule>`, and passing a bare string is a compile error. The bare-string branch in `validate()` is gone. No config changes (none use it).
**Commit message:** `refactor(validation): remove legacy bare-string rule format`

Haiku: a mechanical type narrowing plus conversion of 2 test sites. This narrows an exported type, so it is optional and listed in Open questions.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/validation/src/utils/formSubmission.ts` | type + branch removal |
| modify | `packages/validation/src/__tests__/formSubmission.test.ts` | lines ~44, ~134 to object form |
| modify | `packages/validation/README.md` | remove the format |

**Steps:**

- [x] Grep `apps packages` for bare-string `ValidationRules` usage. Expect only the 2 test sites; the `tenants.ts` / `Contact.model.ts` look-alikes are unrelated key maps.
- [x] Convert, remove, typecheck

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| modify | unit | `packages/validation/src/__tests__/formSubmission.test.ts` | object-form equivalents |
| run | regression | full `npm test` | |

**Proof:** green-green — `npx vitest run packages/validation` → passes before and after.
**Invariant:** object form `{validation, required: true}` equals the old bare-string semantics: `{x:{validation:"text",required:true}}` + `{x:""}` → `[{err:true,name:"x",result:[{err:true,message:"value is empty"}]}]` · `{x:"ok"}` → `[]`.

**Verification:**

- [x] `npm test`, `npm run typecheck`, `npm run lint` exit 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `refactor(validation): remove legacy bare-string rule format`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Any review-driven changes reflected back into this plan file (17 bare-string test rows converted to {validation, required:true} with the same expected values; added a @ts-expect-error type test; README needed no edit; commit 724ba2db accidentally carried the Phase 11 inventory plan line; crosscheck DISAGREE overruled as false alarm)
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 11 (optional): Env kit per-variable format checks on Zod

**Risk:** medium
**Mode:** afk
**Type:** typescript
**Model:** opus
**Success criteria:** The per-variable format checks inside `apps/base-app/src/config/env/rules/*.ts` (URLs, integers, enums, durations) use small Zod schemas through one `ruleKit.ts` helper. Unchanged: the `EnvRule` / `EnvIssue` engine, severities, variable-name-only issues (never values), rule ids and messages. The 9 env-related test files pass unchanged.
**Commit message:** `refactor(env): zod-backed format checks in env rules`

Opus: scope is partly open. The kit is a cross-variable diagnostics engine (warn/error by mode) that Zod doesn't model, so only leaf format checks move. If the inventory finds fewer than ~5 leaf format checks, skip the phase and record why (needs-user).

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/config/env/ruleKit.ts` | `matchesSchema(env, name, schema)` (classic `zod`, server-only) |
| modify | `apps/base-app/src/config/env/rules/knobs.ts`, `core.ts`, `modes.ts` | hand-written format parsing → schemas; messages identical |

**Steps:**

- [x] Inventory the leaf format checks across `rules/*.ts` and list them here: 10 found — knobs `int`, `number`, `intList`, `bool`, `cron`, `enum` (`knobs.ts`); `DB_CONN_STRING` mongodb URI and explicit session-secret min length (`core.ts`); `WS_SECRET` min length (`modes.ts`); `SYSTEM_TENANT_ID`/`SYSTEM_DEFAULT_PLAN_ID` ObjectId (`systemIds.ts`). Left as-is: presence/pairing and mode-equality checks (cross-variable, not formats); `ENABLED_INDUSTRIES` (owned by `parseEnabledIndustries`)
- [x] Port them and keep the messages. Confirm no value is ever placed in an issue.

**Tests:**

| Action | Kind | File | What it covers |
|---|---|---|---|
| run | regression | `apps/base-app/src/__tests__/env/*.test.ts`, `featureEnvRules.test.ts`, `instrumentation*.test.ts` | unchanged behaviour |

**Proof:** green-green — `npx vitest run apps/base-app/src/__tests__/env apps/base-app/src/__tests__/featureEnvRules.test.ts` → passes before and after.
**Invariant:** issues carry names only and keep their severity. The rows (one malformed integer knob, one malformed URL, one valid value) take their expected rule id, severity and names from the current tests; values must never appear in `message`.

**Verification:**

- [x] `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` + the Vercel build exit 0

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Changes committed: `refactor(env): zod-backed format checks in env rules`
- [x] Code review **green with zero blocking findings and zero nits** (fix rounds: 1; review rounds: 2)
- [x] Any review-driven changes reflected back into this plan file (systemIds.ts is outside the file table but inside the rules/*.ts criterion; README env note added)
- [x] Tests written and passing
- [x] Documentation updated
- [x] Phase marked complete

---

### Phase 12: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** afk
**Type:** mixed
**Model:** opus
**Proof:** green-green — full gate (typecheck, `npm test`, lint, `npm run build`, Vercel build, `npx vitest run apps/mcp-server`) passes on the branch head.
**Invariant:** every parity table and characterization test from Phases 2a–9 still passes unchanged; `clientSafeImports.test.ts` green; bundle delta within the Phase 2a bound.
**Commit message:** `chore(plan): complete zod-validation final verification`

**Overall success criteria:**

- Every rule name resolves to a Zod schema in one registry, and configs are unchanged. Parity tables with literal expected values cover every `VALIDATION_RULE_NAMES` entry. `validationsPerField` is still exported.
- Server writes and `BasicForm` submits produce the same results, messages and whitelist output as before. `buildCategorySchema` + `InferCategoryValues` are available.
- Routes from Phases 7–9 read typed bodies with unchanged responses (one documented null-body deviation). Server tenant still wins.
- `clientSafeImports.test.ts` passes. The client bundle delta stays within the Phase 2a bound.

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] `npm run typecheck`, `npm test`, `npm run lint`, `npm run build` and the Vercel build (`VERCEL=1 QUEUE_DRIVER=inline NEXT_PUBLIC_REALTIME_DRIVER=none STORAGE_ENVIROMENT=supabase npx turbo run build --filter=web_template --force`) pass; `npx vitest run apps/mcp-server` passes (export index)
- [x] Re-run the bundle measurement and record the delta vs the Phase 1 baseline
- [x] End-to-end code review (opus) **green with zero blocking findings and zero nits**: cross-unit regressions and CLAUDE.md invariants (tenant safety, no client data spread into queries, fail-closed validation, no server-only imports in client bundles)
- [x] Any changes made in response to the final review reflected back into this plan file
- [x] Overall success criteria met
- [x] `.ai/` knowledge base: none in this repo (no KB impact)
- [ ] Orchestrator (user) explicitly approved the merge

**Results (2026-12-12):**

- Gate at 74aad355: typecheck 27/27, lint 0 errors, 482 files / 10158 tests, payments integration 51 pass / 1 skipped, build and Vercel build ok.
- After the fix (230e088f): 483 files / 10160 tests, mcp-server 8 files / 55 tests, `npm run build` and Vercel build ok at HEAD.
- Bundle: 11765 B gz (+6625 B vs 5140 B baseline), under the 8 kB bound.
- Final review: r1 RED (1 blocking: MCP export index lost `validateSafeObject` / `OptionsResolver`; 2 nits); fix 1a1d31b5 plus plan fix 230e088f; r2 GREEN. Fix rounds 1, review rounds 2.

## Documentation

| Change | Documentation location |
|---|---|
| Rule registry, parity policy, client-safety rule, rule groups, `RuleContext`, `validationsPerField` deprecation | `packages/validation/README.md` (created 2a, updated 2b–6, 10) |
| `buildCategorySchema`, `InferCategoryValues` | `packages/validation/README.md` (API section, Phase 6) |
| `parseRequestBody` + body-schema convention (D6/D7) | root `README.md` API conventions (Phases 7–9) |
| Env kit format checks | root `README.md` env section, only if it documents parsing (Phase 11) |

## Knowledge Base Impact

_None. There is no `.ai/` knowledge base in this repo (CLAUDE.md). The timioo MCP export index is verified in Final Verification._

## Tests

| Phase | Kind | Behavior / scenario | Test file |
|---|---|---|---|
| 1 | none | dependency declaration (justified) | — |
| 2a | unit | text-family parity, throw propagation | `packages/validation/src/__tests__/parity/textRules.parity.test.ts` |
| 2a–5 | unit | registry completeness | `packages/validation/src/__tests__/ruleRegistryCompleteness.test.ts` |
| 2a–12 | unit | no server-only imports in validation | `packages/validation/src/__tests__/clientSafeImports.test.ts` |
| 2b | unit | identifier/contact parity | `packages/validation/src/__tests__/parity/identifierRules.parity.test.ts` |
| 3 | unit | number/boolean/date parity, fixed clock | `packages/validation/src/__tests__/parity/numberDateRules.parity.test.ts` |
| 4 | unit | structured parity, env stubs | `packages/validation/src/__tests__/parity/structuredRules.parity.test.ts` |
| 5 | unit | select overlay + legacy parity, fail-closed | `packages/validation/src/__tests__/parity/selectLegacyRules.parity.test.ts` |
| 6 | unit | generator + server-path matrix | `packages/validation/src/__tests__/buildCategorySchema.test.ts` |
| 6 | unit | type inference | `packages/validation/src/__tests__/inferCategoryValues.test.ts` |
| 7 | unit | `parseRequestBody` | `apps/base-app/src/__tests__/parseRequestBody.test.ts` |
| 7 | integration (route) | magic-link characterization | `sendMagicLinkRoute.test.ts`, `verifyOtpRoute.test.ts` |
| 8 | integration (route) | invite/delete/cancel characterization | `acceptInvite.test.ts`, `cancelScheduledRoute.test.ts`, `scopedItemWrites.test.ts` |
| 9 | integration (route) | capture/subscription/queue characterization | `paymentRoutes.test.ts`, `adminQueueActionRoute.test.ts` |
| 10 | unit | object-form rules only | `formSubmission.test.ts` |
| 11 | regression | env kit unchanged | `apps/base-app/src/__tests__/env/*.test.ts` |
| all | regression | full suite (no e2e suite exists) | `npm test` |

## Follow-ups (not in this plan)

- Nested dot-name values are not validated on the server path (pre-existing quirk, pinned by a Phase 6 test).
- `customPricing` boolean-option select (`applied_expenses.ts:302`, `applied_plans.ts:~376`) can never pass (string-only check). Fix in `selectRule`.
- Books `texteditor` `title` field uses `text`, so any HTML fails the `<` check. It should probably be `richText`.
- Convert throwing validators to issues. Tighten loose typing to match `RuleValueTypes`.
- `required: true` never checks presence. Decide whether creates should enforce it.
- Drop dead legacy rules (`launch`, `vesting`, `target`, `redeem`, `paymentMethods`) from `VALIDATION_RULE_NAMES`.
- Remove the deprecated `validationsPerField` export (public-API change).
- `admin/billing/actions/[action]` body validation lives in `@moix197/payments`. Moving it to Zod needs zod in payments.
- `payments/subscription`: drop the `body.activeTenant._id` fallback in `ctx.tenantId ?? body.activeTenant._id`.
- Remaining ad hoc routes: `getBulkData`, `admin/workspaces`.
- Pre-existing: `npx turbo run test --filter=mcp-server` (as written in CLAUDE.md) fails. The package is `@moix197/mcp-server`, and its `vitest run` loads the root `vitest.config.ts`, whose `test.projects` resolve against `apps/mcp-server/` ("non-existing apps/mcp-server/apps/base-app"). Use `npx vitest run apps/mcp-server` from the root until it is fixed.
- Localise validation messages via `@moix197/i18n`.
- richText blocklist misses bare `javascript:` hrefs (pinned by parity; sanitizeRichTextHtml is the real boundary); tighten with the throw/loose-typing follow-up.

## Open questions / needs-user

The plan runs on the recommended default for each question. Changing an answer changes the phases noted.

**User approval (2026-12-12, in chat):** the user approved the Phase 1 dependency `zod@^4.6.7` in `packages/validation` and `apps/base-app`, and every default Q1–Q8 below (strict parity, `zod/mini`, per-route helper, keep `validationsPerField` `@deprecated`, Phase 11 only if ≥5 leaf checks, loose runtime OK, run Phase 10, null body 500 → 400).

| # | Question | Default the plan assumes | Affects |
|---|---|---|---|
| Q1 | Keep strict parity incl. validators that **throw** and always-failing legacy rules, or turn throws into `{err}` issues now? | Strict parity (D1); conversion is a follow-up | 2a, 2b, 3, 5 |
| Q2 | `zod/mini` for the registry vs full `zod`? | `zod/mini` (D2); run stops if Phase 2a delta > 8 kB gz | 2a |
| Q3 | Per-route `parseRequestBody` vs a `routeConfig.bodySchema` middleware hook? | Per-route helper (D6) | 7–9 |
| Q4 | Remove the unused `validationsPerField` export? | No: kept, `@deprecated` (D10); removal is a follow-up | 5 |
| Q5 | Run optional Phase 11 (env kit on Zod)? | Run only if the inventory finds ≥ ~5 leaf format checks; otherwise skip and record | 11 |
| Q6 | Inferred types show intended types while runtime stays as loose as today: acceptable? | Yes (D9), documented | 6 |
| Q7 | Optional Phase 10 narrows the exported `ValidationRules` type: run it? | Run (no config uses bare strings) | 10 |
| Q8 | Accept the one route deviation: JSON `null` body on magic-link routes, 500 → 400? | Accept | 7 |

Research questions carried from the rule catalog (answered by default, confirm):

| Topic | Question | Default |
|---|---|---|
| Loose typing | `text` / `name` / `relativeURL` accept numbers/`undefined`; `z.string()` would reject existing payloads. Tighten? | Keep loose (parity); tighten per rule later |
| Legacy rules | `launch`, `vesting`, `target`, `redeem`, `paymentMethods` have 0 live uses (1 commented-out). Port or drop? | Port literally (parity); drop in a follow-up |
| English messages vs i18n keys | Messages are English literals asserted by tests. Move to `@moix197/i18n` keys? | Keep literals; i18n is a follow-up |
| All-or-throw + silent drop | Server path throws on any error but silently drops top-level fields when array sections are valid (case C). Keep? | Keep exactly (Phase 6 matrix pins it) |
| InputText per-keystroke map | `InputText` maps `text` → letters-only, unlike server `text`. Unify? | Out of scope, unchanged (D8) |

## Human Summary

- **What and why.** The hand-written validation rule table becomes a Zod-backed registry. Configs still name rules as strings. Each category config can generate a typed Zod schema. Routes that hand-check their JSON bodies declare them as Zod schemas.
- **How the phases connect.**
  - Phase 1 is a manual dependency approval. Zod is already in the repo; it gets declared where it is used.
  - Phases 2a–5 move rule groups onto Zod one at a time. Each group first proves fixed expected outputs against the old code, then the live dispatch switches to Zod. Forms and server writes stay identical throughout.
  - Phase 6 makes the server write path use generated per-config schemas, with inferred types.
  - Phases 7–9 move auth, invite/delete/cancel, payment and queue routes to typed body schemas. Characterization tests pin today's responses first.
  - Phases 10–11 are optional cleanups.
- **End result.** The same behaviour for every existing industry, one typed source of validation truth, and typed route inputs.
- **Trade-offs.**
  - Strict parity keeps known quirks; they are listed as follow-ups.
  - `zod/mini` keeps the client bundle small at the cost of a terser API.
  - Per-route parsing keeps `next-server` dependency-free and responses unchanged.
  - The old `validationsPerField` export stays so the public API doesn't change.
