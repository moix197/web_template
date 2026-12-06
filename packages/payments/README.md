# Payments Package — PayPal Integration

## Overview

This package handles all payment processing: one-time purchases and recurring subscriptions via PayPal (with MercadoPago planned). The integration spans API routes in the app and shared helpers in this package.

---

## One-Time Payment Flow

Three phases: **Create Order → Capture → Webhook confirmation**.

### Phase A: Create Order

**Route:** `apps/base-app/src/app/api/payments/paypal/create-order/route.ts`

```
Frontend (PayPal Smart Button clicked)
  │
  ▼
POST /api/payments/paypal/create-order
  │
  ├─ 1. Auth: requireUserWithRole() — owner/user, permission: checkoutSessions:create
  │
  ├─ 2. Fetch Plan from DB
  │     (authoritative pricing — frontend price is IGNORED)
  │
  ├─ 3. Fetch + validate Merchant Account
  │     (must be provider: "paypal", status: "connected")
  │
  ├─ 4. Find or create Contact
  │     Helper: packages/payments/src/helpers/contact.ts
  │     - B2C: auto-create from userTenant if no contactId provided
  │     - B2B: use provided contactId
  │
  ├─ 5. Deduplication check
  │     Helper: packages/payments/src/helpers/deduplication.ts
  │     - Find pending invoices matching (tenantId, contactId, planId, amount)
  │     - Find pending checkout sessions linked to that invoice
  │     - If session exists and NOT expired (30 min TTL): return existing order
  │     - If session expired: mark as "expired", reuse invoice for new order
  │
  ├─ 6. Find or create Invoice
  │     Helper: packages/payments/src/helpers/invoice.ts
  │     - Collection: invoices
  │     - kind: "one_time", status: "pending"
  │
  ├─ 7. Call PayPal Orders API
  │     Provider: packages/payments/src/providers/paypal.ts → createOneTimeOrder()
  │     - custom_id format: "tenantId:invoiceId" (used by webhooks to identify tenant)
  │     - Returns: { sessionId, providerSessionId, approvalUrl }
  │
  ├─ 8. Create CheckoutSession record
  │     - Collection: checkoutSessions
  │     - status: "pending", expiresAt: now + 30 minutes
  │     - Links to: Invoice (targetModel: "Invoice", targetId: invoice._id)
  │
  └─ 9. Return approvalUrl to frontend
        Frontend redirects user to PayPal for approval
```

**DB records created:** Contact (if new), Invoice, CheckoutSession

### Phase B: Capture Payment

**Route:** `apps/base-app/src/app/api/payments/paypal/capture/route.ts`

```
Frontend (user approved on PayPal, redirected back)
  │
  ▼
POST /api/payments/paypal/capture  { orderId }
  │
  ├─ 1. Fetch CheckoutSession by providerSessionId (orderId)
  │
  ├─ 2. Fetch linked Invoice
  │
  ├─ 3. Fetch Merchant Account (for PayPal credentials)
  │
  ├─ 4. ★ Call PayPal Capture API ★
  │     THIS IS WHERE MONEY MOVES
  │     Provider: paypal.ts → captureOrder(orderId)
  │     Returns: { captureId, status, amount }
  │
  ├─ 5. Idempotency check: does Transaction with this captureId already exist?
  │     Query: { tenantId, transactionId: captureId }
  │     - If YES: update existing transaction (webhook may have arrived first)
  │     - If NO: create new Transaction record
  │
  ├─ 6. Determine invoice status
  │     - Transaction "paid" → invoice "paid"
  │     - Transaction "failed" + no other paid/pending transactions → invoice "void"
  │     - Transaction "failed" + other transactions exist → invoice "pending"
  │     - Anything else → invoice "pending"
  │
  ├─ 7. Update Invoice (status + append transaction ID to transactions[])
  │
  └─ 8. If paid: update CheckoutSession → status: "approved"
```

**DB records created:** Transaction
**DB records updated:** Invoice, CheckoutSession

### Phase C: Webhook Confirmation

**Route:** `apps/base-app/src/app/api/webhooks/paypal/route.ts`

