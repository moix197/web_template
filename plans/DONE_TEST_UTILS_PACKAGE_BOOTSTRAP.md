# @moix197/test-utils Package Bootstrap - Implementation Tracker

## Status: DONE (as of 2026-04-09)

## Overview

Create a shared `@moix197/test-utils` package to house **domain-agnostic** testing infrastructure — DB harness, cross-cutting fixture factories (tenant/userTenant only), DI mock builders, generic scenario + IO primitives. This is the foundation that `TEST_PAYMENT_WEBHOOK_FIXTURES.md` and `TEST_PAYMENT_INTEGRATION.md` both depend on, and it must be reusable by ai-email, email-integrations, queue, server-helpers, and every future package without modification.

**Why a package:** Per CLAUDE.md, shared packages are the primary abstraction layer of the platform. Test infrastructure is no exception — the moment two packages duplicate a harness helper or a DB mock builder, the code belongs here.

**Scope discipline:** This package is **strictly domain-agnostic**. See §IMPORTANT: The Agnosticism Test below.

---

## IMPORTANT: Dependency Direction Rules

- `@moix197/test-utils` must **never** be imported from production code. Add it as a `devDependency` in every consumer package.
- The package must **not** import from `apps/base-app/`. Dependency direction is: apps consume packages, packages do not consume apps.
- Model types live in `apps/base-app/src/data/models/`, so the two cross-cutting fixture factories (`makeTenant`, `makeUserTenant`) define their own **minimal** local interfaces — IDs + `tenantId` + status only. Do NOT mirror every field of the real Mongoose model; that is how types drift. Import runtime enum values from `@moix197/helpers` (`statusTypes.ts`) so status strings never diverge from the real enums.
- If a test needs the full Mongoose document type, cast at the call site using the app's model type — don't pull the type into `test-utils`.

---

## IMPORTANT: The Agnosticism Test

Every item in this package must pass this question:

> **"Would this still make sense if the payments package did not exist?"**

Apply the same question to every other package (ai-email, email-integrations, queue, server-helpers). **If the item only makes sense for one domain, it does not belong here** — it belongs in that domain's own `packages/<pkg>/testing.ts` subpath export.

Concretely: anything named `makeInvoice`, `makeTransaction`, `makeSubscription`, `makePlan`, `makeDraft`, `makeEmail`, `makeIntegration`, `loadPaypalFixture`, or any other domain entity **must be rejected at review time**. There is a grep check for this in the verification plan.

**What this means practically:**

- Payment-domain factories + PayPal fixtures live in `packages/payments/testing.ts` — owned by `TEST_PAYMENT_WEBHOOK_FIXTURES.md` and `TEST_PAYMENT_INTEGRATION.md`, not this plan.
- ai-email / email-integrations / queue factories live in their respective packages when/if promoted.
- Status transition helpers are deferred entirely (no confirmed consumer, risk of encoding unverified domain rules).

---

## IMPORTANT: What Belongs Here vs In Each Package

**Belongs in `@moix197/test-utils`:**

- DB harness setup/teardown/clear
- Compound index verification helper (platform invariant: every model needs `tenantId` compound indexes)
- Cross-cutting factories: `makeTenant`, `makeUserTenant` only
- Generic scenario primitives: `seedTwoIsolatedTenants()`, higher-order `seedInTwoTenants(makeFn)`
- DI mock builders for `@moix197/db` functions (all 4: get/add/update/delete)
- Mock call-inspection helpers (`getLastCallArg`, `expectCalledWith`)
- Idempotency assertion helper (`expectIdempotent(fn, input, times)`) — generic, applies to any replay/retry pattern
- Generic IO primitive: `loadJsonFixture(dir, name)` — reads and parses any JSON file; no provider knowledge
- Shared test constants (stable test IDs, timestamps)

**Stays in each package's `testing.ts` subpath or `__tests__/`:**

- Domain factories (invoice, transaction, subscription, plan, draft, email, integration, etc.)
- Domain scenario builders (`seedTenantWithActivePlan`, `seedTenantWithPendingInvoice`, etc.)
- Provider-specific fixture loaders (PayPal, Stripe, Google Calendar, etc.)
- Package-specific mocks that don't generalize
- The tests themselves

**Rule of thumb:** don't front-load the abstraction. Leave things local until a second test copies them, then promote — and only if the promoted item still passes the agnosticism test.

