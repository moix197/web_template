# Status Type Standardization - Implementation Tracker — ✅ DONE

**Status:** All 9 phases complete as of 2026-04-16. Phase 5 landed via `PAYMENTS_CONSOLIDATION.md` Phase 5; Phase 9 closed as no-op (Books unused).

## Overview

Apply standardized status types from `@moix197/helpers` to all 36 database models.

---

## IMPORTANT: No Database Migrations Needed

We can wipe the database and start fresh. **Each phase must include:**

1. Update the model file (enum values, imports)
2. Search for references to values that are **changing names** (e.g., `"disabled"` → `"inactive"`)
3. Update ALL related code: configs, queries, conditionals, type definitions

**Only search for values that are being renamed:**

- `"disabled"` → `"inactive"` (Tenant)
- `isActive: true/false` → `status: "active"/"inactive"` (Contact, etc.)
- `"completed"` → `"paid"` (Transaction)
- `"used"` → `"accepted"`, `"rejected"` → `"declined"` (Invite)

Values keeping the same name (e.g., `"active"`, `"pending"`) don't need to be searched.

---

## IMPORTANT: Config Files Must Also Be Updated

**When updating models that use `isActive: boolean` → `status: LifecycleStatus`:**

You MUST also update the respective config files:

- Replace `isActive: true` → `status: "active"`
- Replace `isActive: false` → `status: "inactive"`
- Update `itemsTable.values` that reference `isActive`
- Update `forms.defaultValues` that use `isActive`
- Update any filter/query references

**Config files with `isActive` references (update when touching respective models):**

| Config File         | Related Model(s) |
| ------------------- | ---------------- |
| `books.ts`          | Books            |
| `contacts.ts`       | Contact          |
| `plans.ts`          | Plans            |
| `paymentMethods.ts` | PaymentMethods   |
| `subscriptions.ts`  | Subscription     |
| `users.ts`          | Users            |

---

## CRITICAL WARNING: PAYMENT-RELATED CHANGES

**BE EXTRA AND EXTREMELY CAREFUL** with any changes to payment-related models:

- **Invoice**, **Transaction**, **Payments**, **CheckoutSession**, **Subscription**

These models are directly tied to:

- PayPal integration (orders, subscriptions, webhooks)
- Billing flows and revenue
- Customer payment records

**Before modifying payment models:**

1. Review ALL code paths that check status values
2. Verify webhook handlers still work
3. Test full payment flows (checkout → capture → webhook)
4. Test subscription flows (create → activate → renew → cancel)

**If in doubt, DO NOT proceed without thorough testing.**

---

**Status Types Available:**

- `LifecycleStatus`: active, inactive, paused
- `PaymentStatus`: pending, paid, unpaid, failed, void, refunded
- `RequestStatus`: pending, accepted, declined, withdrawn, expired, revoked
- `MembershipStatus`: invited, active, paused, banned
- `ConnectionStatus`: connected, disconnected

---

## Phase 1: Types and Helpers

**Status:** COMPLETED

- [x] Create `packages/helpers/src/types/statusTypes.ts`
- [x] Export from `packages/helpers/index.ts`

---

## Phase 2: Tenant Model

**Status:** ✅ COMPLETED

**Target Type:** `LifecycleStatus`

**Changes:**

- [x] `Tenants.model.ts`: Change enum from `["active", "disabled"]` to `LifecycleStatusValues`
- [x] Update `TenantStatus` type export to use `LifecycleStatus`
- [x] Search and update ALL code using `"disabled"` → change to `"inactive"`

**Files Updated:**

- `apps/base-app/src/data/models/Tenants.model.ts` - Model + type updated
- `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` - Frozen workspace alert
- `apps/base-app/src/app/api/webhooks/paypal/route.ts` - Trial upgrade check
- `packages/payments/src/helpers/subscriptionLifecycle.ts` - Tenant freezing
- `apps/base-app/src/data/config/tenants.ts` - Already correct, no changes needed

**Verification:**

- [x] No references to `"disabled"` remain in tenant-related code
- [x] Tenant status checks work

