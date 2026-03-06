# DB Index Audit Plan

**Generated:** 2026-03-06
**Scope:** 33 Mongoose models in `apps/base-app/src/data/models/`
**Goal:** Fix data-integrity bugs, eliminate write amplification, add missing compound indexes.

---

## How to use this document

1. Work phase-by-phase (Phase 1 first — these are real bugs).
2. Before applying any index change to production, run the pre-flight duplicate-check queries listed in each section.
3. Check off each model as you apply the changes.
4. After each deploy, verify with `db.<collection>.getIndexes()` in Mongo shell.

---

## Phase 1 — CRITICAL: Data-integrity & idempotency bugs

> These are real bugs that cause silent data corruption or broken constraints. Fix before anything else.

---

### 1.1 ✅ Invoice — `seqId` global unique is wrong

**File:** `apps/base-app/src/data/models/Invoice.model.ts`

**Problem:** `seqId` is declared `unique: true` at the field level. This creates a **global** unique index across all tenants, so if two tenants each try to create invoice #1 the second one fails. The correct constraint is *per-tenant* uniqueness, which the compound index at line 99 already provides.

**Pre-flight duplicate check** (run before deploying to make sure no global duplicates exist):
```js
db.invoices.aggregate([
  { $group: { _id: "$seqId", count: { $sum: 1 }, tenants: { $addToSet: "$tenantId" } } },
  { $match: { count: { $gt: 1 } } }
])
// Expect: empty result
```

**Before (line 14):**
```typescript
seqId: { type: Number, index: true, unique: true, required: true },
```

**After:**
```typescript
seqId: { type: Number, index: true, required: true },
```

> The compound `invoiceSchema.index({ tenantId: 1, seqId: 1 })` already on line 99 provides per-tenant uniqueness. If you want to enforce it strictly, change that compound to `{ unique: true }` as well:
```typescript
// line 99 — optional but recommended
invoiceSchema.index({ tenantId: 1, seqId: 1 }, { unique: true });
```

- [x] Applied

---

### 1.2 PaymentCustomers — unique index references non-existent `userId` field

**File:** `apps/base-app/src/data/models/PaymentCustomers.model.ts`

**Problem:** The unique compound index uses `userId` but the actual schema field is `customerId`. MongoDB creates the index on the missing field (which is always `undefined`/`null`), making the uniqueness constraint completely silent and non-functional. Any number of duplicate `{tenantId, provider}` records can be inserted.

**Schema field (line 12–16):**
```typescript
customerId: {      // ← actual field name
    type: Types.ObjectId,
    ref: "Customer",
    required: true,
    index: true,
},
```

**Before (lines 33–36):**
```typescript
PaymentCustomerSchema.index(
    { tenantId: 1, userId: 1, provider: 1 },   // ← BUG: userId doesn't exist
    { unique: true }
);
```

**After:**
```typescript
PaymentCustomerSchema.index(
    { tenantId: 1, customerId: 1, provider: 1 }, // ← matches actual field
    { unique: true }
);
```

**Pre-flight duplicate check** (run before the fix — find pairs that will violate the new constraint):
```js
db.paymentcustomers.aggregate([
  { $group: {
      _id: { tenantId: "$tenantId", customerId: "$customerId", provider: "$provider" },
      count: { $sum: 1 }
  }},
  { $match: { count: { $gt: 1 } } }
])
// Resolve any duplicates before deploying the fixed index
```

- [x] Applied

---

### 1.3 Subscription — duplicate non-unique compound index

**File:** `apps/base-app/src/data/models/Subscription.model.ts`

**Problem:** There are two indexes on exactly the same fields `{ tenantId, parentModel, parent_id }`:
- Line 109: plain (non-unique) index
- Lines 112–115: partial-unique index with `{ status: "active" }`

MongoDB must maintain both on every write. The plain one is a strict subset of the partial-unique and provides no additional query benefit — MongoDB will prefer the partial-unique anyway. This causes **double write amplification** on every subscription insert/update.