---

## IMPORTANT: Export Strategy

Export via subpaths, not a single barrel:

- `@moix197/test-utils/db` — DB harness helpers + `verifyCompoundIndex`
- `@moix197/test-utils/fixtures` — tenant/userTenant factories + generic scenario primitives
- `@moix197/test-utils/mocks` — DI mock builders + call-inspection + `expectIdempotent`
- `@moix197/test-utils/io` — `loadJsonFixture(dir, name)` and other generic IO primitives

**No `./paypal` subpath. No `./status` subpath.** Those were removed during the scope review.

This keeps imports self-documenting and prevents accidental pulls of test-only code into bundles.

---

## Phase 1: Package Scaffolding

**Status:** COMPLETE

**Tasks:**

- [x] Create `packages/test-utils/` with `package.json` and `src/index.ts`
- [x] **Do NOT create a per-package `tsconfig.json`** — no other package in this monorepo has one; all inherit from the root. Adding one creates inconsistency and risks rootDir conflicts.
- [x] Set `"private": true`, `"type": "module"`, `"version": "0.0.1"` — match the existing `@moix197/helpers` / `@moix197/db` layout
- [x] Add to the workspace: confirm `packages/*` glob in root `package.json` picks it up (it should)
- [x] **Register in root `vitest.workspace.ts`** — if omitted, this package's smoke tests silently never run in `npm test`
- [x] Configure subpath exports in `package.json` (`./db`, `./fixtures`, `./mocks`, `./io`)
- [x] Add `mongodb-memory-server` as a regular dependency (consumers get it transitively; safe because package is `"private": true`)
- [x] Add `vitest`, `mongoose`, `@moix197/helpers` as dependencies
- [x] Match existing package conventions (check `@moix197/helpers` and `@moix197/db` for reference structure)

**Verification:**

- [x] `npm install` at repo root succeeds (the repo uses **npm@10.2.4**, not pnpm)
- [x] Package is resolvable via `@moix197/test-utils` from another package
- [x] Subpath imports work from a scratch consumer (e.g., `import { setupTestDb } from "@moix197/test-utils/db"`)
- [x] `npm test` at root picks up any smoke tests in `packages/test-utils/`

---

## Phase 2: DB Harness + Generic DB Helpers

**Status:** COMPLETE

**Tasks:**

- [x] `src/db/setupTestDb.ts` — exports `setupTestDb()` that boots `MongoMemoryServer`, connects mongoose, returns a handle
- [x] `src/db/teardownTestDb.ts` — exports `teardownTestDb(handle)` that disconnects mongoose and stops the server
- [x] `src/db/clearCollections.ts` — exports `clearCollections()` helper for between-test cleanup
- [x] `src/db/verifyCompoundIndex.ts` — exports `verifyCompoundIndex(model, fields: string[])` that reads `collection.indexInformation()` and asserts a compound index exists on the given field list. Required because CLAUDE.md mandates every new model has a `tenantId` + primary query compound index, and integration tests must prove those indexes exist.
- [x] Document the timer-cleanup order in a JSDoc on `teardownTestDb`: **if a test uses `vi.useFakeTimers()`, it MUST call `vi.useRealTimers()` BEFORE `teardownTestDb()`** — `mongodb-memory-server` teardown uses real timers internally and will hang otherwise. Also document in the README.
- [x] Handle Windows Defender first-run slowness gracefully (document in README, not code) — documented in `setupTestDb` JSDoc; README entry to land in Phase 6
- [x] Smoke test that boots the harness, writes a doc, reads it back, tears down

**Verification:**

- [x] Harness works on Windows without Docker or a local Mongo install
- [x] Startup time is acceptable after first-run binary download (~1s)
- [x] Teardown leaks zero processes
- [x] `verifyCompoundIndex` correctly identifies an existing compound index and correctly throws when the index is missing

---

## Phase 3: Core Platform Factories

**Status:** COMPLETE

**Target entities (MINIMAL cross-cutting set — ONLY these two):**

- [x] `makeTenant(overrides?)` — returns a valid tenant with `status: "active"` (from `LifecycleStatus` enum), industry, slug
- [x] `makeUserTenant(overrides?)` — requires `tenantId`, returns a valid membership with owner role by default

**No other factories in this phase.** `makeUser`, `makePlan`, `makeInvoice`, `makeTransaction`, `makeSubscription` are all intentionally excluded — they are domain-specific or premature. See §IMPORTANT: The Agnosticism Test.

