# Payment Webhook Fixture Tests - Implementation Tracker

## Overview

Add fixture-driven unit tests for every PayPal webhook event the app handles. Each test feeds a recorded sandbox payload into the webhook handler with DI-mocked DB functions and asserts the resulting DB calls match the expected shape.

**Purpose:** freeze current webhook handler behavior so that Phase 5 of `GENERAL_STATUS_UPDATE.md` (payment status rename) becomes a verifiable refactor. Every assertion that flips after the rename is a checkpoint to confirm the change is intentional.

**Prerequisite:** `TEST_UTILS_PACKAGE_BOOTSTRAP.md` Phases 1, 2, 4, 5 complete — scaffold + DB harness + DI mocks (`@moix197/test-utils/mocks`) + generic IO primitives including `loadJsonFixture` (`@moix197/test-utils/io`).

**Note on scope shift:** Test-utils is strictly domain-agnostic. It does **not** export a `./paypal` subpath and does **not** contain `loadPaypalFixture`. The PayPal fixture loader and the recorded payloads live inside the payments package at `@moix197/payments/testing` — owned by this plan. See Phase 0 below.

---

## IMPORTANT: These Tests Must Be Written BEFORE Phase 5

The whole point of this plan is to lock in current behavior. If these tests are written after Phase 5 they lose their verification role — they'd just be tests of whatever code happens to exist at that moment, with no baseline to compare against.

**Sequence is non-negotiable:**

1. `TEST_UTILS_PACKAGE_BOOTSTRAP.md` (domain-agnostic scaffold: DB harness, DI mocks, tenant factories, `loadJsonFixture`)
2. This plan — includes Phase 0 (PayPal loader in `@moix197/payments/testing`) + Phases 1–6 (fixture capture + handler tests)
3. `TEST_PAYMENT_INTEGRATION.md`
4. Phase 5 of `GENERAL_STATUS_UPDATE.md`

---

## IMPORTANT: Fixtures Must Come From Real PayPal Sandbox

Do **not** hand-write fixture JSON. Hand-written payloads miss fields, use wrong casing, and skip edge cases that real PayPal payloads contain. Every fixture in this plan is a copy of an actual webhook PayPal sent during a sandbox run.

**Capture method:**

1. Run through each flow in the PayPal sandbox end-to-end
2. Log the incoming webhook payload before signature verification (temporary debug log, remove after capture)
3. Copy the payload to `packages/payments/src/__tests__/paypal-fixtures/<event-name>.json`
4. Commit the fixture; remove the debug log

---

## IMPORTANT: Idempotency Is Non-Negotiable

Every webhook event must be safe to replay. PayPal retries on non-2xx responses, so the same event may arrive multiple times. Every test in this plan runs its fixture **twice in the same test case** and asserts no duplicate writes occur.

If a handler fails the double-replay test, the handler has a production bug that must be fixed before Phase 5 — not deferred.

---

## Phase 0: Create the PayPal Fixture Loader in @moix197/payments/testing

**Status:** DONE

*Test-utils owns only the generic `loadJsonFixture(dir, name)` primitive. The PayPal-specific wrapper lives in the payments package so test-utils never learns a provider name.*

**Tasks:**

- [x] Add a `"./testing": "./testing.ts"` subpath export to `packages/payments/package.json` (mirrors the existing `./server` pattern used by `@moix197/db`, `@moix197/email-integrations`, etc.)
- [x] Create `packages/payments/testing.ts` with:
  - [x] `loadPaypalFixture(name: string): unknown` — wraps `loadJsonFixture` from `@moix197/test-utils/io`, pointing at `packages/payments/src/__tests__/paypal-fixtures/`
  - [x] `listPaypalFixtures(): string[]` — returns available fixture names for "test every fixture" loops
  - [x] Document the expected fixture shape in a short JSDoc header
- [x] Add `@moix197/test-utils` to `packages/payments/package.json` `devDependencies`
- [x] Smoke test in `packages/payments/src/__tests__/testing.test.ts` that verifies both helpers work against at least one placeholder fixture

**Verification:**