```
PayPal sends webhook asynchronously
  │
  ▼
POST /api/webhooks/paypal
  │
  ├─ 1. Verify webhook signature (SECURITY — reject if invalid)
  │     Provider: paypal.ts → verifyWebhookSignature()
  │
  ├─ 1b. Replay protection (webhookEvents.ts)
  │     isWebhookEventStale(create_time) → ignore events older than 3 days
  │     claimWebhookEvent() → insert event id into processedwebhookevents
  │     (SYSTEM tenant, unique, 7-day TTL); duplicate id → { status: "duplicate" }
  │     If processing throws: claim released + 500 returned so PayPal retries
  │
  ├─ 2. Extract tenantId:invoiceId from custom_id
  │     Helper: webhook.ts → parsePaymentReference()
  │
  ├─ 3. For PAYMENT.CAPTURE.COMPLETED / PAYMENT.CAPTURE.DENIED:
  │     Process via shared helper:
  │     Helper: webhook.ts → processPaymentWebhook()
  │     (Same logic as capture route steps 5-8)
  │
  └─ 4. Return { status: "processed" } to PayPal
```

**Events handled:** `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DENIED`

### MercadoPago Webhook Verification

**Route:** `apps/base-app/src/app/api/webhooks/mercadopago/route.ts` · **Helper:** `src/helpers/mercadopagoSignature.ts`

Every notification must carry a valid `x-signature` (`ts=…,v1=…`) or it is rejected with `401` before any DB write or MercadoPago API call:

- Manifest `id:<query data.id, lowercased>;request-id:<x-request-id>;ts:<ts>;`, HMAC-SHA256 (hex) with the merchant account's webhook secret, constant-time compare. All three parts are required.
- `ts` more than 72 hours off (`MERCADOPAGO_SIGNATURE_MAX_AGE_MS`) is rejected. Wide on purpose: MercadoPago retries may reuse the original `ts`, and replays are harmless because the payment is re-fetched from MercadoPago. Notification URLs also carry `source_news=webhooks`; requests without `data.id` or with `type` other than `payment` (IPN, merchant_order) get `200 ignored` before verification.
- Secret: `credentials.mp_webhook_secret` on the `merchantAccounts` doc (encrypted at rest, editable in the provider form), falling back to the legacy top-level `webhookSecret` field. Accounts without a secret reject all notifications.
- Account lookup: `createCheckoutSession()` sets `notification_url` to `MERCADOPAGO_WEBHOOK_URL?tenantId=<tenantId>` (`buildMercadoPagoNotificationUrl()`), so the webhook loads only that tenant's account. Without the param (legacy URLs) each connected account's secret is tried with `findMercadoPagoAccountBySignature()` (HMAC only, stops at first match; no per-account API calls).
- The processed payment id is the signed query `data.id`; a body `data.id` that differs is rejected.

| Function | Purpose |
|---|---|
| `verifyMercadoPagoSignature({ xSignature, xRequestId, dataId, secret }, { now?, maxAgeMs? })` | `true` only for a fresh, valid signature |
| `findMercadoPagoAccountBySignature(accounts, params, options?)` | First account whose secret validates, else `null` |
| `getMercadoPagoAccessToken(credentials)` | Access token: form key `mp_access_token`, falling back to legacy `access_token` (used by `MercadoPagoProvider` and `validateMercadoPagoCredentials`) |
| `getMercadoPagoWebhookSecret(account)` | `credentials.mp_webhook_secret` → `webhookSecret` → `null` |
| `buildMercadoPagoNotificationUrl(baseUrl, tenantId)` | Notification URL with `?tenantId=` |
| `parseMercadoPagoSignatureHeader(header)` / `buildMercadoPagoSignatureManifest(dataId, requestId, ts)` / `isMercadoPagoTimestampFresh(ts, options?)` | Building blocks |

---

## Subscription Flow

Three scenarios detected automatically based on pricing comparison.

### Scenario Detection

```
Route: apps/base-app/src/app/api/payments/upgrade-subscription/route.ts

if (!currentSubscription || currentSubscription.price === 0)
  → NEW SUBSCRIPTION (free → paid)

if (newPlan.price > currentSubscription.price)
  → UPGRADE (prorated charge)

if (newPlan.price < currentSubscription.price)
  → DOWNGRADE (scheduled for end of period)
```

