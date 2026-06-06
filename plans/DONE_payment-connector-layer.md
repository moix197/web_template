# Plan: Provider-Agnostic Payment Connector Layer

**Created:** 2026-05-28
**Branch:** feature/payment-connector-layer
**Status:** DONE (marked DONE 2026-06-06 — code verified merged to develop)

## Context

The payments package (`packages/payments`) currently has a working PayPal integration but it is not abstracted behind a clean interface. The `initializePaymentProvider` factory returns a union type (`PayPalProvider | MercadoPagoProvider`) that forces callers to type-narrow, the webhook handler (`paypalWebhookHandler.ts`) is PayPal-specific and cannot be shared with a second provider, the subscription route (`upgrade-subscription/route.ts`) contains inline provider-branching logic, and the existing `providers/mercadopago.ts` is a throwaway stub that uses the wrong MP API surface (Preference/one-time, not PreApproval/subscriptions).

This plan refactors the PayPal integration behind a normalized `PaymentProvider` interface, builds a provider registry, then builds MercadoPago subscriptions fresh against that contract. The MercadoPago scope is PLATFORM subscription billing only (SYSTEM-tenant billing tenants for platform access), ARS only, using the platform's own system merchant account — mirroring the PayPal pattern in `upgrade-subscription`.

The sequencing is connector-first: PayPal is wrapped and all existing tests must pass before a single line of MercadoPago code is written.

---

## Risk: high

Overall risk is HIGH. The plan touches the live PayPal integration, restructures three API routes that process real payments, and introduces MercadoPago subscriptions including proration math. Mitigated by: keeping existing integration tests green at every phase, isolating the high-risk proration slice in its own phase, and requiring HIL review for the final end-to-end pass.

---

## Dependencies & Risks

- **PayPal regression risk**: Phases 1–3 restructure the interface and routes that are already serving production traffic. Mitigated by requiring all existing integration tests to remain green before moving to Phase 4.
- **MP PreApproval API surface**: MercadoPago's PreApproval (subscription) API is distinct from Preference (one-time). The throwaway `providers/mercadopago.ts` uses Preference. The new implementation must use `PreApprovalPlan` + `PreApproval` classes from the `mercadopago` v2 SDK.
- **MP webhook payload is indirect**: MP webhooks carry only `data.id`; full details require a GET to the MP API. This means `parseWebhookEvent` for MP is async (must fetch from API) — the `PaymentProvider` interface must declare `parseWebhookEvent` as returning `Promise<CanonicalPaymentEvent>`. **This is already how the interface is defined in Phase 1 — the PayPal implementation must also be async (trivially wraps a synchronous parse in a resolved promise).** The `parseWebhookEvent` GET to the MP API can fail transiently; the implementation must `throw new Error(...)` on a failed API response so the caller's `apiHandler` returns a non-200 status and the MP delivery service retries the webhook.
- **Proration math complexity**: MP proration must match PayPal exactly (charge difference for remaining days, schedule downgrades to period-end). This is isolated in Phase 6.
- **mp_webhook_secret credentials field**: Adding this to `merchantAccounts.credentials` touches the config form, model, and validation. `validate_config` MUST be run after Phase 4. Adding `mp_webhook_secret` is a nested credentials field — NOT a top-level config key — so `categoryConfigMetaSchema.ts` should NOT need updating. Implementer must confirm by checking whether the credentials object shape is captured in the meta-schema (look for a `credentials` key in `categoryConfigMetaSchema.ts`); if it is opaque/untyped there, no change is needed. If it enumerates credential sub-fields, add `mp_webhook_secret`. **`verifyWebhookSignature` must return `false` (and the route must reject with a non-2xx) when `mp_webhook_secret` is absent or empty — never silently allow unsigned webhooks.**
- **Frontend caller migration**: Old PayPal routes (`/api/payments/paypal/*`) must be grepped for and migrated to new generic routes before the old routes are deleted (Phase 3).
- **`cancelPayPalSubscription` generalization**: The BullMQ worker `subscriptionWorkers.ts` may reference `cancelPayPalSubscription` directly. Phase 2 must grep ALL callers (`apps/`, `packages/`, `subscriptionWorkers.ts` explicitly) before renaming to `cancelProviderSubscription`. Update every call site in the same commit — no stale references may remain.
- **Order-sensitivity**: Phases must execute in sequence. Phase 4 (MP credentials + signature) must complete before Phase 5 (MP subscriptions) because Phase 5 depends on the verified `mp_webhook_secret` field existing in the merchant account document.
- **ARS-only currency guard for MP**: `createSubscriptionPlan` must hard-check that `plan.currency === "ARS"` and throw `new Error("MercadoPago subscriptions require ARS currency")` otherwise. The `subscription/route.ts` should propagate this error naturally via `apiHandler`. Tested in Phase 5.
- **Idempotency for MP recurring charges**: The existing `WebhookEvent (tenantId, provider, providerEventId)` unique index must be populated with a stable MP `providerEventId`. For `subscription_authorized_payment`, use the fetched payment's `id` field as `providerEventId`. For `subscription_preapproval` events, use `data.id` from the webhook body. Verify the index covers both cases.
- **Webhook arrives before `checkoutSession` approved**: `parseWebhookEvent` resolves `subscriptionId` from `external_reference`. If the CheckoutSession record does not yet exist (race between redirect and webhook), `dispatchWebhookEvent` must throw so the route returns non-2xx and MP retries — do not silently drop the event. Add an explicit check in Phase 5's dispatcher path.
- **Refund routing for subscription invoices vs. one-time invoices**: A `payment.refunded` canonical event must route correctly for both MP subscriptions (invoice attached to a recurring `transaction`) and PayPal one-time charges (invoice attached to a `checkoutSession`). The dispatcher must resolve the invoice by `providerEventId`/`captureId`, not assume a subscription context. Verified in Phase 7.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name `feature/payment-connector-layer` and base ref `develop` with the user
- [ ] Run `git-wt create feature/payment-connector-layer --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: PaymentProvider interface + canonical PaymentEvent + provider registry scaffold

> **Vertical-slice exception — justified**: This phase produces types and a registry with no runtime behaviour change. It is a pure infrastructure prerequisite: without the interface contract, no provider can implement it, and no downstream phase has anything to wire against. Allowed per the plan-sequential spec ("pure infra prereqs, at most one thin phase").

**Risk:** low
**Mode:** afk
**Type:** typescript
**Success criteria:** `npm run typecheck` passes with zero errors; registry unit test (register, resolve, unknown-provider throws, list) passes; existing Vitest integration tests in `packages/payments` continue to pass unchanged. **QA cannot exercise a user-visible feature yet — this exception is explicitly justified above.**
**Commit message:** `feat(payments): define PaymentProvider interface, CanonicalPaymentEvent type, and provider registry`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/payments/src/interface.ts` | `PaymentProvider` interface (all normalized methods listed below); `CanonicalPaymentEvent` canonical type; provider method signatures |
| create | `packages/payments/src/registry.ts` | `ProviderRegistry` class with `register(name, factory)`, `resolve(name) → PaymentProvider` (throws on unknown), `list() → string[]`; singleton export `providerRegistry` |
| modify | `packages/payments/src/helpers/provider.ts` | Refactor `initializePaymentProvider` to resolve from `providerRegistry` instead of inline if/else; return type becomes `PaymentProvider` (interface) instead of union |
| modify | `packages/payments/src/index.ts` | Re-export `PaymentProvider`, `CanonicalPaymentEvent`, `ProviderRegistry`, `providerRegistry` |
| modify | `packages/payments/src/server.ts` | Re-export everything from `interface.ts` and `registry.ts` |

> **Execution note (deviations from plan):**
> 1. `index.ts` / `server.ts` live at the package root (`packages/payments/index.ts`, `packages/payments/server.ts`), not under `src/`. Edited at their actual locations.
> 2. **PayPal factory registration was pulled forward into Phase 1.** Refactoring `initializePaymentProvider` to resolve from `providerRegistry` left the singleton empty at import time, which broke all live PayPal routes at runtime (`Unknown payment provider: paypal`). To honour Phase 1's "nothing breaks" invariant, a new side-effect module `packages/payments/src/providers/register.ts` registers the PayPal factory (preserving `validatePayPalCredentials` and the existing `PayPalProvider` construction, cast `as unknown as PaymentProvider` until Phase 2 makes it implement the interface). It is imported for its side-effect from `server.ts` only — NOT from the client-safe `index.ts`, so the PayPal SDK stays out of client bundles. Phase 2's "register PayPalProvider factory" line item is therefore already satisfied; Phase 2 only needs to make `PayPalProvider implements PaymentProvider` and rename methods.

**Interface methods to define in `interface.ts`:**
- `createOneTimePayment(params): Promise<CheckoutSessionResponse>` — one-time checkout
- `capturePayment(orderId): Promise<CaptureResponse>` — capture authorized one-time payment
- `getPaymentDetails(paymentId): Promise<PaymentDetails>` — fetch payment status
- `createSubscriptionPlan(plan, deps): Promise<{ billingPlanId: string; productId?: string }>` — idempotently create/retrieve provider plan (caches id in `Plan.meta`); deps = `{getDataFromDb, updateItemFromDb, models}`
- `createSubscription(params): Promise<{ subscriptionId: string; approvalUrl: string }>` — create per-subscriber subscription record
- `getSubscriptionDetails(providerSubscriptionId): Promise<SubscriptionDetails>`
- `cancelSubscription(providerSubscriptionId, reason): Promise<void>`
- `verifyWebhookSignature(headers, body): Promise<boolean>`
- `parseWebhookEvent(headers, body, deps): Promise<CanonicalPaymentEvent>` — async because MP must GET full details; deps = `{systemTenantId, models, getDataFromDb}`