**Rules:**

- Each factory returns a plain object matching a **minimal** local interface (IDs + `tenantId` + status only — do NOT mirror every Mongoose field)
- Status values come from `@moix197/helpers` imports, never hardcoded strings
- Every factory includes `tenantId` by default (CLAUDE.md invariant)
- Factories accept a `Partial<T>` override argument and deep-merge it
- Each factory has a smoke test asserting the default output has the expected shape and status value

**Verification:**

- [x] Both factories produce a non-throwing, tenant-scoped default object
- [x] Overrides correctly replace default values
- [x] No factory hardcodes a status string — all come from `@moix197/helpers`

---

## Phase 4: DI Mock Builders + Assertion Helpers

**Status:** COMPLETE

*This phase delivers immediate value to every existing test file in the repo (49 test files currently hand-roll `vi.fn()` mocks for DB functions).*

**Tasks:**

- [x] `src/mocks/makeDbMocks.ts` — exports `makeDbMocks()` returning typed `vi.fn()` wrappers for **all four** DB functions: `getDataFromDb`, `addItemToDb`, `updateItemFromDb`, `deleteItemFromDb`. Signatures must match `packages/db/server/crud.ts` exactly. *(Implemented via `import type { ... } from "@moix197/db/server"` so signature drift is a TypeScript error.)*
- [x] Each mock should accept an optional default return value
- [x] `resetDbMocks(mocks)` helper for `beforeEach`
- [x] `src/mocks/callInspection.ts` — exports `getLastCallArg(mock, index = 0)` and `expectCalledWith(mock, matcher)` helpers. These wrap Vitest's `mock.calls` array with clearer semantics, preventing brittle `mocks.addItemToDb.mock.calls[0][0].data` patterns from proliferating.
- [x] `src/mocks/expectIdempotent.ts` — exports `expectIdempotent(fn, input, times = 2)` which runs `fn(input)` N times and asserts the resulting mock call history equals a single invocation (i.e., no duplicate writes). Generic by design — applies to webhook replays, queue retries, email retries, or any at-least-once delivery pattern. *(Signature extended with an optional `{ writeMocks, times }` options bag — `writeMocks` is what makes the assertion concrete; without it the helper is a smoke check.)*

**Verification:**

- [x] An existing test file from any consumer package can be migrated to use `makeDbMocks()` without behavior change (proven by Phase 7 PoC on `processNotificationJob.test.ts`)
- [x] `expectIdempotent` correctly distinguishes between idempotent and non-idempotent functions
- [x] Call-inspection helpers work with both `expect.objectContaining()` matchers and raw values

---

## Phase 5: Generic Scenario + IO Primitives

**Status:** COMPLETE

**Tasks:**

- [x] `src/fixtures/seedTwoIsolatedTenants.ts` — exports `seedTwoIsolatedTenants(overridesA?, overridesB?)` that creates two independent tenants + their owner memberships, returns `{ tenantA, tenantB, userTenantA, userTenantB }`. Required for the tenant-isolation assertion pattern that `TEST_PAYMENT_INTEGRATION.md` mandates.
- [x] `src/fixtures/seedInTwoTenants.ts` — exports higher-order `seedInTwoTenants(makeFn, overridesA?, overridesB?)` that takes ANY factory and produces two tenant-isolated copies. Enables tenant-isolation tests for any domain without test-utils knowing what the domain is.
- [x] `src/io/loadJsonFixture.ts` — exports `loadJsonFixture(dir: string, name: string): unknown` that reads a JSON file from the given directory and returns the parsed payload. Throws a clear error when the file doesn't exist. Consumer packages wrap this with their own provider-specific loaders in their own `testing.ts` subpath — test-utils never knows about providers.
- [x] Smoke tests for all three

**Verification:**

- [x] `seedTwoIsolatedTenants` produces two tenants with different `_id` values and both survive a round-trip through the real DB harness
- [x] `seedInTwoTenants(makeTenant)` correctly produces two tenant objects via the higher-order composition
- [x] `loadJsonFixture` throws a clear error when a file doesn't exist
- [x] `loadJsonFixture` returns `unknown` (not a fake-typed payload) — consumers narrow at the call site

---

## Phase 6: README

**Status:** COMPLETE

**Tasks:**