### New Subscription / Upgrade

```
Frontend (user selects plan)
  │
  ▼
POST /api/payments/upgrade-subscription
  │
  ├─ 1. Auth: requireUserWithRole() — owner only, permission: subscriptions:update
  │
  ├─ 2. Fetch current active subscription for tenant (if any)
  │     Query: { tenantId: SYSTEM, parent_id: userTenantId, status: "active" }
  │
  ├─ 3. Validate system merchant account
  │     (Platform's PayPal account, not tenant's)
  │
  ├─ 4. Deduplication check
  │     Helper: deduplication.ts → findOrReturnExistingPaymentSession()
  │     Checks for subscriptions with status: "payment_session_pending" or "pending_activation"
  │
  ├─ 5. Create Subscription record
  │     Collection: subscriptions (in SYSTEM tenant)
  │     status: "payment_session_pending"
  │     parent_id: userTenantId (bill the TENANT, not the user)
  │
  ├─ 6. Get or create PayPal billing plan
  │     Helper: subscription.ts → getOrCreateBillingPlan()
  │     - Checks Plan.meta for cached paypal_billing_plan_id
  │     - If not cached: create Product → create Billing Plan → cache both IDs in Plan.meta
  │
  ├─ 7. [Upgrade only] Calculate proration
  │     Helper: proration.ts → calculateProratedCharge()
  │     Formula: (newPrice - oldPrice) × (daysRemaining / totalDays)
  │     Then create dynamic billing plan with 2 cycles:
  │       - Cycle 1 (TRIAL): prorated amount for remaining days
  │       - Cycle 2 (REGULAR): full price, infinite
  │
  ├─ 8. Create PayPal subscription (external API)
  │     Provider: paypal.ts → createSubscription() or createSubscriptionWithCycles()
  │     custom_id format: "systemTenantId:subscriptionId"
  │     Returns: { subscriptionId, approvalUrl }
  │
  ├─ 9. Create CheckoutSession record
  │     kind: "recurring", targetModel: "Subscription"
  │     Links PayPal subscription ID to our Subscription record
  │
  └─ 10. Error handling: if any step fails after step 5,
         delete the subscription record (manual rollback)
```

**DB records created:** Subscription, CheckoutSession (+ Plan.meta updated on first use)

### Downgrade

```
POST /api/payments/upgrade-subscription (detected as downgrade)
  │
  ├─ 1. Reject if any pending subscriptions exist (must complete/cancel first)
  │
  ├─ 2. Update current subscription: set cancelAt = currentPeriodEnd
  │     (User keeps full access until period ends)
  │
  ├─ 3. Create new subscription with status: "scheduled"
  │     scheduledActivationDate = currentPeriodEnd
  │
  └─ 4. No payment needed — downgrade activates at period end via BullMQ
```

**DB records created:** Subscription (scheduled)
**DB records updated:** Current subscription (cancelAt set)

### Subscription Webhook Events

```
POST /api/webhooks/paypal
  │
  ├─ BILLING.SUBSCRIPTION.ACTIVATED
  │   ├─ Set subscription status → "active"
  │   ├─ Update CheckoutSession → "approved"
  │   ├─ Update tenant status → "active" (if paid plan)
  │   └─ Cancel ALL other active subscriptions for this tenant
  │
  ├─ BILLING.SUBSCRIPTION.CANCELLED
  │   └─ Set cancelAt = currentPeriodEnd (keep access, no refund)
  │
  ├─ BILLING.SUBSCRIPTION.SUSPENDED
  │   └─ Set subscription status → "suspended"
  │
  └─ PAYMENT.SALE.COMPLETED (recurring billing)
      ├─ Create Invoice (kind: "recurring", status: "paid")
      ├─ Create Transaction (idempotent via transactionId)
      ├─ Link transaction to invoice
      └─ Advance billing period (currentPeriodStart/End)
```

---

## Subscription State Machine