**`CanonicalPaymentEvent` shape:**
```ts
{
  type:
    | "payment.completed"
    | "payment.failed"
    | "payment.refunded"
    | "payment.reversed"
    | "subscription.activated"
    | "subscription.cancelled"
    | "subscription.suspended"
    | "subscription.payment_completed"
    | "subscription.payment_failed"
    | "ignored";
  tenantId: string;
  providerEventId: string;
  providerSubscriptionId?: string;
  invoiceId?: string;
  subscriptionId?: string;         // our MongoDB _id (resolved from external_reference / custom_id)
  amount?: number;
  currency?: string;
  captureId?: string;
  raw: unknown;
}
```

**Steps:**

- [x] Create `packages/payments/src/interface.ts` with `PaymentProvider` interface and `CanonicalPaymentEvent` type; also define supporting return types (`CaptureResponse`, `PaymentDetails`, `SubscriptionDetails`) as interfaces in the same file
- [x] Create `packages/payments/src/registry.ts` with `ProviderRegistry` class and `providerRegistry` singleton
- [x] Refactor `initializePaymentProvider` in `helpers/provider.ts`: call `providerRegistry.resolve(provider)` to get a factory function, pass `{ merchantAccount, tenantId }` to the factory, return `PaymentProvider`
- [x] Update `index.ts` and `server.ts` exports
- [x] Write unit test for registry

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/payments/src/__tests__/registry.test.ts` | `register` + `resolve` resolves correct factory; `resolve` with unknown provider throws; `list` returns registered names |

**Verification:**

- [x] Automated tests pass: `npm run test --workspace=packages/payments` (120/120 unit; integration 18 pass / 1 skip / 2 pre-existing baseline failures, 0 provider-resolution errors)
- [x] `npm run typecheck` passes (or equivalent tsc check for the payments package) — no `typecheck` script exists; `tsc --noEmit -p tsconfig.base.json` holds at the 546-error baseline (no new errors introduced)
- [x] No config top-level keys added/removed — `categoryConfigMetaSchema.ts` NOT changed; no meta-schema test run needed
- [x] Confirm `processPaymentWebhook`, `updateSubscriptionFromWebhook`, `createRecurringInvoiceAndTransaction`, `proration.ts`, `periods.ts`, `deduplication.ts` already exist; do NOT reimplement them — note their locations as a comment in `interface.ts` so Phase 2 knows where to wire them

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Code-reviewer agent has verified this phase (red → fix → re-review green; run via `/execute-prd` subagent dispatch, replacing the manual handoff/`/clear` steps below)
- [ ] ~~Reviewer handoff prompt emitted in a fenced code block~~ (N/A — `/execute-prd` dispatches the code-reviewer as a subagent)
- [ ] ~~Orchestrator cleared context (`/clear`) and pasted the handoff prompt~~ (N/A — see above)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (PayPal factory registration via `register.ts` — see Execution note above)
- [x] Tests for this phase written and passing
- [ ] Documentation updated (deferred to Phase 8 per the Documentation section — no Phase 1 doc obligation)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(payments): define PaymentProvider interface, CanonicalPaymentEvent type, and provider registry`
- [ ] Phase marked complete

---

### Phase 2: PayPalProvider implements PaymentProvider; webhook handler refactored to canonical-event + shared dispatcher

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** ALL existing PayPal integration tests (`checkout-capture`, `subscription-lifecycle`, `edge-cases`, `smoke`, `paypalWebhookHandler`) pass without modification. The PayPal webhook route continues to process all event types correctly via the shared dispatcher.
**Commit message:** `refactor(payments): PayPalProvider implements PaymentProvider interface; canonical webhook dispatcher`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/payments/src/providers/paypal.ts` | Implement `PaymentProvider` interface; rename `createOneTimeOrder` → `createOneTimePayment`; rename `captureOrder` → `capturePayment`; rename `getOrderDetails` → `getPaymentDetails`; add `createSubscriptionPlan` (extract `getOrCreateBillingPlan` logic); `verifyWebhookSignature(headers, body)` drops `webhookId` param (reads from `process.env.PAYPAL_WEBHOOK_ID` internally); add `parseWebhookEvent(headers, body, deps): Promise<CanonicalPaymentEvent>` that translates PayPal event types to canonical types (all existing PayPal→canonical mappings move here from `paypalWebhookHandler.ts`) |
| create | `packages/payments/src/helpers/webhookDispatcher.ts` | `dispatchWebhookEvent(event: CanonicalPaymentEvent, deps): Promise<WebhookDispatchResult>` — provider-agnostic; contains all DB-writing logic extracted from `paypalWebhookHandler.ts` (`processPaymentWebhook`, `updateSubscriptionFromWebhook`, `createRecurringInvoiceAndTransaction`, refund/reversal helpers, tenant-status update); replaces `processPaypalWebhookEvent` as the canonical handler |
| modify | `packages/payments/src/helpers/paypalWebhookHandler.ts` | Retain `processPaypalWebhookEvent` as a **thin shim** that calls `provider.parseWebhookEvent` then `dispatchWebhookEvent`; no event-branching logic remains here; all existing tests must still pass through this shim |
| modify | `packages/payments/src/helpers/subscription.ts` | `getOrCreateBillingPlan` delegates to `provider.createSubscriptionPlan`; `cancelPayPalSubscription` renamed to `cancelProviderSubscription` (reads `checkoutSession.provider`, resolves via registry, calls `provider.cancelSubscription`) — grep for all callers first |
| modify | `packages/payments/src/server.ts` | Export `dispatchWebhookEvent`, `WebhookDispatchResult` |
| modify | `packages/payments/src/registry.ts` | Register PayPalProvider factory in the singleton `providerRegistry` so it is available at import time |

> **Execution note (deviations from plan):**
> 1. **Registration already done in Phase 1** via `providers/register.ts` — Phase 2 only dropped the transient `as unknown` cast there once `PayPalProvider implements PaymentProvider`. `registry.ts` itself was not modified.
> 2. **Method renames kept legacy aliases.** `createOneTimeOrder`/`captureOrder`/`getOrderDetails`/`createSubscriptionWithCycles` remain as `@deprecated` thin delegates so the un-deleted Phase-3 routes + existing tests stay green without modification. Marked `TODO(Phase 3): remove`.
> 3. **Added `subscription.expired` to the `CanonicalPaymentEvent` union** (beyond the plan's 10-member list). Required to preserve the existing `BILLING.SUBSCRIPTION.EXPIRED → status:"expired"` test — `expired` and `cancelled` are distinct terminal statuses in `statusTypes.ts`, so collapsing them would lose information. Reviewer confirmed sound. Dispatcher has a `dispatchSubscriptionExpired` path.
> 4. Caller of the renamed `cancelPayPalSubscription` updated in `subscriptionLifecycle.ts`; old name retained as a deprecated re-export (zero live callers — the only textual match is inside a `/* DISABLED */` comment block).
>
> **➜ Phase 3 cleanup carried forward (code-review nit):** when the thin shim `paypalWebhookHandler.ts` is deleted in Phase 3, also retire its inline `parsePayPalEventToCanonical` duplicate — the canonical mapping should live only in `paypal.ts` `parseWebhookEvent`.

**Steps:**

- [x] Before any edits, run `npm run test --workspace=packages/payments` to record the current green baseline
- [x] **Reuse check**: confirm `processPaymentWebhook`, `updateSubscriptionFromWebhook`, `createRecurringInvoiceAndTransaction`, `proration.ts`, `periods.ts`, `deduplication.ts`, `contact.ts`, `invoice.ts` all exist; wire them into `webhookDispatcher.ts` — do NOT reimplement any of their logic
- [x] Grep for all callers of `cancelPayPalSubscription` across the repo (`apps/`, `packages/`, `subscriptionWorkers.ts` explicitly); list them in a comment in `subscription.ts` before renaming
- [x] Grep for all callers of `getOrCreateBillingPlan` and `processPaypalWebhookEvent` to ensure no callers are missed
- [x] Implement `PaymentProvider` on `PayPalProvider`: add missing interface methods; rename methods as specified (legacy names kept as deprecated aliases — see Execution note); ensure existing internal method bodies are preserved
- [x] Extract all event-branching logic from `paypalWebhookHandler.ts` into `providers/paypal.ts`'s `parseWebhookEvent` (returns `Promise<CanonicalPaymentEvent>`)
- [x] Create `webhookDispatcher.ts` with `dispatchWebhookEvent`: wire in `processPaymentWebhook`, `updateSubscriptionFromWebhook`, `createRecurringInvoiceAndTransaction` from existing helpers; the dedup `WebhookEvent` insert moves here (provider-agnostic, uses existing `deduplication.ts`)
- [x] Thin down `paypalWebhookHandler.ts` to: parse → `dispatchWebhookEvent(canonicalEvent, deps)` (dedup is now inside dispatcher)
- [x] Update `subscription.ts`: `cancelProviderSubscription` reads `checkoutSession.provider` and dispatches via registry; update all grepped call sites
- [x] Register `PayPalProvider` factory in `registry.ts` (already satisfied in Phase 1 via `register.ts`)
- [x] Run all tests; all must be green

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/payments/src/__tests__/paypalWebhookHandler.test.ts` | Verify all existing test cases still pass through the thin shim; add one test asserting `parseWebhookEvent` returns correct `CanonicalPaymentEvent.type` for each PayPal event type |
| create | `packages/payments/src/__tests__/webhookDispatcher.test.ts` | Unit tests for `dispatchWebhookEvent`: each canonical event type triggers correct DB operation (mock DB deps); idempotency path (`already_processed`) short-circuits; refund path marks transaction + invoice `refunded`; reversal path marks transaction `failed` without touching invoice |

