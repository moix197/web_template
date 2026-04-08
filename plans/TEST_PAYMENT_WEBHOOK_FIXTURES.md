# Payment Webhook Fixture Tests - Implementation Tracker

## Overview

Add fixture-driven unit tests for every PayPal webhook event the app handles. Each test feeds a recorded sandbox payload into the webhook handler with DI-mocked DB functions and asserts the resulting DB calls match the expected shape.

**Purpose:** freeze current webhook handler behavior so that Phase 5 of `GENERAL_STATUS_UPDATE.md` (payment status rename) becomes a verifiable refactor. Every assertion that flips after the rename is a checkpoint to confirm the change is intentional.

**Prerequisite:** `TEST_UTILS_PACKAGE_BOOTSTRAP.md` Phases 1, 5, 6 complete (`@moix197/test-utils/mocks` and `@moix197/test-utils/paypal` must exist).

---

## IMPORTANT: These Tests Must Be Written BEFORE Phase 5

The whole point of this plan is to lock in current behavior. If these tests are written after Phase 5 they lose their verification role — they'd just be tests of whatever code happens to exist at that moment, with no baseline to compare against.

**Sequence is non-negotiable:**

1. Plan 0 (test-utils scaffold) → 2. This plan → 3. TEST_PAYMENT_INTEGRATION.md → 4. Phase 5 of GENERAL_STATUS_UPDATE.md

---

## IMPORTANT: Fixtures Must Come From Real PayPal Sandbox

Do **not** hand-write fixture JSON. Hand-written payloads miss fields, use wrong casing, and skip edge cases that real PayPal payloads contain. Every fixture in this plan is a copy of an actual webhook PayPal sent during a sandbox run.

**Capture method:**

1. Run through each flow in the PayPal sandbox end-to-end
2. Log the incoming webhook payload before signature verification (temporary debug log, remove after capture)
3. Copy the payload to `packages/test-utils/src/paypal/fixtures/<event-name>.json`
4. Commit the fixture; remove the debug log

---

## IMPORTANT: Idempotency Is Non-Negotiable

Every webhook event must be safe to replay. PayPal retries on non-2xx responses, so the same event may arrive multiple times. Every test in this plan runs its fixture **twice in the same test case** and asserts no duplicate writes occur.

If a handler fails the double-replay test, the handler has a production bug that must be fixed before Phase 5 — not deferred.

---

## Phase 1: Capture PayPal Sandbox Payloads

**Status:** NOT STARTED

**Target event types (at minimum):**

- [ ] `CHECKOUT.ORDER.APPROVED`
- [ ] `PAYMENT.CAPTURE.COMPLETED`
- [ ] `PAYMENT.CAPTURE.DENIED`
- [ ] `PAYMENT.CAPTURE.REFUNDED`
- [ ] `BILLING.SUBSCRIPTION.CREATED`
- [ ] `BILLING.SUBSCRIPTION.ACTIVATED`
- [ ] `BILLING.SUBSCRIPTION.CANCELLED`
- [ ] `BILLING.SUBSCRIPTION.EXPIRED`
- [ ] `BILLING.SUBSCRIPTION.PAYMENT.FAILED`
- [ ] `BILLING.SUBSCRIPTION.RENEWED` (if the app handles this)

**Tasks:**

- [ ] Review `apps/base-app/src/app/api/webhooks/paypal/route.ts` to identify every event type the handler branches on
- [ ] Add a temporary debug log at the top of the handler that writes the raw payload to a file
- [ ] Run each flow in sandbox, collect payloads
- [ ] Save to `packages/test-utils/src/paypal/fixtures/<event-name>.json` (use lowercase kebab-case for filenames, e.g. `payment-capture-completed.json`)
- [ ] Scrub any real sandbox account identifiers that shouldn't be committed (replace with stable test constants)
- [ ] Remove the debug log before committing

**Verification:**

- [ ] Every event type the handler branches on has at least one fixture
- [ ] No debug logging left in production code
- [ ] Fixtures pass a JSON schema sanity check (valid JSON, expected top-level fields)

---

## Phase 2: Handler Test Harness

**Status:** NOT STARTED

**Tasks:**