**Before (lines 109–115):**
```typescript
subscriptionSchema.index({ tenantId: 1, parentModel: 1, parent_id: 1 });

// Prevent two active subscriptions for the same tenant (race condition guard)
subscriptionSchema.index(
    { tenantId: 1, parentModel: 1, parent_id: 1 },
    { unique: true, partialFilterExpression: { status: "active" } }
);
```

**After:**
```typescript
// Only keep the partial-unique — it serves both the uniqueness guard AND range queries
subscriptionSchema.index(
    { tenantId: 1, parentModel: 1, parent_id: 1 },
    { unique: true, partialFilterExpression: { status: "active" } }
);
```

> No data migration needed. Just remove the plain index from the schema and drop it in MongoDB:
```js
db.subscriptions.dropIndex("tenantId_1_parentModel_1_parent_id_1") // non-unique one
// Verify the partial-unique remains:
db.subscriptions.getIndexes()
```

- [x] Applied

---

### 1.4 Transaction — redundant single-field index on `transactionId`

**File:** `apps/base-app/src/data/models/Transactions.model.ts`

**Problem:** `transactionId` has both `index: true` on the field (line 25) AND a compound unique index `{ tenantId, transactionId }` (line 67). The compound index can serve all queries that the single-field index can (prefix rule), so the single-field index just causes an extra B-tree write on every transaction insert.

**Before (lines 21–26):**
```typescript
transactionId: {
    type: String,
    required: true,
    default: "",
    index: true,   // ← redundant
},
```

**After:**
```typescript
transactionId: {
    type: String,
    required: true,
    default: "",
    // index removed — covered by compound unique below
},
```

> Keep line 67 unchanged:
```typescript
TransactionSchema.index({ tenantId: 1, transactionId: 1 }, { unique: true });
```

Drop the old single-field index in Mongo:
```js
db.transactions.dropIndex("transactionId_1")
```

- [x] Applied

---

### 1.5 VerificationToken — compound index missing `unique: true`

**File:** `apps/base-app/src/data/models/VerificationToken.model.ts`

**Problem:** NextAuth's database adapter looks up tokens via `{ identifier, token }` and relies on that pair being unique. `token` alone is `unique: true`, which prevents token reuse globally — but `identifier` is not constrained with it. The compound index exists (line 26) but lacks `unique: true`, so NextAuth can theoretically insert duplicate `{identifier, token}` pairs under race conditions.

**Before (line 26):**
```typescript
verificationTokenSchema.index({ identifier: 1, token: 1 });
```

**After:**
```typescript
verificationTokenSchema.index({ identifier: 1, token: 1 }, { unique: true });
```

**Pre-flight:**
```js
db.verificationtokens.aggregate([
  { $group: { _id: { identifier: "$identifier", token: "$token" }, count: { $sum: 1 } } },
  { $match: { count: { $gt: 1 } } }
])
// Expect: empty
```

- [x] Applied

---

### 1.6 CheckoutSession — five single-field indexes, no compound

**File:** `apps/base-app/src/data/models/CheckoutSession.model.ts`

**Problem:** The model has five separate single-field indexes (`tenantId`, `targetModel`, `targetId`, `billToModel`, `billToId`) but no compound index. The primary query patterns are:
- "Find pending session for this tenant's target" → `{ tenantId, targetId, status }`
- "Find sessions for this bill-to subject" → `{ tenantId, billToId, status }`

Individual single-field indexes are nearly useless for these multi-field queries in a multi-tenant system.

**Before (current schema field-level indexes):**
```typescript
tenantId:    { ... index: true },
targetModel: { ... index: true },
targetId:    { ... index: true },
billToModel: { ... index: true },
billToId:    { ... index: true },
```

**After — remove field-level indexes, add compounds at bottom of schema:**
```typescript
// Remove index: true from targetModel, targetId, billToModel, billToId fields.
// Keep index: true on tenantId (still useful standalone for admin queries).

// Add at bottom of schema:
CheckoutSessionSchema.index({ tenantId: 1, targetId: 1, status: 1 });
CheckoutSessionSchema.index({ tenantId: 1, billToId: 1, status: 1 });
CheckoutSessionSchema.index({ tenantId: 1, status: 1, expiresAt: 1 }); // for cleanup jobs
```

