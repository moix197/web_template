# Payment Integration Tests - Implementation Tracker

## Overview

Add real-DB integration tests for payment flows using `mongodb-memory-server`. These tests exercise the full stack — models, lifecycle hooks, compound indexes, and cross-model side effects — against a real (in-process, ephemeral) MongoDB instance.

**Purpose:** catch bugs that DI-mocked unit tests and fixture-driven handler tests cannot see, such as:

- Lifecycle hooks that silently fail to fire
- Compound indexes that accept writes they shouldn't
- Tenant isolation leaks across collections
- Cross-model side effects (e.g. subscription activation correctly unfreezing a tenant)

**Prerequisites:**

- `TEST_UTILS_PACKAGE_BOOTSTRAP.md` Phases 1–5 complete — scaffold + DB harness (including `verifyCompoundIndex`) + core tenant/userTenant factories + DI mocks + generic scenario primitives (`seedTwoIsolatedTenants`, `seedInTwoTenants`)
- `TEST_PAYMENT_WEBHOOK_FIXTURES.md` complete — including its Phase 0 which created `@moix197/payments/testing` and the PayPal fixture loader (so handler behavior is frozen before integration tests encode it)

**Note on scope shift:** Test-utils is strictly domain-agnostic. It does **not** contain payment-domain factories (`makePlan`, `makeInvoice`, `makeTransaction`, `makeSubscription`) or payment scenario builders (`seedTenantWithActivePlan`, `seedTenantWithPendingInvoice`). **This plan owns building those in `@moix197/payments/testing`** — see Phase 1 tasks below.

---

## IMPORTANT: Location Decision — Repo Root, Not Colocated

Integration tests live in `tests/integration/` at the repo root, **not** inside a package's `__tests__/` folder.

**Why repo-root:**

- Payment flows are inherently cross-package (touch `@moix197/payments`, `apps/base-app` models, lifecycle hooks in configs, `@moix197/server-helpers`). A package-local harness would need to reach across packages anyway.
- CLAUDE.md already hints at `tests/integration/` as the "future direction" target.
- Every future integration test effort (not just payments) should follow this pattern. Setting the precedent here matters.

**What this means practically:**

- New `tests/integration/` directory at repo root
- Its own `vitest.config.ts` scoped to this folder
- Its own `package.json` with a `test:integration` script
- `globalSetup` that boots `mongodb-memory-server` once per run
- Each test file gets a fresh DB state via `beforeEach` (clear collections, not restart server)

---

## IMPORTANT: Tests Must Use Real Models and Real Hooks

The point of integration tests is to exercise real behavior. Do **not** mock:

- `getDataFromDb`, `addItemToDb`, `updateItemFromDb` — use the real functions against the in-memory DB
- Lifecycle hooks (`beforeNew`, `afterNew`, `beforeUpdate`, `afterUpdate`) — let them fire
- Validation — let `validateValuesFromDataModelAndReturnOnlyValidOnes` run
- Mongoose models — connect to the real in-memory instance

**Do** mock:

