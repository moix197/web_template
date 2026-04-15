# Pre-Launch Index Migration Plan (non-payment) — ✅ DONE

**Status:** All phases complete. Executed on branch `feat/pre-launch-index-migration`.

## Context

We want to go live without being forced into emergency DB migrations right after launch. A full model audit was run, independently reviewed by a backend architect, and re-reviewed after scoping out MercadoPago (unused). Payment-related items are handled in a separate plan.

This plan covers the **non-payment leftovers**: a wrong-order compound index, a missing TTL that creates a correctness bug, documentation of an existing dedup contract, and a test phase that locks all of it in against future regressions.

Guiding invariant from `CLAUDE.md`: *"Every new model needs a compound index on tenantId + primary query field. Never query without tenantId in the filter."*

**Ordering:** land this plan in its own small PR **before** `PAYMENTS_CONSOLIDATION.md` begins executing. No file collisions, but keeping them in separate deploys avoids stacking index builds.

**Scope note:** verification is local only. We're pre-launch, collections are small, Mongoose's default auto-index behavior is fine for us. Production-specific concerns (large-collection index build windows, `autoIndex: false` deploy strategies) are something to revisit as we grow — not now.

---

## Phase Overview

Each phase is an independent commit. Land them in order; each is safe to ship alone.

| Phase | Priority | Scope | Status |
|---|---|---|---|
| **Phase 1** | P0 | Interest — reorder compound index to `tenantId`-first | ✅ Done |
| **Phase 2** | P0 | Invites — drop field-level index on `expiresAt`, add TTL | ✅ Done |
| **Phase 3** | P2 | Notification — ops runbook note on dedup index contract | ✅ Done (added to root README) |
| **Phase 4** | P1 | Add index regression tests covering Phases 1–3 | ✅ Done |

---

## Phase 1 — Interest: reorder compound index to `tenantId`-first — ✅ DONE

**Priority:** P0 — correctness / CLAUDE.md invariant violation.

**File:** `apps/base-app/src/data/models/Interest.model.ts` (line 65)

### Change

Current:
```ts
InterestSchema.index({ status: 1, tenantId: 1 });
```
Replace with:
```ts
InterestSchema.index({ tenantId: 1, status: 1 });
```

### Why

Every real query filters by `tenantId`. With `status` as the leading key, MongoDB walks every tenant's `status` bucket before filtering by tenant — violates the CLAUDE.md invariant and becomes a full-collection scan as interest volume grows. The other three Interest indexes (lines 63, 64, 66-69) are already `tenantId`-first; only this one needs reversing.

### Verification

Covered by the regression test added in Phase 4. Locally: `pnpm test` after Phase 4 lands must include a passing assertion for the reordered index. Also run `validate_config` via timioo MCP for `interests`.

### Suggested commit message

```
fix(interests): reorder compound index to tenantId-first

The { status, tenantId } compound violates the "tenantId first" multi-tenant
invariant — every real query filters by tenantId, so leading with status
forces a cross-tenant scan. Reversing the key order makes the index a valid
prefix for tenant-scoped status queries.
```

---

## Phase 2 — Invites: drop redundant index, add TTL on `expiresAt` — ✅ DONE

**Priority:** P0 — correctness bug (stale invites falsely block re-invite).

**File:** `apps/base-app/src/data/models/Invites.model.ts`

### Change

Two edits in the same commit:

1. **Remove `index: true`** from the `expiresAt` field definition (line 37). The TTL index below is a superset; keeping both creates two separate index structures on the same key — wasteful and confusing in `getIndexes()` output.
2. **Add** (after the existing compound index at line 45):
   ```ts
   InviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
   ```

### Why

Currently `expiresAt` is a plain B-tree index (no `expireAfterSeconds`), so expired invites stay in the collection forever with `status: "pending"`. The dedup compound `{ tenantId, account, status }` then matches expired-but-not-cleaned `pending` invites — re-inviting a user whose invite expired yesterday incorrectly trips "already invited." A TTL index sweeps them automatically.

### Follow-up (out of scope, flag only)

MongoDB's TTL monitor runs ~once per minute, so there's still a ~60s window where an expired invite exists. Belt-and-suspenders would have the invite-creation service also filter by `expiresAt > now` when checking for duplicates. Flagged for a later service-layer PR.

### Verification

Covered by the regression test in Phase 4 (declaration + real-Mongo TTL materialization check). Also run `validate_config` via timioo MCP for `invites`.

### Suggested commit message

```
fix(invites): add TTL on expiresAt, drop redundant field-level index

Expired invites previously lingered with status="pending", and the
{ tenantId, account, status } dedup compound matched them — re-inviting a
user whose invite had expired falsely tripped "already invited." TTL
auto-sweeps them. Also drops the field-level `index: true` on expiresAt
since the TTL index is a superset and two indexes on the same key is waste.
```