- [ ] Create `apps/base-app/src/app/api/webhooks/paypal/__tests__/route.test.ts` (or the nearest testable location — may need to extract the handler from the route wrapper if it's not currently testable)
- [ ] Build a `runWebhookHandler(fixture)` test helper that:
  - Loads the fixture via `loadPaypalFixture`
  - Builds DB mocks via `makeDbMocks`
  - Invokes the handler with the fixture as input
  - Returns the mock call history for assertions
- [ ] Bypass signature verification in tests (the handler must expose a way to skip it in test mode, OR the test must mock the verifier)

**Note:** if extracting the handler from the route wrapper is required, that extraction is in scope for this plan — but keep it minimal. No business logic changes, only move the pure handler into a testable function.

**Verification:**

- [ ] Helper runs without hitting the real DB
- [ ] Helper runs without hitting the real PayPal API

---

## Phase 3: Checkout / Capture Flow Tests

**Status:** NOT STARTED

**Tasks:**

- [ ] Test: `CHECKOUT.ORDER.APPROVED` → assert no DB writes until capture (verify current behavior)
- [ ] Test: `PAYMENT.CAPTURE.COMPLETED` → assert invoice updated, transaction created with correct status
- [ ] Test: `PAYMENT.CAPTURE.DENIED` → assert invoice/transaction reflect failure state
- [ ] Test: `PAYMENT.CAPTURE.REFUNDED` → assert refund state transition

Use `expect.objectContaining()` for all mock call assertions. Do not assert full object shapes — that brittles against unrelated field additions.

**Verification:**

- [ ] Every assertion passes on current `develop` (proves baseline is frozen correctly)
- [ ] Every test has a second-run assertion proving idempotency

---

## Phase 4: Subscription Lifecycle Tests

**Status:** NOT STARTED

**Tasks:**

- [ ] Test: `BILLING.SUBSCRIPTION.CREATED` → subscription record created
- [ ] Test: `BILLING.SUBSCRIPTION.ACTIVATED` → subscription status transition, tenant unfrozen if previously frozen
- [ ] Test: `BILLING.SUBSCRIPTION.CANCELLED` → subscription status transition, downstream tenant effects
- [ ] Test: `BILLING.SUBSCRIPTION.EXPIRED` → terminal state
- [ ] Test: `BILLING.SUBSCRIPTION.PAYMENT.FAILED` → dunning state, tenant freeze triggered
- [ ] Test: `BILLING.SUBSCRIPTION.RENEWED` → new invoice + transaction (if the app handles this)

**Verification:**

- [ ] Every test asserts both the direct DB call and any side-effect DB calls (tenant freeze, notification enqueue, etc.)
- [ ] Every test replays the fixture twice and asserts no duplicate writes

---

## Phase 5: Idempotency Stress Tests

**Status:** NOT STARTED

**Tasks:**

- [ ] For each fixture, add a dedicated "replay 5 times" test that asserts the final DB state is identical to a single-run state
- [ ] For each fixture, add an "out-of-order" test where a later event arrives before an earlier one (e.g. `CANCELLED` arrives before `ACTIVATED`) and assert the handler either ignores or queues safely

**Note:** the out-of-order tests may surface real handler bugs. If they do, those bugs are in scope — fix them before Phase 5, since Phase 5 is not supposed to change behavior and bugs would hide behind the renames.

**Verification:**

- [ ] All replay tests pass
- [ ] Any out-of-order bugs are either fixed or explicitly documented as known issues

---

## Phase 6: Baseline Lock

**Status:** NOT STARTED

**Tasks:**

- [ ] Run the full suite on current `develop` — all green
- [ ] Commit the suite on `develop` (or the feature branch that will host Phase 5)
- [ ] Tag this commit as the Phase 5 baseline — any test that flips after Phase 5 must be justified by a rename, not a behavior change

**Verification:**

- [ ] `pnpm test` passes cleanly
- [ ] No `.skip` or `.only` left in test files
- [ ] No console output pollution from the handler during tests

---

## Done When

- [ ] Every PayPal webhook event type the app handles has at least one fixture test
- [ ] Every test runs the fixture at least twice and asserts idempotency
- [ ] Full suite passes on pre-Phase-5 code
- [ ] Extracted handler (if needed) is clean and no route business logic changed
- [ ] Ready to execute Phase 5 behind this safety net