- PayPal API calls (the tests exercise our handlers, not PayPal's servers)
- Email sending (`@moix197/mailer`) — assert the call was made, don't send mail
- External webhooks outbound — assert enqueued, don't fire
- Time — use `vi.useFakeTimers()` for anything that depends on `Date.now()`

---

## IMPORTANT: Tenant Isolation Must Be Verified In Every Test

Every integration test must assert that operations on Tenant A never produce writes in Tenant B's scope. This is the single most important invariant in a multi-tenant system and the one most likely to silently break.

Use the pattern:

1. Seed two tenants via `seedTwoIsolatedTenants()` from `@moix197/test-utils/fixtures` (returns `{ tenantA, tenantB, userTenantA, userTenantB }`)
2. Run the operation on tenant A
3. Assert tenant A's collection state is correct
4. **Assert tenant B's collection state is unchanged** — this is the critical line most test suites forget

---

## Phase 1: Harness Scaffolding + Payment Factories in @moix197/payments/testing

**Status:** NOT STARTED

*This phase has two parts. The first builds the payment-domain test infrastructure that test-utils does NOT own (factories + scenario builders for invoices/transactions/subscriptions/plans). The second wires up the repo-root integration harness that uses both test-utils and `@moix197/payments/testing`.*

**Part 1 — Payment factories in `@moix197/payments/testing`:**

- [ ] Ensure `@moix197/payments/testing` subpath export exists (may already be created by `TEST_PAYMENT_WEBHOOK_FIXTURES.md` Phase 0). If not, add `"./testing": "./testing.ts"` to `packages/payments/package.json`.
- [ ] Add payment-domain factories to `packages/payments/testing.ts`:
  - [ ] `makePlan(overrides?)` — returns a valid plan scoped to a tenant
  - [ ] `makeInvoice(overrides?)` — returns a valid invoice with `status` from `PaymentStatus` enum (`@moix197/helpers`), never a hardcoded string. Default: `"pending"`.
  - [ ] `makeTransaction(overrides?)` — returns a valid transaction with status from the enum
  - [ ] `makeSubscription(overrides?)` — returns a valid subscription with status from the enum
  - Each factory defines its own **minimal** local interface — IDs + `tenantId` + status only. Do NOT mirror the full Mongoose shape (drift risk per test-utils Phase 3 rule).
- [ ] Add payment scenario builders to the same module:
  - [ ] `seedTenantWithActivePlan()` — composes `makeTenant`/`makeUserTenant` from `@moix197/test-utils/fixtures` with local `makePlan` + `makeSubscription` (active)
  - [ ] `seedTenantWithPendingInvoice()` — composes `makeTenant`/`makeUserTenant` with local `makeInvoice` (pending, ready for capture)
- [ ] Add smoke tests in `packages/payments/src/__tests__/testing.test.ts` asserting each factory produces a valid default and each scenario builder wires up the composition correctly
- [ ] Ensure `@moix197/test-utils` is already in `packages/payments/package.json` devDependencies (may have been added by WEBHOOK_FIXTURES Phase 0)

**Part 2 — Repo-root integration harness:**

- [ ] Create `tests/integration/` at repo root
- [ ] Create `tests/integration/package.json` with `vitest`, `@moix197/test-utils`, **and `@moix197/payments`** as devDeps (the latter is new — required for payment factories; the `./testing` subpath used in this plan is exported by `packages/payments/package.json` under the same `@moix197/payments` workspace name, so installing the package makes the subpath reachable)
- [ ] Create `tests/integration/vitest.config.ts` with `globalSetup` pointing at a setup file
- [ ] Create `tests/integration/setup/globalSetup.ts` that calls `setupTestDb` from `@moix197/test-utils/db`
- [ ] Create `tests/integration/setup/globalTeardown.ts` that calls `teardownTestDb`. Document the timer-cleanup order: any test using `vi.useFakeTimers()` MUST call `vi.useRealTimers()` before teardown or MMS will hang.
- [ ] Add `test:integration` script to root `package.json` (or Turbo pipeline) that runs only this folder
- [ ] Add a smoke test (`tests/integration/smoke.test.ts`) that writes and reads a tenant via `makeTenant` from test-utils and verifies the harness works end-to-end

**Verification:**

- [ ] `npm run test:integration` runs and passes the smoke test (repo uses **npm@10.2.4**, not pnpm; note `npm run` — only `npm test`/`npm start` are special-cased to omit `run`, any other script name requires `npm run <name>`)
- [ ] Running twice in a row works (no leftover state)
- [ ] Test run is acceptably fast (single-digit seconds for smoke)
- [ ] `import { makePlan, seedTenantWithActivePlan } from "@moix197/payments/testing"` resolves from `tests/integration/`
- [ ] Payment factory smoke tests pass in `packages/payments/src/__tests__/testing.test.ts`

---

## Phase 2: Checkout → Capture Flow

**Status:** NOT STARTED

**Tasks:**

- [ ] `tests/integration/payments/checkout-capture.test.ts`
- [ ] Test: seed tenant via `seedTenantWithActivePlan()` from `@moix197/payments/testing` → create checkout session → receive `PAYMENT.CAPTURE.COMPLETED` webhook → assert invoice, transaction, subscription all in correct final states
- [ ] Test: capture failure path (`PAYMENT.CAPTURE.DENIED`) → assert invoice marked appropriately, no subscription activation, tenant not unfrozen
- [ ] Test: duplicate capture webhook → assert idempotency (no duplicate transaction record). Use `expectIdempotent` from `@moix197/test-utils/mocks` where applicable.
- [ ] Test: tenant isolation — seed two tenants via `seedTwoIsolatedTenants()` from `@moix197/test-utils/fixtures`, run the flow for Tenant A, assert Tenant B's collections are untouched

**Verification:**

- [ ] All tests pass
- [ ] Compound indexes on `tenantId + invoiceId` / `tenantId + transactionId` prevent cross-tenant leaks — verified with `verifyCompoundIndex(Invoice, ['tenantId', 'invoiceId'])` and `verifyCompoundIndex(Transaction, ['tenantId', 'transactionId'])` from `@moix197/test-utils/db`

---

## Phase 3: Subscription Lifecycle

**Status:** NOT STARTED

**Tasks:**

- [ ] `tests/integration/payments/subscription-lifecycle.test.ts`
- [ ] Test: `CREATED` → `ACTIVATED` → assert subscription state, tenant unfrozen, first invoice paid
- [ ] Test: `ACTIVATED` → `RENEWED` → assert new invoice + transaction created, old subscription still active
- [ ] Test: `ACTIVATED` → `PAYMENT.FAILED` → assert dunning state, tenant frozen after grace period (use `vi.useFakeTimers()`)
- [ ] Test: `ACTIVATED` → `CANCELLED` → assert scheduled cancellation (if current behavior) or immediate, whichever matches production
- [ ] Test: `CANCELLED` → `EXPIRED` → terminal state, tenant frozen
- [ ] Test: tenant isolation across all scenarios

**Verification:**

- [ ] All lifecycle transitions match production behavior
- [ ] Frozen timers correctly simulate grace period expiry

---

## Phase 4: Refund Flow

**Status:** NOT STARTED

**Tasks:**

- [ ] `tests/integration/payments/refund.test.ts`
- [ ] Test: successful capture → refund webhook → assert transaction voided, invoice refunded, subscription state appropriate
- [ ] Test: partial refund (if supported) → assert correct partial state
- [ ] Test: refund of already-refunded transaction → assert idempotency
- [ ] Test: tenant isolation

**Verification:**

- [ ] Refund correctly reverses the capture without affecting unrelated transactions in the same tenant

---

## Phase 5: Edge Cases and Safety Nets

**Status:** NOT STARTED

**Tasks:**

- [ ] Test: webhook arrives for a tenant that no longer exists → assert graceful failure, no orphan writes
- [ ] Test: webhook arrives for an invoice that doesn't exist → assert graceful failure
- [ ] Test: two concurrent captures for the same invoice → assert only one transaction created (tests idempotency under concurrency — may require `Promise.all`)
- [ ] Test: lifecycle hook throws mid-flow → assert the DB is in a consistent state (no half-written records)

**Verification:**

- [ ] Every edge case either passes or surfaces a real bug to fix before Phase 5

---

## Phase 6: Documentation and Template

**Status:** NOT STARTED

**Tasks:**

- [ ] Write `tests/integration/README.md` covering:
  - How to run integration tests locally
  - How the harness works (globalSetup, beforeEach cleanup pattern)
  - How to write a new integration test (step-by-step template)
  - What to mock and what not to mock
  - Tenant isolation requirement with example
  - Troubleshooting: Windows Defender first-run slowness, binary download, etc.
- [ ] Add a minimal "hello world" integration test template file that new tests can be copied from

**Verification:**

- [ ] Another developer can write a new integration test from the README alone
- [ ] Template file is referenced in the README

---

## Phase 7: CI Integration (Optional, Low Priority)

**Status:** NOT STARTED

**Tasks:**

- [ ] Add `test:integration` to CI pipeline
- [ ] Cache the `mongodb-memory-server` binary between runs to avoid download overhead
- [ ] Set reasonable timeout (integration tests are slower than unit tests — budget for it)
- [ ] Decide: run integration tests on every PR, or only on merges to `develop` / `main`? Recommendation: every PR for the payments folder, nightly for everything else, adjust based on flake rate.

**Verification:**

- [ ] CI runs the suite reliably
- [ ] Flake rate is zero over a week of runs before trusting it as a merge gate

---

## Done When

- [ ] Core payment flows (checkout, subscription lifecycle, refund) have integration coverage
- [ ] Every test asserts tenant isolation
- [ ] Every write operation has an idempotency assertion
- [ ] `tests/integration/README.md` documents the pattern for future integration tests
- [ ] Smoke test + full suite passes reliably
- [ ] Ready to execute Phase 5 of `GENERAL_STATUS_UPDATE.md` behind this safety net

---

## After This Plan — What Phase 5 Looks Like

With `TEST_UTILS_PACKAGE_BOOTSTRAP`, `TEST_PAYMENT_WEBHOOK_FIXTURES`, and `TEST_PAYMENT_INTEGRATION` complete, Phase 5 of `GENERAL_STATUS_UPDATE.md` becomes:

1. Run full suite on `develop` — green baseline
2. Rename `"completed"` → `"paid"` in `Transaction.model.ts` and sweep codebase
3. Apply `PaymentStatusValues` to Invoice, Transaction, Payments models
4. Run full suite — every failing test is a checkpoint
5. For each failing test, either update the assertion (intentional rename) or fix the code (regression)
6. Commit with confidence

That's the endgame this three-plan sequence exists to enable.