---

## Phase 3 — Notification: ops runbook note (docs-only) — ✅ DONE

**Priority:** P2 — documentation of existing behavior.

**File:** added an "Operations / On-call Notes" section to the root `README.md` (repo has no dedicated ops runbook yet).

### Change

Add a runbook entry covering the existing sparse-unique index on `{ recipientId: 1, deduplicationKey: 1 }` (`Notification.model.ts` lines 124-127):

> When a notification insert fails with MongoDB error code **11000** on the `recipientId_1_deduplicationKey_1` index, treat it as **"already sent"** (idempotent worker retry). Do **not** surface as an application error and do **not** page on-call. This is the expected behavior for the notification dedup guard.

The schema comment on lines 120-123 already spells this out in code; the runbook entry mirrors it so on-call doesn't page on a normal retry.

### Suggested commit message (if the runbook is in-repo)

```
docs(ops): notification 11000 on dedup index is expected, not an error
```

---

## Phase 4 — Regression tests for model indexes — ✅ DONE

**Priority:** P1 — locks Phases 1 and 2 in place so future edits can't silently revert them.

**Implementation notes:**
- `packages/db` had no prior test setup; added `vitest.config.ts` + `vitest.integration.config.ts`, test scripts, and registered the package in `vitest.workspace.ts`.
- `mongodb-memory-server` is already a dep of `@moix197/test-utils`, which `packages/db` now devDepends on — no new top-level install needed.
- Layer 1 test: 6 assertions pass. Layer 2 integration test: 3 assertions pass. Full workspace run: 1005 tests pass, 1 pre-existing skip.

### Why this phase exists

Staging verification is a one-shot check — useless the moment someone refactors a model six months from now. Local tests run in CI on every PR and catch regressions immediately.

### Scope

Two test layers:

**Layer 1 — schema declaration assertions (no DB).** Mongoose's `Schema.indexes()` returns the declared `[keySpec, options]` tuples. A plain Vitest test imports the model and asserts what was declared. Zero infrastructure.

**Layer 2 — real-Mongo index materialization via `mongodb-memory-server`.** Some declarations (TTL shorthand, sparse flags) only prove themselves once Mongoose hands the spec to a real MongoDB. `mongodb-memory-server` spins up an in-process MongoDB per test run — we connect, call `syncIndexes()`, then assert `collection.indexes()` reflects what we expect. Still local, still in CI.

### Concrete test coverage

Test file location: `packages/db/src/__tests__/modelIndexes.test.ts` (Layer 1) and `modelIndexes.integration.test.ts` (Layer 2). Follow existing Vitest patterns in the `packages/db` test suite.

**Layer 1 assertions:**
- `Interest`: declares `{ tenantId: 1, status: 1 }`; does **not** declare `{ status: 1, tenantId: 1 }`.
- `Invites`: exactly one declared index on `expiresAt`, with `expireAfterSeconds: 0`.
- `Invites`: field-level `index: true` on `expiresAt` is gone (i.e. the schema-level path options don't include `index: true` for that field).
- `Notification`: `{ recipientId: 1, deduplicationKey: 1 }` is declared with `{ unique: true, sparse: true }`.

**Layer 2 assertions (via `mongodb-memory-server`):**
- After `Invite.syncIndexes()`, `collection.indexes()` shows an `expiresAt_1` entry with `expireAfterSeconds: 0`.
- After `Interest.syncIndexes()`, `collection.indexes()` shows `tenantId_1_status_1` and does not show `status_1_tenantId_1`.

### Dependencies

- `mongodb-memory-server` — add as a devDependency in `packages/db` if not already present. Check with `pnpm list mongodb-memory-server` before adding.
- No new test runner config — reuse the existing Vitest setup in `packages/db`.

### Suggested commit message

```
test(db): lock model index declarations against regression

Adds schema-declaration assertions (Interest, Invites, Notification) and a
real-Mongo integration check via mongodb-memory-server to verify TTL and
compound-index changes from the pre-launch index migration actually
materialize. Prevents future edits from silently reverting the fixes.
```

---

## Files touched (summary)

- `apps/base-app/src/data/models/Interest.model.ts` — Phase 1
- `apps/base-app/src/data/models/Invites.model.ts` — Phase 2
- Ops runbook (location TBD) — Phase 3
- `packages/db/src/__tests__/modelIndexes.test.ts` (new) — Phase 4
- `packages/db/src/__tests__/modelIndexes.integration.test.ts` (new) — Phase 4
- `packages/db/package.json` (add `mongodb-memory-server` devDependency if missing) — Phase 4

## Cross-phase verification

After all phases have landed: `pnpm test` at repo root — the new Phase 4 tests must pass, and no existing test may regress. `validate_config` via timioo MCP for `interests` and `invites`.