**Verification:**

- [x] All existing test files pass unchanged: `npm run test --workspace=packages/payments` (146 unit pass; integration 18 pass / 1 skip / 2 known baseline failures, unchanged)
- [x] New `webhookDispatcher.test.ts` passes
- [x] No config top-level keys added/removed — no meta-schema change needed

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Code-reviewer agent has verified this phase (verdict: green; 2 non-blocking nits noted, deferred to Phase 3)
- [ ] ~~Reviewer handoff prompt emitted~~ / ~~Orchestrator cleared context & pasted handoff~~ (N/A — `/execute-prd` dispatches the code-reviewer as a subagent)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (subscription.expired rationale + Phase 3 cleanup item recorded in Execution note)
- [x] Tests for this phase written and passing
- [ ] Documentation updated (deferred to Phase 8 per the Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `refactor(payments): PayPalProvider implements PaymentProvider interface; canonical webhook dispatcher`
- [ ] Phase marked complete

---

### Phase 3: Generic provider-parameterized routes; delete old PayPal routes + throwaway MP files; migrate frontend callers

**Risk:** medium
**Mode:** afk
**Type:** mixed
**Success criteria:** PayPal one-time payment and subscription flows work end-to-end through the new generic routes in integration tests. Frontend callers of `/api/payments/paypal/*` have been migrated. Old routes and throwaway files are deleted and referenced nowhere.
**Commit message:** `refactor(payments): generic provider-parameterized routes; remove legacy PayPal-specific routes`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/app/api/payments/checkout/route.ts` | **Replace** existing MP-hardwired stub; generic one-time checkout route: `requireUserWithRole` (category: "userTenants"); reads `merchantAccountId` from body, fetches merchant account from DB to resolve `provider`, calls `providerRegistry.resolve(provider)` → `provider.createOneTimePayment(...)`, creates CheckoutSession record; use `validateValuesFromDataModelAndReturnOnlyValidOnes` before `addItemToDb`; throw errors — no manual try/catch |
| create | `apps/base-app/src/app/api/payments/capture/route.ts` | New generic capture route (replaces `/paypal/capture`): `requireUserWithRole` (category: "userTenants"); reads `sessionId` from body, fetches CheckoutSession to resolve `provider`, calls `provider.capturePayment(providerSessionId)`, updates CheckoutSession + Invoice via `updateItemFromDb`; throw errors |
| modify | `apps/base-app/src/app/api/payments/upgrade-subscription/route.ts` | **Rename file** to `apps/base-app/src/app/api/payments/subscription/route.ts`; retain existing `requireUserWithRole` (category: "userTenants"); replace PayPal-specific `if (provider === "paypal")` block with: `const p = providerRegistry.resolve(provider)` → `p.createSubscriptionPlan(plan, deps)` → `p.createSubscription(...)` → create CheckoutSession; downgrade path unchanged (provider-agnostic already); remove MercadoPago TODO stub |
| create | `apps/base-app/src/app/api/webhooks/[provider]/route.ts` | New dynamic webhook route: reads `provider` from `params`, fetches connected merchant account for that provider+systemTenantId, calls `providerRegistry.resolve(provider)` → `provider.verifyWebhookSignature(headers, body)` → `provider.parseWebhookEvent(headers, body, deps)` → `dispatchWebhookEvent(canonicalEvent, deps)`. **No `requireUserWithRole` here — webhook routes are called by the payment provider, not by logged-in users. Signature verification is the sole auth mechanism. Confirm this is consistent with the existing PayPal webhook route pattern.** |
| delete | `apps/base-app/src/app/api/payments/paypal/create-order/route.ts` | Replaced by generic checkout route |
| delete | `apps/base-app/src/app/api/payments/paypal/capture/route.ts` | Replaced by generic capture route |
| delete | `apps/base-app/src/app/api/payments/paypal/create-subscription/route.ts` | Replaced by generic subscription route |
| delete | `apps/base-app/src/app/api/webhooks/paypal/route.ts` | Replaced by `[provider]` dynamic route |
| delete | `apps/base-app/src/app/api/webhooks/mercadopago/route.ts` | Throwaway stub; replaced by `[provider]` dynamic route |
| delete | `packages/payments/src/providers/mercadopago.ts` | Throwaway stub using wrong MP API surface (Preference/one-time); will be replaced in Phase 5 |

> **Execution note (deviations / clarifications):**
> 1. **Auth is expressed via `customApiHandler`'s `auth` block**, not a literal `requireUserWithRole` call — this is the canonical pattern in this codebase. checkout/capture/subscription carry `auth` with `systemRoles` + category-scoped `requiredPermissions` (`checkoutSessions:*`, `subscriptions:update`); the `[provider]` webhook route has NO `auth` block (signature verification is the sole gate), matching the deleted PayPal route. Reviewer confirmed invariant-compliant.
> 2. **`[provider]` webhook route derives `provider` from the URL pathname's last segment** (not Next.js `params`), because `customApiHandler` invokes handlers as `(req)` only — matches the existing `[action]` queue-route pattern. Unknown providers are rejected via `providerRegistry.list().includes(...)` before any work.
> 3. **Shim cleanup (Phase 2 carried-forward nit resolved):** tests still import `processPaypalWebhookEvent`, so the shim was kept but rewritten to delegate to `PayPalProvider.parseWebhookEvent` (credential-free construction; mapping makes no API call). The inline `parsePayPalEventToCanonical`/`resolveCaptureTransactionId` duplicate was deleted — canonical mapping now lives ONLY in `paypal.ts`.
> 4. **Legacy aliases removed:** `createOneTimeOrder` + `createSubscriptionWithCycles` (zero callers after route migration) deleted. `captureOrder`/`getOrderDetails` retained — they are real internal methods (raw-response bodies) used by `capturePayment`/`getPaymentDetails`, not dead aliases.
> 5. **Frontend callers migrated:** `packages/base-ui/src/components/payments/PayPalButton.tsx` and `apps/base-app/src/data/config/tenants.ts` (`actionConfig.endpoint`).
> 6. **Code-review nit fixed:** added `tenantId` to the `otherTransactions` query in `capture/route.ts` (CLAUDE.md "never query without tenantId" invariant). Two other nits (pre-existing `as any` casts; unguarded `JSON.parse` → 500 on malformed webhook body, still non-2xx) judged not worth fixing.
> 7. **PayPal proration remains PayPal-narrowed in `subscription/route.ts`** — non-PayPal prorated upgrades throw until Phase 6 generalizes proration onto the interface. Non-prorated new subscriptions already use the generic path. (Expected per plan; Phase 6 handles this.)

**Steps:**

- [x] **Grep frontend callers FIRST**: found `PayPalButton.tsx` + `tenants.ts` (actionConfig.endpoint)
- [x] For each frontend caller found, update the fetch path to the new generic route and adjust request body shape if needed
- [x] Create `apps/base-app/src/app/api/payments/capture/route.ts` (generic capture)
- [x] Rewrite `apps/base-app/src/app/api/payments/checkout/route.ts` as generic one-time checkout (remove MercadoPago-hardwired imports)
- [x] Move and rewrite `upgrade-subscription/route.ts` → `subscription/route.ts` with provider-agnostic dispatch
- [x] Create `apps/base-app/src/app/api/webhooks/[provider]/route.ts`
- [x] Delete the files listed above (6 files: 3 paypal routes + 2 webhook routes + mercadopago stub)
- [x] Verify no import anywhere still references the deleted paths (grep returned ZERO stale refs)
- [x] Update integration tests that reference old route paths to use new paths
- [x] Run full payment test suite

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/payments/src/__tests__/integration/checkout-capture.test.ts` | Update any hardcoded route paths to new generic routes; verify PayPal one-time flow still passes |
| modify | `packages/payments/src/__tests__/integration/subscription-lifecycle.test.ts` | Update route paths to `/api/payments/subscription` and `/api/webhooks/paypal` → `/api/webhooks/paypal` (dynamic param resolves same); verify PayPal subscription lifecycle passes |

**Verification:**

- [x] `grep ... "paypal/create-order|paypal/capture|paypal/create-subscription|/webhooks/paypal|/webhooks/mercadopago|providers/mercadopago"` returns zero results
- [x] All existing integration tests pass: `npm run test --workspace=packages/payments` (unit 146/146; integration 18 pass / 1 skip / 2 known baseline failures, unchanged)
- [x] TypeScript build passes: `npm run typecheck` — no script; `tsc --noEmit -p tsconfig.base.json` DROPPED 547 → 536 (deletions removed errors, none added)
- [x] No config top-level keys added/removed — no meta-schema change needed

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Code-reviewer agent has verified this phase (verdict: green; 1 nit fixed — tenantId on capture query; 2 nits judged not worth fixing)
- [ ] ~~Reviewer handoff prompt emitted~~ / ~~Orchestrator cleared context & pasted handoff~~ (N/A — `/execute-prd` dispatches the code-reviewer as a subagent)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (Execution note above)
- [x] Tests for this phase written and passing
- [ ] Documentation updated (deferred to Phase 8 per the Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `refactor(payments): generic provider-parameterized routes; remove legacy PayPal-specific routes`
- [ ] Phase marked complete

---

### Phase 4: `mp_webhook_secret` credentials field + merchantAccounts touchpoints + MP x-signature HMAC-SHA256 verification

**Risk:** low
**Mode:** afk
**Type:** security
**Success criteria:** A forged MP webhook (invalid `x-signature`) is rejected with `status: "error"` by the `[provider]` route (verified via integration test with a crafted fake signature). A valid signature (constructed with the known test secret) passes verification. No regressions in PayPal signature verification.
**Commit message:** `feat(payments): add mp_webhook_secret credentials field and MercadoPago HMAC-SHA256 webhook signature verification`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/payments/src/providers/mercadopago.ts` | **New file** (throwaway was deleted in Phase 3): create `MercadoPagoProvider` implementing `PaymentProvider` for the subscription scope; implement `verifyWebhookSignature(headers, body)` with real HMAC-SHA256 x-signature logic; implement `parseWebhookEvent` as async stub (returns `{type: "ignored"}` for all events — full event parsing comes in Phase 5); one-time methods (`createOneTimePayment`, `capturePayment`, `getPaymentDetails`) throw `new Error("MercadoPago: one-time payments not supported in v1")` |
| modify | `packages/payments/src/registry.ts` | Register `MercadoPagoProvider` factory in `providerRegistry` |
| modify | `packages/payments/src/types.ts` | Add `mp_webhook_secret?: string` to `MercadoPagoCredentials` interface |
| modify | relevant merchantAccounts config file in `apps/base-app/src/data/config/` | Add `mp_webhook_secret` as an encrypted credential field in the merchantAccounts config form for the MercadoPago provider section (mark as `type: "password"` / sensitive) |
| modify | relevant merchantAccounts model file | Ensure `credentials.mp_webhook_secret` is included in the model's credentials schema (follow the existing encrypted-credentials pattern) |

> **Execution note (deviations / clarifications):**
> 1. Config file is `apps/base-app/src/data/config/merchantAccount.ts` (sensitive `apiCredential` field under `credentials` for the MP section). Model is `apps/base-app/src/data/models/MerchantAccounts.model.ts` — `credentials` is an opaque `Mixed` blob encrypted wholesale by existing model hooks, so no per-key schema change was needed (documented the MP keys in a comment). `validate_config` → `ok` (0 errors).
> 2. **MP factory registered in `register.ts`** (server-only), not `registry.ts` — consistent with Phases 1-2. Both `paypal` and `mercadopago` factories now registered.
> 3. **`categoryConfigMetaSchema.ts` NOT changed** — `mp_webhook_secret` is a nested `credentials` field; the meta-schema enumerates only top-level keys (no `credentials`/`apiCredential` entry), confirmed via grep.
> 4. **`server.ts` got one MP export line** (mirrors PayPal's export touchpoint).
> 5. **Integration test reproduces the `[provider]` route flow** (`handleMercadoPagoWebhook`) rather than importing the route file — the codebase convention (app `@/` aliases + `customApiHandler` aren't importable from the package). It uses the REAL `verifyWebhookSignature`, real registry, real encrypting model, real dispatcher; a drift-guard comment cross-references the route. Reviewer confirmed the security property is genuinely exercised.
>
> **✅ RESOLVED (credential-key naming mismatch — fixed post-Phase-4 in commit `bd2e6af`):** `MercadoPagoCredentials` now uses `mp_access_token` / `mp_public_key` (matching the config/model/test convention and PayPal's `pp_` prefix); `validateMercadoPagoCredentials` reads `mp_access_token`. Unit tests + tsc green. Phase 5 may still add `mp_user_id?` to the type if the MP SDK requires it, but the access-token contract is now correct.

**x-signature verification algorithm (implement exactly):**
1. **Guard**: if `mp_webhook_secret` is absent, empty string, or `undefined`, immediately return `false` — do NOT fall through to unsigned acceptance
2. Parse `x-signature` header: extract `ts` and `v1` values (format: `ts=<epoch>,v1=<hex>`)
3. Extract `data.id` from webhook body and `x-request-id` header
4. Build template string: `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`
5. Compute `HMAC-SHA256(template, mp_webhook_secret)` using Node.js `crypto`
6. Compare hex digest to `v1` using `crypto.timingSafeEqual(Buffer.from(computed,'hex'), Buffer.from(v1,'hex'))` — **NEVER string `===`** (timing attack)
7. Return `false` if any field is missing, buffers differ in length, or `timingSafeEqual` returns `false`
8. **Never log `mp_webhook_secret`** — the existing `sanitizeWebhookPayload` handles payload sanitization; ensure the secret is not passed into any log call in this path

**Steps:**

- [x] Call `get_config_api` for the `merchantAccounts` category to understand the authoritative config shape before editing
- [x] Create new `packages/payments/src/providers/mercadopago.ts` with `MercadoPagoProvider` class implementing `PaymentProvider`; implement `verifyWebhookSignature` per the algorithm above using Node.js `crypto` (no external deps); stub all other methods (one-time → throw "not supported in v1"; subscription → throw "Phase 5"; parseWebhookEvent → ignored-stub)
- [x] Register `MercadoPagoProvider` in `registry.ts` (registered in `register.ts` per Phases 1-2)
- [x] Add `mp_webhook_secret?: string` to `MercadoPagoCredentials` in `types.ts`
- [x] Edit the merchantAccounts config to add `mp_webhook_secret` as a sensitive credential field in the MP provider section
- [x] Edit the merchantAccounts model to include the field in the credentials sub-schema (opaque `Mixed`, encrypted by existing hooks)
- [x] Call `validate_config` on the merchantAccounts config to verify no registration errors (→ ok, 0 errors)
- [x] Confirm `mp_webhook_secret` is a nested credentials field, NOT a top-level config key — `categoryConfigMetaSchema.ts` NOT changed (meta-schema enumerates only top-level keys; confirmed via grep)
- [x] Write tests (see Tests section below)

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/payments/src/__tests__/mp-signature.test.ts` | `verifyWebhookSignature` pure function extracted from `MercadoPagoProvider` (or tested via provider instance with known credentials): valid signature returns `true`; tampered body returns `false`; missing `x-signature` header returns `false`; missing `x-request-id` returns `false`; **absent/empty `mp_webhook_secret` returns `false` without throwing** (not silently accepting unsigned); timing-safe comparison (structural test that `crypto.timingSafeEqual` is used, not `===`) |
| create | `packages/payments/src/__tests__/integration/mp-signature-rejection.test.ts` | Integration test against the `[provider]/route.ts` handler: POST to `/api/webhooks/mercadopago` with forged `x-signature` → response `{status: "error"}`; POST with valid constructed signature → response is NOT `{status: "error"}` (accepted for processing, returns `ignored` since parsing is stubbed) |

**Verification:**

- [x] `npm run test --workspace=packages/payments` passes (unit 156 pass incl. new signature tests; integration 20 pass / 1 skip / 2 known baseline failures, unchanged; tsc 536 unchanged)
- [x] `validate_config` returns no errors for merchantAccounts config
- [x] Confirm `categoryConfigMetaSchema.ts` decision — no change needed (`credentials` not enumerated in meta-schema; only top-level keys are)
- [x] PayPal integration tests still pass (no regression)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Code-reviewer agent has verified this phase (verdict: green; x-signature algorithm exact match across all 8 steps; 1 nit fixed — drift-guard comment; 1 nit recorded as Phase 5 prerequisite; 1 nit skipped)
- [ ] ~~Reviewer handoff prompt emitted~~ / ~~Orchestrator cleared context & pasted handoff~~ (N/A — `/execute-prd` dispatches the code-reviewer as a subagent)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (drift-guard comment; credential-key naming recorded as Phase 5 prerequisite)
- [x] Tests for this phase written and passing
- [ ] Documentation updated (deferred to Phase 8 per the Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(payments): add mp_webhook_secret credentials field and MercadoPago HMAC-SHA256 webhook signature verification`
- [ ] Phase marked complete

---

### Phase 5: MercadoPago subscriptions happy path — PreApprovalPlan caching + PreApproval create + canonical event parsing + recurring invoice/transaction

**Risk:** high
**Mode:** afk
**Type:** backend
**Success criteria:** In sandbox, a tenant can: (1) call `/api/payments/subscription` with an MP merchant account and receive an `approvalUrl`; (2) the MP `subscription.activated` canonical event processed by `dispatchWebhookEvent` sets the subscription to `active`; (3) an MP `subscription.payment_completed` event creates a recurring invoice + transaction. Integration tests with MP fixtures cover all three steps without a live network call.
**Commit message:** `feat(payments): MercadoPago subscription happy path — PreApprovalPlan, PreApproval, canonical event parsing`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/payments/src/providers/mercadopago.ts` | Implement `createSubscriptionPlan(plan, deps)`: create/cache `PreApprovalPlan` id in `plan.meta.mercadopago_billing_plan_id` (mirroring `getOrCreateBillingPlan` for PayPal); implement `createSubscription(params)`: create `PreApproval` linked to the plan, set `external_reference` to `systemTenantId:subscriptionId`, return `{ subscriptionId: preApproval.id, approvalUrl: preApproval.init_point }`; implement `getSubscriptionDetails(id)`: GET PreApproval; implement `cancelSubscription(id, reason)`: PATCH PreApproval status to `cancelled`; implement `parseWebhookEvent(headers, body, deps)`: parse MP event types → canonical types (see mapping below) — for `subscription_authorized_payment` must GET payment details via MP API to read `external_reference`; `mapPaymentStatus(mpStatus)`: `authorized → active`, `pending → payment_session_pending`, `paused → suspended`, `cancelled → cancelled` |
| create | `packages/payments/src/__tests__/mp-fixtures/subscription-preapproval-activated.json` | Captured/crafted MP `subscription_preapproval` webhook body with status `authorized` |
| create | `packages/payments/src/__tests__/mp-fixtures/subscription-authorized-payment.json` | Captured/crafted MP `subscription_authorized_payment` webhook body (recurring charge; `data.id` points to a payment) |
| create | `packages/payments/src/__tests__/mp-fixtures/subscription-preapproval-cancelled.json` | Captured/crafted MP `subscription_preapproval` webhook body with status `cancelled` |
| create | `packages/payments/src/__tests__/mp-fixtures/subscription-preapproval-paused.json` | Captured/crafted MP `subscription_preapproval` webhook body with status `paused` (→ suspended) |

> **Execution note (deviations / clarifications):**
> 1. **MP SDK v2 classes used:** `MercadoPagoConfig({ accessToken: mp_access_token })` built per-call; `PreApprovalPlan.create(...)`; `PreApproval.create/get/update`; `Payment.get`. Mocked in tests via `vi.mock("mercadopago")` with `function` constructors.
> 2. **`mapPaymentStatus` kept (NOT dead code).** Code-review flagged it as dead, but `apps/base-app/src/app/api/webhooks/[provider]/route.ts` injects `(provider as any).mapPaymentStatus?.bind(provider)` into the dispatcher deps, so MP's mapper IS wired in and is needed for Phase 7 MP refund/reversal routing (which flows through the dispatcher's `mapPaymentStatus(captureStatus)` paths). Retained deliberately.
> 3. **`payment_session_pending` correction:** the plan's `pending → payment_session_pending` mapping used a string that is NOT in `PaymentStatusValues` (it's a Subscription-model enum value). `mapPaymentStatus` returns `"pending"` (a valid `PaymentStatus`). All status strings used are valid per `statusTypes.ts`.
> 4. **`validateValuesFromDataModelAndReturnOnlyValidOnes` intentionally NOT called** before the `plan.meta.mercadopago_billing_plan_id` cache write — matches the existing PayPal `getOrCreateBillingPlan` precedent. The write targets the opaque `Mixed` `meta` field; running validation risks stripping the very cached id being written. Justified deviation from the plan's literal step.
> 5. **Dispatcher `payment_completed` dual-path:** added an `else if (event.subscriptionId)` branch (MP, resolves our MongoDB `_id` from `external_reference`) alongside the preserved PayPal `providerSubscriptionId` branch. PayPal one-time + recurring paths untouched (reviewer confirmed no regression). Webhook-before-session race throws on both activated and payment_completed paths.
> 6. **`mp_user_id` NOT added** to the type — the SDK happy path didn't require it. Add in a later phase only if needed.
> 7. **Test PlanSchema** got a `meta` field (mirrors prod `Plans.model.ts`) — test-harness only.
> 8. **Fixtures are crafted** to match MP v2 shapes from the SDK types; each carries a comment that they MUST be validated against a real MP sandbox response in Phase 8 (manual). Integration tests mock all MP API GETs (offline).

**MP event type → canonical type mapping:**
- `subscription_preapproval` with status `authorized` → `subscription.activated`
- `subscription_preapproval` with status `cancelled` → `subscription.cancelled`
- `subscription_preapproval` with status `paused` → `subscription.suspended`
- `subscription_authorized_payment` → `subscription.payment_completed` (async: GET payment to resolve `external_reference` = `systemTenantId:subscriptionId`)
- `payment` / `payment.updated` with status `rejected` → `subscription.payment_failed`
- All other event types → `ignored`

**Steps:**

- [x] **PREREQUISITE (carried from Phase 4) — ALREADY DONE in commit `bd2e6af`:** `MercadoPagoCredentials` type now uses `mp_access_token`/`mp_public_key`; `validateMercadoPagoCredentials` reads `mp_access_token`. When reading credentials in MP SDK calls, use the `mp_`-prefixed keys. Add `mp_user_id?` to the type only if the SDK requires it.
- [x] Read MP SDK v2 source for `PreApprovalPlan` and `PreApproval` class constructors and method signatures (checked `node_modules/mercadopago/dist` types)
- [x] Implement `createSubscriptionPlan` in `MercadoPagoProvider`: **ARS guard throws first**; caches `plan.meta.mercadopago_billing_plan_id`; creates `PreApprovalPlan` on miss; persists id via `updateItemFromDb` (validation intentionally skipped for the Mixed `meta` write — see Execution note #4)
- [x] **Rollback note documented in code:** a failed `PreApproval.create()` after a fresh `PreApprovalPlan` leaves the cached plan id for idempotent reuse — no rollback
- [x] Implement `createSubscription`: `PreApproval` with `external_reference = "${systemTenantId}:${subscriptionId}"`; returns `{ subscriptionId: result.id, approvalUrl: result.init_point }`
- [x] Implement `parseWebhookEvent`: async; stable `providerEventId` (preapproval→`data.id`, authorized_payment→fetched `payment.id`); GETs PreApproval/Payment; **failed MP GET throws (not `ignored`)** → non-2xx → MP retries
- [x] **Webhook-before-session race**: dispatcher throws `CheckoutSession not found` when subscriptionId/providerSubscriptionId not resolvable → non-2xx → MP retries
- [x] **MP fixtures crafted + offline mocks**: integration tests mock MP API GETs with fixture data; fixtures flagged for real-sandbox validation in Phase 8
- [x] Write integration tests (see Tests section)

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/payments/src/__tests__/mp-event-parsing.test.ts` | Unit tests for `MercadoPagoProvider.parseWebhookEvent` with mocked MP API calls: `subscription_preapproval` (authorized) → `subscription.activated` with correct `subscriptionId` and stable `providerEventId`; `subscription_preapproval` (cancelled) → `subscription.cancelled`; `subscription_preapproval` (paused) → `subscription.suspended`; `subscription_authorized_payment` → `subscription.payment_completed` with `amount`, `currency`, and payment `id` as `providerEventId`; unknown event → `ignored`; **MP API GET failure throws (does not return ignored)** |
| create | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` | Integration test using `useIntegrationDb()` harness + MP fixture bodies: (1) simulate `createSubscriptionPlan` + `createSubscription` (mock MP API returns); assert `Plan.meta.mercadopago_billing_plan_id` persisted; assert CheckoutSession created with `provider: "mercadopago"` and `approvalUrl`; (2) call `dispatchWebhookEvent` with `subscription.activated` canonical event; assert subscription status → `active`, old active subs cancelled; (3) call `dispatchWebhookEvent` with `subscription.payment_completed`; assert invoice + transaction created with correct amounts; **(4) `createSubscriptionPlan` with non-ARS currency throws**; **(5) `dispatchWebhookEvent` with unknown `subscriptionId` throws (webhook-before-session race)** |

**Verification:**

- [x] `npm run test --workspace=packages/payments` — all tests green including new MP tests (unit 166; integration 31 pass / 1 skip / 2 known baseline failures)
- [x] PayPal integration tests still pass (no regression in dispatcher)
- [x] No config top-level keys added/removed

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Code-reviewer agent has verified this phase (verdict: green; "dead mapPaymentStatus" nit rejected after verifying it IS wired via the [provider] route; abandoned-approaches comment trimmed; validate-before-write deviation documented)
- [ ] ~~Reviewer handoff prompt emitted~~ / ~~Orchestrator cleared context & pasted handoff~~ (N/A — `/execute-prd` dispatches the code-reviewer as a subagent)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (Execution note above)
- [x] Tests for this phase written and passing
- [ ] Documentation updated (deferred to Phase 8 per the Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(payments): MercadoPago subscription happy path — PreApprovalPlan, PreApproval, canonical event parsing`
- [ ] Phase marked complete

---

### Phase 6: MercadoPago proration — upgrade (prorated charge) and downgrade (scheduled)

**Risk:** high
**Mode:** afk
**Type:** backend
**Success criteria:** `/api/payments/subscription` with an MP merchant account correctly handles: (a) upgrade → prorated `PreApproval` with two billing cycles (trial cycle = prorated amount for remaining days, then regular); (b) downgrade → sets `cancelAt`, creates `scheduled` subscription. Proration math matches PayPal exactly (same `calculateProratedCharge` helper, same `daysRemaining` formula). Integration tests with date-controlled fixtures validate the math independently of the MP API.
**Commit message:** `feat(payments): MercadoPago proration — prorated upgrade and scheduled downgrade`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/payments/src/providers/mercadopago.ts` | Extend `createSubscription` to accept optional `proration?: ProratedCharge` param; when present, create a `PreApprovalPlan` with two billing cycles (trial cycle: `frequency_type=days, frequency=daysRemaining, transaction_amount=proratedAmount`; regular cycle: normal plan price); pass dynamic plan id to `PreApproval` |
| modify | `apps/base-app/src/app/api/payments/subscription/route.ts` | For MP + upgrade scenario: call `calculateProratedCharge` (same as PayPal path); pass proration to `provider.createSubscription`; for MP + downgrade: identical downgrade path as PayPal (set `cancelAt`, create `scheduled` subscription) — no provider-specific code needed since downgrade does not call the provider API |

> **Execution note — Option B pivot (the plan's original MP proration design was infeasible):**
> The plan assumed MP could mirror PayPal's in-plan two-cycle proration. It cannot: **MercadoPago has no server-side stored card to charge** (the PreApproval card token only exists after the customer approves at `init_point`), and MP `PreApprovalPlan.auto_recurring` is single-tier (`free_trial` can only be *free*, no custom trial price). The first implementation was billing-INVERTED (code-review RED): it gave the remaining days free and set the recurring `transaction_amount` to the prorated difference → perpetual under-charge.
> **Orchestrator chose "Option B"** (two-redirect, charge-immediately, nothing deferred — deferral = abuse risk):
> - **Recurring**: `PreApprovalPlan.auto_recurring.transaction_amount = full plan.price`, `free_trial = daysRemaining` to defer ONLY the first full recurring charge to the next period boundary (not a free ride).
> - **Prorated difference**: a separate one-off MercadoPago **Checkout Preference** for `proratedAmount`, `external_reference = "${tenantId}:${subId}:proration"`, returned as a second URL `prorationChargeUrl`. Collected immediately via its own checkout; recorded idempotently on its `payment` webhook (rejected → `subscription.payment_failed` → suspend).
> - `createSubscription` return type generalized to `{ subscriptionId, approvalUrl, prorationChargeUrl? }` (PayPal returns `prorationChargeUrl: undefined`; its native two-cycle plan is unchanged).
> Code-review (Option B backend): **green** — money traced: customer pays exactly the prorated difference now + full price from the next boundary, no double-charge, no free gap, nothing deferred.
>
> **Frontend two-redirect — DONE (commits `3041723` + `f626fda`):** Implemented frontend-only via `sessionStorage` (no backend `back_url` change needed — the Preference `back_urls.success` is `/payments/success`, which resumes to `approvalUrl`):
> - `SelectionGrid.tsx` (producer): when the `/subscription` response has `prorationChargeUrl`, persists `{ url: approvalUrl, ts }` under the shared `MP_PENDING_APPROVAL_KEY` (exported from `@moix197/helpers`), then redirects to `prorationChargeUrl`. No `prorationChargeUrl` → direct redirect to `approvalUrl` (unchanged for PayPal / non-prorated).
> - `apps/base-app/src/app/payments/success/page.tsx`: on mount, if a fresh (<15 min TTL) entry exists, removes it and resumes to `approvalUrl` — guarded by an open-redirect allowlist (https + MercadoPago host). Stale/invalid → normal success, no redirect.
> - `apps/base-app/src/app/payments/cancel/page.tsx`: clears the key so an abandoned proration cannot silently proceed to approval.
> - Hardening (code-review yellow→green): 15-min TTL kills stale-resume; shared key const prevents producer/consumer desync; MP-host allowlist + `https` guard is defense-in-depth. A code-review RE-PASS on the hardening caught an **open-redirect bypass** (the host allowlist used `endsWith` on bare hosts, so `evilmercadopago.com` passed) — fixed in `e034b8a` to `host === h || host.endsWith("." + h)` (exact-or-subdomain only, bypass-proof; TTL + shared-const fixes confirmed correct). Final frontend verdict: green.
>
> **⚠️ STILL REMAINING — Phase 8 (hil, sandbox-coupled):** MP **sandbox validation** of the full round-trip (Preference payment → `/payments/success` resume → PreApproval approval → `subscription_preapproval` webhook activates), confirmation that MP redirects to `back_urls.success` in the SAME tab (sessionStorage doesn't cross tabs), and validation of the crafted `mp-fixtures/*.json` against real sandbox responses. The billing-correctness backend + frontend sequencing are code-complete and reviewed green; only live-sandbox confirmation is outstanding.

**Steps:**

- [x] Read `packages/payments/src/helpers/proration.ts` to understand `calculateProratedCharge` signature and output shape before modifying anything
- [x] Read the PayPal upgrade path in `subscription/route.ts` (after Phase 3) to understand the exact two-billing-cycle structure being mirrored
- [x] Extend `MercadoPagoProvider.createSubscription` to accept optional `proration` (Option B: full-price recurring + free_trial alignment + one-off Preference for the difference — see Execution note; the plan's original "two-cycle dynamic plan" was infeasible)
- [x] Update `subscription/route.ts`: single shared `calculateProratedCharge` call; pass proration to `provider.createSubscription` for all providers (no provider branching); returns both urls
- [x] Verify the downgrade path in `subscription/route.ts` is provider-agnostic (confirmed — cancelAt + scheduled sub, no provider API call)
- [x] Write tests
- [x] Build the frontend two-redirect sequencing (`prorationChargeUrl` → `approvalUrl` via sessionStorage; `/payments/success` resume + `/payments/cancel` clear; TTL + open-redirect guard + shared key const) — commits `3041723` + `f626fda`, code-review green
- [ ] **PENDING → Phase 8 (hil, sandbox-only):** validate the full MP round-trip + same-tab back_url behaviour + `mp-fixtures` shapes against the live sandbox

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/payments/src/__tests__/mp-proration.test.ts` | Pure unit tests for MP proration: given a known `currentPeriodStart`, `currentPeriodEnd`, `oldPrice`, `newPrice` → assert `proratedAmount` and `daysRemaining` match the values from `calculateProratedCharge`; use `vi.useFakeTimers()` to fix `Date.now()`; test boundary cases: same-day upgrade (daysRemaining=0), last day of period |
| modify | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` | Add upgrade test case: (1) seed active subscription; (2) call subscription route with new higher-price plan; (3) assert proration fields in new subscription `meta`; (4) assert `PreApproval` was called with two-cycle plan (mock MP API) |
| modify | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` | Add downgrade test case: (1) seed active subscription; (2) call subscription route with lower-price plan; (3) assert `cancelAt` set on current subscription; (4) assert new `scheduled` subscription created with correct `scheduledActivationDate` |

**Verification:**

- [x] `npm run test --workspace=packages/payments` — all tests green including proration tests (unit 179; integration 39 pass / 1 skip / 2 known baseline failures)
- [x] Verify proration result for a known input (15 days remaining, old price 100, new price 200 → proratedAmount = (200-100) * (15/30) = 50) is asserted in tests
- [x] PayPal proration tests still pass (now covered by `paypal-proration.test.ts`)

**Phase review:**

- [x] All backend Steps and Verification checkboxes above ticked in the plan file (the one remaining Step — back_url/frontend/sandbox — is explicitly deferred to Phase 8)
- [x] Code-reviewer agent has verified this phase (Option B backend verdict: **green**; the original design was RED/billing-inverted → pivoted to Option B per orchestrator; money trace confirmed correct; nits fixed — rejected-proration test added, commit message corrected)
- [ ] ~~Reviewer handoff prompt emitted~~ / ~~Orchestrator cleared context & pasted handoff~~ (N/A — `/execute-prd` dispatches the code-reviewer as a subagent)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (Execution note above)
- [x] Tests for this phase written and passing
- [ ] Documentation updated (deferred to Phase 8 per the Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(payments): MercadoPago proration — prorated upgrade and scheduled downgrade` (`7b97d8f` billing backend) + `feat(payments): MercadoPago prorated-upgrade two-redirect frontend sequencing` (`3041723`/`f626fda` frontend)
- [x] **Phase marked complete (code)**: backend billing (Option B) + frontend two-redirect are code-complete and code-review green; PayPal proration + MP downgrade fully complete. The ONLY outstanding item is live MP-**sandbox** validation of the round-trip, which belongs to the Phase 8 hil sandbox walkthrough (same as all other MP sandbox validation). No further code work for Phase 6.

---

### Phase 7: Edge cases — failed recurring charge → suspend; refund/chargeback routing for both providers; cross-provider switch verification

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** (a) An MP `subscription.payment_failed` canonical event sets subscription status to `suspended`. (b) An MP refund event (`payment` with `status: refunded`) marks the transaction + invoice `refunded`. (c) A PayPal `PAYMENT.CAPTURE.REFUNDED` event (already handled in dispatcher) is confirmed to route correctly — existing test extended. (d) An MP `payment.reversed` (chargeback) marks transaction `failed`. (e) Cross-provider switch (cancel PayPal sub, activate MP sub for same tenant) is verified to work via the "cancel-all-other-active-subs-on-activation" logic in `dispatchWebhookEvent`.
**Commit message:** `feat(payments): edge cases — failed charge suspend, refund/chargeback routing, cross-provider switch`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/payments/src/providers/mercadopago.ts` | Extend `parseWebhookEvent`: handle `payment` events with `status: refunded` → `payment.refunded` canonical type; handle `payment` events with `status: charged_back` → `payment.reversed` canonical type; handle `subscription_authorized_payment` where associated payment `status: rejected` → `subscription.payment_failed` |
| modify | `packages/payments/src/helpers/webhookDispatcher.ts` | Verify `subscription.payment_failed` → sets status `suspended` (should already work via `subscription.suspended` dispatch path — confirm or add explicit mapping); verify `payment.refunded` and `payment.reversed` dispatch paths exist (they do from Phase 2's extraction — confirm and add tests) |
| create | `packages/payments/src/__tests__/mp-fixtures/payment-refunded.json` | Crafted MP `payment` webhook body with `status: refunded` |
| create | `packages/payments/src/__tests__/mp-fixtures/payment-charged-back.json` | Crafted MP `payment` webhook body with `status: charged_back` |
| create | `packages/payments/src/__tests__/mp-fixtures/subscription-payment-failed.json` | Crafted MP `subscription_authorized_payment` body whose fetched payment has `status: rejected` |

> **Execution note (deviations / confirmations):**
> 1. **Most dispatch paths PRE-EXISTED — Phase 7 was largely confirm-and-test, as the plan anticipated.** Confirmed against the committed dispatcher:
>    - `subscription.payment_failed` → `suspended`: pre-existed (Phase 5/6); `dispatchSubscriptionSuspended` supports a direct-`subscriptionId` lookup (no `providerSubscriptionId`), which is exactly the MP recurring-rejected path. Extended with a direct-subscriptionId test + a throw-on-not-found test.
>    - `payment.refunded` → transaction + invoice `refunded`: pre-existed (Phase 2). `handleRefund` looks up the transaction by `transactionId: captureId`, then resolves the invoice from `transaction.invoiceId` — provider-agnostic, so it works for BOTH one-time-invoice (no `subscriptionId`) and subscription-invoice contexts. No subscription-only lookup; no change needed, both paths now tested.
>    - `payment.reversed` → transaction `failed`, invoice untouched: pre-existed (Phase 2); confirmed with an explicit "invoice NOT touched" assertion.
>    - Cross-provider cancel sweep: queries by `tenantId` + `parent_id` + `status: "active"` + `_id: { $ne: <newly-activated> }` — scoped by owner, NOT by provider, with the race guard already present. No fix needed.
> 2. **NEW code (the only net-new logic this phase):** `MercadoPagoProvider.parseWebhookEvent` extended — `payment` status `refunded` → `payment.refunded`; `charged_back` → `payment.reversed`; `subscription_authorized_payment` whose fetched payment is `rejected`/`cancelled`/`refunded` → `subscription.payment_failed`.
> 3. **Cancel sweep matches `status: "active"` only (not `active`+`suspended`).** The plan's step text said "active or suspended"; the committed dispatcher (pre-existing from Phase 2) sweeps only `active`. This satisfies success criterion (e) ("cancel-all-other-active-subs"). Whether a *suspended* same-owner sub should also be swept on cross-provider switch is a pre-existing dispatch-behaviour question — left unchanged in Phase 7 (out of scope: confirm-and-test, not re-design). Flagged for orchestrator awareness.
> 4. **Code-review nits fixed (verdict was green; both cheap, folded into the phase commit `402cf0b`):** (a) the third `cross-provider-switch` test was mislabeled "also cancels other suspended subs" but actually seeds a *different-owner* (`parent_id`) sub and asserts it is left untouched — renamed/recommented to honestly describe parent-scoped sweep isolation; (b) added a clarifying comment in `mercadopago.ts` explaining why a `refunded` *recurring* charge maps to suspend (standalone refunds arrive as `payment` events → `payment.refunded`).

**Steps:**

- [x] Read `webhookDispatcher.ts` (from Phase 2) and confirm which canonical event types already have dispatch paths; list any gaps
- [x] Extend `MercadoPagoProvider.parseWebhookEvent` to cover the three new event-to-canonical mappings above
- [x] Add or confirm dispatch paths in `webhookDispatcher.ts` for `subscription.payment_failed` → `suspended`; `payment.refunded` → mark transaction + invoice `refunded`; `payment.reversed` → mark transaction `failed` (all pre-existed — confirmed, not reimplemented)
- [x] Read the "cancel all other active subs on activation" logic in `dispatchWebhookEvent` (added in Phase 2): confirm it queries subscriptions by `tenantId` with status `active` or `suspended`, not by `provider` — this is what makes cross-provider switch work. If it filters by provider, fix it now. (Confirmed: queries by `tenantId`+`parent_id`+`status:"active"`, NOT by provider — see Execution note #3 re: active-only)
- [x] **Cross-provider switch race**: the cancel-all-active-subs path must NOT re-cancel the newly activated subscription (it was just created, so its status should transition from `pending` → `active` in the same dispatch, not be caught by the cancellation sweep). Confirm the query excludes the current subscription's `_id`. Add an assertion in the test. (Confirmed `_id: { $ne: ... }` race guard present; dedicated race-guard test added)
- [x] Cross-provider switch: write an integration test that (1) seeds a tenant with an active PayPal subscription, (2) dispatches an MP `subscription.activated` canonical event for the same tenant, (3) asserts the PayPal subscription's status is `cancelled` and the MP subscription is `active` — verifies cross-provider switch without provider-specific code
- [x] For the refund routing test: confirm `payment.refunded` resolves the invoice by `captureId` / `providerEventId` and correctly handles both a subscription-invoice context (has `subscriptionId`) and a one-time-invoice context (no `subscriptionId`). If the dispatcher uses a subscription-only lookup path, extend it now. (Resolves via `transaction.invoiceId` — provider-agnostic; both paths tested)
- [x] Write remaining tests (see Tests section)

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/payments/src/__tests__/webhookDispatcher.test.ts` | Add: `subscription.payment_failed` → subscription status `suspended`; `payment.refunded` → transaction `refunded` + invoice `refunded`; `payment.reversed` → transaction `failed`, invoice status unchanged |
| modify | `packages/payments/src/__tests__/mp-event-parsing.test.ts` | Add: `payment` with `status: refunded` → `payment.refunded`; `payment` with `status: charged_back` → `payment.reversed`; `subscription_authorized_payment` with rejected payment → `subscription.payment_failed` |
| create | `packages/payments/src/__tests__/integration/cross-provider-switch.test.ts` | Seed active PayPal subscription; dispatch MP `subscription.activated`; assert PayPal sub cancelled, MP sub active |
| modify | `packages/payments/src/__tests__/integration/edge-cases.test.ts` | Extend with: PayPal `PAYMENT.CAPTURE.REFUNDED` → confirm transaction + invoice `refunded` (existing test may already cover this — verify and extend if needed); **MP `payment.refunded` on a one-time invoice (no subscriptionId) → confirm invoice + transaction `refunded`; MP `payment.refunded` on a subscription invoice → confirm invoice + transaction `refunded`** — both paths must pass |

**Verification:**

- [x] `npm run test --workspace=packages/payments` — all tests green (unit 185 pass; integration 46 pass / 1 skip / 2 KNOWN baseline failures unchanged — `PAYMENT.FAILED`/`EXPIRED` "freezes current production behavior"; tsc 536, 0 new)
- [x] Cross-provider switch test explicitly asserts the old subscription's status is `cancelled`
- [x] No config top-level keys changed

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [ ] ~~Reviewer handoff prompt emitted~~ / ~~Orchestrator cleared context & pasted handoff~~ (N/A — `/execute-prd` dispatches the code-reviewer as a subagent)
- [x] Code-reviewer agent has verified this phase (verdict: green; 2 cheap nits fixed — mislabeled cross-provider test relabeled, clarifying comment added in `mercadopago.ts`)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (Execution note #3/#4 above)
- [x] Tests for this phase written and passing
- [ ] Documentation updated (deferred to Phase 8 per the Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(payments): edge cases — failed charge suspend, refund/chargeback routing, cross-provider switch` (`402cf0b`)
- [ ] Phase marked complete

---

### Phase 8: Final verification + README update

**Mode:** hil
**Type:** docs

**Overall success criteria:**

- Full MercadoPago subscription lifecycle works in sandbox (MP credentials configured in system tenant): create → approve (payer visits `init_point`) → `subscription_preapproval` activated webhook → subscription `active`; recurring charge webhook creates invoice + transaction; cancel works; upgrade creates prorated two-cycle plan; downgrade schedules correctly.
- All existing PayPal integration tests pass unchanged.
- Forged MP webhook (constructed with wrong secret) is rejected.
- `npm run test --workspace=packages/payments` — all green.
- `packages/payments/README.md` documents: connector architecture overview, `PaymentProvider` interface (all methods), `CanonicalPaymentEvent` type, `providerRegistry` usage, MercadoPago scope/limitations, how to add a future provider (register factory + implement interface).
- Adding a future provider = implement `PaymentProvider` interface + call `providerRegistry.register(name, factory)` — no other code changes required. This is demonstrable from the README and registry design.

> **Execution note (autonomous Phase 8 work completed by `/execute-prd`; sandbox/manual items remain for the orchestrator):**
> 1. **Full test suite green** — unit 185 pass; integration 46 pass / 1 skip / 2 KNOWN baseline failures (`PAYMENT.FAILED`/`EXPIRED` "freezes current production behavior") unchanged; tsc 536 (0 new).
> 2. **README rewritten** (`782eacb`) — `packages/payments/README.md` now documents the connector architecture, full `PaymentProvider` interface + `CanonicalPaymentEvent`, `providerRegistry`/`initializePaymentProvider`/`dispatchWebhookEvent`, canonical-event action table, the four generic routes + auth models, MercadoPago scope/HMAC/two-redirect proration, and the 2-step "Adding a New Provider" guide.
> 3. **`validate_config merchantAccounts` → ok** (0 errors, 0 warnings).
> 4. **`mp_webhook_secret` absent/empty → rejected** — covered by `mp-signature.test.ts` + `integration/mp-signature-rejection.test.ts` (the guard returns `false` before any HMAC work; no unsigned fallthrough).
> 5. **Doc-worthy observation (future work, NOT a Phase 8 blocker):** the dispatcher's `payment.completed` / `payment.failed` ONE-TIME paths hardcode `provider: "paypal"` (calling `processPaymentWebhook` and `parsePaymentReference({ provider: "paypal" })`). Benign today — MercadoPago has no one-time payments in v1 (they throw "not supported") — but a future provider adding one-time support must generalize those two dispatch paths. The subscription paths (activate/cancel/suspend/payment_completed-recurring/payment_failed/refund/reverse) ARE provider-agnostic.
> 6. **STILL PENDING — orchestrator/sandbox-only (cannot be done headlessly):** MP sandbox credential setup, the live subscription lifecycle walkthrough, the live forged-webhook rejection, the prorated-upgrade two-redirect round-trip against sandbox, and validating the crafted `mp-fixtures/*.json` against real sandbox responses. The end-to-end code-review is also the orchestrator's pass (per-phase reviews 1–7 were all green).

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in this plan file (Phases 1–7 backend/frontend complete; only the explicitly-deferred sandbox items remain)
- [x] Run full test suite: `npm run test --workspace=packages/payments` — all green (unit 185; integration 46 pass / 1 skip / 2 known baseline)
- [ ] **PENDING (orchestrator/sandbox):** Configure MP sandbox credentials in system tenant merchant account (manual, in dev/staging env)
- [ ] **PENDING (orchestrator/sandbox):** Walk through the full MP subscription lifecycle in sandbox manually (see success criteria above)
- [ ] **PENDING (orchestrator/sandbox):** Verify forged webhook rejection manually by sending a request with a tampered `x-signature` to the sandbox webhook endpoint
- [ ] **PENDING (orchestrator/sandbox):** Complete the MP prorated-upgrade flow validation (carried from Phase 6 — Option B): (a) Preference `back_urls.success` → `/payments/success` resumes to `approvalUrl` (frontend two-redirect already DONE in commits `3041723`/`f626fda`/`e034b8a`); (b) frontend sequencing DONE; (c) validate the full round-trip against the MP sandbox; (d) validate crafted MP fixtures against real sandbox responses
- [ ] **PENDING (orchestrator/sandbox):** Validate the crafted MP fixtures against real sandbox responses (all `mp-fixtures/*.json`)
- [x] Update `packages/payments/README.md`: "Payment Connector Layer" title; Architecture Overview (connector pattern, registry, canonical events); API / Available Methods & Components (`PaymentProvider` methods + `CanonicalPaymentEvent` + `providerRegistry` + `initializePaymentProvider`); MercadoPago section (scope, ARS-only, SYSTEM-tenant platform billing); "Adding a New Provider" 2-step guide — done in `782eacb`
- [ ] ~~Reviewer handoff prompt emitted~~ / ~~Orchestrator cleared context & pasted handoff~~ (N/A — `/execute-prd` dispatches reviewers as subagents; final end-to-end review is the orchestrator's pass)
- [ ] **PENDING (orchestrator):** Code-reviewer agent reviews the entire change end-to-end (optional — per-phase reviews 1–7 were all green)
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] `validate_config` called on merchantAccounts config (final check) — ok, 0 errors / 0 warnings
- [x] No CLAUDE.md invariants violated (spot check: payment action routes carry `customApiHandler` auth (category `"userTenants"`); webhook route has NO user auth — signature is the sole gate; no raw Mongoose; no `useNotifications()`; writes use `validateValuesFromDataModelAndReturnOnlyValidOnes`; status strings from `statusTypes.ts`; errors are `throw new Error(...)`) — see Execution note #5 for the one-time-path genericity caveat
- [x] Confirm `mp_webhook_secret` absent/empty → webhook rejected (not silently accepted) — covered by signature tests
- [ ] **PENDING (orchestrator/sandbox):** Overall success criteria met (blocked only on live sandbox validation)
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `PaymentProvider` interface + `CanonicalPaymentEvent` type | `packages/payments/README.md` — Phase 8 |
| Provider registry API (`register`, `resolve`, `list`) | `packages/payments/README.md` — Phase 8 |
| MercadoPago scope, limitations, credential fields | `packages/payments/README.md` — Phase 8 |
| "Adding a New Provider" guide | `packages/payments/README.md` — Phase 8 |
| `mp_webhook_secret` credential field usage | `packages/payments/README.md` — Phase 8 |
| Generic route paths (`/api/payments/checkout`, `/capture`, `/subscription`, `/webhooks/[provider]`) | `packages/payments/README.md` — Phase 8 |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | Provider registry: register/resolve/unknown-throws/list | `packages/payments/src/__tests__/registry.test.ts` |
| Phase 2 | `dispatchWebhookEvent`: all canonical event types → correct DB ops; idempotency; refund; reversal | `packages/payments/src/__tests__/webhookDispatcher.test.ts` |
| Phase 2 | `PayPalProvider.parseWebhookEvent`: PayPal event → `CanonicalPaymentEvent.type` | `packages/payments/src/__tests__/paypalWebhookHandler.test.ts` (extended) |
| Phase 3 | PayPal one-time flow through new generic routes | `packages/payments/src/__tests__/integration/checkout-capture.test.ts` (updated) |
| Phase 3 | PayPal subscription lifecycle through new generic routes | `packages/payments/src/__tests__/integration/subscription-lifecycle.test.ts` (updated) |
| Phase 4 | HMAC-SHA256 x-signature verification incl. missing-secret guard (pure function) | `packages/payments/src/__tests__/mp-signature.test.ts` |
| Phase 4 | Forged MP webhook rejected via route | `packages/payments/src/__tests__/integration/mp-signature-rejection.test.ts` |
| Phase 5 | `MercadoPagoProvider.parseWebhookEvent`: MP event types → canonical types (mocked API); stable providerEventId; API-failure throws | `packages/payments/src/__tests__/mp-event-parsing.test.ts` |
| Phase 5 | MP subscription create → activate → recurring charge; ARS-only guard; webhook-before-session race | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` |
| Phase 6 | Proration math: known inputs → `proratedAmount` + `daysRemaining` (fake timers) | `packages/payments/src/__tests__/mp-proration.test.ts` |
| Phase 6 | MP upgrade (prorated two-cycle plan) integration | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` (extended) |
| Phase 6 | MP downgrade (scheduled subscription) integration | `packages/payments/src/__tests__/integration/mp-subscription-lifecycle.test.ts` (extended) |
| Phase 7 | Dispatcher: `subscription.payment_failed` → suspended; refund; reversal | `packages/payments/src/__tests__/webhookDispatcher.test.ts` (extended) |
| Phase 7 | MP event parsing: refunded, charged_back, payment_failed | `packages/payments/src/__tests__/mp-event-parsing.test.ts` (extended) |
| Phase 7 | Cross-provider switch: PayPal active → MP activated → PayPal cancelled; race guard (newly activated sub not re-cancelled) | `packages/payments/src/__tests__/integration/cross-provider-switch.test.ts` |
| Phase 7 | PayPal refund routing; MP refund on one-time invoice; MP refund on subscription invoice | `packages/payments/src/__tests__/integration/edge-cases.test.ts` (extended) |

---

## Human Summary

**What we're building and why:** The PayPal integration works but is tightly coupled — a second provider (MercadoPago) cannot be added cleanly without duplicating the webhook dispatcher and subscription management logic. This plan extracts a `PaymentProvider` interface, builds a provider registry, then refactors PayPal to implement the interface and builds MercadoPago subscriptions fresh against the same contract. The end result is a system where adding a third provider means implementing one interface and calling `register()` — nothing else changes.

**How the phases connect:**
- Phase 1 defines the contract (types only, nothing breaks)
- Phase 2 wraps PayPal in the contract and extracts a shared webhook dispatcher (all existing tests must green)
- Phase 3 makes the API routes provider-agnostic and deletes the old PayPal-named routes (PayPal still works, via new paths)
- Phase 4 wires in the MP credential field and real signature verification (security foundation before any MP processing)
- Phase 5 builds the MP subscription happy path (create → activate → recurring charge)
- Phase 6 isolates the high-risk proration slice (upgrade/downgrade math)
- Phase 7 covers the edge cases (failed charges, refunds, cross-provider switching)
- Phase 8 is human-in-the-loop end-to-end verification + README

**End state:** Both PayPal and MercadoPago (ARS, platform subscriptions only) work through identical route paths. The webhook dispatcher is provider-agnostic. The registry is the only place provider factories are registered. The README documents the connector architecture and a recipe for adding a future provider.

**Key trade-offs:**
- MercadoPago one-time payments throw "not supported" — they will need to be added in a future plan if required.
- MP is ARS-only for v1 — currency is enforced at `createSubscriptionPlan` time (hard throw), not just at the operator level.
- The `cancelProviderSubscription` rename (Phase 2) is a breaking change for any caller outside the payments package. Grep coverage in Phase 2 is mandatory, including `subscriptionWorkers.ts`.
- PayPal's `verifyWebhookSignature` now reads `PAYPAL_WEBHOOK_ID` from the environment internally rather than from the caller — this is a minor interface simplification that eliminates the risk of callers passing the wrong ID.
- `parseWebhookEvent` is async on the interface — PayPal wraps a synchronous parse; MP performs a live GET to the provider API. Any MP API failure throws so the webhook route returns non-2xx and the provider retries.
- Webhook routes intentionally have no `requireUserWithRole` — they are provider-to-server calls. Signature verification is the sole auth gate. If the signature secret is missing, verification returns `false` and the route rejects (never silently passes).