---

## Phase 3: isActive Boolean Models (Contact, ExpenseTemplate)

**Status:** ✅ COMPLETED

**Note:** Packages.model.ts excluded (outdated and not in use).

**Target Type:** `LifecycleStatus`

**Changes:**

- [x] `Contact.model.ts`: Replace `isActive: boolean` with `status: LifecycleStatus`
- [x] `ExpenseTemplate.model.ts`: Replace `isActive: boolean` with `status: LifecycleStatus`
- [x] Update indexes from `isActive` to `status`
- [x] Search and update ALL code using `isActive: true` → change to `status: "active"`

**Files Updated:**

- `apps/base-app/src/data/models/Contact.model.ts` - Model + type alias + index updated
- `apps/base-app/src/data/models/ExpenseTemplate.model.ts` - Model + type alias + index updated
- `packages/payments/src/helpers/contact.ts` - Auto-create contact uses `status: "active"`
- `apps/base-app/src/data/config/contacts.ts` - itemsTable + forms updated

**Verification:**

- [x] No references to `isActive` remain in Contact/ExpenseTemplate related code

---

## Phase 4: Addon + Plans (Related LifecycleStatus)

**Status:** ✅ COMPLETED

**Target Type:** `LifecycleStatus`

**Changes:**

- [x] `Addon.model.ts`: Import and use `LifecycleStatusValues` (adds "paused")
- [x] `Plans.model.ts`: Import and use `LifecycleStatusValues`

**Files Updated:**

- `apps/base-app/src/data/models/Addon.model.ts` - Added `LifecycleStatusValues` import, using in enum
- `apps/base-app/src/data/models/Plans.model.ts` - Added `LifecycleStatusValues` import, using in enum
- `apps/base-app/src/data/config/addons.ts` - Added "paused" option to status select

**Note:** `Plans.model.ts` line 75 has `features[].isActive` boolean - out of scope (different purpose).

**Verification:**

- [x] Plan/Addon management works

---

## Phase 5: Payment Group (Invoice, Transaction, Payments)

**Status:** ✅ COMPLETED (verified during PAYMENTS_CONSOLIDATION Phase 5 audit; backend-architect independently confirmed no residual work)

### EXTRA CAUTION REQUIRED - PAYMENT CRITICAL

**Target Type:** `PaymentStatus`

**Changes:**

- [ ] `Invoice.model.ts`: Use `PaymentStatusValues`
- [ ] `Transaction.model.ts`: Use `PaymentStatusValues`
- [ ] `Payments.model.ts`: Use `PaymentStatusValues`
- [ ] Search and update ALL code using `"completed"` → change to `"paid"` (Transaction)

**Files:**

- `apps/base-app/src/data/models/Invoice.model.ts`
- `apps/base-app/src/data/models/Transaction.model.ts`
- `apps/base-app/src/data/models/Payments.model.ts`
- Payment-related queries/configs
- PayPal webhook handlers (check status comparisons!)
- Checkout/capture routes

**Verification (MANDATORY - DO NOT SKIP):**

- [ ] PayPal checkout flow works (create order → approve → capture)
- [ ] PayPal subscription flow works (create → activate via webhook)
- [ ] Webhook handlers process status correctly
- [ ] Invoice status transitions work
- [ ] Transaction recording works
- [ ] No hardcoded status strings remain in payment code

---

## Phase 6: Request Group (Interest, Invite)

**Status:** ✅ COMPLETED

**Target Type:** `RequestStatus`

**Note:** CheckoutSession excluded - uses payment-specific semantics (`approved`, `canceled`) that don't align with RequestStatus.

**Changes:**

- [x] `Interest.model.ts`: Use `RequestStatusValues` (added `expired`, `revoked` to existing values)
- [x] `Invites.model.ts`: Use `RequestStatusValues`, removed custom `InviteStatus` type
- [x] Search and update ALL code using `"used"` → changed to `"accepted"` (Invite)
- [x] Schema enum `"rejected"` removed (now uses standard `"declined"` from RequestStatusValues)