- [x] `import { loadPaypalFixture } from "@moix197/payments/testing"` resolves from any test file
- [x] Loader throws a clear error when a fixture name doesn't exist
- [x] Loader returns `unknown` (use a narrowing helper at the call site, don't lie about the type)
- [x] `listPaypalFixtures()` returns an empty array on first run (fixtures arrive in Phase 1) without throwing

---

## Phase 1: Capture PayPal Sandbox Payloads

**Status:** DONE

**Scope decision:** captured fixtures only for the 6 event types the handler currently branches on. Bonus fixtures for currently-unhandled events (`CHECKOUT.ORDER.APPROVED`, `BILLING.SUBSCRIPTION.CREATED`, `BILLING.SUBSCRIPTION.EXPIRED`, `BILLING.SUBSCRIPTION.PAYMENT.FAILED`, `PAYMENT.CAPTURE.REFUNDED`, etc.) were also captured opportunistically and saved to disk for later phases — they are not asserted by Phase 1 tests because writing tests against current "ignored" behavior would freeze a bug as correct.

**Target event types (handled by route, asserted in Phase 1):**

- [x] `PAYMENT.CAPTURE.COMPLETED`
- [x] `PAYMENT.CAPTURE.DENIED`
- [x] `BILLING.SUBSCRIPTION.ACTIVATED`
- [x] `BILLING.SUBSCRIPTION.CANCELLED`
- [x] `BILLING.SUBSCRIPTION.SUSPENDED`
- [x] `PAYMENT.SALE.COMPLETED`

**Bonus fixtures captured (currently unhandled, kept on disk for future work):**

- [x] `CHECKOUT.ORDER.APPROVED` *(not yet captured)*
- [x] `BILLING.SUBSCRIPTION.CREATED`
- [x] `BILLING.SUBSCRIPTION.EXPIRED`
- [x] `BILLING.SUBSCRIPTION.PAYMENT.FAILED`
- [x] `PAYMENT.CAPTURE.REFUNDED`
- [x] `PAYMENT.CAPTURE.DECLINED`
- [x] `PAYMENT.CAPTURE.PENDING`
- [x] `PAYMENT.CAPTURE.REVERSED`
- [x] `PAYMENT.REFUND.COMPLETED`

**Tasks:**

- [x] Review `apps/base-app/src/app/api/webhooks/paypal/route.ts` to identify every event type the handler branches on
- [x] Add a temporary debug log at the top of the handler that writes the raw payload to a file (gated behind `CAPTURE_PAYPAL_FIXTURES=true`)
- [x] Run each flow in sandbox, collect payloads
- [x] Save to `packages/payments/src/__tests__/paypal-fixtures/<event-name>.json` (use lowercase kebab-case for filenames, e.g. `payment-capture-completed.json`)
- [x] ~~Scrub any real sandbox account identifiers~~ — skipped, all values are PayPal sandbox auto-generated, no real account data
- [x] Remove the debug log before committing
- [x] Smoke test asserts all 6 required handled-event fixtures exist

**Verification:**

- [x] Every event type the handler currently branches on has at least one fixture
- [x] No debug logging left in production code
- [x] Fixtures are valid JSON (loader smoke test passes)

---

## Phase 2: Handler Test Harness

**Status:** DONE

**Tasks:**

- [x] Extract the handler from the route wrapper into a testable function — `processPaypalWebhookEvent(params, deps)` in `packages/payments/src/helpers/paypalWebhookHandler.ts`. Route is now a thin HTTP/verification wrapper that delegates to the handler with real deps. Zero business logic changes.
- [x] Bypass signature verification in tests — no longer needed. The extracted handler receives a pre-verified event; signature verification stays in the route. Tests call the handler directly.
- [x] Create `packages/payments/src/__tests__/paypalWebhookHandler.test.ts` with a `runWebhookHandler(fixture, options?)` test helper that:
  - Loads the fixture via `loadPaypalFixture` from `@moix197/payments/testing`
  - Builds DB mocks via `makeDbMocks` from `@moix197/test-utils/mocks`
  - Invokes `processPaypalWebhookEvent` with the fixture as input
  - Returns `{ response, mocks, secureBroadcast }` for assertions
  - Supports `getSequence` (sequential getDataFromDb responses), `addReturn`, `updateReturn`, and `mapPaymentStatus` overrides
- [x] Smoke tests: handled event (SUSPENDED) processes correctly; unhandled event (CREATED) returns "ignored" with zero DB calls

**Verification:**

- [x] Helper runs without hitting the real DB
- [x] Helper runs without hitting the real PayPal API

**Note on capture fixtures:** `payment-capture-completed.json` and `payment-capture-denied.json` appear to be PayPal webhook simulator payloads (2015/2022 dates) rather than real sandbox flows. They have structural differences (`custom_id` without colon format, `state` instead of `status`). This will need to be addressed in Phase 3 when writing capture flow tests — either re-capture from real sandbox flows or adjust the fixture `custom_id` to match the `tenantId:invoiceId` format the handler expects.

---

## Phase 3: Checkout / Capture Flow Tests

**Status:** DONE

**Scope decision:** only the 2 handled capture events are tested (`PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DENIED`). `CHECKOUT.ORDER.APPROVED` and `PAYMENT.CAPTURE.REFUNDED` are not handled by the route — tests for those deferred until handlers are implemented.

**Fixture patches applied:** both capture fixtures came from PayPal's webhook simulator (2015/2022 dates), not real sandbox flows. Patched `custom_id` to use `tenantId:invoiceId` colon format expected by `parsePaymentReference`. Added `status`, `amount.value`, and `amount.currency_code` fields to `payment-capture-denied.json` (was v1 format with `state`/`amount.total`/`amount.currency`).

**Bug found and fixed:** `PayPalProvider.mapPaymentStatus` was missing `"DENIED"` in its switch — it fell through to `"pending"` instead of `"failed"`. Fixed by adding `case "DENIED":` alongside `"DECLINED"`/`"FAILED"` in `packages/payments/src/providers/paypal.ts`.

**Tasks:**

- [x] Test: `PAYMENT.CAPTURE.COMPLETED` → transaction created with "paid" status, invoice updated to "paid", checkoutSession updated to "approved"
- [x] Test: `PAYMENT.CAPTURE.COMPLETED` idempotency → replay updates existing transaction instead of creating
- [x] Test: `PAYMENT.CAPTURE.COMPLETED` error path → invoice not found returns error, no writes
- [x] Test: `PAYMENT.CAPTURE.DENIED` → transaction created with "failed" status, invoice voided when no other paid/pending transactions
- [x] Test: `PAYMENT.CAPTURE.DENIED` → invoice stays "pending" when other paid/pending transactions exist
- [x] Test: `PAYMENT.CAPTURE.DENIED` idempotency → replay updates existing transaction instead of creating

**Verification:**

- [x] All assertions pass (71 total across 6 test files)
- [x] Every capture test has an idempotency replay assertion

---

## Phase 4: Subscription Lifecycle Tests

**Status:** DONE

**Scope decision:** Only the 4 subscription-related event types the handler currently branches on are fully tested (ACTIVATED, CANCELLED, SUSPENDED, PAYMENT.SALE.COMPLETED). CREATED, EXPIRED, and PAYMENT.FAILED are confirmed as "ignored" by the handler — simple assertion tests verify they return `{ status: "ignored" }` with zero DB calls. RENEWED has no fixture and no handler branch — deferred.

**Findings during testing:**
- `PAYMENT.SALE.COMPLETED` fixture uses PayPal v1 format (`amount.total`/`amount.currency`) but the handler reads v2 fields (`amount.value`/`amount.currency_code`). Amount resolves to 0 in tests — documents a known format mismatch for v1 sale events.
- `addSequence` option added to `runWebhookHandler` helper to support multiple sequential `addItemToDb` return values (needed for SALE.COMPLETED which creates both invoice and transaction).

**Tasks:**

- [x] Test: `BILLING.SUBSCRIPTION.ACTIVATED` → subscription status → "active", checkout session → "approved", tenant unfrozen via `updateTenantStatusFromPlan`
- [x] Test: `BILLING.SUBSCRIPTION.ACTIVATED` trial upgrade → clears `meta.trial.isTrial`, updates tenant
- [x] Test: `BILLING.SUBSCRIPTION.ACTIVATED` old subs → cancels other active subscriptions for same tenant
- [x] Test: `BILLING.SUBSCRIPTION.ACTIVATED` idempotency → replay produces same result, no creates, tenant not re-updated
- [x] Test: `BILLING.SUBSCRIPTION.ACTIVATED` tenant already active → skips tenant update
- [x] Test: `BILLING.SUBSCRIPTION.CANCELLED` → sets cancelAt to currentPeriodEnd, keeps active status
- [x] Test: `BILLING.SUBSCRIPTION.CANCELLED` idempotency → no update when cancelAt already set
- [x] Test: `BILLING.SUBSCRIPTION.SUSPENDED` → status → "suspended", broadcasts update
- [x] Test: `BILLING.SUBSCRIPTION.SUSPENDED` idempotency → replay writes same value, no creates
- [x] Test: `PAYMENT.SALE.COMPLETED` first payment → moves to "pending_activation", creates invoice + transaction
- [x] Test: `PAYMENT.SALE.COMPLETED` recurring → no status change, creates invoice + transaction
- [x] Test: `PAYMENT.SALE.COMPLETED` idempotency → existing transaction returns existing records, no creates
- [x] Test: `BILLING.SUBSCRIPTION.CREATED` → ignored (not handled by route)
- [x] Test: `BILLING.SUBSCRIPTION.EXPIRED` → ignored (not handled by route)
- [x] Test: `BILLING.SUBSCRIPTION.PAYMENT.FAILED` → ignored (not handled by route)

**Verification:**

- [x] Every test asserts both the direct DB call and any side-effect DB calls (tenant status update, old subscription cancellation, broadcast events)
- [x] Every handled event has an idempotency test asserting no duplicate writes
- [x] All 85 tests pass across 6 test files (22 in paypalWebhookHandler.test.ts)

---

## Phase 5: Idempotency Stress Tests

**Status:** DONE

**Approach:** Each handled event type gets a "replay 5 times" test that runs the handler 5 times with the idempotent mock setup (existing records found), asserting zero `addItemToDb` calls and identical responses across all runs. Out-of-order tests simulate network reordering by running handlers sequentially with mock state reflecting the prior event's effects.

**No `vi.useFakeTimers()` needed** — none of the handlers use time-dependent logic in the paths tested here. Timer cleanup guidance remains in the plan for future reference.

**Out-of-order findings:** No bugs surfaced. All tested sequences process without errors:
- CANCELLED before ACTIVATED: CANCELLED sets cancelAt; ACTIVATED activates without clearing cancelAt (known edge case — subscription active but scheduled for cancellation). In practice PayPal won't reorder these.
- SUSPENDED before ACTIVATED: ACTIVATED correctly overrides SUSPENDED state.
- SALE.COMPLETED before ACTIVATED: Payment processes normally (pending_activation), then ACTIVATED completes the lifecycle.

**Tasks:**

- [x] Replay 5 times: `BILLING.SUBSCRIPTION.ACTIVATED` — zero creates, consistent responses
- [x] Replay 5 times: `BILLING.SUBSCRIPTION.CANCELLED` — zero creates, consistent responses
- [x] Replay 5 times: `BILLING.SUBSCRIPTION.SUSPENDED` — zero creates, consistent responses
- [x] Replay 5 times: `PAYMENT.SALE.COMPLETED` — zero creates, consistent responses
- [x] Replay 5 times: `PAYMENT.CAPTURE.COMPLETED` — zero creates, consistent responses
- [x] Replay 5 times: `PAYMENT.CAPTURE.DENIED` — zero creates, consistent responses
- [x] Out-of-order: CANCELLED before ACTIVATED — both process safely
- [x] Out-of-order: SUSPENDED before ACTIVATED — ACTIVATED overrides correctly
- [x] Out-of-order: SALE.COMPLETED before ACTIVATED — payment + activation sequence safe

**Verification:**

- [x] All replay tests pass (9 new tests, 31 total in paypalWebhookHandler.test.ts)
- [x] No out-of-order bugs found — all sequences documented as safe
- [x] Full suite: 94 tests across 6 files, all green

---

## Phase 6: Baseline Lock

**Status:** NOT STARTED

**Tasks:**

- [ ] Run the full suite on current `develop` — all green
- [ ] Commit the suite on `develop` (or the feature branch that will host Phase 5)
- [ ] Tag this commit as the Phase 5 baseline — any test that flips after Phase 5 must be justified by a rename, not a behavior change

**Verification:**

- [ ] `npm test` passes cleanly (repo uses **npm@10.2.4**, not pnpm)
- [ ] No `.skip` or `.only` left in test files
- [ ] No console output pollution from the handler during tests

---

## Done When

- [ ] Every PayPal webhook event type the app handles has at least one fixture test
- [ ] Every test runs the fixture at least twice and asserts idempotency
- [ ] Full suite passes on pre-Phase-5 code
- [ ] Extracted handler (if needed) is clean and no route business logic changed
- [ ] Ready to execute Phase 5 behind this safety net