```
                ┌──────────────────────────────────────────────┐
                │           payment_session_pending             │
                │  (subscription created, PayPal session open)  │
                └──────────────┬───────────────────────────────┘
                               │ PAYMENT.SALE.COMPLETED (first payment)
                               ▼
                ┌──────────────────────────────────────────────┐
                │            pending_activation                 │
                │  (first payment received, waiting for         │
                │   BILLING.SUBSCRIPTION.ACTIVATED webhook)     │
                └──────────────┬───────────────────────────────┘
                               │ BILLING.SUBSCRIPTION.ACTIVATED
                               ▼
                ┌──────────────────────────────────────────────┐
          ┌─────│                 active                        │─────┐
          │     │  (subscription active, billing recurring)     │     │
          │     └──────────────────────────────────────────────┘     │
          │                                                          │
          │ BILLING.SUBSCRIPTION.CANCELLED              BILLING.SUBSCRIPTION.SUSPENDED
          │ (or user initiates downgrade)                (payment failure)
          ▼                                                          ▼
  ┌───────────────────┐                               ┌──────────────────┐
  │ active             │                               │   suspended      │
  │ (cancelAt set,     │                               │   (temporary)    │
  │  access continues) │                               └──────────────────┘
  └────────┬──────────┘
           │ BullMQ job at cancelAt
           ▼
  ┌───────────────────┐
  │    cancelled       │
  └───────────────────┘


  [Downgrade path - separate subscription]

  ┌───────────────────┐
  │    scheduled       │
  │  (waiting for      │
  │   activation date) │
  └────────┬──────────┘
           │ BullMQ job at scheduledActivationDate
           ▼
  ┌───────────────────┐
  │      active        │
  └───────────────────┘
```

---

## Database Safety Audit

### Protected by Unique Indexes

| Collection | Index | Unique | Protection |
|---|---|---|---|
| `transactions` | `{ tenantId, transactionId }` | YES | Prevents duplicate payment records. `transactionId` = PayPal's captureId or saleId. |
| `invoices` (recurring) | `{ tenantId, kind, subscriptionId, periodStart }` | YES | Prevents duplicate billing-cycle invoices. |

### NOT Protected (Missing Uniqueness)

| Collection | Index | Unique | Risk |
|---|---|---|---|
| `invoices` (one_time) | `{ tenantId, kind, parentModel, parent_id }` | **NO** | Index exists at `Invoice.model.ts:87-90` but is missing `unique: true`. Two simultaneous requests can create duplicate one-time invoices. |
| `subscriptions` | `{ tenantId, parentModel, parent_id }` | **NO** | Index at `Subscription.model.ts:109` is non-unique. Nothing at DB level prevents 2 active subscriptions for the same tenant. |

---

## Race Conditions

### HIGH: Capture Route vs Webhook — Invoice Array Race

**Where:** `capture/route.ts` + `webhook.ts` (via `processPaymentWebhook()`)

**What happens:** After PayPal captures a payment, BOTH the capture route (called by frontend) and the webhook (sent by PayPal) try to process the same payment simultaneously.

```
Capture route:                    Webhook handler:
  read invoice.transactions = []    read invoice.transactions = []
  create transaction (txn1)         find txn1 already exists (unique index)
  append txn1 → [txn1]             update txn1
  update invoice                    append txn1 → [txn1]  (reads stale [])
    transactions: [txn1] ✅         update invoice
                                      transactions: [txn1] ✅ (ok in this case)
```

In the simpler case above, both write `[txn1]` so it's fine. But if the timing differs:

```
Capture route:                    Webhook handler:
  read invoice.transactions = []    (waiting)
  create txn1                       (waiting)
  update invoice: [txn1]            read invoice.transactions = [txn1]
                                    txn1 already in array, skip append ✅
```

**Actual risk:** The `isNewTransaction` check (line 131-135 in webhook.ts) handles the array dedup correctly — it checks if the transaction ID is already present before appending. So the array race is **mitigated by the code logic**, though NOT by an atomic MongoDB operation like `$addToSet`.

**Impact:** Low in practice due to the in-code dedup check, but the non-atomic read-check-write pattern could theoretically lose data under extreme concurrency.