Drop old indexes in Mongo:
```js
db.checkoutsessions.dropIndex("targetModel_1")
db.checkoutsessions.dropIndex("targetId_1")
db.checkoutsessions.dropIndex("billToModel_1")
db.checkoutsessions.dropIndex("billToId_1")
```

- [x] Applied

---

## Phase 2 — HIGH: Write amplification & query performance

> No data-integrity bugs, but these cause measurable write overhead and slow queries.

---

### 2.1 Membership — two nearly-identical compound indexes

**File:** `apps/base-app/src/data/models/Membership.model.ts`

**Problem:** Five indexes are defined. Two are near-duplicates of each other and others are prefixes:

| # | Index fields | Notes |
|---|---|---|
| A | `{ userTenantId, tenantId }` | prefix of D and E |
| B | `{ scope, scopeId, tenantId }` | useful, keep |
| C | `{ userTenantId, scope, tenantId }` | prefix of D |
| D | `{ tenantId, scope, scopeId, userTenantId }` **unique** | the correct one |
| E | `{ tenantId, userTenantId, scope, scopeId }` | same 4 fields, different order, redundant vs D |

A and C are prefixes of D/E (MongoDB will use D or E for those queries). E duplicates D (same 4 fields, different order — MongoDB can't use E when D serves the query, and vice versa). Net result: 5 writes per membership insert instead of 3.

**Before (lines 59–73):**
```typescript
MembershipSchema.index({ userTenantId: 1, tenantId: 1 });
MembershipSchema.index({ scope: 1, scopeId: 1, tenantId: 1 });
MembershipSchema.index({ userTenantId: 1, scope: 1, tenantId: 1 });
MembershipSchema.index(
    { tenantId: 1, scope: 1, scopeId: 1, userTenantId: 1 },
    { unique: true }
);
MembershipSchema.index({
    tenantId: 1,
    userTenantId: 1,
    scope: 1,
    scopeId: 1,
});
```

**After:**
```typescript
// Unique constraint — covers queries scoped to a specific item (D)
MembershipSchema.index(
    { tenantId: 1, scope: 1, scopeId: 1, userTenantId: 1 },
    { unique: true }
);
// "All memberships for a user within a tenant" — different leading key, needed (E variant)
MembershipSchema.index({ tenantId: 1, userTenantId: 1, scope: 1 });
// "All members of a scope" — kept (B)
MembershipSchema.index({ scope: 1, scopeId: 1, tenantId: 1 });
```

Drop removed indexes:
```js
db.memberships.dropIndex("userTenantId_1_tenantId_1")
db.memberships.dropIndex("userTenantId_1_scope_1_tenantId_1")
db.memberships.dropIndex("tenantId_1_userTenantId_1_scope_1_scopeId_1") // the non-unique duplicate
```

- [x] Applied

---

### 2.2 Relationship — 5 redundant single-field indexes

**File:** `apps/base-app/src/data/models/Relationship.model.ts`

**Problem:** Five single-field indexes are declared inside the schema (`from.kind`, `from.id`, `to.kind`, `to.id`, `rel`) alongside four compound indexes that already cover all these fields as leading keys. Every relationship insert pays for 9 index writes instead of 4.

**Before (schema fields with index: true):**
```typescript
from: {
    kind: { type: String, required: true, index: true },   // redundant
    id:   { type: Types.ObjectId, required: true, index: true }, // redundant
},
to: {
    kind: { type: String, required: true, index: true },   // redundant
    id:   { type: Types.ObjectId, required: true, index: true }, // redundant
},
rel: { type: String, required: true, index: true },        // redundant
```

**After — remove all `index: true` from schema fields, keep compound indexes unchanged:**
```typescript
from: {
    kind: { type: String, required: true },
    id:   { type: Types.ObjectId, required: true },
},
to: {
    kind: { type: String, required: true },
    id:   { type: Types.ObjectId, required: true },
},
rel: { type: String, required: true },
```

Compound indexes at the bottom stay as-is (they already cover all needed query patterns).

Drop old single-field indexes:
```js
db.relationships.dropIndex("from.kind_1")
db.relationships.dropIndex("from.id_1")
db.relationships.dropIndex("to.kind_1")
db.relationships.dropIndex("to.id_1")
db.relationships.dropIndex("rel_1")
```

- [x] Applied

---

### 2.3 Task — redundant single-field indexes + date indexes without tenantId

**File:** `apps/base-app/src/data/models/Task.model.ts`

**Problems:**
- `kind` and `subkind` have `index: true` inline, but compound `{ tenantId, kind, subkind }` already exists at the bottom → redundant.
- `startAt`, `dueAt`, `completedAt` have `index: true` without `tenantId` → these scan ALL tenants' tasks, nearly useless in production.
- `dates[].kind` has `index: true` inside subdocument array → array element indexes work differently in MongoDB and are unlikely to be used for top-level queries.

**Before (lines 122–152):**
```typescript
kind:   { type: String, trim: true, index: true },   // redundant
subkind: { type: String, trim: true, index: true },  // redundant
// ...
startAt:     { type: Date, index: true },            // missing tenantId
dueAt:       { type: Date, index: true },            // missing tenantId
completedAt: { type: Date, index: true },            // missing tenantId
// inside dates array:
dates: [{ kind: { type: String, required: true, index: true }, ... }]  // remove
```

**After:**
```typescript
kind:   { type: String, trim: true },   // index removed (covered by compound)
subkind: { type: String, trim: true },  // index removed (covered by compound)
// ...
startAt:     { type: Date },            // index removed
dueAt:       { type: Date },            // index removed
completedAt: { type: Date },            // index removed
// inside dates array:
dates: [{ kind: { type: String, required: true }, ... }]  // index removed
```

Add missing tenantId-prefixed date indexes at the bottom:
```typescript
TaskSchema.index({ tenantId: 1, dueAt: 1 });
TaskSchema.index({ tenantId: 1, startAt: 1 });
TaskSchema.index({ tenantId: 1, completedAt: 1, status: 1 }); // common: "completed tasks"
```

Drop old indexes:
```js
db.tasks.dropIndex("kind_1")
db.tasks.dropIndex("subkind_1")
db.tasks.dropIndex("startAt_1")
db.tasks.dropIndex("dueAt_1")
db.tasks.dropIndex("completedAt_1")
```

- [x] Applied

---

### 2.4 Notification — 4 redundant single-field indexes

**File:** `apps/base-app/src/data/models/Notification.model.ts`

**Problem:** Four single-field indexes (`tenantId`, `recipientId`, `read`, `seqId`) are all prefixes of the three compound indexes at the bottom. MongoDB will prefer the compounds for multi-field queries, making the single-field indexes write-only overhead.

**Before (field-level):**
```typescript
tenantId:    { ... index: true },   // redundant
recipientId: { ... index: true },   // redundant
read:        { ... index: true },   // redundant
seqId:       { ... index: true },   // keep only if standalone lookup needed
```

**After:**
```typescript
// Remove index: true from tenantId, recipientId, and read fields.
// Keep index: true on seqId (used for cursor-based pagination by seqId alone).
tenantId:    { type: Schema.Types.ObjectId, required: true, ref: "Tenant" },
recipientId: { type: Schema.Types.ObjectId, required: true, ref: "UserTenant" },
read:        { type: Boolean, default: false },
seqId:       { type: Number, required: true, index: true },  // keep
```

The three compound indexes at the bottom are unchanged — they cover all multi-field queries.

Drop old indexes:
```js
db.notifications.dropIndex("tenantId_1")
db.notifications.dropIndex("recipientId_1")
db.notifications.dropIndex("read_1")
```

- [x] Applied

---

### 2.5 Expense — 7 redundant single-field indexes

**File:** `apps/base-app/src/data/models/Expense.model.ts`

**Problem:** Seven fields declare `index: true` individually (`parentModel`, `parent_id`, `planId`, `source`, `originTemplateId`, `status`, `incurredAt`, `periodMonth`). All of these are covered by the four compound indexes at lines 98–101. The individual indexes add 7 extra B-tree writes per expense insert with essentially no query benefit.

**Before (field-level `index: true`):**
```typescript
parentModel:      { type: String, index: true },
parent_id:        { type: Types.ObjectId, ... index: true },
planId:           { type: Types.ObjectId, ... index: true },
source:           { type: String, ... index: true },
originTemplateId: { type: Types.ObjectId, ... index: true },
status:           { type: String, ... index: true },
incurredAt:       { type: Date, ... index: true },
periodMonth:      { type: String, ... index: true },
```

**After — remove `index: true` from all the above fields:**
```typescript
parentModel:      { type: String },
parent_id:        { type: Types.ObjectId, refPath: "parentModel" },
planId:           { type: Types.ObjectId, ref: "Plan" },
source:           { type: String, enum: ["manual", "template"], default: "manual" },
originTemplateId: { type: Types.ObjectId, ref: "ExpenseTemplate" },
status:           { type: String, enum: ["pending", "posted", "void"], default: "posted" },
incurredAt:       { type: Date, required: true },
periodMonth:      { type: String, required: true, match: [...] },
```

The four compound indexes at the bottom (lines 98–101) remain unchanged and cover all real query patterns.

Drop old single-field indexes:
```js
["parentModel_1","parent_id_1","planId_1","source_1",
 "originTemplateId_1","status_1","incurredAt_1","periodMonth_1"]
.forEach(i => db.expenses.dropIndex(i))
```

- [x] Applied

---

### 2.6 Project — `owner` and `status` single-field indexes without tenantId

**File:** `apps/base-app/src/data/models/Project.model.ts`

**Problem:** `owner: { index: true }` (line 156) and `status: { index: true }` (line 124) create indexes without a `tenantId` prefix. In a multi-tenant app these indexes will scan every tenant's projects to find matches, then apply the tenantId filter. The correct pattern is to always lead with `tenantId`.

**Before:**
```typescript
status: { type: String, enum: [...], default: "active", index: true },
// ...
owner: { type: Schema.Types.ObjectId, ref: "UserTenant", index: true },
```

**After:**
```typescript
status: { type: String, enum: [...], default: "active" },  // index removed
// ...
owner: { type: Schema.Types.ObjectId, ref: "UserTenant" },  // index removed
```

Add tenantId-prefixed compound indexes at the bottom:
```typescript
ProjectSchema.index({ tenantId: 1, status: 1 });
ProjectSchema.index({ tenantId: 1, owner: 1 });
```

Drop old indexes:
```js
db.projects.dropIndex("status_1")
db.projects.dropIndex("owner_1")
```

- [x] Applied

---

## Phase 3 — MEDIUM: Data quality & index hygiene

> Missing indexes for real query paths, or indexes that exist but are too weak to help.

---

### 3.1 FileSystem — useless `name` index, missing tenant-scoped indexes

**File:** `apps/base-app/src/data/models/FileSystem.model.ts`

**Problem:** Only index is `{ name: 1 }` with no `tenantId`. Every name lookup scans all tenants. The most common queries in a file browser are: list children of a directory (`parentId`) and find by path — both need `tenantId` prefix.

**Before:**
```typescript
fileSystemSchema.index({ name: 1 });
```

**After:**
```typescript
fileSystemSchema.index({ tenantId: 1, parentId: 1 });       // list directory contents
fileSystemSchema.index({ tenantId: 1, path: 1 }, { unique: true }); // path uniqueness per tenant
fileSystemSchema.index({ tenantId: 1, name: 1 });           // name search within tenant
```

Drop old index:
```js
db.filesystems.dropIndex("name_1")
```

**Pre-flight for path uniqueness:**
```js
db.filesystems.aggregate([
  { $group: { _id: { tenantId: "$tenantId", path: "$path" }, count: { $sum: 1 } } },
  { $match: { count: { $gt: 1 } } }
])
// Fix duplicates before adding unique index
```

- [x] Applied

---

### 3.2 Comment — single-field `scopeId`, `parentId`, `visibility` indexes without tenantId

**File:** `apps/base-app/src/data/models/Comment.model.ts`

**Problem:** `scopeId`, `parentId`, and `visibility` all have `index: true` at field level without `tenantId`. In multi-tenant context these are near-useless (will fetch across all tenants then filter). The compound `{ tenantId, scopeId, createdAt }` already handles the primary query.

**Before:**
```typescript
scopeId:    { ... index: true },
parentId:   { ... index: true },
visibility: { ... index: true },
```

**After:**
```typescript
scopeId:    { type: Schema.Types.ObjectId, required: true, refPath: "scope" },
parentId:   { type: Schema.Types.ObjectId, required: false },
visibility: { type: String, enum: [...], default: "team" },
```

Add a missing compound for threaded replies (parentId queries):
```typescript
CommentSchema.index({ tenantId: 1, parentId: 1, createdAt: -1 });
CommentSchema.index({ tenantId: 1, scopeId: 1, visibility: 1, createdAt: -1 }); // visibility-filtered feed
```

Drop old indexes:
```js
db.comments.dropIndex("scopeId_1")
db.comments.dropIndex("parentId_1")
db.comments.dropIndex("visibility_1")
```

- [x] Applied

---

### 3.3 Interest — `scope` single-field index without tenantId

**File:** `apps/base-app/src/data/models/Interest.model.ts`

**Problem:** `scope: { type: String, required: true, index: true }` at line 30 creates a single-field index without `tenantId`. The compound `{ scope, scopeId, tenantId }` at line 64 already covers this query pattern.

**Before (line 30):**
```typescript
scope: { type: String, required: true, index: true },
```

**After:**
```typescript
scope: { type: String, required: true },
```

Drop old index:
```js
db.interests.dropIndex("scope_1")
```

- [x] Applied

---

### 3.4 AppliedExpense — `{ tenantId, scopeId }` compound missing `scope`

**File:** `apps/base-app/src/data/models/AppliedExpense.model.ts`

**Problem:** `AppliedExpenseSchema.index({ tenantId: 1, scopeId: 1 })` at line 111 does not include `scope`. If two different scope types (e.g., "projects" and "weddings") happen to share the same ObjectId value for `scopeId`, queries would return cross-scope results. The `scope` field disambiguates this.

**Before (line 111):**
```typescript
AppliedExpenseSchema.index({ tenantId: 1, scopeId: 1 });
```

**After:**
```typescript
AppliedExpenseSchema.index({ tenantId: 1, scope: 1, scopeId: 1 });
```

Drop and recreate:
```js
db.applied_expenses.dropIndex("tenantId_1_scopeId_1")
// New index will be created on next app boot
```

- [x] Applied

---

### 3.5 Book — missing `{ tenantId, contact }` compound index

**File:** `apps/base-app/src/data/models/Books.model.ts`

**Problem:** The model stores a `contact` reference (line 18) used to look up all books for a given client. There is no compound index for `{ tenantId, contact }`, so this query does a collection scan within the tenant.

**After — add at bottom of schema:**
```typescript
bookSchema.index({ tenantId: 1, contact: 1 });
bookSchema.index({ tenantId: 1, status: 1 });
```

- [x] Applied

---

### 3.6 Packages — only `{ tenantId }` single-field index, no useful compound

**File:** `apps/base-app/src/data/models/Packages.model.ts`

**Problem:** The model only has `tenantId: index: true`. Common queries like "active packages for tenant" or "package by name" have no supporting index.

**After — add at bottom of schema:**
```typescript
packageSchema.index({ tenantId: 1, isActive: 1 });
packageSchema.index({ tenantId: 1, name: 1 });
```

- [x] Applied

---

### 3.7 Wedding — `tenantId` missing `index: true`

**File:** `apps/base-app/src/data/models/Weddings.model.ts`

**Problem:** Unlike every other model, `tenantId` in WeddingSchema (line 167) does not have `index: true`. The compound indexes include `tenantId` as a leading key so MongoDB will use them for multi-field queries, but standalone `{ tenantId }` lookups (e.g., admin: "all weddings for a tenant") will do a collection scan.

**Before (line 165–169):**
```typescript
tenantId: {
    type: Schema.Types.ObjectId,
    ref: "Tenant",
    required: true,
},
```

**After:**
```typescript
tenantId: {
    type: Schema.Types.ObjectId,
    ref: "Tenant",
    required: true,
    index: true,
},
```

- [x] Applied

---

### 3.8 Users — no tenant-navigation index

**File:** `apps/base-app/src/data/models/Users.model.ts`

**Problem:** Only index is `account: unique`. Admin queries like "all users with role X" or "find user by lastSelectedTenantId" have no support.

**After — add at bottom of schema:**
```typescript
userSchema.index({ role: 1 });
userSchema.index({ lastSelectedTenantId: 1 });
```

- [x] Applied

---

## Phase 4 — LOW: Nice to have

> Marginal improvements. Do these when the team has bandwidth.

---

### 4.1 Tenant — consolidate standalone `industry`, `status`, `plan` indexes

**File:** `apps/base-app/src/data/models/Tenants.model.ts`

**Current:**
```typescript
TenantSchema.index({ slug: 1 }, { unique: true });
TenantSchema.index({ industry: 1 });
TenantSchema.index({ status: 1 });
TenantSchema.index({ plan: 1 });
```

**Suggestion:** Admin dashboard typically queries active tenants by industry or plan:
```typescript
TenantSchema.index({ status: 1, industry: 1 });  // replace { industry: 1 } and { status: 1 }
TenantSchema.index({ plan: 1, status: 1 });       // replace { plan: 1 }
```

- [x] Applied

---

### 4.2 Plans — add `{ tenantId, status, ownerType }` for plan listing

**File:** `apps/base-app/src/data/models/Plans.model.ts`

The field-level `status: { index: true }` (line 46) has no `tenantId`. Add:
```typescript
planSchema.index({ tenantId: 1, ownerType: 1, status: 1 });
```
Remove the single-field `status: index: true` from the field definition.

- [x] Applied

---

### 4.3 AppliedAddon — add status to scope query

**File:** `apps/base-app/src/data/models/AppliedAddon.model.ts`

`{ tenantId, scope, scopeId }` is the main query index. Common follow-up filter is `status: "active"`:
```typescript
AppliedAddonSchema.index({ tenantId: 1, scope: 1, scopeId: 1, status: 1 });
// Can replace existing { tenantId, scope, scopeId } — superset index
```

- [x] Applied

---

### 4.4 AppliedPlan — add scope disambiguation

**File:** `apps/base-app/src/data/models/AppliedPlan.model.ts`

`AppliedPlanSchema.index({ tenantId: 1, scopeId: 1 })` at line 105 is missing `scope` (same issue as 3.4). Additionally `{ tenantId, scopeId, status }` at line 108 is also missing `scope`:

```typescript
// Replace:
AppliedPlanSchema.index({ tenantId: 1, scopeId: 1 });
AppliedPlanSchema.index({ tenantId: 1, scopeId: 1, status: 1 });
// With:
AppliedPlanSchema.index({ tenantId: 1, scope: 1, scopeId: 1 });
AppliedPlanSchema.index({ tenantId: 1, scope: 1, scopeId: 1, status: 1 });
```

- [x] Applied

---

### 4.5 FilterPreset — `seqId` single-field index without tenantId

**File:** `apps/base-app/src/data/models/FilterPreset.model.ts`

`seqId: { type: Number, required: true, index: true }` (line 44) creates a global single-field index. Since seqId is per-tenant, add:
```typescript
FilterPresetSchema.index({ tenantId: 1, seqId: 1 });
```
And remove `index: true` from the field definition.

- [x] Applied

---

### 4.6 Usage — strengthen secondary indexes

**File:** `apps/base-app/src/data/models/Usage.ts**

Current secondary indexes:
```typescript
usageSchema.index({ tenantId: 1, key: 1, updatedAt: -1 });
usageSchema.index({ targetType: 1, key: 1, updatedAt: -1 });
```

For "current usage for a specific target":
```typescript
usageSchema.index({ tenantId: 1, targetId: 1, key: 1, periodStart: 1 });
```

- [x] Applied

---

### 4.7 Payments (legacy) — add `{ tenantId, status }` for reporting

**File:** `apps/base-app/src/data/models/Payments.model.ts`

This is a legacy model superseded by Invoice+Transaction, but if still queried:
```typescript
paymentSchema.index({ tenantId: 1, status: 1 });
```

- [x] Applied

---

### 4.8 ExpenseTemplate — verify `planId` required condition

**File:** `apps/base-app/src/data/models/ExpenseTemplate.model.ts**

The compound `{ tenantId, level, planId, status }` is correct. No additional indexes needed, but consider a `sparse: true` on `planId` sub-index since `planId` is null for `level: "global"` templates:
```typescript
// Current (fine):
expenseTemplateSchema.index({ tenantId: 1, level: 1, planId: 1, status: 1 });
// planId null values will cluster together, which is actually useful for global templates
```

No change required — document as reviewed.

- [x] Reviewed (no change needed)

---

## Summary Checklist

| Phase | Priority | Models | Status |
|-------|----------|--------|--------|
| 1.1 | CRITICAL | Invoice — remove global seqId unique | [x] |
| 1.2 | CRITICAL | PaymentCustomers — fix userId→customerId in index | [x] |
| 1.3 | CRITICAL | Subscription — remove duplicate non-unique compound | [x] |
| 1.4 | CRITICAL | Transaction — remove redundant transactionId single-field | [x] |
| 1.5 | CRITICAL | VerificationToken — add unique to compound index | [x] |
| 1.6 | CRITICAL | CheckoutSession — replace 5 single-fields with 3 compounds | [x] |
| 2.1 | HIGH | Membership — consolidate 5 indexes to 3 | [x] |
| 2.2 | HIGH | Relationship — remove 5 redundant single-field indexes | [x] |
| 2.3 | HIGH | Task — remove 5 redundant/tenantless indexes, add 3 | [x] |
| 2.4 | HIGH | Notification — remove 3 redundant single-field indexes | [x] |
| 2.5 | HIGH | Expense — remove 7 redundant single-field indexes | [x] |
| 2.6 | HIGH | Project — remove 2 tenantless indexes, add 2 compound | [x] |
| 3.1 | MEDIUM | FileSystem — replace name-only index with 3 tenant-scoped | [x] |
| 3.2 | MEDIUM | Comment — remove 3 tenantless, add 2 compound | [x] |
| 3.3 | MEDIUM | Interest — remove scope single-field | [x] |
| 3.4 | MEDIUM | AppliedExpense — add scope to scopeId compound | [x] |
| 3.5 | MEDIUM | Book — add contact and status compounds | [x] |
| 3.6 | MEDIUM | Packages — add isActive and name compounds | [x] |
| 3.7 | MEDIUM | Wedding — add index: true to tenantId field | [x] |
| 3.8 | MEDIUM | Users — add role and lastSelectedTenantId indexes | [x] |
| 4.1 | LOW | Tenant — consolidate 3 standalone into 2 compounds | [x] |
| 4.2 | LOW | Plans — add ownerType+status compound | [x] |
| 4.3 | LOW | AppliedAddon — add status to scope compound | [x] |
| 4.4 | LOW | AppliedPlan — add scope to scopeId compounds | [x] |
| 4.5 | LOW | FilterPreset — add tenantId to seqId compound | [x] |
| 4.6 | LOW | Usage — add targetId compound | [x] |
| 4.7 | LOW | Payments (legacy) — add status compound | [x] |
| 4.8 | LOW | ExpenseTemplate — reviewed, no change | [x] |