- [x] Write `packages/test-utils/README.md` covering:
  - [x] Purpose and scope — domain-agnostic test infrastructure only
  - [x] **The Agnosticism Test** as the contribution rule (copy from this plan's §IMPORTANT section)
  - [x] When to add things here vs keep them in a domain package's `testing.ts`
  - [x] Dependency direction rules (devDependency only, no imports from apps)
  - [x] Export subpaths and what each contains (`./db`, `./fixtures`, `./mocks`, `./io`)
  - [x] Quickstart: "how to write a unit test using test-utils"
  - [x] Quickstart: "how to write an integration test using test-utils"
  - [x] **Timer cleanup order** — `vi.useRealTimers()` MUST be called before `teardownTestDb()`
  - [x] **Drift risk warning** — local interfaces are intentionally minimal; if you need the full Mongoose shape, cast at the call site
  - [x] **MMS CI cache note** — `mongodb-memory-server` downloads a binary on cold install; document the cache path so CI doesn't redownload every run
  - [x] **Enforcement note** — the devDependency-only rule is convention; grep check in verification plan is the backstop
  - [x] Contribution rule: promote to test-utils only on the second duplication AND only if it passes the agnosticism test

**Verification:**

- [x] Another developer could onboard to the testing stack from the README alone
- [x] Agnosticism test is prominently documented

---

## Phase 7: Consumer Migration Proof-of-Concept

**Status:** COMPLETE

*Intentionally NOT a payments test — proves the package is domain-agnostic by demonstrating it on a non-payment consumer first.*

**Tasks:**

- [x] Migrate one existing test file in `packages/ai-email/src/__tests__/` OR `packages/server-helpers/src/__tests__/` to use `makeDbMocks()` + `makeTenant()` from test-utils — migrated `packages/server-helpers/src/__tests__/processNotificationJob.test.ts`
- [x] Document any friction points in the README — see README §"Migration PoC — processNotificationJob.test.ts"
- [x] Use this migration as the canonical example in the README quickstart

**Verification:**

- [x] Migrated test passes with identical behavior (all 9 cases green)
- [x] Migration reduced code duplication (~15 lines of ad-hoc `vi.fn()` + `mock.calls[0][0]` removed)
- [x] Choosing a non-payment consumer for the PoC confirms the package has no hidden payment dependencies

---

## Out of Scope — Tracked Elsewhere

The following items were **removed** from this plan during the agnostic-scope review. They are NOT part of the bootstrap:

| Removed item | New home | Tracked in |
|---|---|---|
| `makeUser()` factory | Deferred until a second consumer needs it | — |
| `makePlan`, `makeInvoice`, `makeTransaction`, `makeSubscription` | `packages/payments/testing.ts` | `TEST_PAYMENT_INTEGRATION.md` Phase 1 |
| `seedTenantWithActivePlan`, `seedTenantWithPendingInvoice` | `packages/payments/testing.ts` | `TEST_PAYMENT_INTEGRATION.md` Phase 1 |
| PayPal fixture loader (`loadPaypalFixture`, `listPaypalFixtures`, `./paypal` subpath, 10 JSON payloads) | `packages/payments/testing.ts` + `packages/payments/src/__tests__/paypal-fixtures/` | `TEST_PAYMENT_WEBHOOK_FIXTURES.md` Phase 0/1 |
| Status transition maps / `canTransition` / `expectTransition` | Deferred to a standalone plan when a real consumer emerges | — |
| ai-email / email-integrations / queue domain factories | Respective `packages/<pkg>/testing.ts` subpaths | Each package's future refactor |

---

## Verification — Agnosticism Check

Before this plan is considered done, run the following check to confirm no domain leakage crept in:

```
grep -ri "invoice\|transaction\|subscription\|paypal\|stripe\|draft\|email\|oauth\|calendar" packages/test-utils/src/
```

**Expected result: zero hits.** Any hit is domain leakage and must be relocated to the owning package before this plan can be marked done.

---

## Done When

- [x] All phases 1–7 complete
- [x] Package is importable via subpaths from another package
- [x] Agnosticism grep check returns zero hits
- [x] Non-payment migration PoC passes with identical behavior
- [x] `TEST_PAYMENT_WEBHOOK_FIXTURES.md` and `TEST_PAYMENT_INTEGRATION.md` can proceed without further test-utils scaffolding
- [x] README documents the agnosticism test as the contribution rule