**Recommendation:** Replace the array append with MongoDB `$addToSet` for atomic dedup.

### HIGH: Multiple Active Subscriptions

**Where:** `webhooks/paypal/route.ts` — `BILLING.SUBSCRIPTION.ACTIVATED` handler

**What happens:** When a subscription activates, the webhook cancels all OTHER active subscriptions for the same tenant. If two activation webhooks arrive simultaneously:

```
Webhook A (Plan X activates):        Webhook B (Plan Y activates):
  query active subs → finds [Y]        query active subs → finds [X]
  cancel Y                              cancel X
  result: X active ✅                   result: Y active ✅
  ... but X was also cancelled!         ... but Y was also cancelled!
```

Both could end up cancelled, or both could end up active.

**Current mitigation:** `cleanupDuplicateActiveSubscriptions()` BullMQ job in `subscriptionLifecycle.ts` runs on a schedule and deduplicates. But there's a gap between the race and the cleanup.

**Recommendation:** Add a unique partial index on subscriptions: `{ tenantId: 1, parentModel: 1, parent_id: 1, status: 1 }` with `partialFilterExpression: { status: "active" }` — this would make MongoDB reject a second "active" subscription for the same tenant.

### MEDIUM: One-Time Invoice Duplication

**Where:** `create-order/route.ts` — invoice creation

**What happens:** Two rapid button clicks both pass the deduplication check (which queries for existing pending invoices), then both create a new invoice.

**Root cause:** Index at `Invoice.model.ts:87-90` has `partialFilterExpression: { kind: "one_time" }` but is **missing `unique: true`**.

**Recommendation:** Add `unique: true` to the existing index.

### MEDIUM: Non-Atomic Multi-Step Operations

**Where:** `capture/route.ts` and `webhook.ts`

**What happens:** The payment capture flow performs multiple sequential DB operations without a MongoDB transaction:

```
1. Create/update Transaction  ← succeeds
2. Determine invoice status   ← succeeds
3. Update Invoice             ← FAILS HERE
4. Update CheckoutSession     ← never reached
```

If step 3 fails: the payment was captured by PayPal, the Transaction exists in DB, but the Invoice still shows "pending" and the CheckoutSession still shows "pending".

**Impact:** Orphaned transaction — user paid but UI shows unpaid.

**Recommendation:** Wrap steps 1-4 in a MongoDB multi-document transaction using `session.withTransaction()`.

### MEDIUM: Subscription Rollback Failure

**Where:** `upgrade-subscription/route.ts` error handler

**What happens:** If PayPal API fails after the Subscription record is created, the code tries to delete the subscription as rollback. If that delete also fails (e.g., DB connection issue), an orphaned "payment_session_pending" subscription remains.

**Current mitigation:** Deduplication check finds these on the next attempt and the expired session logic marks them as "expired" eventually.

### LOW: Proration Timing Drift

**Where:** `proration.ts` — `calculateProratedCharge()` uses `new Date()`

**What happens:** ~100ms passes between the proration calculation and the PayPal API call that creates the subscription. The prorated amount is based on a slightly stale timestamp.

**Impact:** Cents at most. Not worth fixing.

---

## Idempotency Mechanisms

| Mechanism | Where | How |
|---|---|---|
| Transaction dedup | `transactions` unique index on `(tenantId, transactionId)` | PayPal's captureId / saleId used as idempotency key. Second insert fails with duplicate key error. |
| Checkout session dedup | `deduplication.ts` → `findOrReturnExistingPaymentSession()` | Queries for pending sessions before creating new ones. Returns existing if valid. |
| Recurring invoice dedup | `invoices` unique index on `(tenantId, kind, subscriptionId, periodStart)` | Prevents duplicate billing-cycle invoices from duplicate webhook deliveries. |
| Webhook signature | `paypal.ts` → `verifyWebhookSignature()` | PayPal signs webhooks; verification rejects forged events. |
| PayPal event-id dedupe | `webhookEvents.ts` → `claimWebhookEvent()` + `ProcessedWebhookEvent.model.ts` | Unique `(tenantId, provider, eventId)` insert before processing; 7-day TTL on `createdAt`; events older than 3 days (`PAYPAL_WEBHOOK_MAX_AGE_MS`) rejected by `isWebhookEventStale()`. |
| MercadoPago webhook signature | `mercadopagoSignature.ts` → `verifyMercadoPagoSignature()` | HMAC `x-signature` with the account's webhook secret; `ts` more than 72 h off rejected. |
| Subscription dedup | `deduplication.ts` | Queries for `payment_session_pending` / `pending_activation` subscriptions before creating new ones. |