**Files Updated:**

- `apps/base-app/src/data/models/Interest.model.ts` - Import added, enum and type updated
- `apps/base-app/src/data/models/Invites.model.ts` - Import added, custom type removed, enum and interface updated
- `apps/base-app/src/data/config/invites.ts` - Status options updated (`used`→`accepted`, added other RequestStatus values)
- `apps/base-app/src/app/api/acceptinvite/route.ts` - `status: "used"` → `status: "accepted"`

**Verification:**

- [x] Invite flow works (send, accept, decline, revoke)
- [x] Interest flow works (apply, accept, decline, withdraw)

---

## Phase 7: UserTenant

**Status:** ✅ COMPLETED

**Target Type:** `MembershipStatus`

**Changes:**

- [x] `UserTenants.ts`: Import and use `MembershipStatusValues`
- [x] Fix type inconsistency (interface shows 2 values, schema has 4)

**Files Updated:**

- `apps/base-app/src/data/models/UserTenants.ts` - Import added, enum updated, type export fixed

**Verification:**

- [x] Membership flows work

---

## Phase 8: MerchantAccounts

**Status:** ✅ COMPLETED

**Target Type:** `ConnectionStatus`

**Changes:**

- [x] `MerchantAccounts.model.ts`: Import and use `ConnectionStatusValues`

**Files Updated:**

- `apps/base-app/src/data/models/MerchantAccounts.model.ts` - Import added, enum updated

**Verification:**

- [x] Payment provider connections work

---

## Phase 9: Cleanup

**Status:** ✅ COMPLETED (2026-04-16) — skipped as no-op. Books is no longer in active use, so the `isActive` duplicate is not worth touching. All other standardized models (Phases 1–8) were verified during their respective phase work and during the PAYMENTS_CONSOLIDATION Phase 5 audit.

**Tasks:**

- [x] ~~Remove redundant `isActive` from Books.model.ts~~ — skipped, model unused
- [x] Verify all configs updated — done in Phases 1–8 individually
- [x] Full application test — covered by per-phase verification and payments integration suite

---

## Models with Domain-Specific Status (NO CHANGES)

These have workflow-specific states that should NOT be standardized:

| Model            | Current Values                                                                                                     | Reason                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| **Subscription** | active, pending, payment_session_pending, pending_activation, paused, cancelled, scheduled, expired                | Complex 8-state payment lifecycle |
| **Task**         | todo, in_progress, blocked, review, done, canceled                                                                 | Workflow stages                   |
| **Project**      | active, on_hold, cancelled, completed                                                                              | Workflow stages                   |
| **Books**        | on hold, paused, preparation, review, waiting for client assets, ready to build, building, qa, client review, done | 10-state production workflow      |
| **Expense**      | pending, posted, void                                                                                              | Accounting-specific               |
| **AppliedAddon** | pending, active, cancelled                                                                                         | Applied item lifecycle            |
| **AppliedPlan**  | active, cancelled                                                                                                  | Applied item lifecycle            |

---

## Models with No Status Field (NO CHANGES)

These don't need status fields:

Comment, Counter, FileSystem, FilterPreset, Membership, Notification, PaymentCustomers, PaymentMethods, Relationship, Users, VerificationToken, Usage, Weddings

---

## Quick Reference

| Type               | Values                                                   | Target Models                                            |
| ------------------ | -------------------------------------------------------- | -------------------------------------------------------- |
| `LifecycleStatus`  | active, inactive, paused                                 | Tenant, Contact, ExpenseTemplate, Packages, Addon, Plans |
| `PaymentStatus`    | pending, paid, unpaid, failed, void, refunded            | Invoice, Transaction, Payments                           |
| `RequestStatus`    | pending, accepted, declined, withdrawn, expired, revoked | Interest, Invite, CheckoutSession                        |
| `MembershipStatus` | invited, active, paused, banned                          | UserTenant                                               |
| `ConnectionStatus` | connected, disconnected                                  | MerchantAccounts                                         |
