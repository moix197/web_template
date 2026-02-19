# Missing Unique Indexes — Race Condition Fixes

Identified during the PayPal integration audit (see `README.md` → Race Conditions section).

---

## Fix 1: Invoice (one_time) — Add `unique: true`

**File:** `apps/base-app/src/data/models/Invoice.model.ts`

**Problem:** Index on `{ tenantId, kind, parentModel, parent_id }` exists with `partialFilterExpression: { kind: "one_time" }` but is missing `unique: true`. Two simultaneous create-order requests can create duplicate one-time invoices.

**Fix:** Add `unique: true` to the existing index options.

**Error handling:** The create-order route should catch MongoDB duplicate key errors (code 11000) and return the existing invoice instead of failing.

---

## Fix 2: Subscription — Unique partial index for `status: "active"`

**File:** `apps/base-app/src/data/models/Subscription.model.ts`

**Problem:** The existing index `{ tenantId, parentModel, parent_id }` is non-unique. Nothing at DB level prevents two active subscriptions for the same tenant. When two `BILLING.SUBSCRIPTION.ACTIVATED` webhooks arrive simultaneously, both can activate, resulting in duplicate active subscriptions.

**Fix:** Add a new partial unique index:
```
{ tenantId: 1, parentModel: 1, parent_id: 1 }
with { unique: true, partialFilterExpression: { status: "active" } }
```

This only enforces uniqueness when `status === "active"`. Multiple cancelled, scheduled, or pending subscriptions per tenant remain valid.

**Error handling:** The webhook ACTIVATED handler should catch duplicate key errors and handle gracefully (another subscription already activated — skip or log).

---

## Fix 3: Invoice transactions[] — Use `$addToSet` (Future)

**File:** `packages/payments/src/helpers/webhook.ts`

**Problem:** The `processPaymentWebhook()` function uses a non-atomic read-check-write pattern to append transaction IDs to `invoice.transactions[]`. Under concurrency (capture route + webhook processing simultaneously), the last write can overwrite the other's append.

**Recommended fix:** Replace the array append with MongoDB's `$addToSet` operator for atomic dedup. Requires investigating how `updateItemFromDb` in `@moix197/db` handles update operators.

**Current mitigation:** The in-code check (`transactionIds.some(...)`) reduces risk but is not atomic.