---

## Key Files

| File | Role |
|---|---|
| `apps/base-app/src/app/api/payments/paypal/create-order/route.ts` | Creates PayPal order for one-time payment |
| `apps/base-app/src/app/api/payments/paypal/capture/route.ts` | Captures payment after user approval |
| `apps/base-app/src/app/api/payments/upgrade-subscription/route.ts` | Creates / upgrades / downgrades subscriptions |
| `apps/base-app/src/app/api/webhooks/paypal/route.ts` | Processes all PayPal webhook events |
| `packages/payments/src/providers/paypal.ts` | PayPal API client (orders, subscriptions, plans, webhooks) |
| `packages/payments/src/helpers/webhook.ts` | Shared webhook processing (processPaymentWebhook, updateSubscriptionFromWebhook, createRecurringInvoiceAndTransaction, parsePaymentReference, determineInvoiceStatus) |
| `packages/payments/src/helpers/subscription.ts` | Billing plan management (getOrCreateBillingPlan, cancelPayPalSubscription, mapIntervalToProvider) |
| `packages/payments/src/helpers/subscriptionLifecycle.ts` | BullMQ jobs: cancel expired, activate scheduled, cleanup duplicates, expire trials |
| `packages/payments/src/helpers/webhookEvents.ts` | Webhook replay protection (isWebhookEventStale, claimWebhookEvent, releaseWebhookEvent) |
| `packages/payments/src/helpers/mercadopagoSignature.ts` | MercadoPago x-signature verification and account lookup |
| `packages/payments/src/helpers/deduplication.ts` | Prevents duplicate orders and subscriptions |
| `packages/payments/src/helpers/proration.ts` | Proration calculations (calculateProratedCharge, shouldProrate) |
| `packages/payments/src/helpers/periods.ts` | Billing period math (calculatePeriodEnd, calculateDaysBetween, calculateDaysInInterval) |
| `packages/payments/src/helpers/contact.ts` | Find or create payment contacts |
| `packages/payments/src/helpers/invoice.ts` | Find or create invoices |
| `packages/payments/src/helpers/provider.ts` | Payment provider initialization (initializePaymentProvider) |
| `packages/payments/src/helpers/publicMerchantAccount.ts` | `toPublicMerchantAccount(account)`: strips secrets (keeps only `credentials.pp_client_id`) before a merchant account is sent to an unauthenticated client |
| `apps/base-app/src/data/models/Transactions.model.ts` | Transaction schema + unique index on (tenantId, transactionId) |
| `apps/base-app/src/data/models/Invoice.model.ts` | Invoice schema + indexes |
| `apps/base-app/src/data/models/ProcessedWebhookEvent.model.ts` | Processed webhook event ids: unique `(tenantId, provider, eventId)`, TTL 7 days |
| `apps/base-app/src/data/models/Subscription.model.ts` | Subscription schema + non-unique index |

---

## Security Principles

1. **Frontend sends ONLY IDs** — planId, merchantAccountId. Never amounts or prices.
2. **Backend fetches authoritative pricing** from database. Frontend values are ignored.
3. **Webhook signature verification** before processing any PayPal or MercadoPago event.
4. **MerchantAccount credentials auto-encrypted** at rest (AES-256-GCM with tenant-scoped keys). Reads decrypt them, so any public response (e.g. `/api/global/data`) must pass accounts through `toPublicMerchantAccount()`.
5. **requireUserWithRole()** on every route with full parameter set (see CLAUDE.md for pattern).
6. **Tenant isolation** — all queries include `tenantId`. Subscriptions use SYSTEM tenant for platform billing.
