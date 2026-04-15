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

## IMPORTANT: Location Decision — Inside the Package

Integration tests live in `packages/payments/src/__tests__/integration/`, **not** at the repo root.

**Why package-local:**

- If you don't use `@moix197/payments`, you don't need these tests at all — they ship (or don't) with the package.
- Consistent with the rest of the repo: all existing tests live in `packages/<pkg>/src/__tests__/`.
- Cross-package imports work fine in a monorepo — just list them as devDependencies.
- No new top-level directory or extra `package.json` to maintain.

**What this means practically:**

- Integration tests go in `packages/payments/src/__tests__/integration/`
- A separate vitest config (`packages/payments/vitest.integration.config.ts`) scoped to that folder
- `globalSetup` that boots `mongodb-memory-server` once per run
- Each test file gets a fresh DB state via `beforeEach` (clear collections, not restart server)
- A `test:integration` script in `packages/payments/package.json`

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

*This phase has two parts. The first builds the payment-domain test infrastructure that test-utils does NOT own (factories + scenario builders for invoices/transactions/subscriptions/plans). The second wires up the integration harness inside `packages/payments/` using both test-utils and the local payment factories.*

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

**Part 2 — Integration harness inside `packages/payments/`:**

- [ ] Create `packages/payments/src/__tests__/integration/` directory
- [ ] Create `packages/payments/vitest.integration.config.ts` with `globalSetup` pointing at a setup file, scoped to `src/__tests__/integration/`
- [ ] Create `packages/payments/src/__tests__/integration/setup/globalSetup.ts` that calls `setupTestDb` from `@moix197/test-utils/db`
- [ ] Create `packages/payments/src/__tests__/integration/setup/globalTeardown.ts` that calls `teardownTestDb`. Document the timer-cleanup order: any test using `vi.useFakeTimers()` MUST call `vi.useRealTimers()` before teardown or MMS will hang.
- [ ] Add `test:integration` script to `packages/payments/package.json` that runs vitest with the integration config
- [ ] Add a smoke test (`packages/payments/src/__tests__/integration/smoke.test.ts`) that writes and reads a tenant via `makeTenant` from test-utils and verifies the harness works end-to-end

**Verification:**

- [ ] `npm run test:integration` (from `packages/payments/`) runs and passes the smoke test (repo uses **npm@10.2.4**, not pnpm; note `npm run` — only `npm test`/`npm start` are special-cased to omit `run`, any other script name requires `npm run <name>`)
- [ ] Running twice in a row works (no leftover state)
- [ ] Test run is acceptably fast (single-digit seconds for smoke)
- [ ] Payment factory smoke tests pass in `packages/payments/src/__tests__/testing.test.ts`

---

## Phase 2: Checkout → Capture Flow

**Status:** DONE

**Tasks:**

- [x] `packages/payments/src/__tests__/integration/checkout-capture.test.ts`
- [x] Test: seed tenant with pending invoice → receive `PAYMENT.CAPTURE.COMPLETED` webhook → assert invoice paid, transaction created, checkout session approved
- [x] Test: capture failure path (`PAYMENT.CAPTURE.DENIED`) → assert invoice voided, transaction failed, checkout session NOT approved
- [x] Test: duplicate capture webhook → assert idempotency (no duplicate transaction, `isNewTransaction: false` on second call)
- [x] Test: tenant isolation — seed two tenants with invoices, run the flow for Tenant A, assert Tenant B's collections are untouched

**Verification:**

- [x] All 4 tests pass
- [x] Compound index on `tenantId + transactionId` prevents duplicate transactions (verified via idempotency test)

---

## Phase 3: Subscription Lifecycle

**Status:** DONE

**Tasks:**

- [x] `packages/payments/src/__tests__/integration/subscription-lifecycle.test.ts`
- [x] Test: `CREATED` → `ACTIVATED` → subscription active, checkout session approved, tenant unfrozen (plus trial-upgrade variant: clears `meta.trial.isTrial`)
- [x] Test: `ACTIVATED` → `RENEWED` (`PAYMENT.SALE.COMPLETED`) → new recurring invoice + paid transaction, `lastBilledAt` updated; idempotent on replay
- [x] Test: `ACTIVATED` → `CANCELLED` → `cancelAt` set to `currentPeriodEnd`, status stays active until then
- [x] Test: `PAYMENT.FAILED` and `EXPIRED` are NOT currently routed through `processPaypalWebhookEvent` — frozen as `"ignored"` to flag the gap (dunning + terminal-expiry handlers not yet implemented)
- [x] Test: tenant isolation — activation and renewal for Tenant A leave Tenant B's subscriptions, invoices, transactions, and tenant status untouched

**Findings surfaced:**

- **Bug (skipped test):** handler order in `paypalWebhookHandler.ts:105-170` activates the new subscription BEFORE cancelling previously-active subs, which violates the unique partial index `{tenantId, parentModel, parent_id}` where `status: "active"` on the Subscription model (see `Subscription.model.ts:110-113`). The "cancels previously-active subscriptions" test is marked `it.skip` with a TODO pointing at the fix. Re-enable after reordering (cancel old → activate new).

**Verification:**

- [x] All passing transitions match production handler behavior
- [x] `vi.useFakeTimers()` not needed — grace-period expiry is not yet wired into the webhook handler; if added later, the frozen "ignored" tests will start failing and flag the new behavior for explicit assertion

---

## Phase 4: Refund Flow

**Status:** ✅ DONE — refund handler landed in `PAYMENTS_CONSOLIDATION.md` Phase 4 and is covered by unit tests in `packages/payments/src/__tests__/paypalWebhookHandler.test.ts` under the "Refund + reversal events (Phase 4)" describe block. Manual PayPal sandbox E2E (capture → refund) still owed — tracked in `PAYMENTS_CONSOLIDATION.md` Phase 6.3 run-book.

`processPaypalWebhookEvent` does not route any refund event types (`PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.CAPTURE.REVERSED`, `PAYMENT.REFUND.COMPLETED`). They fall through to the "only process capture events" branch and return `{ status: "ignored" }` with no DB writes.

Writing integration tests against this would either:

- freeze `{ status: "ignored" }` (no real coverage, duplicates the gap-tracking pattern already in "Unhandled lifecycle events" from Phase 3), or
- test behavior that does not exist.

Deferred until the refund handlers are implemented. See **Deferred / Missing Coverage** at the bottom of this file for the full breadcrumb, and **Known Bugs → gap #2 pattern** for the implementation shape when it lands.

**Re-activation trigger:** when a PR adds handler branches for refund event types in `paypalWebhookHandler.ts`, re-open this phase and build the test file using Phase 2's `checkout-capture.test.ts` as a template.

---

## Phase 5: Edge Cases and Safety Nets

**Status:** DONE for everything the current harness can reach. One task — "lifecycle hook throws mid-flow" — is **SKIPPED, not accepted**: it requires test-harness work we still owe. Tracked in the new **Follow-up work owed** section below and in **Deferred / Missing Coverage**.

**Tasks:**

- [x] `packages/payments/src/__tests__/integration/edge-cases.test.ts`
- [x] Test: webhook with malformed `custom_id` → returns `{ status: "error", "Invalid custom_id" }`, no writes
- [x] Test: webhook for an invoice that doesn't exist → returns `{ status: "error", "Invoice not found" }`, no orphan transaction
- [x] Test: cross-tenant guard — invoice exists under Tenant A but webhook references Tenant B → "Invoice not found", Tenant A's invoice untouched
- [x] Test: two concurrent identical captures (`Promise.allSettled`) → exactly one transaction row (unique compound index `{tenantId, transactionId}` is the enforcer), invoice has one transaction ref, status `"paid"`
- [ ] **SKIPPED — NEEDS FOLLOW-UP.** Test: "lifecycle hook throws mid-flow". Our integration harness uses bare Mongoose models without the config-driven `beforeNew`/`afterNew` engine, so there is no hook to throw. This is a real coverage gap we need to fix — see **Follow-up work owed** below and **Deferred / Missing Coverage → Lifecycle-hook-throws mid-flow** for the full re-activation plan.
- [x] N/A — "webhook arrives for a tenant that no longer exists" on the capture path. The capture branch never reads the Tenant collection; only the subscription-activation branch does, and that path already tolerates missing tenants via `updateTenantStatusFromPlan` (logs, returns `{ updated: false, error: "Tenant not found" }`), which is covered by its unit tests. Marking N/A rather than deferred — no work owed here.

### Follow-up work owed

**Lifecycle-hook-throws coverage.** The integration harness today cannot exercise config hooks, so the most important safety-net test in the original Phase 5 scope is missing. Pick one of the two paths in **Deferred / Missing Coverage → Lifecycle-hook-throws mid-flow** (package-level hook runner in `@moix197/test-utils`, or repo-root `tests/integration/` harness) and land it before declaring the payments integration test suite "complete." This is a gap to close, not a scope reduction.

**Verification:**

- [x] 4 tests pass
- [x] Cross-tenant guard verified end-to-end against a real DB query filter
- [x] Unique compound index on `transactions.{tenantId, transactionId}` proven to serialize concurrent writers

---

## Phase 6: Documentation and Template

**Status:** DONE — documentation lives in the package READMEs, not in a standalone doc.

**Decision:** plan files are transient and get deleted; package READMEs are the durable contract. Documentation was placed where it actually belongs:

- `packages/payments/README.md` → new **Testing** section covering: unit vs. integration tiers, the `useIntegrationDb()` harness, what each integration test file covers, how to run the suite, how to write a new integration test, known integration-test findings (subscription reordering bug + unrouted refund events), and the full `@moix197/payments/testing` public surface (factories, scenarios, fixture loaders).
- `packages/test-utils/README.md` already documents the generic cross-cutting primitives (DB harness, `verifyCompoundIndex`, `seedTwoIsolatedTenants`, timer cleanup order, `mongodb-memory-server` notes) — left untouched.

No standalone `INTEGRATION_TESTS.md` and no `_template.test.ts` starter. Rationale: the three existing integration test files (`checkout-capture`, `subscription-lifecycle`, `edge-cases`) are the templates — a contributor copies the closest match and adapts. Adding a synthetic starter risks drift from real usage.

**Deferred / skipped tasks:**

- ~~Write `packages/payments/INTEGRATION_TESTS.md`~~ — replaced by the Testing section in `packages/payments/README.md`.
- ~~Add `_template.test.ts` starter~~ — not produced. Real test files serve as templates. Re-activation trigger: if contributors copy-paste inconsistently across tests, revisit.

**Verification:**

- [x] Payments README has a Testing section covering tiers, harness, coverage map, run commands, write-a-new-test checklist, known findings, and the `@moix197/payments/testing` API.
- [x] test-utils README already covers the generic harness (verified, no changes needed).
- [x] A contributor can write a new integration test from the two READMEs + existing test files alone.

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
- [x] ~~`packages/payments/INTEGRATION_TESTS.md`~~ — replaced by the **Testing** section in `packages/payments/README.md` (see Phase 6). The test-utils README covers the generic harness.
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

---

## Known Bugs

Bugs surfaced by integration tests during this plan. Each one has a corresponding `it.skip` test that should be re-enabled once the bug is fixed.

### 1. `BILLING.SUBSCRIPTION.ACTIVATED` violates the unique-active-subscription index when cancelling old subs

**Found:** 2026-04-13 (Phase 3, `subscription-lifecycle.test.ts` → "cancels previously-active subscriptions for the same tenant on activation").

**Severity:** High — any tenant that has a pre-existing active subscription and activates a new one (e.g. plan upgrade via checkout, not via scheduled activation) will crash the webhook handler with `MongoServerError: E11000 duplicate key`.

**Affected code:**

- `packages/payments/src/helpers/paypalWebhookHandler.ts:105-170` (activation branch)
- `packages/payments/src/helpers/webhook.ts` → `updateSubscriptionFromWebhook` (does the status flip)
- `apps/base-app/src/data/models/Subscription.model.ts:110-113` (the unique partial index)

**Root cause:**

The handler processes `BILLING.SUBSCRIPTION.ACTIVATED` in this order:

1. `updateSubscriptionFromWebhook({ subscriptionData: { status: "active" } })` — flips the NEW subscription to `"active"`.
2. Branches on trial vs non-trial and calls `updateTenantStatusFromPlan`.
3. Queries for other subscriptions with `status: "active"` and `_id ≠ new sub` and cancels them one by one.

Between step 1 and step 3 there are TWO subscriptions with `status: "active"` for the same `{tenantId, parentModel, parent_id}` triple. The Subscription model has a unique partial index:

```ts
subscriptionSchema.index(
    { tenantId: 1, parentModel: 1, parent_id: 1 },
    { unique: true, partialFilterExpression: { status: "active" } }
);
```

Step 1's write is rejected by Mongo before step 3 ever runs.

**Reproduction:**

See the skipped test. Minimally: seed one `"active"` subscription for a tenant, then send a `BILLING.SUBSCRIPTION.ACTIVATED` webhook for a second `"pending"` subscription on the same tenant.

**Possible fixes (ordered by preference):**

1. **Reorder: cancel-then-activate.** Before step 1, query the tenant's other active subscriptions and set them to `"cancelled"` with `cancelAt: new Date()`. Then activate the new sub. Simple, surgical, no schema change. The broadcast for old subs still fires at the current point (step 3) — no UI regression.

2. **Single transaction.** Wrap cancel-old + activate-new in a MongoDB transaction (`addItemsWithTransaction` already exists in `packages/db/server/crud.ts`). Guarantees atomicity but is heavier; prefer (1) unless we discover concurrent-webhook races.

3. **Soften the index.** Drop the partial-unique index and rely on handler logic alone. Not recommended — the index is the *only* runtime guarantee against two-active-subs bugs; removing it would mask regressions elsewhere (e.g. the `afterNew` hook in `subscriptions.ts` that also relies on "only one active at a time").

**Re-enable plan:**

- Apply fix (1).
- In `subscription-lifecycle.test.ts`, change `it.skip("cancels previously-active subscriptions…")` → `it(…)`.
- Run `npm run test:integration` from `packages/payments/` — the test asserts old sub becomes `"cancelled"` with `cancelAt` set, new sub is `"active"`.

### 2. `BILLING.SUBSCRIPTION.PAYMENT.FAILED` and `BILLING.SUBSCRIPTION.EXPIRED` are silently ignored

**Found:** 2026-04-13 (Phase 3, "Unhandled lifecycle events" describe block).

**Severity:** Medium — not a crash, but a gap in the dunning + terminal-expiry lifecycle. A failed payment does not flip the subscription to any dunning state, does not freeze the tenant after the grace period, and an expired subscription is never moved to the `"expired"` terminal state via webhook.

**Affected code:**

- `packages/payments/src/helpers/paypalWebhookHandler.ts:347-356` — the "only process capture events" fallthrough catches these two event types and returns `{ status: "ignored" }`.

**Current behavior (frozen by passing tests):**

Both events return `{ status: "ignored" }` with no DB writes. The tests in "Unhandled lifecycle events" assert exactly that shape so we notice when someone starts routing these events.

**Possible fixes:**

1. **PAYMENT.FAILED → dunning state.**
   - Add a `"past_due"` (or similar) status to the Subscription enum in `Subscription.model.ts`.
   - On the webhook, set `subscription.status = "past_due"`, record `failedPaymentsCount` and `nextRetryDate` from `resource.billing_info.last_failed_payment`.
   - Schedule a BullMQ job (via `@moix197/queue`) to run at `final_payment_time` from the webhook — when it fires, transition to `"expired"` and call `updateTenantStatusFromPlan({ planId: null })` to freeze the tenant.
2. **EXPIRED → terminal.**
   - On `BILLING.SUBSCRIPTION.EXPIRED`, flip status to `"expired"`, clear `cancelAt`, and call `updateTenantStatusFromPlan({ planId: null })` to park the tenant on the default plan.
3. Update the integration tests: flip the `"ignored"` assertions to asserting the new state transitions, including a `vi.useFakeTimers()`-driven test for grace-period expiry (Phase 3 originally called for this — it was deferred until the handler supports it).

**Re-enable plan:**

- Implement (1) and (2).
- Replace the two tests in "Unhandled lifecycle events" with real state-transition assertions.
- Add a tenant-isolation variant for each (same pattern as the activation-isolation test).

---

## Deferred / Missing Coverage

Lifecycle surfaces this plan intentionally does NOT cover, because the production handler does not implement them yet. Writing integration tests now would either freeze the `{ status: "ignored" }` gap (no real coverage) or test behavior that does not exist.

Each entry lists: what's missing, where the gap lives in code, the re-activation trigger (what has to land before the test makes sense), and the test shape that should be built when that happens.

### Refund flow (Phase 4, deferred)

- **Missing handler branches:** `PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.CAPTURE.REVERSED`, `PAYMENT.REFUND.COMPLETED`.
- **Code location:** `packages/payments/src/helpers/paypalWebhookHandler.ts:347-356` — the "only process capture events" fallthrough catches all three and returns `{ status: "ignored" }`.
- **Re-activation trigger:** a PR adds these branches with refund logic (reverse transaction, flip invoice to `"refunded"`, adjust subscription if recurring).
- **Test shape when ready** (mirrors Phase 2 `checkout-capture.test.ts`):
  - Seed tenant with a paid invoice + completed transaction.
  - Send refund webhook → assert transaction status `"refunded"`, invoice status `"refunded"`, subscription state updated if recurring.
  - Partial refund (if supported by the handler) → assert correct partial state.
  - Replay refund webhook → assert idempotency (no duplicate refund records).
  - Tenant isolation — refund for Tenant A leaves Tenant B's transactions/invoices untouched.

### Dunning / grace-period expiry (Phase 3 gap)

- **Missing handler branch:** `BILLING.SUBSCRIPTION.PAYMENT.FAILED`.
- **Code location:** same fallthrough at `paypalWebhookHandler.ts:347-356`. Currently frozen as `"ignored"` by `subscription-lifecycle.test.ts` → "Unhandled lifecycle events".
- **Re-activation trigger:** Subscription model gains a `"past_due"` status, the handler sets it on PAYMENT.FAILED, and a BullMQ job (via `@moix197/queue`) transitions `"past_due"` → `"expired"` + freezes the tenant when the grace period elapses.
- **Test shape when ready:**
  - Seed tenant with active subscription.
  - Send PAYMENT.FAILED webhook → assert subscription in `"past_due"`, `failedPaymentsCount` bumped, tenant still active.
  - `vi.useFakeTimers()` + `vi.setSystemTime(final_payment_time + 1ms)` → run the BullMQ job inline → assert subscription `"expired"`, tenant `"paused"`.
  - Tenant isolation variant.

### Terminal expiry (Phase 3 gap)

- **Missing handler branch:** `BILLING.SUBSCRIPTION.EXPIRED`.
- **Code location:** same fallthrough. Frozen as `"ignored"`.
- **Re-activation trigger:** handler flips subscription to `"expired"`, clears `cancelAt`, calls `updateTenantStatusFromPlan({ planId: null })`.
- **Test shape when ready:**
  - Seed cancelled subscription with `cancelAt` in the past.
  - Send EXPIRED webhook → assert subscription `"expired"`, tenant `"paused"`.
  - Tenant isolation variant.

### Lifecycle-hook-throws mid-flow (Phase 5 gap)

- **Missing test infrastructure, not a product gap.** Production writes go through the config-driven `beforeNew` / `afterNew` / `beforeUpdate` / `afterUpdate` engine (see CLAUDE.md § "addValue hook"). The integration harness bypasses that engine — it uses bare Mongoose models in `packages/payments/src/__tests__/integration/models.ts` and calls `@moix197/db/server` directly, so no config hooks fire and there is nothing to throw.
- **Why we haven't wired them in:** the hook engine depends on resolving the full config registry (`apps/base-app/src/data/config/...`), which pulls in React-icon imports and the whole app bootstrap — not viable from a package-scoped test harness without inverting the dependency direction.
- **Re-activation trigger:** one of
  1. a package-level hook runner that can execute a minimal config subset against the integration models (likely belongs in `@moix197/test-utils`, not here), or
  2. moving integration tests up to a repo-root `tests/integration/` harness that boots the app's model + config registry (see CLAUDE.md § "Future direction — Integration tests").
- **Test shape when ready:**
  - Register a `beforeNew` hook for `transactions` that throws on a sentinel field.
  - Send a capture webhook whose meta contains that sentinel.
  - Assert: handler throws (or returns error — whichever the route does), AND `TransactionModel.countDocuments()` is 0, AND the invoice is still `"pending"` (no partial write), AND the checkout session is still `"pending"`.
  - Variant: `afterNew` throws AFTER the transaction is inserted → assert we either roll back the transaction OR accept the inconsistency and document it as a known constraint.

### Atomic activation (Phase 3 known bug)

- **Not a missing feature — a broken order of operations.** See **Known Bugs → #1** above. A test exists (`it.skip`) and flips on once the handler reorders cancel-old-then-activate-new.

### Standalone `INTEGRATION_TESTS.md` doc (Phase 6, skipped)

- **What's missing:** a dedicated `packages/payments/INTEGRATION_TESTS.md` covering how to run the suite, how the harness works, what to mock, tenant isolation requirement, and troubleshooting.
- **Why skipped:** this plan already covers every topic the doc would have covered. Duplicating into a second file creates two sources of truth and drift risk. A draft was written and deleted.
- **Re-activation trigger:** if onboarding friction becomes real (a contributor actually gets stuck finding this plan), extract a short README section inside `packages/payments/README.md` that links here, rather than producing a standalone doc.
- **Proposed shape when ready:** keep it thin — a "How to run" paragraph, a pointer to this plan for the full pattern, and a pointer to the existing test files (`checkout-capture.test.ts`, `subscription-lifecycle.test.ts`, `edge-cases.test.ts`) as copy-paste templates.

### Copy-paste template file `_template.test.ts` (Phase 6, skipped)

- **What's missing:** a ready-to-copy starter at `packages/payments/src/__tests__/integration/_template.test.ts` guarded with `describe.skip(...)`.
- **Why skipped:** the three existing integration test files are themselves templates — a new contributor copies the closest match. A standalone template file risks drifting from the real tests without anyone noticing.
- **Re-activation trigger:** if contributors start copy-pasting inconsistently across tests (divergent `makeDeps`, missing tenant-isolation assertion, etc.), add a single canonical starter and reference it from the README.
- **Proposed shape when ready:** mirror `checkout-capture.test.ts` structure — `useIntegrationDb()` at top, a `makeDeps` helper with real DB functions + mocked broadcast, a `seedX` helper, and three `describe.skip` blocks (happy path, idempotency, tenant isolation) so vitest ignores it until renamed.

### When Phase 4 re-opens

If any of the three "ignored" event clusters (refund, dunning, terminal) gets a handler, update this file:

1. Move that cluster from this section into a real phase (Phase 4 for refund, extend Phase 3 for the others).
2. Delete the corresponding `"ignored"` test and replace it with the state-transition test described above.
3. Update the Known Bugs entry (#2) to remove the re-enabled cluster.
